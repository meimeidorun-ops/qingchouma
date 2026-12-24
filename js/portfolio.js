// 操作計畫頁（持股紀錄）＋ 短線計畫狀態 ＋ 盯盤 Agent 的買賣建議。
// 資料存在 Apps Script 後端（Holdings.gs）的「庫存紀錄」工作表；讀寫都要 token。
// 規則計算（停損、持有天數、本益比、帳戶保險絲、候選股）由本機的 台股AI盯盤Agent
// 每天收盤後算好寫回後端（advice），這裡只負責輸入紀錄與顯示，避免兩邊各算一套。

const Portfolio = {
  lots: [],
  settings: null,
  advice: null,
  midlong: null,  // 中長線核心衛星模擬帳戶（Agent midlong_paper.py 寫回）
  stockPlan: null,  // 永豐換股單（Agent sinopac_stock.py 寫入；本人在這裡確認才會送單）
  quotes: {},
  eps: {},
  view: 'detail',  // 2026-12-13：預設「持股明細」（仿庫存頁）；另有 open 持有中（逐筆＋停損提醒）、closed 已賣出

  async api(body) {
    const res = await fetch(backendUrl(), {
      method: 'POST',
      body: JSON.stringify(Object.assign({ token: backendToken() }, body)),
    });
    const json = await res.json();
    if (json.status !== 200) throw new Error(json.error || '後端錯誤');
    return json;
  },

  async load() {
    // 2026-10-14：改走 gasGet（有逾時與重試一次；原本 fetch 沒有上限，後端卡住時頁面一直轉）
    const json = await gasGet(`action=portfolio&token=${encodeURIComponent(backendToken())}`);
    if (json.status === 401) throw new Error('擁有者密碼不正確或沒填（請到「更多 → 設定」）');
    if (json.status !== 200) throw new Error(json.error || '後端還沒有操作計畫功能（請先更新 Apps Script）');
    this.lots = json.data.lots || [];
    this.settings = json.data.settings;
    this.advice = json.data.advice;
    this.midlong = json.data.midlong || null;
    this.stockPlan = json.data.stockPlan || null;
    try { localStorage.setItem('portfolio_cache', JSON.stringify(json.data)); } catch (e) {}
  },

  loadCache() {
    try {
      const c = JSON.parse(localStorage.getItem('portfolio_cache') || 'null');
      if (c) {
        this.lots = c.lots || []; this.settings = c.settings; this.advice = c.advice; this.midlong = c.midlong || null; this.stockPlan = c.stockPlan || null;
        // 上次的報價也先拿出來用（原本先顯示暫存時沒有報價，未實現損益會暫時變成 +0）
        if (!Object.keys(this.quotes).length) { try { this.quotes = JSON.parse(localStorage.getItem('portfolio_quotes') || '{}'); } catch (e) {} }
        return true;
      }
    } catch (e) {}
    return false;
  },

  openLots() { return this.lots.filter(l => l.status === 'open'); },
  closedLots() { return this.lots.filter(l => l.status === 'closed').sort((a, b) => (b.sell_date || '').localeCompare(a.sell_date || '')); },

  async loadQuotes() {
    const ids = [...new Set(this.openLots().map(l => l.stock_id))];
    if (!ids.length) return;
    const stocks = ids.map(id => ({ stock_id: id, market: (this.lots.find(l => l.stock_id === id) || {}).market }));
    let q = {};
    try { q = await Backend.quote(stocks); } catch (e) { console.warn('quote failed', e); }
    const missing = ids.filter(id => !(q[id] && q[id].price != null));
    if (missing.length) {
      // 2026-10-14：先用全市場收盤檔（mk/day.json，很快），沒有的才問 Apps Script closeAll（曾慢到 46 秒，整頁要等它）
      const map = typeof Mk !== 'undefined' ? await Mk.dayMap().catch(() => null) : null;
      if (map) missing.forEach(id => { const r = map.get(id); if (r && r.close != null) q[id] = { price: r.close, change: r.pct != null ? r.close - r.close / (1 + r.pct / 100) : 0 }; });
      const still = missing.filter(id => !q[id]);
      if (still.length && !map) {
        try {
          const c = await Backend.closeAll(still);
          still.forEach(id => { if (c[id] && c[id].close != null) q[id] = { price: c[id].close, change: c[id].change }; });
        } catch (e) { console.warn('closeAll failed', e); }
      }
    }
    if (!Object.keys(q).length && Object.keys(this.quotes || {}).length) q = this.quotes;  // 報價全部失敗：留上次的，不要變成 +0
    this.quotes = q;
    try { localStorage.setItem('portfolio_quotes', JSON.stringify(q)); } catch (e) {}
    try {
      const list = await Backend.list();
      this.eps = Object.fromEntries(list.map(s => [s.stock_id, s]));
    } catch (e) {}
  },
};

function pfDaysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}
function pfToday() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
function pfEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// 每檔的即時狀態（只做顯示用的簡單計算；正式建議以 Agent 寫回的 advice 為準）
function pfLotStatus(lot) {
  const s = Portfolio.settings || {};
  const q = Portfolio.quotes[lot.stock_id];
  const price = q && q.price != null ? q.price : null;
  const pnlPct = price != null ? (price / lot.buy_price - 1) * 100 : null;
  const pnl = price != null ? (price - lot.buy_price) * lot.shares : null;
  const days = pfDaysBetween(lot.buy_date, pfToday());
  const chips = [];
  if (lot.strategy === 'plan') {
    const stop = lot.buy_price * (1 - (s.stop_pct || 12) / 100);
    if (price != null && price <= stop) chips.push(['bad', '跌破停損']);
    else if (price != null && price <= stop * 1.04) chips.push(['warn', '接近停損']);
    if (days >= (s.max_hold_days || 90)) chips.push(['bad', '持有期滿']);
    else if (days >= (s.max_hold_days || 90) - 14) chips.push(['warn', `剩 ${(s.max_hold_days || 90) - days} 天`]);
  }
  const e = Portfolio.eps[lot.stock_id];
  // 後端欄位是「第一年／第二年」（epsA／epsB，第一年＝epsYear）；換年度後 eps2026 這個名字裝的其實是 2027 年，不能直接用
  const yk = (s.eps_year || 2026) - (Number(e && e.epsYear) || 2026);
  const eA = e ? (e.epsA !== undefined ? e.epsA : e.eps2026) : null, eB = e ? (e.epsB !== undefined ? e.epsB : e.eps2027) : null;
  const eps = yk <= 0 ? eA : yk === 1 ? eB : null;
  const pe = price != null && eps > 0 ? price / eps : null;
  if (pe != null && pe >= (s.pe_sell || 30)) chips.push(['bad', `本益比 ${pe.toFixed(1)}`]);
  return { price, pnlPct, pnl, days, pe, chips };
}

function pfAdviceFor(stockId) {
  const a = Portfolio.advice;
  if (!a || !a.actions) return [];
  return a.actions.filter(x => x.stock_id === stockId);
}

// ---- 多帳戶（2026-12-07，許願池 change「記錄不同帳戶的持股、成本和即時損益」）----
// 不改後端：帳戶名存在每筆紀錄「理由」最前面的標記【帳戶:名稱】（賣出、部分賣出都會保留；note 欄賣出時會被覆蓋所以不用它）。
const PF_ACCT_RE = /^【帳戶:([^】]{1,20})】\s*/;
const PF_NO_ACCT = '未分帳戶';
function pfAcct(l) { const m = PF_ACCT_RE.exec((l && l.reason) || ''); return m ? m[1] : ''; }
function pfReasonText(l) { return String((l && l.reason) || '').replace(PF_ACCT_RE, ''); }
function pfWithAcct(reason, acct) {
  const r = String(reason || '').replace(PF_ACCT_RE, '');
  acct = String(acct || '').replace(/[【】:\s]/g, '').slice(0, 20);
  return acct ? `【帳戶:${acct}】${r}` : r;
}
function pfAcctList() { return [...new Set(Portfolio.lots.map(pfAcct).filter(Boolean))]; }
function pfAcctLast() { try { return localStorage.getItem('pf_acct_last') || ''; } catch (e) { return ''; } }
function pfAcctField(value) {
  return `${pfField('pf-f-acct', '帳戶（例如：永豐、元大、太太的；不填＝未分帳戶）', 'list="pf-acct-dl" autocomplete="off" maxlength="20"', value)}
    <datalist id="pf-acct-dl">${pfAcctList().map(a => `<option value="${pfEsc(a)}">`).join('')}</datalist>`;
}

