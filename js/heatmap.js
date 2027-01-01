// 熱力圖（2026-12-22，前端 v141；許願池 change「自選、整個市場變成這樣的閱讀方式」，截圖＝美股熱力圖）
// 兩個地方共用：①首頁自選清單（分頁列右邊「▦ 熱力圖／☰ 清單」，localStorage.wl_view='heat'）②排行選股的「▦熱力圖」分類（全市場）
// 2027-01-01（v155）：全市場預設畫全部上市櫃普通股（約 1,950 檔、20 區），可切「前100」（localStorage.heat_rng='top'）。
//   全部模式：寬高都 ≥28px 才寫字；有字的格子＝開個股，沒字的＝放大那個產業（放大後畫該產業全部）。盤中不在 Mk.live（前 700 檔）裡的由 heatFill 分小批補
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
// 全部模式的 20 區（鍵都用 a_ 開頭，跟上面 12 區分開）
const HEAT_ALL = [
  ['a_semi', '半導體', ['24']], ['a_part', '電子零組件', ['28']], ['a_pc', '電腦週邊', ['25']], ['a_elec', '其他電子', ['31']], ['a_net', '通信網路', ['27']],
  ['a_opto', '光電', ['26']], ['a_dist', '通路商', ['29']], ['a_soft', '資訊軟體', ['30', '34', '36']], ['a_fin', '金融', ['17']], ['a_bio', '生技', ['22']],
  ['a_mach', '電機綠能', ['05', '06', '35']], ['a_plas', '塑化油電', ['03', '21', '23']], ['a_ship', '航運', ['15']], ['a_steel', '鋼鐵', ['10']], ['a_car', '汽車橡膠', ['11', '12']],
  ['a_build', '營建建材', ['01', '08', '14']], ['a_food', '食品', ['02']], ['a_tex', '紡織造紙', ['04', '09']], ['a_life', '生活消費', ['16', '18', '32', '37', '38']], ['a_etc', '其他', []],
];
const HEAT_NAME = Object.fromEntries([...HEAT_SECTORS, ...HEAT_ALL].map(s => [s[0], s[1]]));
const HEAT_OF = {}, HEAT_AOF = {};
HEAT_SECTORS.forEach(([k, , codes]) => codes.forEach(c => { HEAT_OF[c] = k; }));
HEAT_ALL.forEach(([k, , codes]) => codes.forEach(c => { HEAT_AOF[c] = k; }));
const HEAT_SIZES = [['sqrt', '縮小差距'], ['cap', '真實市值'], ['money', '成交值']];
const heatGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const heatSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const heatSize = () => { const v = heatGet('heat_size', 'sqrt'); return HEAT_SIZES.some(x => x[0] === v) ? v : 'sqrt'; };
const heatAll = () => heatGet('heat_rng', 'all') !== 'top';
const heatPct = p => { const t = p.toFixed(1).replace('-0.0', '0.0'); return `${p > 0 && t !== '0.0' ? '+' : ''}${t}%`; };  // 一律一位小數；放不下就不寫（不拿掉 %）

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
    if (pct == null && exSet.has(id)) ex = true;   // 2026-12-26 起收盤檔的漲跌已經跟參考價比；算不出來的才是空的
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

