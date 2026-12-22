// 個股 K 線「還原權息」（2026-12-22，v140；許願池「K線要有還原權息的顯示選項可以選」）
// 往回調整：最新價不變，「早於」除權息日的 K 棒價格 × 係數（係數＝交易所參考價 ÷ 前一天收盤，累乘）。日K 還原後再彙總成週K／月K。
// 來源（FinMind，免授權可跨網域）：TaiwanStockDividendResult（除權息，逐檔）、TaiwanStockCapitalReductionReferencePrice（減資，逐檔）、
//   TaiwanStockSplitPrice（分割／反分割／面額變更，全市場一份約 6KB）。除權息抓不到 → 改用 mk/f 的 d（權息合計，ETF 沒有）。
// 原則：對不上就整張退回原價並說明，不畫「只還原一半」的圖；一律產生新陣列，不改原始日K（klLongCache、標題漲跌、型態都用原始價）。
// 係數：f＝價格倍率、vf＝股數倍率（只給籌碼分布換算量；成交量副圖維持原始張數，才跟法人／融資張數一致）
const KLADJ_DAYS = 1900;       // 固定往回 5 年多，切換區間不重抓
const KLADJ_BEFORE_TOL = 0.01; // 參考資料的「前一天收盤」跟 K 線差超過 1% → 不還原
const KLADJ_JUMP = 0.115;      // 還原後單日仍跳超過 11.5% → 可能漏了事件（台股漲跌幅 10%）
let klAdjOn = (() => { try { return localStorage.getItem('kl_adj') === '1'; } catch (e) { return false; } })();

const klAdjMem = new Map();    // stock_id -> {t, ok, p}；同一檔共用進行中的請求
function klAdjEvents(id) {
  const c = klAdjMem.get(id);
  if (c && Date.now() - c.t < (c.ok === false ? 10 : 30) * 60e3) return c.p;  // 失敗 10 分鐘內不重抓（盤中每分鐘自動更新，免得吃光額度）
  const ent = { t: Date.now(), ok: null };
  ent.p = klAdjFetch(id).then(r => { ent.ok = r.ok && !r.partial; return r; });
  klAdjMem.set(id, ent);
  if (klAdjMem.size > 30) klAdjMem.delete(klAdjMem.keys().next().value);
  return ent.p;
}
function klAdjForget(id) { const c = klAdjMem.get(id); if (c && c.ok === false) klAdjMem.delete(id); }

async function klAdjFetch(id) {
  const start = daysAgo(KLADJ_DAYS), H = 3600e3;
  const get = (ds, p, ttlMs) => finmindGet(ds, { ...p, start_date: start }, { ttlMs }).then(d => Array.isArray(d) ? d : null).catch(() => null);
  const [div, red, spl] = await Promise.all([
    get('TaiwanStockDividendResult', { data_id: id }, 6 * H),
    get('TaiwanStockCapitalReductionReferencePrice', { data_id: id }, 24 * H),
    get('TaiwanStockSplitPrice', {}, 24 * H),
  ]);
  const ev = [];
  let ok = true;
  if (div) {
    for (const r of div) if (r.before_price > 0 && r.after_price > 0) ev.push({ date: r.date, k: 'div', before: r.before_price, after: r.after_price, vf: 1 });
  } else {
    let f = null;
    if (!/^00/.test(id) && typeof mkShard === 'function') { try { f = await mkShard(id); } catch (e) {} }
    if (f && f.d) for (const [date, amt] of f.d) ev.push({ date, k: 'div', amt, vf: 1 });
    else ok = false;
  }
  for (const r of red || []) {
    const b = r.ClosingPriceonTheLastTradingDay, a = r.PostReductionReferencePrice;
    if (!(b > 0 && a > 0)) continue;
    // 股數倍率：彌補虧損＝價格反比；退還現金（每股退 10 元 × 減資比例 q）：參考價＝(前收−10q)/(1−q) → q＝(參考價−前收)/(參考價−10)
    const q = /cash/i.test(r.ReasonforCapitalReduction || '') && a > 10 ? (a - b) / (a - 10) : 1 - b / a;
    ev.push({ date: r.date, k: 'red', before: b, after: a, vf: q > 0 && q < 1 ? 1 - q : 1 });
  }
  for (const r of spl || []) if (r.stock_id === id && r.before_price > 0 && r.after_price > 0) ev.push({ date: r.date, k: 'split', before: r.before_price, after: r.after_price, vf: r.before_price / r.after_price });
  ev.sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : 0);
  return { ok, ev, partial: !red || !spl };
}

