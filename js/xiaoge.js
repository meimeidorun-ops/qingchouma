// 小哥戰法篩選（2026-12-03）← mk/xg.json（Agent xiaoge_screen.py，跟著 market_export 17:30／19:30／21:40 更新）
// 參考 師父商學院 EP86 權證小哥分享的做法：地板股、處置股、浪子回頭、開布林。全市場普通股、近 20 日均成交值 ≥3,000 萬。
// 回測統計（xiaoge_screen.py --study）沒過門檻的一律灰色「觀察」；處置股沒有歷史處置名單無法回測。只是篩選條件，不是買賣建議。
const Xg = { tab: localStorage.getItem('xg_tab') || 'floor', scroll: 0, fromStock: false, data: null };
const XG_TABS = [['floor', '地板股'], ['punish', '處置股'], ['lz', '浪子回頭'], ['bb', '開布林']];
const XG_RULES = {
  floor: '月線乖離（收盤÷20 日均線−1，還原權息）跌破這檔自己近 5 年的最低 5%（門檻每檔不同，至少要 500 天資料），而且當天成交量 ≥ 前 20 日均量 2 倍；跌停那天不算。影片的出場點是「回到月線附近」。跟「極端行情選股」的跌深 20 日不同：這裡是每檔跟自己比、還要爆量。不要求跌破布林下軌（影片的定義沒有）；影片另說優先挑股本大、本業賺錢、有發行權證的，這裡沒自動篩，請自己看。',
  punish: '目前處置中的股票（證交所／櫃買公告）。影片做法：只在處置期間找買點，出關後不理；月線往上時看靠近月線（位階 0～5），月線走平時看靠近下軌（位階 ≤−8）；賣在上軌。「狀態」欄是用目前位階和月線方向對照影片規則的結果。',
  lz: '漲多股（比 60 日低點漲 ≥30%）、月線往上（5 日斜率 ≥1%），今天回到位階 5 以下且還在月線上（位階 0～5）。影片另有「處置後跌 10%」的條件，因為沒有歷史處置資料，這裡沒有用。',
  bb: '開布林：5 天前的布林帶寬在這檔自己近 120 天最窄的 20%，之後帶寬擴大 ≥30%，今天收盤站上上軌（向上）或跌破下軌（向下）。跟 K 線「型態」的箱型突破不同：這裡看的是布林通道由窄變寬。',
};
const XG_POS = '位階＝(收盤−月線)÷(2 倍標準差)×10：上軌 +10、月線 0、下軌 −10。';

function xgPct(x, d = 1) { return x == null ? '—' : pctFmt(x * 100, d); }
function xgTrend(t) { return { up: '月線往上', flat: '月線走平', dn: '月線往下', mix: '月線不明' }[t] || ''; }

function xgStatLine(st, key, name) {
  const s = st && st.sigs && st.sigs[key];
  if (!s || !s['20'] || !s['20'].n) return `<div class="xg-st obs">${name}：還沒有回測資料</div>`;
  const a = s['20'], b = s['5'] || {};
  return `<div class="xg-st ${s.ok ? 'ok' : 'obs'}">${s.ok ? '有統計支持' : '觀察（未通過回測）'}｜${name} ${st.from ? st.from.slice(0, 4) : ''}～ 共 ${a.n.toLocaleString()} 次：買進後 20 日比同流動性股票平均 ${pctFmt(a.ex, 2)}、扣成本 ${pctFmt(a.net, 2)}、勝率 ${a.win}%（t ${a.t}）；5 日 ${pctFmt(b.ex, 2)}。${mkEsc(s.why || '')}</div>`;
}