function renderPortfolio() {
  const open = Portfolio.openLots();
  const closed = Portfolio.closedLots();
  const s = Portfolio.settings || {};

  // ---- 總覽 ----
  let mv = 0, cost = 0, planMv = 0, planCost = 0, planCount = new Set();
  open.forEach(l => {
    const st = pfLotStatus(l);
    const p = st.price != null ? st.price : l.buy_price;
    mv += p * l.shares; cost += l.buy_price * l.shares;
    if (l.strategy === 'plan') { planMv += p * l.shares; planCost += l.buy_price * l.shares; planCount.add(l.stock_id); }
  });
  let realized = 0, planRealized = 0;
  closed.forEach(l => {
    const r = (l.sell_price - l.buy_price) * l.shares;
    realized += r;
    if (l.strategy === 'plan' && (!s.plan_start || l.sell_date >= s.plan_start)) planRealized += r;
  });
  const cap = s.capital || 600000;
  const planEquity = cap + planRealized + (planMv - planCost);
  const planPct = (planEquity / cap - 1) * 100;
  const fuse = planPct <= -(s.fuse_stop_pct || 17) ? ['bad', '已觸發：計畫結束'] :
               planPct <= -(s.fuse_pause_pct || 10) ? ['warn', '暫停買進'] : ['ok', '正常'];
  const unreal = mv - cost;

  $('#pf-summary').innerHTML = `
    <div class="pf-sum-grid">
      <div><div class="pf-k">持股市值</div><div class="pf-v">${numFmt(mv)}</div></div>
      <div><div class="pf-k">未實現損益</div><div class="pf-v ${signClass(unreal)}">${unreal >= 0 ? '+' : ''}${numFmt(unreal)}</div></div>
      <div><div class="pf-k">已實現損益</div><div class="pf-v ${signClass(realized)}">${realized >= 0 ? '+' : ''}${numFmt(realized)}</div></div>
    </div>
    <div class="pf-plan">
      <div class="pf-plan-row"><span>短線計畫（本金 ${numFmt(cap)}）</span>
        <b class="${signClass(planPct)}">${numFmt(planEquity)}（${pctFmt(planPct, 1)}）</b></div>
      <div class="pf-plan-row"><span>持股檔數</span><b>${planCount.size} / ${s.max_positions || 5}</b></div>
      <div class="pf-plan-row"><span>帳戶保險絲</span><span class="pf-chip ${fuse[0]}">${fuse[1]}</span></div>
    </div>`;

  renderStockPlan();
  renderMidlong();

  // ---- Agent 建議 ----
  const a = Portfolio.advice;
  const box = $('#pf-advice');
  if (!a) {
    box.innerHTML = `<div class="pf-card"><div class="pf-card-title">盯盤系統建議</div>
      <p class="hint">還沒有建議。電腦上的盯盤系統每天收盤後（18:30）會依你的計畫規則檢查持股，週日晚上會附上候選清單。</p></div>`;
  } else {
    const acts = (a.actions || []).map(x => `<li class="pf-act ${x.type}"><b>${pfEsc(x.label || x.type)}</b>　${pfEsc(x.name || '')} ${pfEsc(x.stock_id || '')}<br><span class="hint">${pfEsc(x.reason || '')}</span></li>`).join('');
    const cands = (a.candidates || []).map(c => `<li><b>${pfEsc(c.name)} ${pfEsc(c.stock_id)}</b>　本益比 ${c.pe != null ? c.pe.toFixed(1) : '—'}${c.pe_next != null ? ` / 明年 ${c.pe_next.toFixed(1)}` : ''}
        ${c.shares ? `<br><span class="hint">第一批約 ${numFmt(c.shares)} 股（${numFmt(c.amount)} 元）</span>` : ''}
        ${(c.flags || []).length ? `<br><span class="hint">${c.flags.map(pfEsc).join('、')}</span>` : ''}</li>`).join('');
    box.innerHTML = `<div class="pf-card">
      <div class="pf-card-title">盯盤系統建議 <span class="hint">${pfEsc(a.at || '')}</span></div>
      ${acts ? `<ul class="pf-list">${acts}</ul>` : '<p class="hint">今天沒有需要動作的持股。</p>'}
      ${(a.notes || []).map(n => `<p class="hint">${pfEsc(n)}</p>`).join('')}
      ${cands ? `<div class="pf-card-title" style="margin-top:12px">本週候選（依你的規則排序${a.candidates_at ? `，${pfEsc(a.candidates_at)}` : ''}）</div><ul class="pf-list">${cands}</ul>
        <p class="hint">候選只是依規則篩出來的清單，要讀過定錨筆記、寫得出理由再買。</p>` : ''}
    </div>`;
  }

  // ---- 清單 ----
  $$('#pf-tabs .range-btn').forEach(b => b.classList.toggle('active', b.dataset.view === Portfolio.view));
  const listBox = $('#pf-list');
  if (Portfolio.view === 'detail') { renderPfDetail(listBox, open); return; }
  if (Portfolio.view === 'open') {
    if (!open.length) { listBox.innerHTML = `<div class="empty-hint">還沒有持股紀錄<br>按右上角「＋」新增一筆買進</div>`; return; }
    const sorted = [...open].sort((x, y) => (x.strategy === y.strategy ? 0 : x.strategy === 'plan' ? -1 : 1));
    // 有分帳戶時：依帳戶分組，每組上面一行小計（成本、市值、未實現損益）；沒有任何帳戶標記時維持原樣
    const accts = pfAcctList();
    const groups = accts.length ? [...accts, PF_NO_ACCT].map(a => [a, sorted.filter(l => (pfAcct(l) || PF_NO_ACCT) === a)]).filter(g => g[1].length) : [['', sorted]];
    const lotHtml = l => {
      const st = pfLotStatus(l);
      const adv = pfAdviceFor(l.stock_id).map(x => ['bad', x.label || x.type]);
      const chips = [...adv, ...st.chips].map(c => `<span class="pf-chip ${c[0]}">${pfEsc(c[1])}</span>`).join('');
      return `<div class="wl-item pf-item" data-id="${l.id}">
        <div class="wl-left">
          <div class="wl-name">${pfEsc(l.stock_name || l.stock_id)} <span class="pf-tag ${l.strategy}">${l.strategy === 'plan' ? '短線' : '長期'}</span></div>
          <div class="wl-code">${l.stock_id}　${numFmt(l.shares)} 股 @ ${numFmt(l.buy_price, 2)}　${st.days} 天</div>
          <div class="pf-chips">${chips}</div>
        </div>
        <div class="wl-right">
          <div class="wl-price">${st.price != null ? numFmt(st.price, 2) : '—'}</div>
          <div class="wl-change ${signClass(st.pnl)}">${st.pnl != null ? `${st.pnl >= 0 ? '+' : ''}${numFmt(st.pnl)}（${pctFmt(st.pnlPct, 1)}）` : ''}</div>
        </div>
      </div>`;
    };
    listBox.innerHTML = groups.map(([name, lots]) => {
      if (!name) return lots.map(lotHtml).join('');
      let gc = 0, gm = 0, miss = 0;
      lots.forEach(l => { const st = pfLotStatus(l); gc += l.buy_price * l.shares; if (st.price != null) gm += st.price * l.shares; else { gm += l.buy_price * l.shares; miss++; } });
      const gp = gm - gc, gpct = gc ? (gm / gc - 1) * 100 : 0;
      return `<div class="pf-acct-head"><div><b>${pfEsc(name)}</b><span class="hint">　${new Set(lots.map(l => l.stock_id)).size} 檔・成本 ${numFmt(gc)}・市值 ${numFmt(gm)}${miss ? `（${miss} 筆缺報價用成本算）` : ''}</span></div>
        <div class="${signClass(gp)}">${gp >= 0 ? '+' : ''}${numFmt(gp)}（${pctFmt(gpct, 1)}）</div></div>` + lots.map(lotHtml).join('');
    }).join('');
  } else {
    if (!closed.length) { listBox.innerHTML = `<div class="empty-hint">還沒有賣出紀錄</div>`; return; }
    listBox.innerHTML = closed.map(l => {
      const r = (l.sell_price - l.buy_price) * l.shares;
      const pct = (l.sell_price / l.buy_price - 1) * 100;
      return `<div class="wl-item pf-item" data-id="${l.id}">
        <div class="wl-left">
          <div class="wl-name">${pfEsc(l.stock_name || l.stock_id)} <span class="pf-tag ${l.strategy}">${l.strategy === 'plan' ? '短線' : '長期'}</span></div>
          <div class="wl-code">${l.buy_date} → ${l.sell_date}　${numFmt(l.shares)} 股${pfAcct(l) ? `　${pfEsc(pfAcct(l))}` : ''}</div>
        </div>
        <div class="wl-right">
          <div class="wl-price">${numFmt(l.buy_price, 2)} → ${numFmt(l.sell_price, 2)}</div>
          <div class="wl-change ${signClass(r)}">${r >= 0 ? '+' : ''}${numFmt(r)}（${pctFmt(pct, 1)}）</div>
        </div>
      </div>`;
    }).join('');
  }
  listBox.querySelectorAll('.pf-item').forEach(el => el.addEventListener('click', () => pfLotMenu(el.dataset.id)));
}

