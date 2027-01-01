// 個股「總覽」頁籤（2027-01-01，v156）：點進個股的第一頁，一個畫面看完，不用捲。
// 公司一句話 → 一年走勢 → 四面向 → 本益比／EPS → 月營收 → 籌碼三格 → 股利、股東會。每一塊點了跳到對應頁籤，按 ‹ 會回來。
// 數字全部沿用別頁同一套算法（buildInsight、coEps、coRev、rkInstRow、Mk.capSh），這裡不另外發明口徑。
// ETF 沒有這頁（第一頁仍是「即時」）；興櫃只有走勢和營收。
// 每一塊各自抓、各自畫；高度先占好，晚到的不會把下面推走；沒抓到就留一行重試，不可以畫成 0。
const OV = { seq: 0 };

function loadOverview() {
  const stock = currentStock, box = $('#ov-body');
  if (!stock || !box) return;
  const sq = ++OV.seq, id = stock.stock_id, em = isEmergingStock(id), live = () => currentStock === stock && OV.seq === sq;
  const c = (k, go, cls = '') => `<div class="ov-c ${cls}" id="ov-${k}"${go ? ` data-go="${go}" role="button" tabindex="0"` : ''}></div>`;
  box.innerHTML = c('px', 'kline') + (em ? '' : c('lv', '', 'ov-4') + `<div class="ov-2">${c('pe', 'profit')}${c('eps', 'profit')}</div>`) + c('rev', 'revenue') + (em ? '' : c('chip', '', 'ov-3')) + c('div', 'div', 'ov-r') + c('meet', 'gift', 'ov-r');
  $('#ov-meet').hidden = true;
  const jobs = { px: ovPx, rev: ovRev, div: ovDiv, meet: ovMeet, ...(em ? {} : { lv: ovLv, pe: ovPe, eps: ovEps, chip: ovChip }) };
  const nm = { px: '走勢', rev: '營收', div: '股利', lv: '四面向', pe: '本益比', eps: '財報', chip: '籌碼' };
  for (const k of Object.keys(jobs)) {
    const el = $(`#ov-${k}`), go = async () => {
      try { await jobs[k](el, stock, live); } catch (e) { console.warn('overview', k, e); if (live() && nm[k]) failLine(el, nm[k], go); }
    };
    go();
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('#ov-body [data-go]');
  if (!b || e.target.closest('button')) return;  // 裡面的 ⓘ、重試不算
  if (!b.classList.contains('ov-no')) jumpTab(b.dataset.go);
});

const ovGone = el => { el.hidden = true; el.classList.add('ov-no'); };

// 一年走勢：減資、分割換算成現在的股數（不還原股利）
async function ovPx(el, stock, live) {
  const [all, f] = await Promise.all([klLongDaily(stock), mkShard(stock.stock_id).catch(() => null)]);
  if (!live()) return;
  const from = daysAgo(366), ev = (f && f.x) || [];
  const k = (all || []).filter(r => r.date >= from && r.close > 0).map(r => { let m = 1; for (const e of ev) if (r.date < e[0] && e[1] > 0) m *= e[2] / e[1]; return [r.date, r.close * m, (r.max || r.close) * m, (r.min > 0 ? r.min : r.close) * m]; });
  if (k.length < 5) { ovGone(el); return; }
  const C = k.map(x => x[1]), hi = Math.max(...k.map(x => x[2])), lo = Math.min(...k.map(x => x[3])), px = C[C.length - 1], mn = Math.min(...C), mx = Math.max(...C), span = (Date.parse(k[k.length - 1][0]) - Date.parse(k[0][0])) / 864e5;
  const W = 312, H = 62, x = i => (i / (C.length - 1) * W).toFixed(1), y = v => (4 + (mx - v) / (mx - mn || 1) * (H - 8)).toFixed(1), pts = C.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const off = Math.round((px / hi - 1) * 100);
  el.innerHTML = `<div class="ov-h"><span>${span > 330 ? '一年' : span > 45 ? `近 ${Math.round(span / 30)} 個月` : '上市以來'}走勢</span><span>${off >= 0 ? '<b>在最高點</b>' : `離最高 <b>${off}%</b>`}</span></div>
    <div class="ov-sv"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="ovg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#FFD166" stop-opacity=".28"/><stop offset="1" stop-color="#FFD166" stop-opacity="0"/></linearGradient></defs><polygon fill="url(#ovg)" points="0,${H} ${pts} ${W},${H}"/><polyline points="${pts}"/></svg><i style="top:${y(px)}px"></i></div>
    <div class="ov-lh"><span>低 ${pxFmt(lo)}</span>${vzTrack(hi > lo ? (px - lo) / (hi - lo) : .5, { label: `現在 ${pxFmt(px)}，一年最低 ${pxFmt(lo)}、最高 ${pxFmt(hi)}` })}<span>高 ${pxFmt(hi)}</span></div>`;
}