function xgRow(r, kind, inWl) {
  const pct = r.pct == null ? null : r.pct * 100;
  let sub;
  if (kind === 'floor' || kind === 'wait') sub = `乖離 <b class="down">${xgPct(r.dev)}</b>／門檻 ${xgPct(r.thr)}｜位階 ${r.pos ?? '—'}｜量 ${r.volx ?? '—'} 倍`;
  else if (kind === 'punish') sub = `${mkEsc(r.period || '')} ${mkEsc(r.measure || '')}｜位階 ${r.pos ?? '—'}｜${xgTrend(r.trend)}${r.zone ? `<span class="xg-zone">${r.zone}</span>` : ''}`;
  else if (kind === 'lz') sub = `位階 ${r.pos ?? '—'}｜月線 5 日 ${xgPct(r.slope)}｜比 60 日低點 ${xgPct(r.run, 0)}`;
  else sub = `位階 ${r.pos ?? '—'}｜量 ${r.volx ?? '—'} 倍｜乖離 ${xgPct(r.dev)}`;
  return `<div class="xg-row" data-id="${r.id}" data-name="${mkEsc(r.name)}">
    <div class="xg-l1"><span><b>${mkEsc(r.name)}</b> <span class="dim">${r.id}</span>${inWl ? ' ★' : ''}</span><span class="xg-px">${r.close != null ? r.close.toLocaleString() : '—'} <span class="${signClass(pct)}">${pctFmt(pct)}</span></span></div>
    <div class="xg-l2">${sub}</div></div>`;
}

function xgMkt(x) {
  const m = x.mkt || {}, st = (x.stats || {}).mkt;
  const h = m.hist || [];
  const mx = Math.max(5, ...h.map(v => v[1]));
  const bars = h.map((v, i) => `<rect x="${i}" y="${40 - v[1] / mx * 40}" width="1" height="${v[1] / mx * 40}" fill="var(--accent2, #f5c542)"/>`).join('');
  let txt = `<div class="xg-mkt-n">${(x.date || '').slice(5).replace('-', '/')} 收盤地板股 <b>${m.n ?? '—'}</b> 檔・到地板等出量 <b>${m.wait ?? '—'}</b> 檔<span class="dim">（股票池 ${m.base ?? '—'} 檔${m.pct != null && m.n > 0 ? `，歷史第 ${m.pct} 百分位` : ''}）</span></div>`;
  txt += `<svg class="xg-spark" viewBox="0 0 ${Math.max(h.length, 1)} 40" preserveAspectRatio="none">${bars}</svg><div class="xg-spark-ax dim"><span>${h.length ? h[0][0].slice(5) : ''}</span><span>近一年每天地板股家數</span><span>${h.length ? h[h.length - 1][0].slice(5) : ''}</span></div>`;
  if (st && st['20'] && st['20'].n) txt += `<div class="xg-st obs">觀察｜影片說「地板股很多（好幾頁）時容易反彈」：2019 起地板家數 ≥ 當時歷史 95 分位的日子（每 10 天最多取 1 次，${st['20'].n} 次），之後 20 日加權指數平均 ${pctFmt(st['20'].avg, 2)}（所有日子平均 ${pctFmt(st['20'].base, 2)}）、上漲 ${st['20'].up}%、最差 ${pctFmt(st['20'].worst, 1)}。樣本少、只是描述。</div>`;
  if (m.top && m.top.length) txt += `<div class="dim xg-top">歷史最多：${m.top.map(t => `${t[0]}（${t[1]}）`).join('、')}</div>`;
  return `<div class="xg-mkt">${txt}</div>`;
}

