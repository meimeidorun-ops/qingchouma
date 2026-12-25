// 熱力圖（2026-12-22，前端 v141；許願池 change「自選、整個市場變成這樣的閱讀方式」，截圖＝美股熱力圖）
// 兩個地方共用：①首頁自選清單（分頁列右邊「▦ 熱力圖／☰ 清單」，localStorage.wl_view='heat'）②排行選股的「▦熱力圖」分類（全市場市值前 100）
// 口徑：
//   方塊大小＝市值（集保總股數 mk/shares.json × 股價）。預設「縮小差距」＝開根號（台積電占全市場約四成，照真實比例其他會看不見）；可切真實市值／成交值
//   顏色＝今日漲跌%，紅漲綠跌，±5% 以上最深；沒有當天報價（停牌、沒成交、抓不到）＝灰色「—」，不當成 0%
//   產業漲跌：全市場＝昨日市值加權（算全部有報價的成分股，不只畫出來的；跟「類股」頁的成交值加權不同）；自選＝自選內簡單平均
//   ETF 自成一區、不跟個股比市值（用中位數大小）；DR（91 開頭）集保股數不完整，全市場不列
const HEAT = { TOP: 100, ZOOM: 40, CAP: 5, HEAD: 17, seq: 0 };
const HEAT_SECTORS = [
  ['semi', '半導體', ['24']], ['part', '電子零組件', ['28']], ['pc', '電腦週邊', ['25']], ['net', '通信網路', ['27']], ['opto', '光電', ['26']],
  ['elec', '其他電子', ['29', '30', '31', '34', '36']], ['fin', '金融', ['17']], ['plas', '塑化油電', ['03', '21', '23']], ['ship', '航運', ['15']],
  ['mach', '電機汽車', ['05', '06', '12']], ['bio', '生技', ['22']], ['etc', '其他', []], ['etf', 'ETF', []],
];
const HEAT_NAME = Object.fromEntries(HEAT_SECTORS.map(s => [s[0], s[1]]));
const HEAT_OF = {};
HEAT_SECTORS.forEach(([k, , codes]) => codes.forEach(c => { HEAT_OF[c] = k; }));
const HEAT_SIZES = [['sqrt', '縮小差距'], ['cap', '真實市值'], ['money', '成交值']];
const heatGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const heatSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const heatSize = () => { const v = heatGet('heat_size', 'sqrt'); return HEAT_SIZES.some(x => x[0] === v) ? v : 'sqrt'; };
const heatPct = (p, d = 2) => `${p > 0 ? '+' : ''}${p.toFixed(d)}%`;