function heatTile(r, x, y, w, h, min = 0) {
  const W = w - 1, H = h - 1;
  if (W < 2 || H < 2) return '';
  if (W < min || H < min) return `<div class="hm-t" data-id="${r.id}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${W.toFixed(1)}px;height:${H.toFixed(1)}px;background:${heatColor(r.pct)}"></div>`;
  const nm = String(r.name).replace(/\*|-KY|-DR/g, '');
  const units = [...nm].reduce((s, c) => s + (c.charCodeAt(0) > 255 ? 1 : 0.6), 0);
  let fs = Math.min((W - 2) / units, H / 2.6, 26), label = nm, html = '', two = 0;
  if (fs < 12 && nm.length > 2) {   // 一行放不下 → 折兩行（比代號好認）
    const f2 = Math.min((W - 1) / Math.ceil(units / 2), H / 2.4, 14);
    if (f2 >= 12) { two = 2; fs = f2; }
    else if (W >= 13 && nm.length <= 4 && units === nm.length && H >= nm.length * 14) { two = nm.length; fs = 12; }   // 很窄但夠高 → 直排
  }
  let st = '';
  if (fs < 12) {   // 2026-12-26：放不下全名 → 前兩個字（原本退成代號，看不出是哪一檔）
    fs = 12;
    const s2 = [...nm].slice(0, 2).join('');
    if (W >= units * 12 + 1 && H >= 14) label = nm;
    else if (W >= 25 && H >= 14) label = s2;
    else if (W >= 13 && H >= 28) { label = s2; two = 2; st = ';white-space:normal;width:13px;text-align:center'; }
    else label = '';
  }
  if (label) {
    fs = Math.floor(fs);
    let left = H - fs * 1.15 * (two || 1), ps = Math.max(12, Math.min(16, Math.floor(fs * 0.75)));
    let pt = r.ex ? '除息' : r.pct == null ? '—' : heatPct(r.pct);
    if (pt.length * ps * 0.6 > W - 2) ps = 12;
    const showPct = left >= ps * 1.15 && pt.length * ps * 0.6 <= W;
    if (showPct) left -= ps * 1.15;
    const showId = !two && label === nm && showPct && left >= 16 && W >= 44;
    html = `<b style="font-size:${fs}px${st || !two ? st : `;white-space:normal;word-break:break-all;text-align:center;width:${(two > 2 ? 1 : Math.ceil(units / 2)) * fs + 1}px`}">${mkEsc(label)}</b>${showId ? `<i>${r.id}</i>` : ''}${showPct ? `<span style="font-size:${ps}px">${pt}</span>` : ''}`;
  }
  return `<div class="hm-t" data-id="${r.id}" title="${mkEsc(r.name)}（${r.id}）${r.pct == null ? '' : heatPct(r.pct)}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${W.toFixed(1)}px;height:${H.toFixed(1)}px;background:${heatColor(r.pct)}">${html}</div>`;
}

// 產業標題
function heatHead(s, rect, tapHead) {
  const [x, y, w] = rect, iw = w - 2;
  const cls = s.pct == null ? '' : signClass(+s.pct.toFixed(1)) === 'flat' ? 'dim' : signClass(+s.pct.toFixed(1));
  const need = heatPct(s.pct || 0).length * 7 + 5 + (tapHead ? 13 : 0);   // 標題放不下：先縮成兩個字，再不行就不寫漲跌
  const sn = s.name.length * 12 + need > iw ? s.name.slice(0, 2) : s.name;
  const pct = s.pct == null || sn.length * 12 + need > iw + 2 ? '' : ` <span class="${cls}">${heatPct(s.pct)}</span>`;
  return `<div class="hm-h" ${tapHead ? `data-sec="${s.key}" role="button"` : ''} style="left:${x.toFixed(1)}px;top:${(tapHead ? y - 3 : y).toFixed(1)}px;width:${iw.toFixed(1)}px">${sn}${pct}${tapHead && sn.length * 12 + (pct ? need : 14) <= iw ? '<u></u>' : ''}${s.extra && w > 235 ? `<span class="dim">　${s.extra}</span>` : ''}</div>`;
}