// 四面向：五格刻度（規則摘要），點了看優勢／風險
async function ovLv(el, stock, live) {
  const [r, V] = await Promise.all([buildInsight(stock.stock_id), Mk.load('val').catch(() => null)]), v = V && V.s[stock.stock_id], noV = !v || (v[0] == null && v[1] == null && v[2] == null);
  if (!live()) return;
  if (!r) { ovGone(el); return; }
  el.innerHTML = [['基本', 'fund'], ['估值', 'val'], ['籌碼', 'chip'], ['技術', 'tech']].map(([t, k]) => `<div><small>${t}</small>${ovStep(k === 'val' && noV ? null : r.sc[k])}<b>${k === 'val' && noV ? '—' : insLevel(r.sc[k])[1]}</b></div>`).join('');
  el.setAttribute('role', 'button'); el.tabIndex = 0;
  el.onclick = () => { const b = $('#dt-insight'); if (b && b.onclick) b.onclick(); };
}
const ovStep = v => `<span class="ov-s" aria-hidden="true">${[-2, -1, 0, 1, 2].map(i => `<i${i === v ? ' class="on"' : ''}></i>`).join('')}</span>`;

// 本益比：在自己過去的哪裡
async function ovPe(el, stock, live) {
  const id = stock.stock_id, [V, sh, D, f] = await Promise.all([Mk.load('val'), peShard(id), coData().catch(() => null), mkShard(id)]);
  if (!live()) return;
  const v = V.s[id], h = `<div class="ov-h"><span>本益比</span>`;
  if (!v) { ovGone(el); return; }
  const pe = v[0], ser = sh && sh.s[id] ? sh.s[id] : [], n = ser.filter(x => x != null).length, E = coEps((f && f.q) || []);
  if (pe == null) {
    const loss = E.e4 != null ? E.e4 < 0 : E.lq < 0;
    el.innerHTML = `${h}</div>${vzGauge(null, { big: '—', label: '本益比' })}<small class="ov-f">${loss ? '虧錢，沒有本益比' : '獲利太少，算不出來'}</small>`;
    return;
  }
  const p = n >= 24 ? pePctile(ser, pe) : null, cyc = D && CO_CYC.has(coOf(D, id).tk);
  el.innerHTML = `${h}<span>${p == null ? '' : p < 20 ? '偏低' : p < 40 ? '略低' : p <= 60 ? '中間' : p <= 80 ? '略高' : '偏高'}</span></div>${vzGauge(p, { big: pe > 300 ? '300+' : pe, label: '本益比' })}<small class="ov-f">${cyc && p != null && p < 40 ? '循環股，低不代表便宜' : p == null ? '歷史太短，沒得比' : `跟自己 ${peYears(ser)} 年比`}</small>`;
}

async function ovEps(el, stock, live) {
  const f = await coShard(stock.stock_id);
  if (!live()) return;
  const q = (f && f.q) || [], E = coEps(q), L = E.last;
  if (!L || L[4] == null) { ovGone(el); return; }
  const a = q.slice(-8).map(x => x[4]), up = Math.max(...a.map(v => v || 0), 0), dn = Math.min(...a.map(v => v || 0), 0), k = 42 / (up - dn || 1), z = 2 + up * k, w = 135 / a.length, qn = d => `${d.slice(2, 4)}Q${Math.ceil(Number(d.slice(5, 7)) / 3)}`;
  el.innerHTML = `<div class="ov-h"><span>${E.odd || E.e4 == null ? `${qn(L[0])} EPS` : '近四季 EPS'}</span></div><div class="ov-n">${coF1(E.odd || E.e4 == null ? L[4] : E.e4, 2)}<small>元</small></div>
    <svg class="ov-b" viewBox="0 0 135 46" role="img" aria-label="最近 ${a.length} 季 EPS：${a.map(v => v == null ? '無' : v).join('、')}">${a.map((v, i) => v == null ? '' : `<rect x="${(i * w).toFixed(1)}" width="${(w - 4).toFixed(1)}" rx="2" y="${(v < 0 ? z : z - Math.max(2, v * k)).toFixed(1)}" height="${Math.max(2, Math.abs(v) * k).toFixed(1)}" fill="${v < 0 ? '#565F73' : i === a.length - 1 ? '#FFD166' : i >= a.length - 4 ? '#A98A48' : '#4A4A4A'}"/>`).join('')}</svg>
    <small class="ov-f two"><span>${qn(q[q.length - a.length][0])}</span><span>${qn(L[0])}</span></small>`;
}

async function ovRev(el, stock, live) {
  const id = stock.stock_id, [rows, D] = await Promise.all([Api.monthRevenue(id, 36), coData().catch(() => null)]);
  if (!live()) return;
  const r = (rows || []).map(x => [x.revenue_year, x.revenue_month, x.revenue]).sort((a, b) => a[0] * 12 + a[1] - b[0] * 12 - b[1]), c = coRev({ r }, D && D.x && D.x[id]);
  if (!c) { ovGone(el); return; }
  const a = r.slice(-36), L = a[a.length - 1], mx = Math.max(...a.map(x => x[2]), 1), w = 226 / 36, pct = /%|倍/.test(c.v);
  el.innerHTML = `<div class="ov-h"><span>${L[1]} 月營收</span><span>${pct ? `年增 <b class="${c.cls || ''}">${c.v}</b>` : c.s}</span></div>
    <div class="ov-rv"><div class="ov-n">${fmtMoney(L[2]).replace(/\s*([億萬兆])$/, '<small>$1</small>')}</div><svg class="ov-b" viewBox="0 0 226 62" role="img" aria-label="最近 ${a.length} 個月營收">${a.map((x, i) => { const h = Math.max(2, x[2] / mx * 60), j = i + 36 - a.length; return `<rect x="${(j * w).toFixed(1)}" width="4.6" rx="1.5" y="${(62 - h).toFixed(1)}" height="${h.toFixed(1)}" fill="${x[2] < 0 ? '#565F73' : j === 35 ? '#FFD166' : j > 23 ? '#A98A48' : '#4A4A4A'}"/>`; }).join('')}</svg></div>`;
}