async function openXiaoge(keepScroll) {
  showScreen('screen-xg');
  const box = $('#xg-body');
  if (!keepScroll) box.innerHTML = '<div class="loading">載入中…</div>';
  let x, day;
  try { [x, day] = await Promise.all([Mk.load('xg'), Mk.load('day').catch(() => null)]); }
  catch (e) { box.innerHTML = `<div class="error-msg can-retry">篩選結果暫時讀不到（${errText(e)}）。每個交易日 17:30 後更新</div>`; return; }
  Xg.data = x;
  try { localStorage.setItem('xg_seen', x.date); } catch (e) {}
  const wl = new Set(getWatchlist().map(s => s.stock_id));
  const offc = x;
  const P = xgPreWindow(x) && Xg.pre && Xg.pre.base === x.date ? Xg.pre : null;
  Xg.mode = P ? 'pre' : 'official';
  const warn = P ? '' : x.warn || (day && day.date && day.date !== x.date ? `篩選資料是 ${x.date}，最新行情是 ${day.date}（晚上更新後會對齊）` : '');
  let html;
  if (P) {
    const md = `${P.day.slice(4, 6)}/${P.day.slice(6, 8)}`;
    html = `<div class="xg-head"><div><b>${P.closed ? `${md} 收盤試算` : `盤中暫定 ${md} ${P.time.slice(0, 5)}`}</b>　<span class="dim">${P.n}/${P.total} 檔有報價${P.closed ? '' : '，每分鐘更新'}</span></div>` +
      `<div class="xg-pre">用即時價照同一套規則試算${P.closed ? '' : '；量是盤中累積，「等出量」收盤前可能變成地板股'}。正式名單 17:30 後產生、會取代這份。回測未證實有效，只供觀察。<span class="dim">（正式名單 ${offc.date}）</span></div></div>`;
    x = { ...offc, floor: P.floor, wait: P.wait, lz: P.lz, bbu: P.bbu, bbd: P.bbd, punish: P.punish };
  } else {
    html = `<div class="xg-head"><div>${x.date}　<span class="dim">更新 ${(x.updated || '').slice(5)}</span></div>${warn ? `<div class="xg-warn">⚠︎ ${mkEsc(warn)}</div>` : ''}<div class="xg-live dim" id="xg-live"></div></div>`;
  }
  html += xgMkt(offc);
  html += `<div class="xg-tabs">${XG_TABS.map(([k, n]) => {
    const c = k === 'floor' ? (x.floor || []).length : k === 'bb' ? (x.bbu || []).length + (x.bbd || []).length : (x[k] || []).length;
    return `<button data-k="${k}" class="${Xg.tab === k ? 'on' : ''}">${n}<small>${c}</small></button>`;
  }).join('')}</div>`;
  const t = Xg.tab, st = x.stats;
  html += `<details class="xg-rule"><summary>規則說明</summary><div>${XG_RULES[t]}<br>${XG_POS}</div></details>`;
  const list = (rows, kind, empty) => rows && rows.length ? rows.map(r => xgRow(r, kind, wl.has(r.id))).join('') : `<div class="empty-hint" style="padding:8px 16px">${empty}</div>`;
  if (t === 'floor') {
    html += xgStatLine(st, 'floor', '地板股');
    html += `<div class="section-label">地板股（乖離破門檻＋爆量）</div>` + list(x.floor, 'floor', '今天沒有符合的股票');
    html += `<div class="section-label">到地板、還沒爆量<span class="dim" style="font-weight:400;font-size:12px">　乖離已破門檻，量 &lt;2 倍</span></div>` + list(x.wait, 'wait', '沒有');
  } else if (t === 'punish') {
    html += `<div class="xg-st obs">觀察（無歷史處置資料，未回測）｜從 2026-12-03 起每天存處置名單，累積夠了再驗證。</div>`;
    html += `<div class="section-label">處置中（有「狀態」標籤的排前面）</div>` + list(x.punish, 'punish', '目前沒有處置股');
  } else if (t === 'lz') {
    html += xgStatLine(st, 'lz', '浪子回頭');
    html += `<div class="section-label">浪子回頭（漲多、月線往上、回到位階 0～5）</div>` + list(x.lz, 'lz', '今天沒有符合的股票');
  } else {
    html += xgStatLine(st, 'bbu', '開布林向上') + xgStatLine(st, 'bbd', '開布林向下');
    html += `<div class="section-label">開布林向上</div>` + list(x.bbu, 'bb', '今天沒有') + `<div class="section-label">開布林向下</div>` + list(x.bbd, 'bb', '今天沒有');
  }
  html += `<div class="branch-note">參考 師父商學院 EP86（權證小哥）分享的選股方式，用收盤後公開資料（還原權息價）每天整理。回測方法：訊號隔天收盤進場、持有 20 天，跟同一天同流動性股票比、扣來回成本 0.47%、分 2017～2020／2021～ 兩段都要成立才算有統計支持；門檻事先定好沒有調整。過去統計不代表未來，篩選結果不是買賣建議。</div>`;
  box.innerHTML = html;
  box.querySelectorAll('.xg-tabs button').forEach(b => b.addEventListener('click', () => {
    Xg.tab = b.dataset.k; localStorage.setItem('xg_tab', Xg.tab); openXiaoge(true);
  }));
  const stocks = [...box.querySelectorAll('.xg-row')].map(el => ({ stock_id: el.dataset.id, stock_name: el.dataset.name }));
  box.querySelectorAll('.xg-row').forEach(el => el.addEventListener('click', () => {
    navStocks = stocks;
    const sc = $('#screen-xg .pf-scroll'); Xg.scroll = sc ? sc.scrollTop : 0;
    Xg.fromStock = true;
    if (typeof Rank !== 'undefined') Rank.fromRank = false;
    if (typeof Rep !== 'undefined') Rep.fromStock = Rep.fromRank = false;
    openStock({ stock_id: el.dataset.id, stock_name: el.dataset.name });
  }));
  if (P) return;
  xgLive(box, x);
  // 有可能有比正式名單新的行情 → 背景試算，好了就用暫定名單重畫（失敗就維持正式名單）
  if (xgPreWindow(offc)) {
    const el = box.querySelector('#xg-live');
    if (el && !el.textContent) el.textContent = '正在用即時價試算今天的暫定名單…';
    const p = await xgPreview(offc);
    const s = $('#screen-xg');
    if (p && s && s.classList.contains('active') && Xg.data === offc && Xg.mode === 'official') {
      const sc = $('#screen-xg .pf-scroll'), top = sc ? sc.scrollTop : 0;
      await openXiaoge(true);
      if (sc) sc.scrollTop = top;
    } else if (!p && el && el.isConnected && el.textContent.startsWith('正在')) el.textContent = '即時價試算暫時做不到，下面是正式名單';
    paintXgBar();
  }
}