function heatColor(p) {
  if (p == null) return '#262c38';
  if (Math.abs(p) < 0.005) return '#465063';
  const t = 0.22 + 0.78 * Math.min(1, Math.abs(p) / HEAT.CAP), a = [62, 68, 84], b = p > 0 ? [222, 40, 56] : [10, 142, 84];
  return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(',')})`;
}

// squarified treemap：items＝[{a: 面積}]（大到小），回傳對應的 [x, y, w, h]
function heatSquarify(areas, x, y, w, h) {
  const out = [];
  const total = areas.reduce((s, v) => s + v, 0);
  if (!(total > 0) || !(w > 0) || !(h > 0)) return areas.map(() => [x, y, 0, 0]);
  const A = areas.map(v => v / total * w * h);
  let i = 0;
  while (i < A.length) {
    const side = Math.max(1e-6, Math.min(w, h));
    let sum = A[i], mx = A[i], mn = A[i], j = i + 1;
    const worst = (s, a, b) => Math.max(side * side * b / (s * s), s * s / (side * side * Math.max(a, 1e-9)));
    while (j < A.length) {
      const s2 = sum + A[j], mx2 = Math.max(mx, A[j]), mn2 = Math.min(mn, A[j]);
      if (worst(s2, mn2, mx2) > worst(sum, mn, mx)) break;
      sum = s2; mx = mx2; mn = mn2; j++;
    }
    const th = sum / side;
    let p = 0;
    for (let k = i; k < j; k++) {
      const len = A[k] / th;
      out.push(w >= h ? [x, y + p, th, len] : [x + p, y, len, th]);
      p += len;
    }
    if (w >= h) { x += th; w -= th; } else { y += th; h -= th; }
    i = j;
  }
  return out;
}

// 把一檔的報價整理成同一種格式。asOf＝這批資料最新的交易日（YYYYMMDD）；比它舊的報價不採用（畫灰色）
function heatRow(id, name, q, d, dayYmd, asOf, exSet, shares) {
  let px = null, pct = null, money = null, ex = false;
  if (q && q.px != null && q.ymd >= asOf) { px = q.px; pct = q.pct; money = q.money; }
  else if (d && dayYmd >= asOf) {
    px = d.close; pct = d.pct; money = d.money;
    if (exSet.has(id)) { ex = true; pct = null; }   // 收盤檔的漲跌沒有扣股利，除權息當天會變假跌
  }
  const last = px != null ? px : (d && d.close) || (q && q.px) || null;
  const sh = /^91/.test(id) ? null : shares[id];
  return { id, name: name || (d && d.name) || id, px, pct: pct == null || !isFinite(pct) ? null : pct, ex, money: money || 0, cap: sh && last ? sh * last / 1e5 : null };  // 億
}
async function heatBase() {
  const [I, S, day, dayFile, N] = await Promise.all([Mk.load('ind'), Mk.load('shares').catch(() => ({ s: {} })), Mk.dayMap(), Mk.load('day'), Mk.load('notice').catch(() => ({}))]);
  const exSet = new Set((N.exdiv || []).filter(x => x[0] === dayFile.date).map(x => x[1]));
  return { ind: I.s, shares: S.s, sharesDate: S.date, day, dayDate: dayFile.date, dayYmd: dayFile.date.replace(/-/g, ''), exSet };
}
const heatSec = (id, ind) => /^00/.test(id) ? 'etf' : HEAT_OF[ind[id]] || 'etc';

function heatWeights(rows, mode, floor) {
  // 沒有市值可比的（ETF、DR、興櫃）給中位數大小
  const raw = r => mode === 'money' ? r.money : (/^00/.test(r.id) || !r.cap) ? null : mode === 'cap' ? r.cap : Math.sqrt(r.cap);
  const vals = rows.map(raw).filter(v => v > 0).sort((a, b) => a - b);
  const mid = vals.length ? vals[vals.length >> 1] : 1, mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 1;
  const min = mean * floor;
  rows.forEach(r => { const v = raw(r); r.w = Math.max(min, v == null ? mid : v); });
}

function heatTile(r, x, y, w, h) {
  const W = w - 1, H = h - 1;
  if (W < 2 || H < 2) return '';
  const nm = String(r.name).replace(/\*|-KY|-DR/g, '');
  const units = [...nm].reduce((s, c) => s + (c.charCodeAt(0) > 255 ? 1 : 0.6), 0);
  let fs = Math.min((W - 2) / units, H / 2.6, 26), label = nm, html = '', two = 0;
  if (fs < 12 && nm.length > 2) {   // 一行放不下 → 折兩行（比代號好認）
    const f2 = Math.min((W - 1) / Math.ceil(units / 2), H / 2.4, 14);
    if (f2 >= 12) { two = 2; fs = f2; }
    else if (W >= 13 && nm.length <= 4 && units === nm.length && H >= nm.length * 14) { two = nm.length; fs = 12; }   // 很窄但夠高 → 直排
  }
  if (fs < 12) { label = r.id; fs = 12; if (W < r.id.length * 7 + 1 || H < 14) label = ''; }
  if (label) {
    fs = Math.floor(fs);
    let left = H - fs * 1.15 * (two || 1), ps = Math.max(12, Math.min(16, Math.floor(fs * 0.75)));
    let pt = r.ex ? '除息' : r.pct == null ? '—' : heatPct(r.pct);
    if (pt.length * ps * 0.6 > W - 2) { ps = 12; if (r.pct != null) pt = heatPct(r.pct, 1); }
    if (pt.length * ps * 0.6 > W - 1) pt = pt.replace('%', '');
    const showPct = left >= ps * 1.15 && pt.length * ps * 0.6 <= W;
    if (showPct) left -= ps * 1.15;
    const showId = !two && label !== r.id && showPct && left >= 16 && W >= 44;
    html = `<b style="font-size:${fs}px${two ? `;white-space:normal;word-break:break-all;text-align:center;width:${(two > 2 ? 1 : Math.ceil(units / 2)) * fs + 1}px` : ''}">${mkEsc(label)}</b>${showId ? `<i>${r.id}</i>` : ''}${showPct ? `<span style="font-size:${ps}px">${pt}</span>` : ''}`;
  }
  return `<div class="hm-t" data-id="${r.id}" title="${mkEsc(r.name)}（${r.id}）${r.pct == null ? '' : heatPct(r.pct)}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${W.toFixed(1)}px;height:${H.toFixed(1)}px;background:${heatColor(r.pct)}">${html}</div>`;
}

// secs＝[{key, name, pct, extra, rows}]；回傳整張圖的 HTML
function heatDraw(secs, W, H, tapHead) {
  secs = secs.filter(s => s.rows.length);
  secs.forEach(s => { s.rows.sort((a, b) => b.w - a.w); s.sum = s.rows.reduce((t, r) => t + r.w, 0); });
  secs.sort((a, b) => (a.key === 'etf') - (b.key === 'etf') || b.sum - a.sum);
  const total = secs.reduce((t, s) => t + s.sum, 0);
  // 產業標題列會吃掉一點高度：先排一次，把標題面積補回去再排，方塊大小才不會被標題壓縮
  let areas = secs.map(s => s.sum / total * W * H), rects = [];
  for (let k = 0; k < 3; k++) {
    rects = heatSquarify(areas, 0, 0, W, H);
    const head = rects.map(r => r[2] * HEAT.HEAD), K = Math.max(0.2, 1 - head.reduce((a, b) => a + b, 0) / (W * H));
    areas = secs.map((s, i) => s.sum / total * W * H * K + head[i]);
  }
  let html = '';
  secs.forEach((s, i) => {
    const [x, y, w, h] = rects[i], iw = w - 2, ih = h - HEAT.HEAD - 2;
    const cls = s.pct == null ? '' : signClass(s.pct);
    const need = heatPct(s.pct || 0, 1).length * 7 + 5;   // 標題放不下：先縮成兩個字，再不行就不寫漲跌
    const sn = s.name.length * 12 + need > iw ? s.name.slice(0, 2) : s.name;
    const pct = s.pct == null || sn.length * 12 + need > iw + 2 ? '' : ` <span class="${cls}">${heatPct(s.pct, w > 100 ? 2 : 1)}</span>`;
    html += `<div class="hm-h" ${tapHead ? `data-sec="${s.key}"` : ''} style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${iw.toFixed(1)}px">${sn}${pct}${s.extra && w > 215 ? `<span class="dim">　${s.extra}</span>` : ''}</div>`;
    heatSquarify(s.rows.map(r => r.w), x, y + HEAT.HEAD, iw, ih).forEach((c, j) => { html += heatTile(s.rows[j], c[0], c[1], c[2], c[3]); });
  });
  return `<div class="hm-map" style="width:${W}px;height:${H}px">${html}</div>`;
}