// ---- 持股明細（2026-12-13，前端 v127；許願池 change「製作持股明細，記錄我的持股」）----
// 仿籌碼K線庫存頁：上方 今日損益／累積損益／股票市值（成本），下面同帳戶同代號合併一列（加權平均成本）。
// 今日損益＝報價漲跌 × 股數；今天才買的用（現價−買價）×股數；沒有報價的顯示「—」不算 0。
// 除權息當天報價漲跌是對參考價算的，今日損益會少算除掉的股利（不另外調整）。
function pfLotToday(l) {
  const q = Portfolio.quotes[l.stock_id];
  const price = q && q.price != null ? q.price : null;
  if (price == null) return null;
  if (l.buy_date === pfToday()) return { pnl: (price - l.buy_price) * l.shares, base: l.buy_price * l.shares };
  if (q.change == null || isNaN(q.change)) return null;
  return { pnl: q.change * l.shares, base: (price - q.change) * l.shares };
}
function pfDetailAgg(lots) {
  const m = new Map();
  lots.forEach(l => {
    const k = l.stock_id;
    if (!m.has(k)) m.set(k, { stock_id: k, stock_name: l.stock_name || k, shares: 0, cost: 0, mv: 0, miss: false, today: 0, todayBase: 0, todayMiss: false, price: null, chg: null });
    const g = m.get(k);
    const q = Portfolio.quotes[k];
    g.shares += l.shares; g.cost += l.buy_price * l.shares;
    if (q && q.price != null) { g.price = q.price; g.chg = q.change; g.mv += q.price * l.shares; } else { g.miss = true; g.mv += l.buy_price * l.shares; }
    const t = pfLotToday(l);
    if (t) { g.today += t.pnl; g.todayBase += t.base; } else g.todayMiss = true;
  });
  return [...m.values()].sort((a, b) => b.mv - a.mv);
}
function pfSigned(v, d = 0) { return v == null ? '—' : `${v > 0 ? '+' : ''}${numFmt(d ? +v.toFixed(d) : Math.round(v), d)}`; }
function renderPfDetail(listBox, open) {
  if (!open.length) { listBox.innerHTML = `<div class="empty-hint">還沒有持股紀錄<br>按右上角「＋」新增一筆買進（可填帳戶）</div>`; return; }
  const all = pfDetailAgg(open);
  let cost = 0, mv = 0, today = 0, tBase = 0, tMiss = 0, pMiss = 0;
  all.forEach(g => { cost += g.cost; mv += g.mv; if (g.miss) pMiss++; if (g.todayMiss) tMiss++; today += g.today; tBase += g.todayBase; });
  const unreal = mv - cost;
  const sumHtml = `<div class="pfd-sum">
      <div><div class="pfd-k">今日損益</div><div class="pfd-v ${signClass(today)}">${pfSigned(today)}</div><div class="pfd-p ${signClass(today)}">${tBase ? pctFmt(today / tBase * 100) : '—'}</div></div>
      <div><div class="pfd-k">累積損益</div><div class="pfd-v ${signClass(unreal)}">${pfSigned(unreal)}</div><div class="pfd-p ${signClass(unreal)}">${cost ? pctFmt(unreal / cost * 100) : '—'}</div></div>
      <div><div class="pfd-k">股票市值</div><div class="pfd-v">${numFmt(Math.round(mv))}</div><div class="pfd-p dim">成本 ${numFmt(Math.round(cost))}</div></div>
    </div>
    ${tMiss || pMiss ? `<div class="pfd-note">${pMiss ? `${pMiss} 檔沒有報價（市值用成本算）` : ''}${pMiss && tMiss ? '・' : ''}${tMiss ? `${tMiss} 檔今日損益缺資料沒算進去` : ''}</div>` : ''}`;
  const rowHtml = g => {
    const tl = g.todayMiss && !g.today ? null : g.today;
    const pnl = g.mv - g.cost, pct = g.cost ? pnl / g.cost * 100 : null;
    const cp = g.price != null && g.chg != null && g.price - g.chg ? g.chg / (g.price - g.chg) * 100 : null;
    return `<div class="pfd-row" data-id="${g.stock_id}" data-name="${pfEsc(g.stock_name)}">
      <div><div class="pfd-name">${pfEsc(g.stock_name)}</div><div class="pfd-code">${g.stock_id}・${numFmt(g.shares)} 股・均 ${numFmt(+(g.cost / g.shares).toFixed(2), 2)}</div></div>
      <div class="pfd-big ${signClass(tl)}">${pfSigned(tl)}</div>
      <div><div class="pfd-big ${signClass(g.chg)}">${g.price != null ? numFmt(g.price, 2) : '—'}</div><div class="pfd-sm ${signClass(cp)}">${cp != null ? pctFmt(cp) : ''}</div></div>
      <div><div class="pfd-big ${signClass(pnl)}">${g.miss ? '—' : pfSigned(pnl)}</div><div class="pfd-sm ${signClass(pnl)}">${!g.miss && pct != null ? pctFmt(pct) : ''}</div></div>
    </div>`;
  };
  const head = `<div class="pfd-head"><div>庫存股</div><div>今日損益</div><div>股價<br>漲跌幅</div><div>總損益</div></div>`;
  const accts = pfAcctList();
  let body;
  if (!accts.length) body = all.map(rowHtml).join('');
  else body = [...accts, PF_NO_ACCT].map(a => {
    const lots = open.filter(l => (pfAcct(l) || PF_NO_ACCT) === a);
    if (!lots.length) return '';
    const gs = pfDetailAgg(lots);
    let c = 0, v = 0, t = 0; gs.forEach(g => { c += g.cost; v += g.mv; t += g.today; });
    return `<div class="pfd-acct">${pfEsc(a)}　<span class="${signClass(t)}">今日 ${pfSigned(t)}</span>・<span class="${signClass(v - c)}">累積 ${pfSigned(v - c)}</span></div>` + gs.map(rowHtml).join('');
  }).join('');
  listBox.innerHTML = sumHtml + head + body + `<p class="pfd-note" style="padding-top:8px">點股票開個股頁；要新增、賣出、改帳戶請到「持有中」點那一筆。損益未扣手續費、證交稅。</p>`;
  listBox.querySelectorAll('.pfd-row').forEach(el => el.addEventListener('click', () => openStock({ stock_id: el.dataset.id, stock_name: el.dataset.name })));
}

