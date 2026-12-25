// 代號旁邊顯示什麼（2026-11-21；2026-12-25 v145 改版）：在「排序與顯示」選（homelist.js），每個清單各自記。
// 選了數字就取代訊號那格，不再多一行（原本每列 60 → 77px，一個畫面少看 2 檔，也沒寫是什麼的張數）。
// 沒選過：這個清單多半是持股 → 顯示損益；照本益比／法人／成交值排序 → 自動顯示那個數字，看得到為什麼排在前面。
// 資料都是全市場檔（每天收盤後）；本益比、損益用現價，跟著報價更新。
const WLX = [
  ['', '訊號'], ['pe', '本益比'], ['pnl', '持股損益'], ['pct20', '20日漲跌'], ['inst5', '外資＋投信'], ['f5', '外資5日'], ['t5', '投信5日'],
  ['mg5', '融資5日'], ['big', '大戶比例'], ['dt', '當沖占比'], ['temp', '溫度'],
];
const WLX_NEED = { f5: ['inst'], t5: ['inst'], inst5: ['inst'], instm: ['inst', 'day'], mg5: ['margin', 'day'], dt: ['dt'], big: ['tdcc'], temp: ['temp'], pct20: ['day'], pe: ['val', 'day'], money: ['day'], pnl: ['day'] };
const wlxSet = () => { const v = wlOpt('x'); return v !== undefined ? v : lsGet('wl_extra') || undefined; };  // undefined＝沒選過
function wlExtraNow() {
  const v = wlxSet();
  if (v !== undefined) return WLX.some(o => o[0] === v) ? v : '';
  const by = { pe: 'pe', inst: 'instm', money: 'money' }[wlSortMode];
  if (by) return by;
  return typeof wlMostlyHeld === 'function' && wlMostlyHeld() ? 'pnl' : '';
}

let wlxSeq = 0;  // 連續重畫時只留最後一次
const wlxData = {};
const wlxSum = (a, n) => { if (!a) return null; let s = 0; for (let i = Math.max(0, a.length - n); i < a.length; i++) s += a[i] || 0; return s; };
const wlxSg = (v, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`;
function wlxText(k, id) {
  const D = wlxData, day = D.day, r = day && day.get(id);
  if (k === 'pnl') { const p = wlPnl(id); return p ? [`損益 ${wlxSg(p.pct)}%`, signClass(p.pct)] : null; }
  if (k === 'pe') { const p = wlPe(id); return p ? [p.v > 0 ? `${p.f ? '預估' : '本益比'} ${p.v >= 100 ? Math.round(p.v) : p.v.toFixed(1)}倍` : p.f ? '預估虧損' : '近一年虧損', ''] : null; }
  if (k === 'money') { const q = wlQ(id), m = (q && q.turnover) || (r && r.money ? r.money * 1e6 : 0); return m ? [`成交 ${numFmt(m / 1e8, m >= 1e10 ? 0 : 1)}億`, ''] : null; }
  if (k === 'pct20') return r && r.pct20 != null ? [`20日 ${wlxSg(r.pct20)}%`, signClass(r.pct20)] : null;
  if (k === 'instm') { const m = wlInstMoney(id); return m == null ? null : [`外投5日 ${wlxSg(m, Math.abs(m) >= 10 ? 0 : 1)}億`, signClass(m)]; }
  if (D.inst && /^(f5|t5|inst5)$/.test(k)) {
    const I = D.inst.s[id];
    if (!I) return null;
    const v = Math.round(k === 'f5' ? wlxSum(I[0], 5) : k === 't5' ? wlxSum(I[1], 5) : wlxSum(I[0], 5) + wlxSum(I[1], 5));
    return [`${{ f5: '外資', t5: '投信', inst5: '外投' }[k]}5日 ${v > 0 ? '+' : ''}${numFmt(v)}`, signClass(v)];
  }
  if (k === 'mg5' && D.margin) { const M = D.margin.s[id], L = D.margin.days.length; if (!M || M[0][L - 1] == null || !M[0][L - 6]) return null; const v = (M[0][L - 1] / (M[0][L - 6] * Mk.capSh(id, D.margin.days[L - 6])) - 1) * 100; return [`融資5日 ${wlxSg(v)}%`, signClass(-v)]; }
  if (k === 'dt' && D.dt) { const s = D.dt.s[id], v = s && s[0][D.dt.days.length - 1]; return v == null ? null : [`當沖 ${v}%`, '']; }
  if (k === 'big' && D.tdcc) { const s = D.tdcc.s[id], W = D.tdcc.weeks.length; if (!s || s[0][W - 1] == null) return null; const v = s[0][W - 1], c = s[0][W - 2] != null ? v - s[0][W - 2] : null; return [`大戶 ${v.toFixed(1)}%${c == null ? '' : ` ${wlxSg(c)}`}`, c == null ? '' : signClass(Number(c.toFixed(1)))]; }
  if (k === 'temp' && D.temp) { const s = D.temp.stk.s[id]; return s ? [`溫度 ${s[0]}`, ''] : null; }
  return null;
}
async function wlPaintExtra() {
  const my = ++wlxSeq, k = wlExtraNow();
  $('#watchlist').classList.toggle('wl-x', !!k);
  if (!k) { $$('#watchlist .wl-extra').forEach(e => e.remove()); return; }
  try {
    await Promise.all(WLX_NEED[k].map(async n => { wlxData[n] = n === 'day' ? await Mk.dayMap() : await Mk.load(n); }));
  } catch (e) { if (!['pnl', 'pe', 'money'].includes(k)) return; }  // 這三種有現價就算得出來
  if (my !== wlxSeq) return;
  $$('#watchlist .wl-item').forEach(el => {
    const t = wlxText(k, el.dataset.id);
    let s = el.querySelector('.wl-extra');
    if (!t) { if (s) s.remove(); return; }
    if (!s) { s = document.createElement('span'); const c = el.querySelector('.wl-code'); c.insertBefore(s, c.children[0] || null); }
    if (s.textContent !== t[0]) s.textContent = t[0];
    s.className = `wl-extra ${t[1]}`;
  });
}