// 對照這份日K 檢查並算係數。回傳 {ok, ev:[{date,f,vf,k}], why, n, big}；不會丟錯
async function klAdjFor(stock, rows) {
  const id = stock.stock_id;
  try {
    const src = await klAdjEvents(id);
    if (!src.ok) return { ok: false, why: '除權息資料暫時抓不到' };
    return klAdjCheck(id, rows, src, await klAdjToday(stock, rows, src.ev));
  } catch (e) { console.warn('kladj failed', e); return { ok: false, why: '除權息資料暫時抓不到' }; }
}

// 今天剛除息、FinMind 還沒更新時：鉅亨報價的「漲跌」以交易所參考價為準 → 參考價＝現價−漲跌
async function klAdjToday(stock, rows, ev) {
  const n = rows.length, last = rows[n - 1], prev = rows[n - 2];
  if (!last || !prev || last.date.replace(/-/g, '') !== twToday() || ev.some(e => e.date === last.date)) return null;
  let q = null;
  try { q = await Promise.race([Backend.quote([stock]), new Promise(r => setTimeout(() => r(null), 2000))]); } catch (e) {}
  q = q && q[stock.stock_id];
  if (!q || q.date !== twToday() || q.price == null || q.change == null) return null;
  const ref = q.price - q.change, d = ref / prev.close - 1;
  return d < -0.001 && d > -0.3 ? { date: last.date, k: 'div', before: prev.close, after: ref, vf: 1 } : null;
}

function klAdjCheck(id, rows, src, today) {
  const n = rows.length, out = [];
  if (n < 2) return { ok: false, why: 'K 棒太少' };
  let i = 1;
  for (const e of today ? src.ev.concat([today]) : src.ev) {
    if (e.date <= rows[0].date || e.date > rows[n - 1].date) continue;  // 範圍外、或還沒到（預告）
    while (i < n && rows[i].date < e.date) i++;
    const pc = rows[i - 1].close;
    const before = e.before != null ? e.before : pc, after = e.after != null ? e.after : pc - e.amt;
    if (!(before > 0 && after > 0 && pc > 0)) return { ok: false, why: '除權息資料有異常' };
    if (Math.abs(before / pc - 1) > KLADJ_BEFORE_TOL) return { ok: false, why: `${e.date} 的除權息資料跟 K 線對不上` };
    out.push({ date: e.date, k: e.k, f: after / before, vf: e.vf });
  }
  const r = { ok: true, ev: out, n: out.length, big: out.some(e => e.k !== 'div') };
  // 還原後還有超過漲跌幅的跳動 → 多半是漏了分割／減資。新上市前 5 天沒有漲跌幅；ETF 可能追蹤國外（沒有漲跌幅）放寬
  const a = klAdjRows(rows, r), lim = /^00/.test(id) ? 0.4 : KLADJ_JUMP;
  for (let j = rows[0].date > daysAgo(KLADJ_DAYS - 80) ? 6 : 1; j < n; j++) {
    if (Math.abs(a[j].close / a[j - 1].close - 1) > lim) return { ok: false, why: `${rows[j].date} 價格跳動太大，可能缺減資或分割資料` };
  }
  return r;
}

// 原始日K → 還原後的新陣列（raw＝當天實際收盤；vpv＝換算成現在股數的量，給籌碼分布用）
function klAdjRows(rows, adj) {
  const ev = adj.ev, out = new Array(rows.length);
  let f = 1, vf = 1, k = ev.length - 1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    while (k >= 0 && r.date < ev[k].date) { f *= ev[k].f; vf *= ev[k].vf; k--; }
    out[i] = { ...r, open: r.open * f, max: r.max * f, min: r.min * f, close: r.close * f, raw: r.close, vpv: r.Trading_Volume * vf };
  }
  return out;
}
// 某一天的係數（主力買進均價換算用）
function klAdjAt(adj, date) { let f = 1, vf = 1; for (const e of adj.ev) if (date < e.date) { f *= e.f; vf *= e.vf; } return { f, vf }; }