// secs＝[{key, name, pct, extra, rows}]；回傳整張圖的 HTML。lay＝記下每格的位置，之後背景更新只換有變的格子
function heatDraw(secs, W, H, tapHead, min = 0, lay = null) {
  const HD = tapHead ? 22 : HEAT.HEAD;  // 點得到的標題高一點（感應區再往上下各多 3px）
  secs = secs.filter(s => s.rows.length);
  secs.forEach(s => { s.rows.sort((a, b) => b.w - a.w); s.sum = s.rows.reduce((t, r) => t + r.w, 0); });
  secs.sort((a, b) => (a.key === 'etf') - (b.key === 'etf') || b.sum - a.sum);
  const total = secs.reduce((t, s) => t + s.sum, 0);
  // 產業標題列會吃掉一點高度：先排一次，把標題面積補回去再排，方塊大小才不會被標題壓縮
  let areas = secs.map(s => s.sum / total * W * H), rects = [];
  for (let k = 0; k < 3; k++) {
    rects = heatSquarify(areas, 0, 0, W, H);
    const head = rects.map(r => r[2] * HD), K = Math.max(0.2, 1 - head.reduce((a, b) => a + b, 0) / (W * H));
    areas = secs.map((s, i) => s.sum / total * W * H * K + head[i]);
  }
  let html = '';
  secs.forEach((s, i) => {
    const [x, y, w, h] = rects[i], iw = w - 2, ih = h - HD - 2;
    if (lay) lay.secs.push([s.key, rects[i]]);
    html += heatHead(s, rects[i], tapHead);
    heatSquarify(s.rows.map(r => r.w), x, y + HD, iw, ih).forEach((c, j) => { const r = s.rows[j], t = heatTile(r, c[0], c[1], c[2], c[3], min); html += t; if (lay && t) lay.geo.set(r.id, { c, sec: s.key, sig: heatSig(r) }); });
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
// 即時報價（Mk.live）只有成交值前 700 檔和自選；要畫的其他股票由這裡補：每批 50、同時最多 4 批。第一次全補，之後每次只更新最舊的 5 批。
// 鉅亨是非公開 API，一次問太多會拒絕（連自選報價一起壞）→ 失敗就停一下，連續失敗停更久，舊的數字先留著。離開這頁就停。
const HF = { date: '', q: new Map(), busy: false, bad: 0, until: 0 };
const heatHere = () => !document.hidden && mkActive('#screen-rank') && Rank.cat === 'heat';
async function heatFill(ids) {
  if (HF.busy || Date.now() < HF.until || !ids.length) return;
  const open = twMarketOpen(), now = Date.now(), never = ids.filter(id => !HF.q.has(id)), date = HF.date;
  const at = id => HF.q.get(id).at;
  const todo = never.length ? never : open ? ids.filter(id => now - at(id) > 9e4).sort((a, b) => at(a) - at(b)).slice(0, 250) : ids.filter(id => !HF.q.get(id).post);  // 收盤後補完一輪就不再問
  if (!todo.length) return;
  const chunks = [];
  for (let i = 0; i < todo.length; i += 50) chunks.push(todo.slice(i, i + 50));
  HF.busy = true;
  let fails = 0, got = 0;
  const one = async c => {
    for (let k = 0; k < 2; k++) {
      try {
        const data = await cnyesGet('/v2/quote/quotes/' + c.map(cnyesSym).join(','), 8000), m = {};
        for (const d of data || []) {
          if (!d['200010'] || d['6'] == null || !d['200007']) continue;
          const t = twTime(d['200007']), id = d['200010'], rf = exRef(id, t.date, d['21']);
          m[id] = { px: d['6'], pct: rf ? (d['6'] - rf) / rf * 100 : rf === 0 ? null : d['56'], money: (d['200067'] || 0) / 1e6, ymd: t.ymd };
        }
        if (HF.date === date) c.forEach(id => HF.q.set(id, { at: Date.now(), post: !open, x: m[id] || null }));
        got++; return;
      } catch (e) { if (!k) await new Promise(r => setTimeout(r, 1000)); }
    }
    fails++;
  };
  try {
    for (let i = 0; i < chunks.length && heatHere() && fails < 3; i += 4) {
      if (i) await new Promise(r => setTimeout(r, 250));
      await Promise.all(chunks.slice(i, i + 4).map(one));
    }
  } finally { HF.busy = false; }
  if (fails) { HF.bad++; HF.until = Date.now() + (fails >= 3 ? Math.min(3e5, 6e4 * 2 ** (HF.bad - 1)) : 15e3); } else HF.bad = 0;
  if (((got && (never.length || !open)) || (fails && never.length)) && heatHere()) openRank({ soft: true });   // 平常輪流更新的等下一次 20 秒再畫，不要一輪接一輪
}

// 漲停／跌停：從漲跌 % 推回參考價、對到檔位，再照規定算漲跌停價，收盤（或現價）剛好等於才算。用 1/100 元的整數算
const heatTick = c => (c < 1000 ? 1 : c < 5000 ? 5 : c < 10000 ? 10 : c < 50000 ? 50 : c < 100000 ? 100 : 500);
function heatLimit(r) {
  if (r.px == null || r.pct == null || Math.abs(r.pct) < 8) return 0;
  const p = Math.round(r.px * 100), b0 = p / (1 + r.pct / 100), bt = heatTick(b0), base = Math.round(b0 / bt) * bt;
  if (r.pct > 0) { const m = Math.floor(base * 11 / 10); return p === Math.floor(m / heatTick(m)) * heatTick(m) ? 1 : 0; }
  const m = Math.ceil(base * 9 / 10); return p === Math.ceil(m / heatTick(m)) * heatTick(m) ? -1 : 0;
}
const heatSig = r => `${heatColor(r.pct)}|${r.ex ? 'x' : r.pct == null ? '' : heatPct(r.pct)}`;
const heatOps = () => (HEAT_NAME[Rank.heatSec] ? '' : `<div class="rk-s">${[['all', '全部'], ['top', '前100']].map(([v, l]) => `<button type="button" class="${(v === 'all') === heatAll() ? 'on' : ''}" data-hrng="${v}">${l}</button>`).join('')}</div>`) +
  `<div class="rk-s">${HEAT_SIZES.map(([v, l]) => `<button type="button" class="${v === heatSize() ? 'on' : ''}" data-hsize="${v}">${l}</button>`).join('')}</div>`;
async function heatMarket(seq, soft) {
  const box = $('#rk-list'), zoom = HEAT_NAME[Rank.heatSec] ? Rank.heatSec : null, key = rkKey(), full = zoom ? zoom.startsWith('a_') : heatAll();
  if (!soft && box.dataset.key !== key) { if (box.querySelector('.hm-map')) box.classList.add('busy'); else { box.innerHTML = '<div class="rk-sk"><i class="big"></i></div>'; rkBar({ left: '&nbsp;' }); } }
  try {
    const [B, P] = await Promise.all([heatBase(), rkPrices()]);
    if (!Object.keys(B.shares).length) throw new Error('市值資料抓不到');
    const q = {}, L = P.live;
    let asOf = B.dayYmd;
    if (L) {
      L.forEach((x, id) => { q[id] = { px: x.close, pct: x.pct, money: x.money, ymd: x.date.replace(/-/g, '') }; });
      asOf = L.date.replace(/-/g, '');
      if (HF.date !== asOf) { HF.date = asOf; HF.q = new Map(); }
      HF.q.forEach((e, id) => { if (e.x && !q[id]) q[id] = e.x; });
    }
    const ids = [...B.day.keys()].filter(id => !/^(00|91)/.test(id) && B.shares[id]);
    const all = ids.map(id => Object.assign(heatRow(id, null, q[id], B.day.get(id), B.dayYmd, asOf, B.exSet, B.shares), { sec: full ? HEAT_AOF[B.ind[id]] || 'a_etc' : heatSec(id, B.ind) }));
    let show = all.filter(r => r.cap && (!zoom || r.sec === zoom));
    if (!full) show = show.sort((a, b) => b.cap - a.cap).slice(0, zoom ? HEAT.ZOOM : HEAT.TOP);
    if (seq !== Rank.seq || Rank.cat !== 'heat') return;
    if (soft && rkHold()) { clearTimeout(Rank.later); Rank.later = setTimeout(() => { if (heatHere()) openRank({ soft: true }); }, 2500); return; }
    const miss = L ? show.filter(r => !L.has(r.id)).map(r => r.id) : [], wait = miss.filter(id => !HF.q.has(id)).length;
    // 產業漲跌＝昨日市值加權（全部有當天報價的成分股）
    const agg = f => { let w = 0, s = 0; for (const r of all) if (r.cap && r.pct != null && f(r)) { const c = r.cap / (1 + r.pct / 100); w += c; s += c * r.pct; } return w ? s / w : null; };
    const capAll = all.reduce((t, r) => t + (r.cap || 0), 0), tsm = all.find(r => r.id === '2330');
    const secs = (zoom ? [zoom] : (full ? HEAT_ALL : HEAT_SECTORS).map(s => s[0])).map(k => {
      const x = /semi$/.test(k) ? agg(r => r.sec === k && r.id !== '2330') : null;
      const share = zoom && capAll ? `占全市場市值 ${(all.reduce((t, r) => t + (r.sec === k && r.cap || 0), 0) / capAll * 100).toFixed(1)}%` : '';
      return { key: k, name: HEAT_NAME[k], rows: show.filter(r => r.sec === k), pct: agg(r => r.sec === k), extra: [x == null ? '' : `不含台積電 ${heatPct(x)}`, share].filter(Boolean).join('・') };
    });
    const W = Math.floor(Math.min(box.clientWidth || 360, 900)) - 32, n = show.length, min = full && !zoom ? 28 : 0;
    const H = Math.round(full ? (zoom ? Math.max(300, n * 2400 / W) : Math.max(700, 1200 * 343 / W)) : zoom ? Math.max(300, Math.min(W * 1.5, n * 3600 / W)) : Math.max(480, W > 600 ? W * 0.7 : W * 1.85));
    const got = wait ? show.filter(r => r.pct != null || HF.q.has(r.id) || L.has(r.id)) : show;   // 還在補的不算「無報價」
    const up = show.filter(r => heatLimit(r) > 0).length, dn = show.filter(r => heatLimit(r) < 0).length;
    rkBar({ left: `<b>${heatCount(got)}</b>`, right: P.txt, warn: P.warn });
    const sum = `漲停 <b class="up">${up}</b>　跌停 <b class="down">${dn}</b>　<span class="dim">${wait ? `還有 ${numFmt(wait)} 檔${HF.until > Date.now() ? '沒抓到，等一下再試' : '報價補抓中'}` : full && !zoom ? '點小格＝放大產業' : `${n} 檔`}</span>`;
    // 背景更新：版面 5 分鐘內不重排，只換顏色或數字有變的格子（1,900 多格整片重畫會卡，手指下的格子也會跑掉）
    const lk = [key, full, heatSize(), W, n].join('|'), old = HEAT.lay, map = box.querySelector('.hm-map');
    if (soft && old && map && old.map === map && old.k === lk && Date.now() - old.at < 3e5) {
      const byId = new Map(show.map(r => [r.id, r])), S = Object.fromEntries(secs.map(s => [s.key, s]));
      for (const el of [...map.children]) {
        const t = el.dataset.id, g = t && old.geo.get(t), r = g && byId.get(t);
        if (!r || g.sig === heatSig(r)) continue;
        g.sig = heatSig(r); el.outerHTML = heatTile(r, ...g.c, min);
      }
      const hs = map.querySelectorAll('.hm-h');
      old.secs.forEach(([k, rect], i) => { if (hs[i] && S[k]) hs[i].outerHTML = heatHead(S[k], rect, !zoom); });
      box.querySelector('.hm-sum').innerHTML = sum;
      Rank.at = Date.now();
    } else {
      heatWeights(show, heatSize(), full && zoom ? (heatSize() === 'sqrt' ? 0.45 : 0.06) : 0);
      const lay = { k: lk, at: Date.now(), geo: new Map(), secs: [] };
      const html = heatDraw(secs, W, H, !zoom, min, lay);
      const what = full ? (zoom ? `${HEAT_NAME[zoom]}全部 ${n} 檔${heatSize() === 'sqrt' ? '，太小的已放大' : ''}。` : `上市櫃全部 ${numFmt(n)} 檔。`) : `市值前 ${n} 大。`;
      box.innerHTML = `<div class="hm-sum">${sum}</div>${html}<div class="hm-foot"><div class="hm-lg">${[-5, -2.5, -1, 0, 1, 2.5, 5].map(p => `<span style="background:${heatColor(p)}">${p > 0 ? '+' : ''}${p}%</span>`).join('')}</div><div class="hm-note">${what}${heatSizeNote()}${heatSize() === 'sqrt' ? '，也不等於對大盤的影響' : full && !zoom ? '，太小的看不到' : ''}。</div></div>`;
      lay.map = box.querySelector('.hm-map'); HEAT.lay = lay;
      box.dataset.key = key; box.dataset.cat = 'heat'; box.classList.remove('busy');
      Rank.at = Date.now();
      HEAT.mk = secs.filter(s => s.rows.length).flatMap(s => s.rows).map(r => ({ stock_id: r.id, stock_name: r.name }));
    }
    Rank.res = { rows: [], extra: `${tsm && tsm.cap && capAll ? `台積電占全部市值約 ${(tsm.cap / capAll * 100).toFixed(0)}%，照真實比例畫，其他股票會小到看不見，所以預設縮小差距；小型股一片紅，不代表大盤大漲。` : ''}產業漲跌＝用市值加權（包含沒畫出來的），跟「族群」頁用成交值加權不同。灰色「—」＝當天沒有成交或沒有報價。漲停、跌停是用股價推算的，盤中打開過的看不出來。盤中成交值前 700 檔約 20 秒更新，其他的約 2 分鐘輪一圈。不含 ETF、DR；市值用集保股數${B.sharesDate ? `（${mdTxt(B.sharesDate)}）` : ''}估算。` };
    if (miss.length) heatFill(miss);
  } catch (e) {
    if (seq !== Rank.seq || (soft && box.querySelector('.hm-map'))) return;
    console.warn('熱力圖', e);
    box.classList.remove('busy'); box.dataset.key = ''; Rank.res = null;
    rkBar({ left: '&nbsp;' });
    failLine(box, '熱力圖', () => openRank());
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

  // 排行：點產業名稱放大、點格子看個股（大小切換、返回在 rank.js）
  $('#rk-list').addEventListener('click', e => {
    if (Rank.cat !== 'heat') return;
    const h = e.target.closest('[data-sec]');
    const zoomTo = k => { Rank.heatScroll = rkScroll().scrollTop; Rank.heatSec = k; rkScroll().scrollTop = 0; openRank(); };
    if (h) return zoomTo(h.dataset.sec);
    const t = e.target.closest('.hm-t'), g = t && !Rank.heatSec && heatAll() && !t.firstElementChild && HEAT.lay && HEAT.lay.geo.get(t.dataset.id);
    if (g) return zoomTo(g.sec);   // 全部模式：沒字的小格按不準 → 放大那個產業
    if (t && (HEAT.mk || []).some(x => x.stock_id === t.dataset.id)) rkOpen(t.dataset.id, HEAT.mk);
  });
  let rw = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth === rw) return;   // 手機網址列收合只變高度，不重畫
    rw = innerWidth;
    if (homeActive()) heatWatch(); else if (mkActive('#screen-rank') && Rank.cat === 'heat') openRank();
  });
})();