// ---------------------------------------------------------------- 盤中暫定（2026-12-08，v121；許願池「打開就通知我各策略訊號，看到的都是昨天的」）
// 正式名單 xg.json 每天 17:30 才出來。平日 09:00～正式名單出來前，用 mk/xgpre.json（xiaoge_screen.export_pre：每檔「下一根 K 棒」要的狀態）
// ＋鉅亨即時價（cnyesQuotes，約 830 檔、50 檔一批）照同一套規則試算。量是盤中累積、不按時間放大（量化專家）；流動性沿用前一天的 20 日均成交值；
// 除權息當天用 參考價÷前一天收盤 調整前 19 天還原價，差 >11%（減資、分割）跳過。報價涵蓋 <80% 或日期不比篩選日新 → 不顯示暫定，照舊顯示正式名單。
function xgTpe() {
  const s = new Date(Date.now() + 8 * 3600e3).toISOString();
  const d = new Date(s.slice(0, 10) + 'T00:00:00Z').getUTCDay();
  return { ymd: s.slice(0, 10).replace(/-/g, ''), md: s.slice(5, 10).replace('-', '/'), hm: +s.slice(11, 13) * 100 + +s.slice(14, 16), wd: d };
}
// 現在有沒有可能有「比正式名單新」的行情（平日 09:00 後、正式名單日期不是今天）
function xgPreWindow(x) {
  const t = xgTpe();
  return t.wd >= 1 && t.wd <= 5 && t.hm >= 900 && (x.date || '').replace(/-/g, '') < t.ymd;
}
// maxAge：篩選頁每分鐘重算（6e4）；首頁那一行只要 5 分鐘內的就好（2026-12-14 v128 許願池「變超慢的」：
// 原本每次切回 App 都向鉅亨要約 830 檔報價，跟自選清單的報價搶網路）
async function xgPreview(x, maxAge = 6e4) {
  if (Xg.pre && Xg.pre.base === x.date && Date.now() - Xg.pre.at < maxAge) return Xg.pre;
  if (Xg.preBusy) return Xg.preBusy;
  Xg.preBusy = (async () => {
    const p = await Mk.load('xgpre');
    if (!p || p.date !== x.date || !p.rows || !p.rows.length) return null;
    const R = p.rule, base = x.date.replace(/-/g, '');
    // v128：約 830 檔分 200 檔一組依序問（每組 4 批同時），不要一口氣 17 批，免得鉅亨拒絕、拖慢自選清單報價
    const q = {};
    const ids = p.rows.map(r => ({ stock_id: r[0] }));
    for (let i = 0; i < ids.length; i += 200) { try { Object.assign(q, await cnyesQuotes(ids.slice(i, i + 200)) || {}); } catch (e) {} }
    const names = await Mk.dayMap().catch(() => new Map());
    const pun = new Map((x.punish || []).map(r => [r.id, r]));
    const out = { floor: [], wait: [], lz: [], bbu: [], bbd: [], punish: [] };
    let n = 0, day = '', last = '';
    for (const [id, c19, thr, v20, m20y, m5, b5, bwlo, l59, pos0, , s19] of p.rows) {
      const v = q[id];
      if (!v || v.price == null || !v.date || v.date <= base) continue;
      n++;
      if (v.date + v.time > day + last) { day = v.date; last = v.time; }
      const ref = +v.prevClose || 0, c = +v.price;
      let k = ref ? ref / c19[18] : 1;
      if (Math.abs(k - 1) > 0.11) continue;
      if (Math.abs(k - 1) < 0.002) k = 1;
      const arr = c19.map(z => z * k).concat(c);
      const ma = arr.reduce((a, b) => a + b, 0) / 20;
      const sd = Math.sqrt(arr.reduce((a, b) => a + (b - ma) ** 2, 0) / 20);
      const dev = c / ma - 1;
      const pos = sd > 0 ? Math.max(-15, Math.min(15, 10 * (c - ma) / (2 * sd))) : 0;
      const slope = m5 ? ma / (m5 * k) - 1 : null;
      const bw = 4 * sd / ma;
      const volx = v20 ? (+v.vol || 0) / v20 : null;
      const pct = v.changePercent != null ? v.changePercent / 100 : (ref ? c / ref - 1 : null);
      const run = l59 ? c / Math.min(l59 * k, c) - 1 : null;
      // 20 日均成交值（百萬）＝(前 19 天平均×19＋今天累計)÷20：收盤後跟正式一樣，盤中偏保守；缺資料用前一天的
      const m20 = s19 != null && v.turnover != null ? (s19 * 19 + v.turnover / 1e6) / 20 : m20y;
      const liq = m20 != null && m20 * 1e6 >= R.minMoney;
      const up = slope != null && slope >= R.upSlope;
      const flat = slope != null && Math.abs(slope) < R.flatSlope && sd / ma < R.flatBw;
      const trend = up ? 'up' : flat ? 'flat' : slope != null && slope <= -R.upSlope ? 'dn' : 'mix';
      const row = { id, name: (names.get(id) || {}).name || v.name || id, close: c, pct, dev, thr, volx: volx == null ? null : Math.round(volx * 100) / 100,
        pos: Math.round(pos * 10) / 10, slope, run, money20: m20 == null ? null : m20 * 1e6, trend };
      if (liq && thr != null && dev <= thr) {
        if (volx != null && volx >= R.volX) { if (pct == null || pct > R.limitDn) out.floor.push(row); }  // 跌停那天不算
        else out.wait.push(row);
      }
      if (liq && up && run != null && run >= R.runUp && pos <= R.lzPos && pos0 != null && pos0 > R.lzPos) out.lz.push(row);
      if (liq && bwlo != null && bwlo <= R.bbLow && b5 && bw >= b5 * (1 + R.bbGrow)) { if (pos >= 10) out.bbu.push(row); else if (pos <= -10) out.bbd.push(row); }
      const pr = pun.get(id);
      if (pr) out.punish.push({ ...row, period: pr.period, measure: pr.measure,
        zone: trend === 'up' && pos >= 0 && pos <= R.lzPos ? '近月線' : trend === 'flat' && pos <= -8 ? '近下軌' : null });
    }
    if (n < 50 || n < p.rows.length * 0.8) return null;
    const byThr = (a, b) => ((a.dev || 0) - (a.thr || 0)) - ((b.dev || 0) - (b.thr || 0));
    const byMoney = (a, b) => (b.money20 || 0) - (a.money20 || 0);
    out.floor.sort(byThr); out.wait.sort(byThr); out.lz.sort(byMoney); out.bbu.sort(byMoney); out.bbd.sort(byMoney);
    const nWait = out.wait.length;
    out.wait = out.wait.slice(0, 60); out.bbu = out.bbu.slice(0, 40); out.bbd = out.bbd.slice(0, 40);
    // 處置股：正式名單有、但這次沒報價的照舊列（用前一天數字）
    for (const r of x.punish || []) if (!out.punish.some(z => z.id === r.id)) out.punish.push(r);
    out.punish.sort((a, b) => (a.zone == null) - (b.zone == null) || byMoney(a, b));
    return { ...out, base: x.date, at: Date.now(), day, time: last, nWait, n, total: p.rows.length, closed: !twMarketOpen() };
  })().catch(e => { console.warn('小哥盤中試算失敗', e); return null; }).finally(() => { Xg.preBusy = null; });
  const r = await Xg.preBusy;
  if (r) Xg.pre = r;
  return r;
}
const xgCounts = v => ({ floor: (v.floor || []).length, wait: v.nWait != null ? v.nWait : ((v.mkt || {}).wait ?? (v.wait || []).length),
  lz: (v.lz || []).length, bb: (v.bbu || []).length + (v.bbd || []).length, pz: (v.punish || []).filter(r => r.zone).length });

