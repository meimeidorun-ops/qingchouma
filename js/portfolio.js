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
  view: 'detail',  // 2026-12-13：預設「持股明細」（仿庫存頁）；closed 已賣出（2026-12-31 v154 起「持有中」併進來：每列 ⋯ 看逐筆、賣出、加碼）

  async api(body) {
    let res;
    try {
      res = await fetchT(backendUrl(), { method: 'POST', body: JSON.stringify(Object.assign({ token: backendToken() }, body)) }, 60000);
    } catch (e) { throw /abort/i.test(e.name + e.message) ? new Error('等了 1 分鐘沒有回應，不確定有沒有存到。先關掉重新打開這一頁看看，再決定要不要重存') : e; }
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

  async loadQuotes(quick) {
    const ids = [...new Set(this.openLots().map(l => l.stock_id))];
    if (!ids.length) return;
    const stocks = ids.map(id => ({ stock_id: id, market: (this.lots.find(l => l.stock_id === id) || {}).market }));
    let q = {};
    try { q = { ...await Backend.quoteFresh(stocks, true) }; } catch (e) { console.warn('quote failed', e); }
    const missing = ids.filter(id => !(q[id] && q[id].price != null));
    if (missing.length) {
      // 2026-10-14：先用全市場收盤檔（mk/day.json，很快），沒有的才問 Apps Script closeAll（曾慢到 46 秒，整頁要等它）
      const map = typeof Mk !== 'undefined' ? await Mk.dayMap().catch(() => null) : null;
      if (map) missing.forEach(id => { const r = map.get(id); if (r && r.close != null) q[id] = { price: r.close, change: r.pct != null ? r.close - r.close / (1 + r.pct / 100) : null, date: String((Mk.cache.day && Mk.cache.day.data.date) || '').replace(/-/g, '') }; });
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
    if (quick) return;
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
  if (pe != null && pe >= (s.pe_sell || 30)) chips.push(['warn', `本益比 ${pe.toFixed(1)}`]);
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
function pfAcct(l) { const m = PF_ACCT_RE.exec((l && l.reason) || ''); return m && m[1] !== PF_NO_ACCT ? m[1] : ''; }
function pfReasonText(l) { return String((l && l.reason) || '').replace(PF_ACCT_RE, ''); }
function pfWithAcct(reason, acct) {
  const r = String(reason || '').replace(PF_ACCT_RE, '');
  acct = String(acct || '').replace(/[【】:\s]/g, '').slice(0, 20);
  return acct && acct !== PF_NO_ACCT ? `【帳戶:${acct}】${r}` : r;
}
function pfAcctList() { return [...new Set(Portfolio.lots.map(pfAcct).filter(Boolean))]; }
function pfAcctLast() { try { return localStorage.getItem('pf_acct_last') || ''; } catch (e) { return ''; } }
function pfAcctField(value) {
  return `${pfField('pf-f-acct', '帳戶（例如：永豐、元大、太太的；不填＝未分帳戶）', 'list="pf-acct-dl" autocomplete="off" maxlength="20"', value)}
    <datalist id="pf-acct-dl">${pfAcctList().map(a => `<option value="${pfEsc(a)}">`).join('')}</datalist>`;
}

// ================= 畫面（2026-12-31，v154 重做：主卡＋圓環、一檔一列、⋯ 看逐筆）=================
const pfSigned = (v, d = 0) => v == null ? '—' : `${v > 0 ? '+' : ''}${numFmt(d ? +v.toFixed(d) : Math.round(v), d)}`;
// 報價是哪一天的（YYYYMMDD）：「今天損益」只算這一天有報價的，跟首頁同一套（homelist.js wlPnlHtml）
function pfQuoteDay() { let d = ''; Portfolio.openLots().forEach(l => { const q = Portfolio.quotes[l.stock_id]; if (q && q.change != null && String(q.date || '') > d) d = String(q.date); }); return d; }
// 今日損益＝漲跌 × 股數；報價那天才買的從買價算。2026-12-31 修：原本拿「今天日期」比買進日，隔天休市時昨天買的會多算一段沒賺到的漲跌
function pfLotToday(l, day = pfQuoteDay()) {
  const q = Portfolio.quotes[l.stock_id];
  if (!q || q.price == null || q.change == null || isNaN(q.change) || !day || String(q.date || '') !== day) return null;
  return String(l.buy_date || '').replace(/-/g, '') === day ? { pnl: (q.price - l.buy_price) * l.shares, base: l.buy_price * l.shares } : { pnl: q.change * l.shares, base: (q.price - q.change) * l.shares };
}
function pfDetailAgg(lots) {
  const m = new Map(), day = pfQuoteDay();
  lots.forEach(l => {
    const k = l.stock_id;
    if (!m.has(k)) m.set(k, { stock_id: k, stock_name: l.stock_name || k, lots: [], shares: 0, cost: 0, mv: 0, miss: false, today: 0, todayBase: 0, todayMiss: false, price: null, chg: null });
    const g = m.get(k), q = Portfolio.quotes[k];
    g.lots.push(l); g.shares += Number(l.shares); g.cost += l.buy_price * l.shares;
    if (q && q.price != null) { g.price = q.price; g.chg = q.change; g.mv += q.price * l.shares; } else { g.miss = true; g.mv += l.buy_price * l.shares; }
    const t = pfLotToday(l, day);
    if (t) { g.today += t.pnl; g.todayBase += t.base; } else g.todayMiss = true;
  });
  return [...m.values()].sort((a, b) => a.miss - b.miss || b.mv - a.mv);   // 沒報價的排最後
}

function renderPortfolio() {
  const open = Portfolio.openLots(), closed = Portfolio.closedLots(), s = Portfolio.settings || {};
  renderPfMain(open);

  // 短線計畫：平常不顯示；有短線持股、或虧損到警戒才出現
  let planMv = 0, planCost = 0, planReal = 0; const ids = new Set();
  open.filter(l => l.strategy === 'plan').forEach(l => { const st = pfLotStatus(l); planMv += (st.price != null ? st.price : l.buy_price) * l.shares; planCost += l.buy_price * l.shares; ids.add(l.stock_id); });
  closed.forEach(l => { if (l.strategy === 'plan' && (!s.plan_start || l.sell_date >= s.plan_start)) planReal += (l.sell_price - l.buy_price) * l.shares; });
  const cap = s.capital || 600000, pct = (planReal + planMv - planCost) / cap * 100;
  const fuse = pct <= -(s.fuse_stop_pct || 17) ? ['bad', '虧損到底線，計畫結束'] : pct <= -(s.fuse_pause_pct || 10) ? ['warn', '虧損警戒，先不要再買'] : ['ok', '正常'];
  const row = ids.size || fuse[0] !== 'ok' ? `<button type="button" class="pf-prow" id="pf-plan"><span>短線計畫</span><b class="${signClass(pct)}">${pctFmt(pct, 1)}</b><small>${ids.size}/${s.max_positions || 5} 檔</small><em class="pf-chip ${fuse[0]}">${fuse[1]}</em></button>` : '';
  $('#pf-summary').insertAdjacentHTML(fuse[0] === 'ok' ? 'beforeend' : 'afterbegin', row);
  if ($('#pf-plan')) $('#pf-plan').onclick = () => pfSettingsForm();

  renderStockPlan();
  renderMidlong();
  renderPfAdvice();

  $$('#pf-tabs .range-btn').forEach(b => b.classList.toggle('active', b.dataset.view === Portfolio.view));
  const box = $('#pf-list');
  if (Portfolio.view === 'closed') renderPfClosed(box, closed); else renderPfDetail(box, open);
}

function renderPfMain(open) {
  const box = $('#pf-summary');
  if (!open.length) { box.innerHTML = ''; return; }
  const all = pfDetailAgg(open), day = pfQuoteDay();
  let cost = 0, mv = 0, today = 0, base = 0, miss = 0, tMiss = 0, tm = '';
  all.forEach(g => { cost += g.cost; mv += g.mv; today += g.today; base += g.todayBase; if (g.miss) miss++; else if (g.todayMiss) tMiss++; const q = Portfolio.quotes[g.stock_id]; if (q && String(q.date) === day && (q.time || '') > tm) tm = q.time; });
  const un = mv - cost, live = all.filter(g => !g.miss), sum = live.reduce((a, g) => a + g.mv, 0), top = live[0];
  const lab = !day ? '今天' : day === twToday() ? '今天' : `${+day.slice(4, 6)}/${+day.slice(6)}`;
  const notes = [top && live.length > 1 ? `最大 ${pfEsc(top.stock_name)} ${Math.round(top.mv / sum * 100)}%` : '', miss ? `${miss} 檔用成本算` : '', tMiss ? `${tMiss} 檔${lab}沒成交` : ''].filter(Boolean);
  box.innerHTML = `<div class="pf-main"><div class="l">
      <small>${lab}</small><b class="big ${base ? signClass(today) : ''}">${base ? pfSigned(today) : '—'}</b><span class="${signClass(today)}">${base ? pctFmt(today / base * 100) : '&nbsp;'}</span>
      <small>累積</small><b class="mid ${signClass(un)}">${pfSigned(un)}</b><span class="${signClass(un)}">${cost ? pctFmt(un / cost * 100) : ''}</span></div>
      ${vzRing(live.map(g => g.mv), `<small>市值</small><b>${fmtMoney(mv)}</b><small>${all.length} 檔</small>`, `持股市值 ${fmtMoney(mv)}`)}</div>
    <p class="pf-fn">${notes.join('・')}<span>${tm ? `報價 ${lab === '今天' ? '' : lab + ' '}${tm.slice(0, 5)}` : ''}</span></p>`;
}

function renderPfAdvice() {
  const a = Portfolio.advice, box = $('#pf-advice'), acts = (a && a.actions) || [], cands = (a && a.candidates) || [], notes = (a && a.notes) || [];
  if (!acts.length && !cands.length) { box.innerHTML = ''; return; }   // 沒有要處理的就不佔位置
  const was = box.querySelector('details'), op = was ? was.open : false;
  box.innerHTML = `<details class="rp-l rp-d pf-d"${op ? ' open' : ''}><summary><b>盯盤提醒</b><small>${acts.length ? `${acts.length} 檔要看一下` : `候選 ${cands.length} 檔`}</small></summary><div class="pf-db">
      ${acts.length ? `<ul class="pf-list">${acts.map(x => `<li class="pf-act ${x.type}"><b>${pfEsc(x.name || '')} ${pfEsc(x.label || x.type)}</b><br><span class="hint">${pfEsc(x.reason || '')}</span></li>`).join('')}</ul>` : ''}
      ${notes.map(n => `<p class="hint">${pfEsc(n)}</p>`).join('')}
      ${cands.length ? `<p class="pf-card-title">本週候選</p><ul class="pf-list">${cands.map(c => `<li><b>${pfEsc(c.name)} ${pfEsc(c.stock_id)}</b>　本益比 ${c.pe != null ? c.pe.toFixed(1) : '—'}${c.pe_next != null ? ` / 明年 ${c.pe_next.toFixed(1)}` : ''}${(c.flags || []).length ? `<br><span class="hint">${c.flags.map(pfEsc).join('、')}</span>` : ''}</li>`).join('')}</ul><p class="hint">只是依你的規則篩出來的清單，不是買賣建議。</p>` : ''}
      <p class="hint">${pfEsc(a.at || '')} 整理</p></div></details>`;
}

function renderPfDetail(listBox, open) {
  if (!open.length) { listBox.innerHTML = '<div class="empty-hint">還沒有持股紀錄<br><button type="button" class="wl-add" id="pf-first">＋ 記一筆買進</button></div>'; $('#pf-first').onclick = () => pfAddForm(); return; }
  const all = pfDetailAgg(open), mx = Math.max(...all.map(g => g.miss ? 0 : Math.abs(g.mv - g.cost)), 1);
  const rowHtml = acct => g => {
    const pnl = g.mv - g.cost, cp = g.price != null && g.chg != null && g.price - g.chg ? g.chg / (g.price - g.chg) * 100 : null, seen = new Set();
    const chips = [...pfAdviceFor(g.stock_id).map(x => ['bad', x.label || x.type]), ...g.lots.flatMap(l => pfLotStatus(l).chips)].filter(c => !seen.has(c[1]) && seen.add(c[1])).map(c => `<span class="pf-chip ${c[0]}">${pfEsc(c[1])}</span>`).join('');
    return `<div class="pfd-row" data-id="${g.stock_id}" data-name="${pfEsc(g.stock_name)}" data-a="${pfEsc(acct)}">
      <div><div class="pfd-name">${pfEsc(g.stock_name)}</div><div class="pfd-code">${numFmt(g.shares)} 股・均 ${pxFmt(g.cost / g.shares)}</div></div>
      <div><div class="pfd-big ${signClass(g.chg)}">${g.price != null ? pxFmt(g.price) : '—'}</div><div class="pfd-sm ${signClass(cp)}">${cp != null ? pctFmt(cp) : ''}</div></div>
      <div><div class="pfd-big ${g.miss ? '' : signClass(pnl)}">${g.miss ? '—' : pfSigned(pnl)}</div><div class="pfd-sm ${signClass(pnl)}">${g.miss || !g.cost ? '' : pctFmt(pnl / g.cost * 100)}</div></div>
      <button type="button" class="pfd-m" aria-label="${pfEsc(g.stock_name)}的紀錄、賣出、加碼">⋯</button>
      ${g.miss ? '' : vzDiv(pnl, mx)}${chips ? `<div class="pf-chips">${chips}</div>` : ''}</div>`;
  };
  const accts = pfAcctList();
  const body = !accts.length ? all.map(rowHtml('')).join('') : [...accts, PF_NO_ACCT].map(a => {
    const gs = pfDetailAgg(open.filter(l => (pfAcct(l) || PF_NO_ACCT) === a));
    if (!gs.length) return '';
    let c = 0, v = 0; gs.forEach(g => { c += g.cost; v += g.mv; });
    return `<div class="pfd-acct"><b>${pfEsc(a)}</b><span>${fmtMoney(v)}</span><b class="${signClass(v - c)}">${pfSigned(v - c)}　${c ? pctFmt((v / c - 1) * 100) : ''}</b></div>` + gs.map(rowHtml(a)).join('');
  }).join('');
  listBox.innerHTML = `<div class="pfd-head"><div>股數・均價</div><div>現價</div><div>賺賠</div></div>${body}<p class="pfd-note">還沒扣手續費和證交稅</p>`;
  listBox.querySelectorAll('.pfd-row').forEach(el => el.addEventListener('click', e => {
    if (e.target.closest('.pfd-m')) { pfGroupSheet(el.dataset.id, el.dataset.a); return; }
    openStock({ stock_id: el.dataset.id, stock_name: el.dataset.name });
  }));
}
// 一檔的逐筆紀錄；只有一筆就直接開那一筆
function pfGroupSheet(id, acct) {
  const L = Portfolio.openLots().filter(l => l.stock_id === id && (!acct || (pfAcct(l) || PF_NO_ACCT) === acct));
  if (!L.length) return;
  if (L.length === 1) { pfLotMenu(L[0].id); return; }
  const g = pfDetailAgg(L)[0], t = g.todayMiss && !g.today ? null : g.today;
  showModal(`<div class="modal-title">${pfEsc(g.stock_name)} ${id}</div>
    <p class="hint">共 ${numFmt(g.shares)} 股，分 ${L.length} 筆買${t == null ? '' : `；${pfQuoteDay() === twToday() ? '今天' : '最近一天'} <b class="${signClass(t)}">${pfSigned(t)}</b>`}。要賣出或修改，點那一筆。</p>
    ${L.map(l => { const st = pfLotStatus(l); return `<button class="modal-btn pf-lot" data-l="${l.id}"><span>${l.buy_date.slice(2).replace(/-/g, '/')}　${numFmt(l.shares)} 股 @ ${pxFmt(l.buy_price)}</span><b class="${signClass(st.pnl)}">${pfSigned(st.pnl)}</b></button>`; }).join('')}
    <button class="modal-btn" id="pf-g-x" style="text-align:center">關閉</button>`);
  $('#pf-g-x').onclick = closeModal;
  $$('#modal-card .pf-lot').forEach(b => b.onclick = () => { pfLotMenu(b.dataset.l); modalBack = () => pfGroupSheet(id, acct); });
}

function renderPfClosed(listBox, closed) {
  if (!closed.length) { listBox.innerHTML = '<div class="empty-hint">還沒有賣出紀錄</div>'; return; }
  const R = closed.map(l => (l.sell_price - l.buy_price) * l.shares), sum = R.reduce((a, b) => a + b, 0), mx = Math.max(...R.map(Math.abs), 1), win = R.filter(x => x > 0).length;
  listBox.innerHTML = `<div class="pfd-acct"><b>已入袋</b><span>${closed.length} 筆，${win} 筆賺錢</span><b class="${signClass(sum)}">${pfSigned(sum)}</b></div>` + closed.map((l, k) => `<div class="pfd-row pf-item" data-id="${l.id}">
      <div><div class="pfd-name">${pfEsc(l.stock_name || l.stock_id)}</div><div class="pfd-code">${numFmt(l.shares)} 股・${String(l.sell_date || '').slice(2).replace(/-/g, '/')} 賣</div></div>
      <div><div class="pfd-big">${pxFmt(l.sell_price)}</div><div class="pfd-sm dim">買 ${pxFmt(l.buy_price)}</div></div>
      <div><div class="pfd-big ${signClass(R[k])}">${pfSigned(R[k])}</div><div class="pfd-sm ${signClass(R[k])}">${pctFmt((l.sell_price / l.buy_price - 1) * 100)}</div></div>
      <button type="button" class="pfd-m" aria-label="看這筆">⋯</button>${vzDiv(R[k], mx)}</div>`).join('') + '<p class="pfd-note">還沒扣手續費和證交稅</p>';
  listBox.querySelectorAll('.pf-item').forEach(el => el.addEventListener('click', () => pfLotMenu(el.dataset.id)));
}

async function openPortfolio(refresh = true) {
  showScreen('screen-portfolio');
  if (!isOwner()) {  // 訪客：不顯示任何暫存（可能是這台以前擁有者留下的）
    ['#pf-summary', '#pf-stockplan', '#pf-midlong', '#pf-advice'].forEach(s => { const el = $(s); if (el) el.innerHTML = ''; });
    $('#pf-list').innerHTML = '<div class="empty-hint">這裡可以記錄買賣、看賺賠<br>填過密碼才能用<br><button class="modal-btn pf-login" data-ge="login">到設定登入</button></div>';
    return;
  }
  if (Portfolio.view === 'open') Portfolio.view = 'detail';
  if (Portfolio.loadCache()) renderPortfolio();
  else $('#pf-list').innerHTML = `<div class="empty-hint">載入中…</div>`;
  if (!refresh) return;
  try {
    await Portfolio.load();
    await Portfolio.loadQuotes();
    if (isOwner()) renderPortfolio();
  } catch (e) {
    if (Portfolio.lots.length) { toastWarn(new Error(`沒有更新成功，先顯示上次的資料（${e.message}）`)); return; }
    $('#pf-list').innerHTML = `<div class="error-msg can-retry">讀取失敗：${pfEsc(errText(e))}</div>`;
  }
}

// 停在這一頁時盤中每 20 秒更新報價；切回 App 也更新（2026-12-31 修：原本打開那一次之後就不動了）
let pfTickBusy = false;
async function pfTick(force) {
  if (pfTickBusy || document.hidden || !isOwner() || !$('#screen-portfolio').classList.contains('active') || (!force && !twMarketOpen()) || !Portfolio.openLots().length) return;
  pfTickBusy = true;
  try { await Portfolio.loadQuotes(true); if (isOwner() && $('#screen-portfolio').classList.contains('active')) renderPortfolio(); } catch (e) { /* 下一輪再試 */ } finally { pfTickBusy = false; }
}
setInterval(pfTick, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) pfTick(true); });

// 表單存好之後：表單還開著、人還在這一頁才關表單和重畫（2026-12-31 修：存到一半離開，幾秒後會被拉回來）
const pfFormOpen = btn => btn.isConnected && $('#modal').classList.contains('active');   // 彈窗關掉後內容還留在頁面裡，只看 isConnected 會以為還開著
function pfSaved(btn) {
  if (pfFormOpen(btn)) closeModal();
  if ($('#screen-portfolio').classList.contains('active')) openPortfolio(); else Portfolio.load().then(() => { if (typeof wlTopPaint === 'function') wlTopPaint(); }).catch(() => {});
}
const pfBadDate = (d, min) => !/^\d{4}-\d{2}-\d{2}$/.test(d) ? '日期不對' : d > pfToday() ? '日期不能在今天以後' : min && d < min ? '賣出日不能比買進日早' : '';

function pfField(id, label, attrs = '', value = '') {
  return `<label class="pf-label" for="${id}">${label}</label><input class="pf-input" id="${id}" ${attrs} value="${pfEsc(value)}">`;
}

// 表單填到一半，不小心點到外面：不關（按「取消」或返回才關）
$('#modal').addEventListener('click', e => {
  if (e.target !== e.currentTarget || !$('#pf-f-save, #pf-s-save')) return;
  const dirty = [...$$('#modal-card .pf-input')].some(x => x.type !== 'date' && x.value !== x.defaultValue);
  if (dirty) { e.stopImmediatePropagation(); toastShow('還沒儲存，不要的話請按「取消」', 'warn'); }
}, true);

function pfAddForm(prefill = {}) {
  let last = 'long'; try { last = localStorage.getItem('pf_type_last') || 'long'; } catch (e) { /* ignore */ }
  let type = prefill.strategy || last;
  const acct = prefill.acct != null ? prefill.acct : pfAcctLast();
  showModal(`<div class="modal-title">記一筆買進</div>
    ${pfField('pf-f-code', '股票', 'placeholder="代號或名稱，例如 2441" autocomplete="off"', prefill.stock_id || '')}
    <div class="hint" id="pf-f-name"></div>
    <div class="pf-row2">
      <div>${pfField('pf-f-shares', '股數（1 張 = 1000）', 'type="number" inputmode="numeric" min="1"')}</div>
      <div>${pfField('pf-f-price', '成交價', 'type="number" inputmode="decimal" step="0.01"')}</div>
    </div>
    ${pfField('pf-f-date', '買進日期', `type="date" max="${pfToday()}"`, pfToday())}
    <details class="how pf-more"${type === 'plan' ? ' open' : ''}><summary>帳戶、類型、理由${acct ? `<span class="dim">　${pfEsc(acct)}</span>` : ''}</summary>
      ${pfAcctField(acct)}
      <label class="pf-label">類型</label>
      <div class="kl-seg" id="pf-f-type"><button class="range-btn" data-v="long">長期持有</button><button class="range-btn" data-v="plan">短線計畫</button></div>
      <label class="pf-label" for="pf-f-reason" id="pf-f-rl"></label>
      <textarea class="pf-input" id="pf-f-reason" rows="2"></textarea>
    </details>
    <p class="hint" id="pf-f-msg" role="status"></p>
    <button class="modal-btn sh-main" id="pf-f-save">儲存</button>
    <button class="modal-btn" id="pf-f-cancel" style="text-align:center">取消</button>`);
  const msg = $('#pf-f-msg'), code = $('#pf-f-code'), btn = $('#pf-f-save');
  const paintType = () => { $$('#pf-f-type .range-btn').forEach(b => b.classList.toggle('active', b.dataset.v === type)); $('#pf-f-rl').textContent = type === 'plan' ? '理由（短線要寫）' : '理由（可以不寫）'; };
  $$('#pf-f-type .range-btn').forEach(b => b.addEventListener('click', () => { type = b.dataset.v; paintType(); msg.textContent = ''; }));
  paintType();
  const resolve = () => {
    const q = txtQuery(code.value), hit = q && (stockIndex.find(s => stockKey(s)[0] === q) || stockIndex.find(s => stockKey(s)[1] === q));
    if (code.isConnected) $('#pf-f-name').textContent = hit ? `${hit.stock_name}（${hit.stock_id}）` : !q ? '' : stockIndex.length ? '找不到這檔股票' : '股票清單讀取中…';
    return hit;
  };
  $('#modal-card').oninput = () => { if (msg.isConnected && !btn.disabled) msg.textContent = ''; };   // 改了就把舊的紅字拿掉
  code.addEventListener('input', resolve);
  resolve();
  if (!stockIndex.length) Promise.resolve(ensureStockIndex()).then(resolve).catch(() => {});   // 表單先出來，清單慢慢抓
  $('#pf-f-cancel').addEventListener('click', closeModal);
  btn.addEventListener('click', async () => {
    const hit = resolve(), shares = Number($('#pf-f-shares').value), price = Number($('#pf-f-price').value), date = $('#pf-f-date').value || pfToday();
    const a = $('#pf-f-acct').value.trim(), reason = $('#pf-f-reason').value.trim(), bad = pfBadDate(date);
    if (!hit) return (msg.textContent = '請先選一檔股票');
    if (!(shares > 0) || !(price > 0)) return (msg.textContent = '股數和成交價都要填');
    if (!Number.isInteger(shares)) return (msg.textContent = '股數要是整數');
    if (bad) return (msg.textContent = bad);
    if (type === 'plan' && !reason) { $('#modal-card .pf-more').open = true; return (msg.textContent = '短線計畫請寫下買進理由'); }
    if (btn.disabled) return;  // 2026-12-24 修：後端要等幾秒，連點兩下會記成兩筆買進
    btn.disabled = true;
    msg.textContent = '儲存中…';
    try {
      await Portfolio.api({ action: 'lotAdd', lot: {
        stock_id: hit.stock_id, stock_name: hit.stock_name, market: marketFor(hit.stock_id),
        shares, buy_price: price, buy_date: date, strategy: type, reason: pfWithAcct(reason, a),
      } });
      try { localStorage.setItem('pf_acct_last', a); localStorage.setItem('pf_type_last', type); } catch (e) { /* ignore */ }
      pfSaved(btn);
    } catch (e) { btn.disabled = false; msg.textContent = `儲存失敗：${errText(e)}`; if (!pfFormOpen(btn)) toastWarn(new Error(`${hit.stock_name} 沒有存成功：${errText(e)}`)); }
  });
}

function pfLotMenu(id) {
  const l = Portfolio.lots.find(x => x.id === id);
  if (!l) return;
  const adv = pfAdviceFor(l.stock_id);
  showModal(`<div class="modal-title">${pfEsc(l.stock_name)} ${l.stock_id}　${numFmt(l.shares)} 股 @ ${numFmt(l.buy_price, 2)}</div>
    <p class="hint">${l.buy_date} 買進，${l.status === 'open' ? `抱了 ${pfDaysBetween(l.buy_date, pfToday())} 天` : `${l.sell_date} 以 ${pxFmt(l.sell_price)} 賣出`}・${pfEsc(pfAcct(l) || PF_NO_ACCT)}・${l.strategy === 'plan' ? '短線' : '長期'}</p>
    ${pfReasonText(l) ? `<p class="hint">理由：${pfEsc(pfReasonText(l))}</p>` : ''}
    ${adv.map(x => `<p class="hint"><b>${pfEsc(x.label || x.type)}</b>：${pfEsc(x.reason || '')}</p>`).join('')}
    <button class="modal-btn" id="pf-m-chart">看走勢</button>
    ${l.status === 'open' ? `<button class="modal-btn" id="pf-m-sell">賣出</button>
    <button class="modal-btn" id="pf-m-add">再買一筆</button>` : ''}
    <button class="modal-btn" id="pf-m-acct">改帳戶</button>
    <button class="modal-btn danger" id="pf-m-del">刪除這筆紀錄（輸入錯誤時用）</button>
    <button class="modal-btn" id="pf-m-cancel" style="text-align:center">取消</button>`);
  $('#pf-m-cancel').addEventListener('click', closeModal);
  const deeper = f => () => { const up = modalBack; f(); modalBack = () => { pfLotMenu(id); modalBack = up; }; };   // 第二層按返回＝回這一層
  $('#pf-m-chart').addEventListener('click', () => { closeModal(); openStock({ stock_id: l.stock_id, stock_name: l.stock_name }); });
  if ($('#pf-m-add')) $('#pf-m-add').addEventListener('click', deeper(() => pfAddForm({ stock_id: l.stock_id, strategy: l.strategy, acct: pfAcct(l) })));
  $('#pf-m-acct').addEventListener('click', deeper(() => {
    showModal(`<div class="modal-title">${pfEsc(l.stock_name)} ${l.stock_id} 放到哪個帳戶？</div>
      ${pfAcctField(pfAcct(l))}
      <p class="hint">只改這一筆；清空＝未分帳戶</p><p class="hint" id="pf-a-msg"></p>
      <button class="modal-btn" id="pf-a-save" style="text-align:center">儲存</button>
      <button class="modal-btn" id="pf-a-cancel" style="text-align:center">取消</button>`);
    $('#pf-a-cancel').addEventListener('click', closeModal);
    $('#pf-a-save').addEventListener('click', async e0 => {
      const btn = e0.currentTarget; if (btn.disabled) return; btn.disabled = true;
      $('#pf-a-msg').textContent = '儲存中…';
      try {
        await Portfolio.api({ action: 'lotUpdate', id: l.id, fields: { reason: pfWithAcct(l.reason, $('#pf-f-acct').value.trim()) } });
        pfSaved(btn);
      } catch (e) { btn.disabled = false; if (pfFormOpen(btn)) $('#pf-a-msg').textContent = `儲存失敗：${errText(e)}`; else toastWarn(new Error(`${l.stock_name} 的帳戶沒有改成功：${errText(e)}`)); }
    });
  }));
  if ($('#pf-m-sell')) $('#pf-m-sell').addEventListener('click', deeper(() => pfSellForm(l)));
  $('#pf-m-del').addEventListener('click', deeper(() => {
    showModal(`<div class="modal-title">確定刪除 ${pfEsc(l.stock_name)} 這筆紀錄？</div>
      <p class="hint">刪除後無法復原。已經賣出的股票請用「賣出」，紀錄才會保留下來做績效檢討。</p>
      <button class="modal-btn danger" id="pf-d-yes" style="text-align:center">刪除</button>
      <button class="modal-btn" id="pf-d-no" style="text-align:center">取消</button>`);
    $('#pf-d-no').addEventListener('click', closeModal);
    $('#pf-d-yes').addEventListener('click', async e0 => {
      const btn = e0.currentTarget; if (btn.disabled) return; btn.disabled = true; btn.textContent = '刪除中…';
      try { await Portfolio.api({ action: 'lotDelete', id: l.id }); pfSaved(btn); }
      catch (e) { btn.disabled = false; btn.textContent = '刪除'; toastWarn(new Error(`${l.stock_name} 沒有刪除：${errText(e)}`)); }
    });
  }));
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
    ${pfField('pf-s-date', '賣出日期', `type="date" max="${pfToday()}" min="${l.buy_date}"`, pfToday())}
    ${pfField('pf-s-note', '賣出原因（可以不寫）', '')}
    <p class="hint" id="pf-s-msg"></p>
    <button class="modal-btn sh-main" id="pf-s-save">記下賣出</button>
    <button class="modal-btn" id="pf-s-cancel" style="text-align:center">取消</button>`);
  $('#pf-s-cancel').addEventListener('click', closeModal);
  $('#pf-s-save').addEventListener('click', async () => {
    const shares = Number($('#pf-s-shares').value), price = Number($('#pf-s-price').value);
    if (!(shares > 0) || shares > l.shares || !(price > 0)) return ($('#pf-s-msg').textContent = shares > l.shares ? `最多只能賣 ${numFmt(l.shares)} 股` : '股數和成交價都要填');
    if (!Number.isInteger(shares)) return ($('#pf-s-msg').textContent = '股數要是整數');
    const bad = pfBadDate($('#pf-s-date').value || pfToday(), l.buy_date);
    if (bad) return ($('#pf-s-msg').textContent = bad);
    const btn = $('#pf-s-save');
    if (btn.disabled) return;  // 連點兩下會賣兩次
    btn.disabled = true;
    $('#pf-s-msg').textContent = '儲存中…';
    try {
      await Portfolio.api({ action: 'lotSell', id: l.id, shares, price, date: $('#pf-s-date').value || pfToday(), note: $('#pf-s-note').value.trim() });
      pfSaved(btn);
    } catch (e) { btn.disabled = false; if (pfFormOpen(btn)) $('#pf-s-msg').textContent = `儲存失敗：${errText(e)}`; else toastWarn(new Error(`${l.stock_name} 賣出沒有存成功：${errText(e)}`)); }
  });
}

function pfSettingsForm() {
  const s = Portfolio.settings || {};
  const f = [
    ['capital', '短線計畫本金（元）'], ['stock_budget', '其中放個股的上限（元）'], ['max_positions', '最多同時持有幾檔'],
    ['stop_pct', '單檔停損（%）'], ['max_hold_days', '最長持有（天）'], ['second_batch_days', '幾天內補第二批'],
    ['pe_buy', '買進：預估本益比低於'], ['pe_sell', '賣出：預估本益比達到'], ['eps_year', '用哪一年的預估 EPS'],
    ['fuse_pause_pct', '虧損警戒：虧到幾 % 先不要再買'], ['fuse_stop_pct', '虧損底線：虧到幾 % 計畫結束'],
  ];
  showModal(`<div class="modal-title">短線計畫規則</div>
    ${f.map(([k, lab]) => pfField(`pf-set-${k}`, lab, 'type="number" inputmode="decimal"', s[k] != null ? s[k] : '')).join('')}
    ${pfField('pf-set-plan_start', '計畫開始日（這天以後賣出的短線紀錄才算進計畫損益）', 'type="date"', s.plan_start || '')}
    <p class="hint" id="pf-set-msg">改了規則之後，盯盤系統下次檢查就會用新規則。</p>
    <button class="modal-btn" id="pf-set-save" style="text-align:center">儲存</button>
    <button class="modal-btn" id="pf-set-cancel" style="text-align:center">取消</button>`);
  $('#pf-set-cancel').addEventListener('click', closeModal);
  $('#pf-set-save').addEventListener('click', async e0 => {
    const btn = e0.currentTarget; if (btn.disabled) return; btn.disabled = true;
    const settings = {};
    f.forEach(([k]) => { const v = $(`#pf-set-${k}`).value; if (v !== '') settings[k] = Number(v); });
    settings.plan_start = $('#pf-set-plan_start').value || '';
    try {
      const r = await Portfolio.api({ action: 'planSettings', settings });
      Portfolio.settings = r.settings;
      if (pfFormOpen(btn)) closeModal();
      if ($('#screen-portfolio').classList.contains('active')) renderPortfolio();
    } catch (e) { btn.disabled = false; if (pfFormOpen(btn)) $('#pf-set-msg').textContent = `儲存失敗：${errText(e)}`; else toastWarn(new Error(`計畫規則沒有存成功：${errText(e)}`)); }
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
  const was = box.querySelector('details');
  box.innerHTML = `<details class="rp-l rp-d pf-d"${was && was.open ? ' open' : ''}><summary><b>中長線模擬帳戶</b><small><b class="${signClass(m.pnl_pct)}">${pct(m.pnl_pct)}</b>　0050 ${pct(m.bench_pct)}</small></summary><div class="pf-db">
    <div class="pf-plan">
      <div class="pf-plan-row"><span>帳戶（本金 ${numFmt(m.capital)}，${pfEsc(m.start)} 起）</span><b class="${signClass(m.pnl_pct)}">${numFmt(m.equity)}（${pct(m.pnl_pct)}）</b></div>
      <div class="pf-plan-row"><span>同期 0050${m.bench_from ? `（${pfEsc(m.bench_from)} 起）` : ''}</span><b class="${signClass(m.bench_pct)}">${pct(m.bench_pct)}</b></div>
      <div class="pf-plan-row"><span>核心 0050 比例（目標 70%）</span><b>${(m.core_w * 100).toFixed(0)}%</b></div>
      <div class="pf-plan-row"><span>現金</span><b>${numFmt(m.cash)}</b></div>
      <div class="pf-plan-row"><span>下次換股</span><b>${pfEsc(m.next_rebal || '—')}</b></div>
    </div>
    ${rows ? `<div class="pf-ml-list">${rows}</div>` : ''}
    ${pend ? `<div class="pf-card-title" style="margin-top:10px">下個交易日開盤</div><ul class="pf-list">${pend}</ul>` : ''}
    <p class="hint">規則：核心 0050 70%＋衛星＝新版評分前 10 名各一份（30%）；每季（1/4/7/10 月 15 日後）換股，核心偏離 70% 超過 10 個百分點調回；收盤後決定、隔天開盤價成交。系統模擬，未實際下單。${pfEsc(m.at || '')}</p>
  </div></details>`;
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