async function openPortfolio(refresh = true) {
  showScreen('screen-portfolio');
  if (!isOwner()) {  // 訪客：不顯示任何暫存（可能是這台以前擁有者留下的）
    ['#pf-summary', '#pf-stockplan', '#pf-midlong', '#pf-advice'].forEach(s => { const el = $(s); if (el) el.innerHTML = ''; });
    $('#pf-list').innerHTML = '<div class="empty-hint">這裡是擁有者的買賣紀錄<br>有密碼的話，先到設定登入<br><button class="modal-btn pf-login" data-ge="login">到設定登入</button></div>';
    return;
  }
  if (Portfolio.loadCache()) renderPortfolio();
  else $('#pf-list').innerHTML = `<div class="empty-hint">載入中…</div>`;
  if (!refresh) return;
  try {
    await Portfolio.load();
    await Portfolio.loadQuotes();
    renderPortfolio();
  } catch (e) {
    if (Portfolio.lots.length) { toastWarn(new Error(`沒有更新成功，先顯示上次的資料（${e.message}）`)); return; }
    $('#pf-list').innerHTML = `<div class="empty-hint">讀取失敗：${pfEsc(e.message)}</div>`;
  }
}

function pfField(id, label, attrs = '', value = '') {
  return `<label class="pf-label" for="${id}">${label}</label><input class="pf-input" id="${id}" ${attrs} value="${pfEsc(value)}">`;
}

async function pfAddForm(prefill = {}) {
  await ensureStockIndex();
  showModal(`<div class="modal-title">新增買進紀錄</div>
    ${pfField('pf-f-code', '股票代號或名稱', 'placeholder="例如 2441 或 超豐" autocomplete="off"', prefill.stock_id || '')}
    <div class="hint" id="pf-f-name"></div>
    <div class="pf-row2">
      <div>${pfField('pf-f-shares', '股數（1 張 = 1000 股）', 'type="number" inputmode="numeric" min="1"')}</div>
      <div>${pfField('pf-f-price', '成交價', 'type="number" inputmode="decimal" step="0.01"')}</div>
    </div>
    ${pfField('pf-f-date', '買進日期', 'type="date"', pfToday())}
    ${pfAcctField(prefill.acct != null ? prefill.acct : pfAcctLast())}
    <label class="pf-label">類型</label>
    <div class="range-bar" id="pf-f-type" style="padding:0 0 8px">
      <button class="range-btn ${prefill.strategy === 'long' ? '' : 'active'}" data-v="plan">短線計畫</button>
      <button class="range-btn ${prefill.strategy === 'long' ? 'active' : ''}" data-v="long">長期持有</button>
    </div>
    <label class="pf-label" for="pf-f-reason">理由（短線計畫必填：為什麼 3 個月內會漲）</label>
    <textarea class="pf-input" id="pf-f-reason" rows="3"></textarea>
    <p class="hint" id="pf-f-msg"></p>
    <button class="modal-btn" id="pf-f-save" style="text-align:center">儲存</button>
    <button class="modal-btn" id="pf-f-cancel" style="text-align:center">取消</button>`);
  let type = prefill.strategy === 'long' ? 'long' : 'plan';
  $$('#pf-f-type .range-btn').forEach(b => b.addEventListener('click', () => {
    type = b.dataset.v;
    $$('#pf-f-type .range-btn').forEach(x => x.classList.toggle('active', x === b));
  }));
  const resolve = () => {
    const q = $('#pf-f-code').value.trim();
    const hit = stockIndex.find(s => s.stock_id === q) || stockIndex.find(s => s.stock_name === q);
    $('#pf-f-name').textContent = hit ? `${hit.stock_name}（${hit.stock_id}）` : (q ? '找不到這檔股票' : '');
    return hit;
  };
  $('#pf-f-code').addEventListener('input', resolve);
  resolve();
  $('#pf-f-cancel').addEventListener('click', closeModal);
  $('#pf-f-save').addEventListener('click', async () => {
    const hit = resolve();
    const shares = Number($('#pf-f-shares').value);
    const price = Number($('#pf-f-price').value);
    const acct = $('#pf-f-acct').value.trim();
    const reason = $('#pf-f-reason').value.trim();
    if (!hit) return ($('#pf-f-msg').textContent = '請輸入正確的股票代號');
    if (!(shares > 0) || !(price > 0)) return ($('#pf-f-msg').textContent = '股數和成交價都要填');
    if (type === 'plan' && !reason) return ($('#pf-f-msg').textContent = '短線計畫請寫下買進理由');
    const btn = $('#pf-f-save');
    if (btn.disabled) return;  // 2026-12-24 修：後端要等幾秒，連點兩下會記成兩筆買進
    btn.disabled = true;
    $('#pf-f-msg').textContent = '儲存中…';
    try {
      await Portfolio.api({ action: 'lotAdd', lot: {
        stock_id: hit.stock_id, stock_name: hit.stock_name, market: marketFor(hit.stock_id),
        shares, buy_price: price, buy_date: $('#pf-f-date').value || pfToday(), strategy: type, reason: pfWithAcct(reason, acct),
      } });
      try { localStorage.setItem('pf_acct_last', acct); } catch (e) { /* ignore */ }
      closeModal();
      openPortfolio();
    } catch (e) { btn.disabled = false; $('#pf-f-msg').textContent = `儲存失敗：${e.message}`; }
  });
}