// 首頁盤勢卡一行 #xg-bar：各策略檔數；新的正式名單第一次看到加「新」（進篩選頁才算看過，localStorage.xg_seen）
async function paintXgBar() {
  const box = $('#xg-bar');
  if (!box) return;
  let x;
  try { x = await Mk.load('xg'); } catch (e) { box.hidden = true; return; }
  let v = x, tag = `${x.date.slice(5).replace('-', '/')}`;
  if (xgPreWindow(x)) {
    const p = await xgPreview(x, Xg.pre && Xg.pre.closed ? 36e5 : 3e5);
    if (p) { v = p; tag = `暫定 ${p.time.slice(0, 5)}`; if (p.closed) tag = `${p.day.slice(4, 6)}/${p.day.slice(6, 8)} 試算`; }
  }
  let seen = '';
  try { seen = localStorage.getItem('xg_seen') || ''; } catch (e) {}
  const c = xgCounts(v);
  const isNew = v === x && seen !== x.date;
  box.innerHTML = `<span class="dim">小哥 ${tag}</span>${isNew ? '<span class="xg-new">新</span>' : ''} 地板 <b>${c.floor}</b>・等出量 <b>${c.wait}</b>・浪子 <b>${c.lz}</b>・開布林 <b>${c.bb}</b>・處置到位 <b>${c.pz}</b>`;
  box.hidden = false;
}
$('#xg-bar') && $('#xg-bar').addEventListener('click', e => { e.stopPropagation(); openXiaoge(); });
// 開 App／切回來時晚一點再畫，先讓自選清單的報價跑完（v128）
setTimeout(paintXgBar, 5000);
setInterval(() => { if (!document.hidden && $('#screen-home') && $('#screen-home').classList.contains('active')) paintXgBar(); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(paintXgBar, 5000); });