function heatFoot(note) {
  const m = heatSize();
  return `<div class="hm-foot"><div class="hm-seg">大小 ${HEAT_SIZES.map(([v, l]) => `<button class="range-btn${v === m ? ' active' : ''}" data-hsize="${v}">${l}</button>`).join('')}</div>
    <div class="hm-lg">${[-5, -2.5, -1, 0, 1, 2.5, 5].map(p => `<span style="background:${heatColor(p)}">${p > 0 ? '+' : ''}${p}%</span>`).join('')}</div>
    <div class="hm-note">${note}</div></div>`;
}
const heatCount = rows => {
  const u = rows.filter(r => r.pct > 0).length, d = rows.filter(r => r.pct < 0).length, n = rows.filter(r => r.pct == null).length;
  return `<b class="up">${u} 漲</b> <b class="down">${d} 跌</b>${rows.length - u - d - n ? ` ${rows.length - u - d - n} 平` : ''}${n ? ` <span class="dim">${n} 檔無報價</span>` : ''}`;
};
const heatSizeNote = () => ({ sqrt: '方塊大小＝市值開根號（縮小差距），不是真實比例', cap: '方塊大小＝真實市值比例', money: '方塊大小＝今天成交值' }[heatSize()]);

// ---------------------------------------------------------------- ① 首頁自選
const heatOn = () => heatGet('wl_view', 'list') === 'heat';
let heatWlSeq = 0;
async function heatWatch() {
  const on = heatOn(), box = $('#wl-heat'), btn = $('#wl-view');
  if (!box) return;
  $('#screen-home').classList.toggle('hm-on', on);
  if (btn && btn.dataset.on !== String(on)) { btn.dataset.on = on; btn.innerHTML = icon(on ? 'list' : 'heat'); btn.setAttribute('aria-label', on ? '換回清單' : '換成熱力圖'); }
  if (!on) { if (box.innerHTML) box.innerHTML = ''; return; }
  if (!homeActive() || !groups) return;   // 開 App 最早那一刻分組還沒讀好，等 renderWatchlist 再畫
  const byId = new Map(getWatchlist().map(s => [s.stock_id, s]));
  const list = activeGroup().ids.map(id => byId.get(id)).filter(Boolean);
  if (!list.length) { heatWlSeq++; box.innerHTML = ''; $('#screen-home').classList.remove('hm-on'); return; }  // 空清單：顯示清單那邊的引導
  const seq = ++heatWlSeq;
  let B;
  try { B = await heatBase(); } catch (e) { if (seq === heatWlSeq && !box.querySelector('.hm-map')) box.innerHTML = `<div class="error-msg can-retry">熱力圖暫時讀不到（${errText(e)}），可以先看清單</div>`; return; }
  if (seq !== heatWlSeq || !heatOn()) return;
  const Q = Backend.quotePeek(list) || {};
  const q = {};
  let asOf = B.dayYmd;
  for (const s of list) {
    const x = Q[s.stock_id];
    if (!x || x.price == null || !x.date) continue;
    q[s.stock_id] = { px: x.price, pct: x.changePercent, money: (x.turnover || 0) / 1e6, ymd: String(x.date) };
    if (String(x.date) > asOf) asOf = String(x.date);
  }
  const rows = list.map(s => heatRow(s.stock_id, s.stock_name, q[s.stock_id], B.day.get(s.stock_id), B.dayYmd, asOf, B.exSet, B.shares));
  heatWeights(rows, heatSize(), heatSize() === 'sqrt' ? 0.45 : 0.06);
  const G = new Map();
  rows.forEach(r => { const k = heatSec(r.id, B.ind); if (!G.has(k)) G.set(k, []); G.get(k).push(r); });
  const secs = [...G].map(([key, rs]) => {
    const v = rs.filter(r => r.pct != null);
    return { key, name: HEAT_NAME[key], rows: rs, pct: v.length ? v.reduce((t, r) => t + r.pct, 0) / v.length : null };
  });
  const W = Math.floor(Math.min(box.clientWidth || 360, 900)) - 12;
  const H = Math.max(240, Math.round((rows.length * 3900 + secs.length * 1300) / W));
  const map = heatDraw(secs, W, Math.min(H, 2400), false);
  box.innerHTML = `<div class="hm-sum">${heatCount(rows)}<span class="dim">　${asOf.slice(4, 6)}/${asOf.slice(6)}・點方塊看個股</span></div>${map}` +
    heatFoot(`${heatSizeNote()}${heatSize() === 'sqrt' ? '，太小的放大到看得見' : ''}；ETF、沒有市值資料的用中間大小。產業漲跌＝你自選裡那幾檔的平均。紅漲綠跌，只描述今天漲跌，不是買賣建議。`);
  HEAT.wl = secs.flatMap(s => s.rows).map(r => ({ stock_id: r.id, stock_name: (byId.get(r.id) || {}).stock_name || r.name }));
}