// 籌碼三格：外資＋投信近 5／20 日、大戶、融資 20 日。紅＝變多、綠＝變少
async function ovChip(el, stock, live) {
  const id = stock.stock_id, ld = n => Mk.load(n).catch(() => null), [I, T, M] = await Promise.all([ld('inst'), ld('tdcc'), ld('margin')]);
  if (!live()) return;
  if (!I && !T && !M) throw new Error('籌碼檔都沒抓到');
  const sg = v => `${v > 0 ? '+' : ''}${numFmt(v)}`, cell = (go, t, html) => `<div data-go="${go}" role="button" tabindex="0"><small>${t}</small>${html}</div>`, no = '<b class="ov-v">—</b>';
  const line = (a, col) => { const v = a.filter(x => x != null); if (v.length < 3) return ''; const lo = Math.min(...v), hi = Math.max(...v), m = Math.max(hi - lo, hi * .02), b = (hi + lo) / 2 - m / 2; return `<svg class="ov-l" viewBox="0 0 88 24" aria-hidden="true"><polyline stroke="${col}" points="${v.map((x, i) => `${(1 + i / (v.length - 1) * 86).toFixed(1)},${(22 - (x - b) / (m || 1) * 20).toFixed(1)}`).join(' ')}"/></svg>`; };
  let a = no, b = no, m = no;
  if (I && I.s[id]) {
    const F = rkInstRow(I, id, 0), S = rkInstRow(I, id, 1), L = I.days.length, sum = n => Math.round([F, S].reduce((t, r) => t + r.slice(Math.max(0, L - n)).reduce((x, y) => x + (y || 0), 0), 0)), v5 = sum(5), v20 = sum(20), mx = Math.max(Math.abs(v5), Math.abs(v20), 1);
    a = [[5, v5], [20, v20]].map(([n, v]) => `<p><i>${n}日</i><b class="${signClass(v)}">${sg(v)}</b></p>${vzDiv(v, mx)}`).join('');
  }
  if (T && T.s[id]) { const t = T.s[id][0], v = t.filter(x => x != null); if (v.length) b = `<b class="ov-v">${v[v.length - 1].toFixed(1)}%</b>${line(t, '#FFD166')}`; }
  if (M && M.s[id] && M.s[id][0]) {
    const t = M.s[id][0].map((x, i) => x == null ? null : x * Mk.capSh(id, M.days[i])).slice(-21), v = t.filter(x => x != null);
    if (v.length && v[0] > 0) { const d = (v[v.length - 1] / v[0] - 1) * 100; m = `<b class="ov-v ${signClass(+d.toFixed(1))}">${pctFmt(d, 1)}</b>${line(t, '#9AA6BC')}`; }
    else if (v.length) m = `<b class="ov-v">${numFmt(v[v.length - 1])} 張</b>`;
  }
  el.innerHTML = cell('inst', '外資＋投信（張）', a) + cell('holders', '大戶 400 張↑', b) + cell('margin', '融資 20 日', m);
}

async function ovDiv(el, stock, live) {
  const id = stock.stock_id, [V, N] = await Promise.all([Mk.load('val').catch(() => null), Mk.load('notice').catch(() => null)]);
  if (!live()) return;
  const v = V && V.s[id], x = N && (N.exdiv || []).filter(a => a[1] === id && a[0] >= twDateStr()).sort((a, b) => a[0] < b[0] ? -1 : 1)[0];
  if (!v && !x) { if (isEmergingStock(id)) { ovGone(el); return; } if (!V && !N) throw new Error('公告檔沒抓到'); }
  el.innerHTML = `<span>殖利率${v && v[10] ? '（含配股）' : ''} <b>${v && v[1] > 0 ? v[1] + '%' : '—'}</b></span><span>${x ? `下次除${x[3] || '息'} <b class="gold">${mdTxt(x[0])}</b>` : N ? '下次除息 還沒公告' : ''}</span>`;
}

// 股東會：只有「最後買進日還沒過」才出現
async function ovMeet(el, stock, live) {
  const a = meetNext((await Mk.load('meet')).s[stock.stock_id]);
  if (!live() || !a || a[2] < twDateStr()) return;
  el.innerHTML = `<span>股東會紀念品</span><span>最後買進 <b class="gold">${mdTxt(a[2])}</b></span>`;
  el.hidden = false;
}