// 2026-12-07（許願池「小哥戰法資料沒有即時」）：清單價格原本是 xg.json 的收盤價（前一個交易日）。
// 改成用鉅亨報價（Backend.quote，自選清單同一條路）蓋上「比篩選日新」的價格；盤中每 20 秒更新。
// 篩選條件（乖離、位階、量）仍是篩選日收盤算的，畫面有寫。只問目前分頁的股票（最多約 35 檔）。
async function xgLive(box, x) {
  const el = box.querySelector('#xg-live');
  const rows = [...box.querySelectorAll('.xg-row')];
  if (!el || !rows.length) return;
  const base = (x.date || '').replace(/-/g, '');
  const xd = (x.date || '').slice(5).replace('-', '/');
  const stocks = [...new Set(rows.map(r => r.dataset.id))].map(id => ({ stock_id: id }));
  let q;
  try { q = await Backend.quote(stocks); } catch (e) {
    if (twMarketOpen() && el.isConnected) el.textContent = `即時報價暫時抓不到，下面是 ${xd} 收盤價`;
    return;
  }
  if (!el.isConnected) return;
  let n = 0, last = '', day = '';
  rows.forEach(r => {
    const v = q && q[r.dataset.id];
    const vd = v && v.date ? String(v.date).replace(/-/g, '') : '';
    if (!v || v.price == null || !vd || vd <= base) return;
    const pct = v.changePercent != null ? +v.changePercent : (v.prevClose ? (v.price / v.prevClose - 1) * 100 : null);
    const px = r.querySelector('.xg-px');
    if (px) px.innerHTML = `${(+v.price).toLocaleString()} <span class="${signClass(pct)}">${pctFmt(pct)}</span>`;
    n++;
    if (vd + (v.time || '') > day + last) { day = vd; last = v.time || ''; }
  });
  if (!n) { el.textContent = twMarketOpen() ? `即時報價暫時抓不到，下面是 ${xd} 收盤價` : ''; return; }
  const md = `${day.slice(4, 6)}/${day.slice(6, 8)}`;
  el.textContent = `價格：${twMarketOpen() ? '即時' : '收盤'} ${md} ${last.slice(0, 5)}（${n}/${rows.length} 檔${twMarketOpen() ? '，每 20 秒更新' : ''}）｜篩選條件是 ${xd} 收盤算的`;
}
setInterval(() => {
  const s = $('#screen-xg');
  if (!document.hidden && Xg.data && s && s.classList.contains('active') && twMarketOpen() && Xg.mode !== 'pre') xgLive($('#xg-body'), Xg.data);
}, 20000);
// 盤中暫定模式：每分鐘重算一次（保留捲動位置）
setInterval(async () => {
  const s = $('#screen-xg');
  if (document.hidden || !Xg.data || !s || !s.classList.contains('active') || Xg.mode !== 'pre' || !twMarketOpen()) return;
  const p = await xgPreview(Xg.data);
  if (!p || !s.classList.contains('active')) return;
  const sc = $('#screen-xg .pf-scroll'), top = sc ? sc.scrollTop : 0;
  await openXiaoge(true);
  if (sc) sc.scrollTop = top;
}, 60000);
document.addEventListener('visibilitychange', () => {
  const s = $('#screen-xg');
  if (!document.hidden && Xg.data && s && s.classList.contains('active')) xgLive($('#xg-body'), Xg.data);
});

// 個股返回 → 回到篩選畫面原本的捲動位置（同 report.js 的做法）
$('#btn-back').addEventListener('click', async e => {
  if (!Xg.fromStock) return;
  e.stopImmediatePropagation();
  Xg.fromStock = false;
  stopRtTimer();
  await openXiaoge(true);
  const sc = $('#screen-xg .pf-scroll');
  if (sc) sc.scrollTop = Xg.scroll || 0;
}, true);
{
  const orig = showScreen;
  showScreen = id => { if (!['screen-detail', 'screen-xg'].includes(id)) Xg.fromStock = false; orig(id); };  // eslint-disable-line no-global-assign
}
$('#btn-xg-back').addEventListener('click', () => { Xg.fromStock = false; goHome(); });