// ---------------------------------------------------------------- ② 全市場（排行選股 →「▦熱力圖」）
let heatExtra = { at: 0, q: {} };  // 即時報價只涵蓋成交值前 700 檔，畫得到但不在裡面的另外補
async function heatMarket() {
  showScreen('screen-rank');
  paintRankBars();
  const box = $('#rk-list'), sum = $('#rk-summary'), seq = ++Rank.seq;
  if (!box.querySelector('.hm-map')) box.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const B = await heatBase();
    if (!Object.keys(B.shares).length) throw new Error('市值資料抓不到');
    const q = {};
    let asOf = B.dayYmd, last = '', liveErr = false;
    const put = (id, x) => { q[id] = x; if (x.ymd > asOf) asOf = x.ymd; };
    try {
      (await Mk.live()).forEach((x, id) => {
        const ymd = String(x.date).replace(/-/g, '');
        put(id, { px: x.close, pct: x.pct, money: x.money, ymd });
        if (ymd + x.time > last) last = ymd + x.time;
      });
    } catch (e) { liveErr = true; }
    const ids = [...B.day.keys()].filter(id => !/^(00|91)/.test(id) && B.shares[id]);
    const make = () => ids.map(id => Object.assign(heatRow(id, null, q[id], B.day.get(id), B.dayYmd, asOf, B.exSet, B.shares), { sec: heatSec(id, B.ind) }));
    const zoom = Rank.heatSec && HEAT_NAME[Rank.heatSec] ? Rank.heatSec : null;
    const pick = all => all.filter(r => r.cap && (!zoom || r.sec === zoom)).sort((a, b) => b.cap - a.cap).slice(0, zoom ? HEAT.ZOOM : HEAT.TOP);
    let all = make(), show = pick(all);
    if (!liveErr) {
      if (Date.now() - heatExtra.at > 2e4) heatExtra = { at: Date.now(), q: {} };
      const need = show.filter(r => !q[r.id] && !(r.id in heatExtra.q)).map(r => r.id);
      if (need.length) {
        const m = await cnyesQuotes(need.map(id => ({ stock_id: id }))).catch(() => ({}));
        need.forEach(id => { heatExtra.q[id] = m[id] || null; });
      }
      let add = false;
      for (const [id, x] of Object.entries(heatExtra.q)) if (x && !q[id]) { put(id, { px: x.price, pct: x.changePercent, money: (x.turnover || 0) / 1e6, ymd: x.date }); add = true; }
      if (add) { all = make(); show = pick(all); }
    }
    if (seq !== Rank.seq || Rank.cat !== 'heat') return;
    heatWeights(show, heatSize(), 0);
    // 產業漲跌＝昨日市值加權（全部有當天報價的成分股）
    const agg = f => { let w = 0, s = 0; for (const r of all) if (r.cap && r.pct != null && f(r)) { const c = r.cap / (1 + r.pct / 100); w += c; s += c * r.pct; } return w ? s / w : null; };
    const secs = (zoom ? [zoom] : HEAT_SECTORS.map(s => s[0])).map(key => {
      const x = key === 'semi' ? agg(r => r.sec === 'semi' && r.id !== '2330') : null;
      return { key, name: HEAT_NAME[key], rows: show.filter(r => r.sec === key), pct: agg(r => r.sec === key), extra: x == null ? '' : `不含台積電 ${heatPct(x)}` };
    });
    const W = Math.floor(Math.min(box.clientWidth || 360, 900)) - 12, H = Math.round(zoom ? Math.max(300, Math.min(W * 1.5, show.length * 3600 / W)) : Math.max(480, W > 600 ? W * 0.7 : W * 1.85));
    const capAll = all.reduce((t, r) => t + (r.cap || 0), 0), tsm = all.find(r => r.id === '2330');
    const day = `${asOf.slice(4, 6)}/${asOf.slice(6)}`;
    const when = liveErr ? `⚠︎ 即時報價抓不到，收盤 ${B.dayDate.slice(5).replace('-', '/')}` : twMarketOpen() ? `即時 ${last.slice(8, 13)}` : `收盤 ${day}`;
    sum.innerHTML = `${zoom ? `<button class="range-btn" data-hback="1">‹ 全部</button><b>${HEAT_NAME[zoom]}</b>` : ''}<span>市值前 ${show.length} 大：${heatCount(show)}</span><span>${when}</span>${zoom ? '' : '<span>點產業名稱放大</span>'}`;
    box.innerHTML = heatDraw(secs, W, H, !zoom) +
      heatFoot(`${heatSizeNote()}${tsm && tsm.cap && capAll ? `；台積電實際占全部市值約 ${(tsm.cap / capAll * 100).toFixed(0)}%` : ''}。產業漲跌＝市值加權（含沒畫出來的成分股），跟「類股」頁用成交值加權不同。灰色「—」＝當天沒有報價。不含 ETF、DR；市值用集保股數${B.sharesDate ? `（${B.sharesDate.slice(5).replace('-', '/')}）` : ''}估算。紅漲綠跌，只描述今天漲跌，不是資金流向或買賣建議。`);
    HEAT.mk = secs.filter(s => s.rows.length).flatMap(s => s.rows).map(r => ({ stock_id: r.id, stock_name: r.name }));
  } catch (e) {
    if (seq === Rank.seq) box.innerHTML = `<div class="error-msg can-retry">熱力圖暫時讀不到（${errText(e)}）</div>`;
  }
}