function pfLotMenu(id) {
  const l = Portfolio.lots.find(x => x.id === id);
  if (!l) return;
  const adv = pfAdviceFor(l.stock_id);
  showModal(`<div class="modal-title">${pfEsc(l.stock_name)} ${l.stock_id}　${numFmt(l.shares)} 股 @ ${numFmt(l.buy_price, 2)}</div>
    <p class="hint">帳戶：${pfEsc(pfAcct(l) || PF_NO_ACCT)}</p>
    ${pfReasonText(l) ? `<p class="hint">理由：${pfEsc(pfReasonText(l))}</p>` : ''}
    ${adv.map(x => `<p class="hint"><b>${pfEsc(x.label || x.type)}</b>：${pfEsc(x.reason || '')}</p>`).join('')}
    <button class="modal-btn" id="pf-m-chart">看走勢</button>
    ${l.status === 'open' ? `<button class="modal-btn" id="pf-m-sell">賣出</button>
    <button class="modal-btn" id="pf-m-add">加碼 / 補第二批</button>` : ''}
    <button class="modal-btn" id="pf-m-acct">改帳戶</button>
    <button class="modal-btn danger" id="pf-m-del">刪除這筆紀錄（輸入錯誤時用）</button>
    <button class="modal-btn" id="pf-m-cancel" style="text-align:center">取消</button>`);
  $('#pf-m-cancel').addEventListener('click', closeModal);
  $('#pf-m-chart').addEventListener('click', () => { closeModal(); openStock({ stock_id: l.stock_id, stock_name: l.stock_name }); });
  if ($('#pf-m-add')) $('#pf-m-add').addEventListener('click', () => pfAddForm({ stock_id: l.stock_id, strategy: l.strategy, acct: pfAcct(l) }));
  $('#pf-m-acct').addEventListener('click', () => {
    showModal(`<div class="modal-title">${pfEsc(l.stock_name)} ${l.stock_id} 放到哪個帳戶？</div>
      ${pfAcctField(pfAcct(l))}
      <p class="hint" id="pf-a-msg">只改這一筆紀錄；清空＝未分帳戶。</p>
      <button class="modal-btn" id="pf-a-save" style="text-align:center">儲存</button>
      <button class="modal-btn" id="pf-a-cancel" style="text-align:center">取消</button>`);
    $('#pf-a-cancel').addEventListener('click', closeModal);
    $('#pf-a-save').addEventListener('click', async () => {
      $('#pf-a-msg').textContent = '儲存中…';
      try {
        await Portfolio.api({ action: 'lotUpdate', id: l.id, fields: { reason: pfWithAcct(l.reason, $('#pf-f-acct').value.trim()) } });
        closeModal(); openPortfolio();
      } catch (e) { $('#pf-a-msg').textContent = `儲存失敗：${e.message}`; }
    });
  });
  if ($('#pf-m-sell')) $('#pf-m-sell').addEventListener('click', () => pfSellForm(l));
  $('#pf-m-del').addEventListener('click', () => {
    showModal(`<div class="modal-title">確定刪除 ${pfEsc(l.stock_name)} 這筆紀錄？</div>
      <p class="hint">刪除後無法復原。已經賣出的股票請用「賣出」，紀錄才會保留下來做績效檢討。</p>
      <button class="modal-btn danger" id="pf-d-yes" style="text-align:center">刪除</button>
      <button class="modal-btn" id="pf-d-no" style="text-align:center">取消</button>`);
    $('#pf-d-no').addEventListener('click', closeModal);
    $('#pf-d-yes').addEventListener('click', async () => {
      try { await Portfolio.api({ action: 'lotDelete', id: l.id }); closeModal(); openPortfolio(); }
      catch (e) { alertInModal(`刪除失敗：${e.message}`); }
    });
  });
}

function alertInModal(msg) {
  showModal(`<div class="modal-title">${pfEsc(msg)}</div><button class="modal-btn" id="pf-ok" style="text-align:center">好</button>`);
  $('#pf-ok').addEventListener('click', closeModal);
}