(() => {
  // 首頁：切換鈕放在分頁列右邊（⋯ 前面），熱力圖容器放在清單後面；清單 DOM 不動，只用 CSS 藏起來
  const wl = $('#watchlist'), menu = $('#btn-group-menu');
  if (wl && menu) {
    const box = document.createElement('div');
    box.id = 'wl-heat';
    wl.parentNode.insertBefore(box, wl.nextSibling);
    const btn = document.createElement('button');
    btn.id = 'wl-view'; btn.className = 'gb-ic'; btn.type = 'button';
    menu.parentNode.insertBefore(btn, menu);
    btn.addEventListener('click', () => { heatSet('wl_view', heatOn() ? 'list' : 'heat'); heatWatch(); });
    box.addEventListener('click', e => {
      const z = e.target.closest('[data-hsize]');
      if (z) { heatSet('heat_size', z.dataset.hsize); heatWatch(); return; }
      const t = e.target.closest('.hm-t');
      if (!t) return;
      const s = (HEAT.wl || []).find(x => x.stock_id === t.dataset.id);
      if (s) { navStocks = HEAT.wl.slice(); openStock(s); }
    });
    const _rw = renderWatchlist;
    renderWatchlist = function () { const p = _rw.apply(this, arguments); heatWatch(); return p; };  // eslint-disable-line no-global-assign
    const _pq = paintWatchlistQuotes;
    paintWatchlistQuotes = async function () { const r = await _pq.apply(this, arguments); if (heatOn()) heatWatch(); return r; };  // eslint-disable-line no-global-assign
    heatWatch();
  }

  // 排行
  const _or = openRank;
  openRank = function () {  // eslint-disable-line no-global-assign
    const heat = Rank.cat === 'heat';
    $('#screen-rank').classList.toggle('hm-rank', heat);
    if (!heat) return _or.apply(this, arguments);
    const quad = $('#rk-quad'); if (quad) quad.hidden = true;
    return heatMarket();
  };
  const top = () => { const sc = $('#screen-rank .pf-scroll'); if (sc) sc.scrollTop = 0; };
  const back = () => { Rank.heatSec = null; $('#rk-list').innerHTML = ''; top(); openRank(); };
  $('#rk-cat').addEventListener('click', () => { Rank.heatSec = null; }, true);
  $('#rk-summary').addEventListener('click', e => { if (e.target.closest('[data-hback]')) back(); });
  $('#btn-rk-back').addEventListener('click', e => { if (Rank.cat === 'heat' && Rank.heatSec) { e.stopImmediatePropagation(); back(); } }, true);
  $('#rk-list').addEventListener('click', e => {
    if (Rank.cat !== 'heat') return;
    const z = e.target.closest('[data-hsize]');
    if (z) { heatSet('heat_size', z.dataset.hsize); openRank(); return; }
    const h = e.target.closest('[data-sec]');
    if (h) { Rank.heatSec = h.dataset.sec; $('#rk-list').innerHTML = ''; top(); openRank(); return; }
    const t = e.target.closest('.hm-t');
    const s = t && (HEAT.mk || []).find(x => x.stock_id === t.dataset.id);
    if (!s) return;
    const sc = $('#screen-rank .pf-scroll');
    Rank.scroll = sc ? sc.scrollTop : 0;
    Rank.fromRank = true;   // 返回鍵沿用排行原本的處理：回到熱力圖（放大的產業也保留）
    navStocks = HEAT.mk.slice();
    openStock(s);
  });
  let rw = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth === rw) return;   // 手機網址列收合只變高度，不重畫
    rw = innerWidth;
    if (homeActive()) heatWatch(); else if (mkActive('#screen-rank') && Rank.cat === 'heat') openRank();
  });
})();