function pfSellForm(l) {
  const st = pfLotStatus(l);
  showModal(`<div class="modal-title">賣出 ${pfEsc(l.stock_name)} ${l.stock_id}</div>
    <div class="pf-row2">
      <div>${pfField('pf-s-shares', `股數（持有 ${numFmt(l.shares)}）`, 'type="number" inputmode="numeric" min="1"', l.shares)}</div>
      <div>${pfField('pf-s-price', '成交價', 'type="number" inputmode="decimal" step="0.01"', st.price != null ? st.price : '')}</div>
    </div>
    ${pfField('pf-s-date', '賣出日期', 'type="date"', pfToday())}
    ${pfField('pf-s-note', '賣出原因（例如：停損、期滿、本益比到 30、理由被推翻）', '')}
    <p class="hint" id="pf-s-msg"></p>
    <button class="modal-btn" id="pf-s-save" style="text-align:center">確認賣出</button>
    <button class="modal-btn" id="pf-s-cancel" style="text-align:center">取消</button>`);
  $('#pf-s-cancel').addEventListener('click', closeModal);
  $('#pf-s-save').addEventListener('click', async () => {
    const shares = Number($('#pf-s-shares').value), price = Number($('#pf-s-price').value);
    if (!(shares > 0) || shares > l.shares || !(price > 0)) return ($('#pf-s-msg').textContent = '股數或價格不正確');
    const btn = $('#pf-s-save');
    if (btn.disabled) return;  // 連點兩下會賣兩次
    btn.disabled = true;
    $('#pf-s-msg').textContent = '儲存中…';
    try {
      await Portfolio.api({ action: 'lotSell', id: l.id, shares, price, date: $('#pf-s-date').value || pfToday(), note: $('#pf-s-note').value.trim() });
      closeModal();
      openPortfolio();
    } catch (e) { btn.disabled = false; $('#pf-s-msg').textContent = `儲存失敗：${e.message}`; }
  });
}

function pfSettingsForm() {
  const s = Portfolio.settings || {};
  const f = [
    ['capital', '短線計畫本金（元）'], ['stock_budget', '其中放個股的上限（元）'], ['max_positions', '最多同時持有幾檔'],
    ['stop_pct', '單檔停損（%）'], ['max_hold_days', '最長持有（天）'], ['second_batch_days', '幾天內補第二批'],
    ['pe_buy', '買進：預估本益比低於'], ['pe_sell', '賣出：預估本益比達到'], ['eps_year', '用哪一年的預估 EPS'],
    ['fuse_pause_pct', '帳戶虧損達 % 暫停買進'], ['fuse_stop_pct', '帳戶虧損達 % 計畫結束'],
  ];
  showModal(`<div class="modal-title">短線計畫規則</div>
    ${f.map(([k, lab]) => pfField(`pf-set-${k}`, lab, 'type="number" inputmode="decimal"', s[k] != null ? s[k] : '')).join('')}
    ${pfField('pf-set-plan_start', '計畫開始日（這天以後賣出的短線紀錄才算進計畫損益）', 'type="date"', s.plan_start || '')}
    <p class="hint" id="pf-set-msg">改了規則之後，盯盤系統下次檢查就會用新規則。</p>
    <button class="modal-btn" id="pf-set-save" style="text-align:center">儲存</button>
    <button class="modal-btn" id="pf-set-cancel" style="text-align:center">取消</button>`);
  $('#pf-set-cancel').addEventListener('click', closeModal);
  $('#pf-set-save').addEventListener('click', async () => {
    const settings = {};
    f.forEach(([k]) => { const v = $(`#pf-set-${k}`).value; if (v !== '') settings[k] = Number(v); });
    settings.plan_start = $('#pf-set-plan_start').value || '';
    try {
      const r = await Portfolio.api({ action: 'planSettings', settings });
      Portfolio.settings = r.settings;
      closeModal();
      renderPortfolio();
    } catch (e) { $('#pf-set-msg').textContent = `儲存失敗：${e.message}`; }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  $('#btn-portfolio').addEventListener('click', () => openPortfolio());
  $('#btn-pf-back').addEventListener('click', () => goHome());
  $('#btn-pf-add').addEventListener('click', () => (isOwner() ? pfAddForm() : openPortfolio()));
  $('#btn-pf-settings').addEventListener('click', () => (isOwner() ? pfSettingsForm() : openPortfolio()));
  $$('#pf-tabs .range-btn').forEach(b => b.addEventListener('click', () => { if (!isOwner()) return; Portfolio.view = b.dataset.view; renderPortfolio(); }));
});

// 中長線核心衛星（模擬帳戶）：核心 0050 70%＋衛星（新版評分前 10 名）30%，每季換股。資料由電腦上的 Agent 每天 18:45 算好寫回。
function renderMidlong() {
  const box = $('#pf-midlong');
  if (!box) return;
  const m = Portfolio.midlong;
  if (!m || m.test) { box.innerHTML = ''; return; }
  const pct = v => (v == null ? '—' : pctFmt(v * 100, 2));
  const rows = (m.positions || []).map(p => {
    const pp = p.value && p.value - p.pnl ? p.pnl / (p.value - p.pnl) : null;
    return `<div class="pf-ml-row"><span>${pfEsc(p.name)} <span class="hint">${pfEsc(p.id)}</span></span>
      <span class="hint">${numFmt(p.shares)} 股・${p.last != null ? numFmt(p.last, 2) : '—'}・${(p.w * 100).toFixed(0)}%</span>
      <b class="${signClass(p.pnl)}">${p.pnl >= 0 ? '+' : ''}${numFmt(p.pnl)}（${pct(pp)}）</b></div>`;
  }).join('');
  const pend = (m.pending || []).map(o => `<li>${o.type === 'sell' ? '賣' : '買'} ${pfEsc(o.name)} ${pfEsc(o.id)}${o.type === 'sell' ? ` ${numFmt(o.shares)} 股` : ` 約 ${numFmt(o.amount)} 元`}</li>`).join('');
  box.innerHTML = `<div class="pf-card">
    <div class="pf-card-title">中長線核心衛星（模擬） <span class="hint">${pfEsc(m.at || '')}</span></div>
    <div class="pf-plan">
      <div class="pf-plan-row"><span>帳戶（本金 ${numFmt(m.capital)}，${pfEsc(m.start)} 起）</span><b class="${signClass(m.pnl_pct)}">${numFmt(m.equity)}（${pct(m.pnl_pct)}）</b></div>
      <div class="pf-plan-row"><span>同期 0050${m.bench_from ? `（${pfEsc(m.bench_from)} 起）` : ''}</span><b class="${signClass(m.bench_pct)}">${pct(m.bench_pct)}</b></div>
      <div class="pf-plan-row"><span>核心 0050 比例（目標 70%）</span><b>${(m.core_w * 100).toFixed(0)}%</b></div>
      <div class="pf-plan-row"><span>現金</span><b>${numFmt(m.cash)}</b></div>
      <div class="pf-plan-row"><span>下次換股</span><b>${pfEsc(m.next_rebal || '—')}</b></div>
    </div>
    ${rows ? `<div class="pf-ml-list">${rows}</div>` : ''}
    ${pend ? `<div class="pf-card-title" style="margin-top:10px">下個交易日開盤</div><ul class="pf-list">${pend}</ul>` : ''}
    <p class="hint">規則：核心 0050 70%＋衛星＝新版評分前 10 名各一份（30%）；每季（1/4/7/10 月 15 日後）換股，核心偏離 70% 超過 10 個百分點調回；收盤後決定、隔天開盤價成交。系統模擬，未實際下單。</p>
  </div>`;
}

// 永豐換股單（2026-10-09）：電腦收盤後算好；本人在這裡按「確認送出」，電腦 2～3 分鐘內才會送單（依 API 同意書第四條，最終決定由本人做）。
const SP_STATUS = { pending: ['warn', '待你確認'], confirmed: ['ok', '已確認，電腦 2～3 分鐘內送單'], sending: ['ok', '送單中'],
  sent: ['ok', '已送出，13:40 對帳'], done: ['ok', '已完成對帳'], rejected: ['', '這次不送'], expired: ['', '已失效'],
  stopped: ['bad', '緊急停止中'], none: ['', '不用調整'] };
function renderStockPlan() {
  const box = $('#pf-stockplan');
  if (!box) return;
  const p = Portfolio.stockPlan;
  if (!p) { box.innerHTML = ''; return; }
  const st = SP_STATUS[p.status] || ['', p.status];
  const tw = new Date(Date.now() + 8 * 3600e3);
  const hm = tw.getUTCHours() * 60 + tw.getUTCMinutes();
  const late = hm > 13 * 60 + 15;
  const orders = (p.orders || []).map(o => `<li>${o.action === 'sell' ? '賣' : '買'} ${pfEsc(o.name)} ${pfEsc(o.id)}　${numFmt(o.shares)} 股<span class="hint">（參考價 ${o.ref}，約 ${numFmt(o.shares * o.ref)} 元）</span></li>`).join('');
  const r = p.result || {};
  const sent = (r.sent || []).map(o => `<li>${o.action === 'sell' ? '賣' : '買'} ${pfEsc(o.name)} ${pfEsc(o.id)} ${numFmt(o.shares)} 股 @ ${o.limit}</li>`).join('');
  box.innerHTML = `<div class="pf-card">
    <div class="pf-card-title">永豐換股單（${p.mode === 'live' ? '真實帳戶' : '永豐模擬'}） <span class="pf-chip ${st[0]}">${st[1]}</span></div>
    <p class="hint">${pfEsc(p.reason || '')}｜${pfEsc(p.created)} 收盤後產生｜可投入 ${numFmt(p.investable)} 元（保留現金 ${numFmt(p.reserve)}）</p>
    ${orders ? `<ul class="pf-list">${orders}</ul>` : ''}
    ${p.status === 'pending' && orders ? `<div class="pf-sp-btns">
        <button class="modal-btn" id="sp-yes" ${late ? 'disabled' : ''}>確認送出</button>
        <button class="modal-btn" id="sp-no">這次不要</button></div>
      <p class="hint">${late ? '已過 13:15，今天來不及送（盤中零股到 13:30）；明天中午再確認。' : '按「確認送出」後，電腦會用當下報價算限價（買最多高 0.5%、賣最多低 0.5%），2～3 分鐘內送出。只限今天有效。'}</p>` : ''}
    ${sent ? `<div class="pf-card-title" style="margin-top:8px">已送出 ${pfEsc(r.at || '')}</div><ul class="pf-list">${sent}</ul>` : ''}
    ${(r.errors || []).length ? `<p class="hint">⚠︎ ${r.errors.map(pfEsc).join('<br>⚠︎ ')}</p>` : ''}
    ${r.note ? `<p class="hint">${pfEsc(r.note)}</p>` : ''}
    ${(r.reconcile || []).length ? `<p class="hint">${r.reconcile.map(pfEsc).join('<br>')}</p>` : ''}
    <p class="hint">規則計算，非投資建議；按下確認＝你本人決定送出。</p>
  </div>`;
  const decide = async yes => {
    if (yes && !confirm(`確定要送出這 ${(p.orders || []).length} 筆委託？（${p.mode === 'live' ? '真實帳戶' : '永豐模擬環境'}）`)) return;
    try {
      const res = await Portfolio.api({ action: 'stockConfirm', planId: p.id, decision: yes ? 'yes' : 'no' });
      Portfolio.stockPlan = res.plan || Portfolio.stockPlan;
      renderStockPlan();
    } catch (e) { toastWarn(e); openPortfolio(true); }
  };
  const y = $('#sp-yes'), n = $('#sp-no');
  if (y) y.addEventListener('click', () => decide(true));
  if (n) n.addEventListener('click', () => decide(false));
}