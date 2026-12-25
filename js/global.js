// 國際（2026-11-21；2026-12-26 整頁重做）：六格總覽 → 選到的那一個（報價＋走勢／K 線）→ 各市場清單。
// 鉅亨（手機直連）：台指期 TWF:*、指數 GI:*、美股與 ADR USS:*、匯率 FX:*。美股期貨鉅亨沒有 → 快速後端 action=yspark／ychart（Yahoo）。
// 規矩：①抓不到新報價時，不寫「休市」「收盤」，只寫「停在幾點」②早盤、夜盤、休市都看鉅亨報價裡附的時段（800003），時鐘只是輔助
//       ③整頁高度固定：切換商品、走勢／K 線、出錯，下面的清單都不會跳
const GLB_TX = 'TWF:TXF:FUTURES', GLB_TWD = 'FX:USDTWD:FOREX', GLB_IX = 'GI:IXIC:INDEX', GLB_NK = 'GI:NKY:INDEX', GLB_MU = 'USS:MU:STOCK';
const GLB = { timer: null, sel: GLB_TX, chart: null, rt: null, q: {}, ys: {}, ss: {}, kc: {}, tp: {}, seq: 0, txWant: null, kl: null };
const GLB_TW = [['TWS:TSE01:INDEX', '加權指數'], ['TWS:OTC01:INDEX', '櫃買指數'], [GLB_TX, '台指期'], ['TWF:MXF:FUTURES', '小台指期']];
const GLB_US = [['GI:DJI:INDEX', '道瓊'], ['GI:INX:INDEX', 'S&P 500'], [GLB_IX, '那斯達克'], ['GI:NDX:INDEX', '那斯達克 100'], ['GI:SOX:INDEX', '費城半導體'], [GLB_MU, '美光'], ['USS:NVDA:STOCK', '輝達']];
const GLB_FUT = [['YM=F', '道瓊期'], ['ES=F', 'S&P 500 期'], ['NQ=F', '那斯達克 100 期'], ['RTY=F', '羅素 2000 期']];
const GLB_AS = [[GLB_NK, '日經 225'], ['GI:KOSPI:INDEX', '韓國 KOSPI'], ['GI:SSEC:INDEX', '上證指數'], ['GI:HSI:INDEX', '恆生指數']];
// ADR：美股代號、台股代號、1 股 ADR＝幾股台股
const GLB_ADR = [['USS:TSM:STOCK', '2330', 5, '台積電'], ['USS:UMC:STOCK', '2303', 5, '聯電'], ['USS:ASX:STOCK', '3711', 2, '日月光投控'], ['USS:CHT:STOCK', '2412', 10, '中華電']];
// 匯率：代號、名稱、小數位、漲的意思、跌的意思。美元指數鉅亨沒有即時資料，沒放
const GLB_FX = [
  [GLB_TWD, '美元/台幣', 3, '台幣貶值', '台幣升值'], ['FX:USDJPY:FOREX', '美元/日圓', 2, '日圓貶值', '日圓升值'],
  ['FX:JPYTWD:FOREX', '日圓/台幣', 4, '日圓變貴', '日圓變便宜'], ['FX:EURUSD:FOREX', '歐元/美元', 4, '歐元升值', '歐元貶值'],
  ['FX:USDCNH:FOREX', '美元/離岸人民幣', 4, '人民幣貶值', '人民幣升值'], ['FX:USDKRW:FOREX', '美元/韓元', 2, '韓元貶值', '韓元升值'],
];
const GLB_G = [['tw', '台股', GLB_TW], ['us', '美股', GLB_US], ['fut', '美股期', GLB_FUT], ['as', '亞股', GLB_AS], ['fx', '匯率', GLB_FX], ['adr', 'ADR', GLB_ADR.map(a => [a[0], a[3] + ' ADR'])]];
const GLB_NAME = new Map(GLB_G.flatMap(g => g[2].map(x => [x[0], x[1]])));
const glbGrpOf = k => (GLB_G.find(g => g[2].some(x => x[0] === k)) || GLB_G[0])[0];
GLB.mode = ['rt', '5', 'D', 'W'].includes(localStorage.glb_mode) ? localStorage.glb_mode : 'rt';
GLB.grp = GLB_G.some(g => g[0] === localStorage.glb_grp) ? localStorage.glb_grp : 'us';

const glbIsFx = k => k.startsWith('FX:'), glbIsTx = k => k.startsWith('TWF:'), glbIsFut = k => k.endsWith('=F');
const glbNow = () => Date.now() / 1000;
const glbHM = sec => new Date((sec + 28800) * 1000).toISOString().slice(11, 16);
const glbYmd = sec => new Date((sec + 28800) * 1000).toISOString().slice(0, 10);
const glbDec = k => glbIsTx(k) || k === 'YM=F' ? 0 : k === 'RTY=F' ? 1 : glbIsFx(k) ? ((GLB_FX.find(f => f[0] === k) || [])[2] ?? 4) : 2;
const glbAxDec = (k, v) => v < 1000 ? glbDec(k) : 0;                    // 開高低昨收、圖右邊的刻度：上千點的指數不寫小數
const glbSg = (v, d) => { const x = Number(v.toFixed(d)); return x ? (x > 0 ? '+' : '') + numFmt(x, d) : ''; };  // 四捨五入後是 0 就不寫
const glbPct = p => { const x = Number(p.toFixed(2)); return (x > 0 ? '+' : '') + x.toFixed(2) + '%'; };
const glbTwd = v => numFmt(v, v >= 500 ? 0 : v >= 100 ? 1 : 2);  // ADR 換算成台幣：跟台股報價差不多的位數
const glbCls = p => p == null ? '' : signClass(Number(p.toFixed(2)));

// ---------------------------------------------------------------- 各市場現在有沒有在交易
// 當地時間（分鐘；超過 1440＝跨到隔天）。用當地時區算，夏令時間不用另外處理
const GLB_MK = {
  tw: ['Asia/Taipei', [[540, 811]]], tx: ['Asia/Taipei', [[525, 826], [900, 1741]]], twd: ['Asia/Taipei', [[540, 720], [840, 961]]], us: ['America/New_York', [[570, 961]]],
  jp: ['Asia/Tokyo', [[540, 690], [750, 931]]], kr: ['Asia/Seoul', [[540, 931]]], cn: ['Asia/Shanghai', [[570, 690], [780, 901]]], hk: ['Asia/Hong_Kong', [[570, 720], [780, 970]]],
};
const glbMkt = k => k.startsWith('TWS:') ? 'tw' : glbIsTx(k) ? 'tx' : k === GLB_TWD ? 'twd' : glbIsFx(k) || glbIsFut(k) ? null : ({ [GLB_NK]: 'jp', 'GI:KOSPI:INDEX': 'kr', 'GI:SSEC:INDEX': 'cn', 'GI:HSI:INDEX': 'hk' })[k] || 'us';
const glbDtf = {};
function glbLocal(tz, ms = Date.now()) {
  const f = glbDtf[tz] || (glbDtf[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
  const p = {}; for (const x of f.formatToParts(ms)) p[x.type] = x.value;
  return { d: `${p.year}-${p.month}-${p.day}`, w: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), m: +p.hour * 60 + +p.minute };
}
const glbNy = ms => glbLocal('America/New_York', ms);
// 現在在不在交易時段：1＝在、0.5＝午休、0＝不在
function glbClock(mk) {
  const [tz, ss] = GLB_MK[mk], n = glbLocal(tz), wk = d => d >= 1 && d <= 5;
  if (mk === 'us') return wk(n.w) && !glbUsOff(n.d) && n.m >= 570 && n.m < glbUsEnd(n.d) ? 1 : 0;
  let closed = false;  // 首頁已經發現今天台股休市
  try { closed = (mk === 'tw' || mk === 'tx') && localStorage.tw_closed_day === n.d.replace(/-/g, ''); } catch (e) {}
  if (ss.some(([a, b]) => (!closed && wk(n.w) && n.m >= a && n.m < b) || (b > 1440 && wk((n.w + 6) % 7) && n.m + 1440 < b))) return 1;
  return mk !== 'tx' && ss.length > 1 && wk(n.w) && n.m >= ss[0][1] && n.m < ss[1][0] ? 0.5 : 0;
}
// 這個報價是不是「停在盤尾」（分辨收盤價，還是盤中斷掉的舊價）
function glbEnded(k, t) {
  const mk = glbMkt(k);
  if (!mk) return false;
  const [tz, ss] = GLB_MK[mk], n = glbLocal(tz, t * 1000);
  return (mk === 'us' ? [[570, glbUsEnd(n.d)]] : ss).some(([, b]) => { const m = b > 1440 && n.m < 600 ? n.m + 1440 : n.m; return m >= b - 20 && m <= b + 90; });
}
const glbFresh = k => { const a = glbIsFut(k) ? GLB.ysOk : GLB.qOk; return !!a && Date.now() - a < 180000; };  // 3 分鐘內真的有抓到
function glbState(k, q) {  // open 交易中／rest 午休／shut 收盤或休市／old 抓不到新的，不知道
  if (!q || !q.t) return '';
  const mk = glbMkt(k), age = glbNow() - q.t, c = mk ? glbClock(mk) : 1;
  if (c === 1 && age < (glbIsFut(k) ? 2400 : 1200)) return 'open';
  if (c === 0.5 && age < 3 * 3600) return 'rest';
  if (glbFresh(k)) return 'shut';
  return c !== 1 && glbEnded(k, q.t) ? 'shut' : 'old';
}
// 「10:11」（交易中）／「午休」／「13:33 收盤」（今天）／「12/24 收盤」（美股用美國日期、夜盤用開盤那天）／「停在 12/23 23:00」
function glbWhen(k, q) {
  const s = glbState(k, q), mk = glbMkt(k);
  if (!s) return '';
  if (s === 'open') return glbHM(q.t);
  if (s === 'rest') return '午休';
  let t = q.t;
  const today = glbYmd(t) === glbYmd(glbNow()), full = today ? glbHM(t) : `${mdTxt(glbYmd(t))} ${glbHM(t)}`;
  if (s === 'old') return `停在 ${full}`;
  if (glbIsFx(k) && k !== GLB_TWD) return full;
  if (today) {
    if (mk === 'us') { const n = glbNy(t * 1000), e = glbUsEnd(n.d) - (glbUsEnd(n.d) === 961 ? 1 : 0); if (n.m > e) t -= (n.m - e) * 60; }  // 指數收盤後還會跳一下：寫收盤那一刻
    return `${glbHM(t)} 收盤`;
  }
  return `${mdTxt(mk === 'us' || glbIsFut(k) ? glbNy(t * 1000).d : glbYmd(glbIsTx(k) && glbSessType(t) === 'night' ? t - 6 * 3600 : t))} 收盤`;
}
// 紐約證交所休市日（含週末順延、耶穌受難日），避免休市那天還寫「美股 22:30 開盤」
function glbUsOff(ymd) {
  const [y, m, d] = ymd.split('-').map(Number), w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(), nth = Math.ceil(d / 7);
  const fix = (mm, dd) => { const wd = new Date(Date.UTC(y, mm - 1, dd)).getUTCDay(), t = new Date(Date.UTC(y, mm - 1, dd + (wd === 6 ? -1 : wd === 0 ? 1 : 0))); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
  if ((m === 1 && d <= 2 && !(new Date(Date.UTC(y, 0, 1)).getUTCDay() === 6) && fix(1, 1)) || fix(6, 19) || fix(7, 4) || fix(12, 25)) return true;
  if (w === 1 && ((m === 1 && nth === 3) || (m === 2 && nth === 3) || (m === 5 && d > 24) || (m === 9 && nth === 1))) return true;
  if (w === 4 && m === 11 && nth === 4) return true;
  if (w !== 5 || m < 3 || m > 4) return false;
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return new Date(Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1) - 2 * 864e5).toISOString().slice(0, 10) === ymd;
}
// 收盤時間（紐約分鐘）：平常 16:00；感恩節隔天、7/3、12/24 只到 13:00
function glbUsEnd(ymd) {
  const [y, m, d] = ymd.split('-').map(Number), D = new Date(Date.UTC(y, m - 1, d));
  return (m === 12 && d === 24) || (m === 7 && d === 3) || (m === 11 && D.getUTCDay() === 5 && glbUsOff(new Date(D - 864e5).toISOString().slice(0, 10))) ? 780 : 961;
}
// 標題下面那行：台股、美股現在怎樣；沒開就寫什麼時候開。沒抓到新報價就改成橘字，點了重試
function glbNowHtml() {
  const tx = GLB.q[GLB_TX], us = GLB.q[GLB_IX], now = glbNow(), day0 = glbYmd(now);
  if (GLB.again) return '<span>重新抓取中…</span>';
  if (GLB.fail) { const a = GLB.qAt ? GLB.qAt / 1000 : 0; return `<button type="button" class="g-bad">${a ? `沒更新，停在 ${glbYmd(a) === day0 ? '' : mdTxt(glbYmd(a)) + ' '}${glbHM(a)}` : '報價抓不到'}<b>重試</b></button>`; }
  if (!tx || !us || !glbFresh(GLB_TX)) return '';
  const on = t => `<span>${glbDot('open')}${t}</span>`, off = t => `<span>${t}</span>`, at = (t, nm) => off(`${nm} ${glbYmd(t) === day0 ? glbHM(t) : mdTxt(glbYmd(t))} 開盤`);
  let a;
  if (glbState(GLB_TX, tx) === 'open') a = on(glbSessType(tx.t) === 'night' ? '夜盤交易中' : glbClock('tw') === 1 ? '台股盤中' : '台指期交易中');
  else {
    const ses = (tx.ses || []).filter(x => x && x[1] > now), nx = ses.map(x => x[0]).filter(t => t > now).sort((x, y) => x - y)[0], m = glbLocal('Asia/Taipei').m;
    if (ses.some(x => x[0] <= now)) a = off(glbSessType(now) === 'night' ? '夜盤剛開始' : '台股剛開盤');
    else if (nx) a = glbSessType(nx) === 'night' ? off(`夜盤 ${glbHM(nx)} 開始`) : at(glbYmd(nx) === day0 ? nx + 900 : nx, '台股');  // 期貨 08:45，現貨 09:00
    else a = off(glbYmd(tx.t) === day0 && m >= 825 && m < 905 ? '夜盤 15:00 開始' : '台股休市');
  }
  let b;
  if (glbState(GLB_IX, us) === 'open') b = on('美股交易中');
  else if (glbClock('us') === 1) b = off(glbNy().m < 600 ? '美股剛開盤' : '美股休市');
  else for (let i = 0; i < 8 && !b; i++) {
    const n = glbNy(), ms = Date.now() + (i * 1440 + 570 - n.m) * 60000, x = glbNy(ms + (570 - glbNy(ms).m) * 60000);
    if ((i || n.m < 570) && x.w >= 1 && x.w <= 5 && !glbUsOff(x.d)) b = at(Math.floor((ms + (570 - glbNy(ms).m) * 60000) / 60000) * 60, '美股');
  }
  return a + (b || off('美股休市'));
}

// ---------------------------------------------------------------- 抓資料
// 鉅亨和快速後端（美股期）各抓各的、誰先到先畫，一邊慢不會拖住另一邊。失敗先等 1.5 秒再試一次；成功的存手機（localStorage.glb_q）
async function glbRetry(fn) {
  try { return await fn(8000); } catch (e) { await new Promise(r => setTimeout(r, 1500)); return fn(12000); }
}
function glbLoadCache() {
  const ok = x => x && typeof x === 'object' && !Array.isArray(x), num = Number.isFinite;
  const good = o => Object.fromEntries(Object.entries(o).filter(([, x]) => ok(x) && num(x.price) && num(x.t) && (x.pts === undefined || Array.isArray(x.pts))));  // 存壞的就不用
  try {
    const c = JSON.parse(localStorage.glb_q || 'null');
    if (!ok(c)) return;
    if (ok(c.q) && !Object.keys(GLB.q).length) { GLB.q = good(c.q); GLB.qAt = num(c.at) ? c.at : 0; }
    if (ok(c.ys) && !Object.keys(GLB.ys).length) GLB.ys = good(c.ys);
  } catch (e) {}
}
const glbSave = () => { try { localStorage.glb_q = JSON.stringify({ at: GLB.qAt, q: GLB.q, ys: GLB.ys }); } catch (e) {} };
async function glbBack(q, ms) {  // 快速後端
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const j = await (await fetch(`${FAST_URL}?${q}`, { signal: ctl.signal, cache: 'no-store' })).json(); if (j.status !== 200) throw new Error(j.error || 'backend'); return j.data; } finally { clearTimeout(t); }
}
function glbPut(k, d) {
  if (!d || d['6'] == null || !d['200007']) return;
  const q = { price: d['6'], prev: d['21'], t: d['200007'], o: d['19'], h: d['12'], l: d['13'], vol: d['200013'], amt: d['200067'], ses: d['800003'] }, old = GLB.q[k];
  if (!old || !(old.t > q.t)) GLB.q[k] = q;   // 鉅亨各台伺服器新舊不一：舊的不蓋新的
}
const GLB_SYMS = [...GLB_TW, ...GLB_US, ...GLB_AS, ...GLB_ADR, ...GLB_FX].map(x => x[0]).concat(GLB_ADR.map(a => `TWS:${a[1]}:STOCK`));
// 同一種還沒回來就不重複問（連按重試也只有一個請求）
function glbOnce(key, fn) {
  const p = GLB[key];
  if (p && Date.now() - p.at < 25000) return p.p;
  const o = GLB[key] = { at: Date.now() };
  return o.p = fn().finally(() => { if (GLB[key] === o) GLB[key] = null; glbPaint(); });
}
const glbGetCn = () => glbOnce('busyQ', async () => {
  try {
    const got = await glbRetry(ms => cnyesGet('/v2/quote/quotes/' + GLB_SYMS.join(','), ms)) || [];
    for (const d of got) { const k = GLB_SYMS.find(s => s.split(':')[1] === String(d['200010'])); if (k) glbPut(k, d); }
    if (!got.length) throw new Error('empty');
    GLB.qAt = GLB.qOk = Date.now(); GLB.fail = 0;
    glbSave(); glbTwdVol();
  } catch (e) { GLB.fail = 1; glbLoadCache(); }
  GLB.qTried = true;
});
const glbGetYs = () => glbOnce('busyY', async () => {
  const first = !GLB.ysTried;
  try {
    const y = await glbBack(`action=yspark&s=${encodeURIComponent(GLB_FUT.map(f => f[0]).join(','))}`, 8000);
    if (y && Object.keys(y).length) { GLB.ys = y; GLB.ysOk = Date.now(); glbFutPrev(); glbSave(); }
  } catch (e) {}
  GLB.ysTried = true;
  if (first && glbIsFut(GLB.sel) && GLB.mode === 'rt' && glbOn()) glbDraw();
});
// 台幣成交量：日 K 最後一根的量（美元），10 分鐘抓一次，失敗就不顯示
function glbTwdVol() {
  if (GLB.fxVolAt && Date.now() - GLB.fxVolAt < 600000) return;
  GLB.fxVolAt = Date.now();
  const now = Math.floor(glbNow());
  cnyesGet(`/v1/charting/history?resolution=D&symbol=${GLB_TWD}&from=${now}&to=${now - 86400 * 10}`, 8000).then(d => {
    if (d && d.t && d.t.length && d.v && d.v[0]) { GLB.fxVol = { d: twTime(d.t[0]).date, v: d.v[0] }; glbPaint(); }
  }).catch(() => {});
}
// 美股期貨收盤後（週末、假日、每天 06:00～07:00），Yahoo 給的「前收」會變成這一盤自己的收盤 → 漲跌永遠是 0。
// 改用日 K 的前一根收盤；還沒查到之前漲跌寫「—」，不寫假的 0%。一盤只查一次（localStorage.glb_fp）。
const glbFutDay = t => glbNy((t + 6 * 3600) * 1000).d;  // 紐約 18:00 起算下一個交易日
function glbFutPrev() {
  let c = {};
  try { c = JSON.parse(localStorage.glb_fp || '{}') || {}; } catch (e) {}
  for (const [k] of GLB_FUT) {
    const y = GLB.ys[k];
    if (!y || glbState(k, y) === 'open') continue;
    const d = glbFutDay(y.t), hit = c[k];
    if (hit && hit[0] === d) { y.prev = hit[1]; continue; }
    y.prev = null;
    if (GLB['fp' + k] && Date.now() - GLB['fp' + k] < 120000) continue;
    GLB['fp' + k] = Date.now();
    glbKRows(k, 'D').then(rows => {
      const p = rows.filter(r => r.date < d).pop();
      if (!p) return;
      try { const a = JSON.parse(localStorage.glb_fp || '{}') || {}; a[k] = [d, p.close]; localStorage.glb_fp = JSON.stringify(a); } catch (e) {}
      if (GLB.ys[k] && glbFutDay(GLB.ys[k].t) === d) GLB.ys[k].prev = p.close;
      glbPaint();
      if (GLB.sel === k && GLB.mode === 'rt' && glbOn()) glbDraw();
    }).catch(() => {});
  }
}
function glbQuote(k) {
  const q = glbIsFut(k) ? GLB.ys[k] : GLB.q[k];
  if (!q || q.price == null) return null;
  const chg = q.prev != null ? q.price - q.prev : null;
  return Object.assign({}, q, { chg, pct: q.prev ? chg / q.prev * 100 : null });
}

// ---------------------------------------------------------------- 畫面：總覽六格、清單
// 第三格：早上看昨晚的那斯達克；下午 3 點後（夜盤）美股還沒開 → 換成期貨。第六格：日股開盤時看日經，其他時間看美光。
// 正在看的那一個不會自己換掉。
function glbTiles() {
  const m = glbLocal('Asia/Taipei').m, S = GLB.sel, st = k => glbState(k, glbIsFut(k) ? GLB.ys[k] : GLB.q[k]);
  const nq = S === 'NQ=F' || (S !== GLB_IX && m >= 900 && st(GLB_IX) !== 'open' && st('NQ=F') === 'open');
  const nk = S === GLB_NK || (S !== GLB_MU && ['open', 'rest'].includes(st(GLB_NK)));
  return [[GLB_TX, '台指期'], ['GI:SOX:INDEX', '費城半導體'], nq ? ['NQ=F', '那斯達克期'] : [GLB_IX, '那斯達克'], ['USS:TSM:STOCK', '台積電 ADR'], [GLB_TWD, '美元/台幣'], nk ? [GLB_NK, '日經 225'] : [GLB_MU, '美光']];
}
const glbDot = s => s === 'open' ? '<i class="g-dot"></i>' : '';
const glbTxName = q => q && q.t ? (glbSessType(q.t) === 'night' ? '夜盤' : '早盤') : '';
function glbTile([k, nm]) {
  const q = glbQuote(k), s = glbState(k, q);
  return `<button type="button" class="gt${GLB.sel === k ? ' on' : ''}" data-k="${k}"><span>${k === GLB_TX && q ? `台指${glbTxName(q)}` : nm}${glbDot(s)}</span><b class="${q ? glbCls(q.pct) : ''}">${q && q.pct != null ? glbPct(q.pct) : '—'}</b><small>${q ? numFmt(q.price, glbDec(k)) : '&nbsp;'}</small></button>`;
}
const glbFxTxt = (k, pct) => { const f = GLB_FX.find(x => x[0] === k), c = glbCls(pct); return c === 'up' ? f[3] : c === 'down' ? f[4] : '持平'; };
function glbSub(k, q) {
  const s = glbState(k, q), when = glbDot(s) + glbWhen(k, q);
  if (glbIsTx(k)) return `${when}　${glbTxName(q)}`;
  if (glbIsFx(k)) return `${when}　${glbFxTxt(k, q.pct)}`;
  const a = glbAdr(k, q);
  return a ? `${s === 'old' ? when + '　' : glbDot(s)}換算 ${glbTwd(a.twd)}${a.tw ? `　台股 ${glbTwd(a.tw)}` : ''}${a.prem == null ? '' : `　${glbPrem(a.prem)}`}` : when;
}
const glbPrem = p => Math.abs(p) < 0.05 ? '一樣' : `${p > 0 ? '貴' : '便宜'} ${Math.abs(p).toFixed(1)}%`;
function glbAdr(k, q) {
  const x = GLB_ADR.find(a => a[0] === k), fx = GLB.q[GLB_TWD], l = x && GLB.q[`TWS:${x[1]}:STOCK`];
  if (!x || !fx || !fx.price) return null;
  const twd = q.price * fx.price / x[2];
  return { twd, tw: l && l.price, prem: l && l.price ? (twd / l.price - 1) * 100 : null };
}
function glbRow([k, nm]) {
  const q = glbQuote(k), dec = glbDec(k);
  if (!q) return `<button type="button" class="glb-row" data-k="${k}"><span class="gr-l"><b>${nm}</b><small>${(glbIsFut(k) ? GLB.ysTried : GLB.qTried) ? '暫時沒有報價' : '載入中…'}</small></span><span class="gr-r"><b class="dim">—</b></span></button>`;
  const c = glbCls(q.pct);
  return `<button type="button" class="glb-row${GLB.sel === k ? ' on' : ''}" data-k="${k}"><span class="gr-l"><b>${nm}</b><small>${glbSub(k, q)}</small></span>
    <span class="gr-r"><b>${numFmt(q.price, dec)}</b><small class="${c}">${q.pct == null ? '—' : `<span>${glbSg(q.chg, dec)}</span><i>${glbPct(q.pct)}</i>`}</small></span></button>`;
}
// 一格一格比對，有變才換（整片重建會讓正在按的那一格失效）
function glbPatch(box, htmls, sig) {
  if (box.dataset.sig !== sig || box.children.length !== htmls.length) { box.dataset.sig = sig; box.innerHTML = htmls.join(''); [...box.children].forEach((e, i) => { e._h = htmls[i]; }); return; }
  htmls.forEach((h, i) => { const e = box.children[i]; if (e._h === h) return; const t = document.createElement('template'); t.innerHTML = h; const n = t.content.firstElementChild; e.className = n.className; e.dataset.k = n.dataset.k; e.innerHTML = n.innerHTML; e._h = h; });
}
const glbHtml = (el, h) => { if (el._h !== h) { el._h = h; el.innerHTML = h; } };
function glbPaint() {
  if (!$('#glb-body')) return;
  glbHtml($('#glb-now'), glbNowHtml());
  glbPatch($('#glb-tiles'), glbTiles().map(glbTile), 't');
  const g = GLB_G.find(x => x[0] === GLB.grp);
  $$('#glb-grp button').forEach(b => { b.classList.toggle('active', b.dataset.g === g[0]); });
  glbPatch($('#glb-body'), g[2].map(glbRow), g[0]);
  glbHero();
}

// ---------------------------------------------------------------- 選到的那一個：報價
// 台指期分早盤／夜盤。鉅亨 1 分資料只給「現在這一盤」→ 每抓到一盤就存手機（localStorage.glb_ss_TXF_day／_night），切到另一盤時拿存的來畫。
const glbSessType = t => { const h = new Date((t + 28800) * 1000).getUTCHours(); return h >= 14 || h < 6 ? 'night' : 'day'; };
function glbTxCache(k, type, val) {
  const key = `glb_ss_${k.split(':')[1]}_${type}`;
  if (val === undefined) { try { const c = JSON.parse(localStorage[key] || 'null'); return c && Number.isFinite(c.start) && Array.isArray(c.bars) && c.bars.length && c.bars.every(b => Array.isArray(b) && b.slice(0, 5).every(Number.isFinite)) ? c : null; } catch (e) { return null; } }
  try { localStorage[key] = JSON.stringify(val); } catch (e) {}
}
// 現在是早盤還是夜盤：剛抓到報價就看報價時間；沒抓到就看時鐘（夜裡剛打開時，手機裡的舊報價可能還是早盤的）
function glbNowType(k) {
  const q = GLB.q[k];
  if (!glbFresh(k) && glbClock('tx') === 1) return glbSessType(glbNow());
  return q && q.t ? glbSessType(q.t) : 'night';
}
function glbCur(k) {  // 已經抓到、而且是現在這一盤的走勢
  const c = GLB.ss[k];
  return c && (!glbIsTx(k) || (c.type === glbNowType(k) && glbNow() - c.start < 4 * 86400)) ? c : null;
}
// 這一盤有沒有存到收盤：早盤 13:45、夜盤 05:00
const glbWhole = s => { const n = glbLocal('Asia/Taipei', s.bars[s.bars.length - 1][0] * 1000).m; return s.type === 'day' ? n >= 812 && n < 900 : n >= 287 && n < 480; };
// 想看的那一盤：{live:true}＝現在這盤；{live:false}＝存在手機的另一盤；{missing}＝沒存到（或存的是更早以前的，不能拿來充數）
function glbShown(k) {
  const q = GLB.q[k], now = glbNowType(k), cur = glbCur(k), want = GLB.mode === 'rt' ? GLB.txWant : null;
  if (!want || want === now) return cur ? Object.assign({ live: true }, cur) : { type: now, live: true, wait: true };
  const c = glbTxCache(k, want), ymd = glbYmd((cur ? cur.start : q && q.t || glbNow()) - 6 * 3600);
  const ok = c && (want === 'day' ? glbYmd(c.start) === ymd : q && c.ref === q.prev);
  return ok ? Object.assign({ live: false, whole: glbWhole(c), ymd }, c) : { type: want, missing: true, ymd };
}
// 沒存到早盤時，漲跌用日 K 算（前一個交易日的收盤）
function glbTxPrev(k, ymd) {
  const id = `${k}|${ymd}`;
  if (GLB.tp[id] !== undefined) return GLB.tp[id];
  GLB.tp[id] = null;
  glbKRows(k, 'D').then(rows => { const i = rows.findIndex(r => r.date === ymd); if (i > 0) { GLB.tp[id] = rows[i - 1].close; glbHero(); } }).catch(() => { delete GLB.tp[id]; });
  return null;
}
function glbHero() {
  const box = $('#glb-hero'), k = GLB.sel, tx = glbIsTx(k), rt = GLB.mode === 'rt', dec = glbDec(k), q = glbQuote(k), sh = tx ? glbShown(k) : null, type = sh ? sh.type : '';
  let st = q, when = q ? glbDot(glbState(k, q)) + glbWhen(k, q) : '';
  if (sh && !sh.live) {
    const day = type === 'day', B = sh.bars, set = day && q && q.prev != null ? q.prev : null, md = mdTxt(sh.missing ? sh.ymd : glbYmd(sh.start));
    if (sh.missing) { st = set == null ? null : { price: set, prev: glbTxPrev(k, sh.ymd) }; when = st ? `${md} 結算` : ''; }  // 沒存到：至少知道早盤的結算價
    else {
      const last = B[B.length - 1];
      st = { price: sh.whole ? last[4] : set ?? last[4], prev: sh.ref, o: B[0][1] };
      if (sh.whole) Object.assign(st, { h: Math.max(...B.map(b => b[2])), l: Math.min(...B.map(b => b[3])), vol: B.reduce((a, b) => a + (b[5] || 0), 0) });
      when = sh.whole ? `${md} 收盤` : set != null ? `${md} 結算` : `只存到 ${glbHM(last[0])}`;
    }
    if (st) { st.chg = st.prev == null ? null : st.price - st.prev; st.pct = st.prev ? st.chg / st.prev * 100 : null; }
  }
  // 標題右邊：量或成交金額；大字右邊：這個數字代表什麼
  let side = '', note = '';
  if (st && tx) {
    if (st.vol) side = `量 ${numFmt(st.vol)} 口`;
    const tw = GLB.q['TWS:TSE01:INDEX'], a = sh.live && type === 'day' && tw && glbYmd(tw.t) === glbYmd(q.t) ? [glbState(k, q), glbState('TWS:TSE01:INDEX', tw)] : [];
    if (a[0] && a[0] === a[1] && a[0] !== 'old') { const d = Math.round(q.price - tw.price); note = d ? `比加權${d > 0 ? '高' : '低'} ${numFmt(Math.abs(d))} 點` : ''; }  // 期現貨價差：兩邊都在跑、或都收了才能比
  } else if (st && k.startsWith('TWS:') && st.amt) side = `成交 ${numFmt(st.amt / 1e8)} 億`;
  else if (st && glbIsFx(k)) { note = glbFxTxt(k, st.pct); if (k === GLB_TWD && GLB.fxVol && GLB.fxVol.d === glbYmd(st.t)) side = `成交 ${numFmt(GLB.fxVol.v / 1e8, 1)} 億美元`; }
  else if (st) { const a = glbAdr(k, st); if (a && a.prem != null) note = `比台股${glbPrem(a.prem)}`; }
  const f = v => numFmt(v, dec), f2 = v => numFmt(v, glbAxDec(k, v)), c = v => !st || st.prev == null ? '' : signClass(v - st.prev), part = (t, v, cl) => v == null ? '' : `<span>${t} <b class="${cl}">${f2(v)}</b></span>`;
  const line = !rt && GLB.kl ? GLB.kl : st ? part('開', st.o, c(st.o)) + part('高', st.h, c(st.h)) + part('低', st.l, c(st.l)) + part(tx ? (type === 'night' ? '早盤結算' : '昨結算') : '昨收', st.prev, '') : '';
  const ses = !tx ? '' : rt ? `<i class="g-ses">${[['day', '早盤'], ['night', '夜盤']].map(([v, l]) => `<button type="button" data-s="${v}" class="${v === type ? 'on' : ''}">${l}</button>`).join('')}</i>` : `<i class="g-sn">${type === 'night' ? '夜盤' : '早盤'}</i>`;
  glbHtml(box, `<div class="ans"><div class="ans-t"><b>${GLB_NAME.get(k)}</b>${ses}<span>${side}</span><span>${when}</span></div>
    <div class="ans-n ${st ? glbCls(st.pct) : ''}">${st ? f(st.price) : '<span class="dim">—</span>'}${st && st.pct != null ? `<small>${glbSg(st.chg, dec)}</small><small>${glbPct(st.pct)}</small>` : ''}<small class="g-side">${note}</small></div><div class="ans-s">${line || '&nbsp;'}</div></div>`);
  $$('#glb-mode button').forEach(b => b.classList.toggle('active', b.dataset.v === GLB.mode));
}

// ---------------------------------------------------------------- 走勢（1 分）
const glbHasVol = k => glbIsTx(k) || k.startsWith('USS:');
async function glbLoadSess(k) {
  const now = Math.floor(glbNow());
  const d = await glbRetry(ms => cnyesGet(`/v1/charting/history?resolution=1&symbol=${k}&from=${now}&to=${now - 86400 * 4}&quote=1`, ms));
  let bars = [];
  for (let i = (d.t || []).length - 1; i >= 0; i--) if (d.c[i] != null) bars.push([d.t[i], d.o[i] ?? d.c[i], d.h[i] ?? d.c[i], d.l[i] ?? d.c[i], d.c[i], d.v ? d.v[i] || 0 : 0]);
  if (!bars.length) throw new Error('no bars');
  bars = bars.slice(glbLastSess(k, bars.map(b => b[0])));
  const first = bars[0][0], last = bars[bars.length - 1][0];
  // 交易時段（橫軸鋪滿用）：有午休的市場一天兩段，整天都要算進來
  const seg = (d.session || []).map(x => x.value || x).filter(v => v && v[1] > first - 60 && v[0] < first + 20 * 3600 && (!glbIsTx(k) || (v[0] <= last && v[1] >= first)));
  const q = GLB.q[k], ref = (d.quote && d.quote['21']) ?? (q && q.prev) ?? bars[0][1];
  const o = { type: glbSessType(first), start: seg.length ? seg[0][0] : first, seg, ref, bars, at: Date.now() };
  GLB.ss[k] = o;
  if (glbIsTx(k)) glbTxCache(k, o.type, o);
}
// 最後一個交易時段從第幾筆開始：中間斷超過 3 小時就切開（日本、中國、香港的午休不到 2 小時）。24 小時的匯率假日成交很稀疏，直接取最近一天
function glbLastSess(k, ts) {
  if (glbIsFx(k) && k !== GLB_TWD) return ts.findIndex(t => t > ts[ts.length - 1] - 86400);
  for (let i = ts.length - 1; i > 0; i--) if (ts[i] - ts[i - 1] > 3 * 3600) return i;
  return 0;
}
const glbMsg = (el, html, retry) => { if (el._msg === html && el.querySelector('.g-none')) return; disposeChart(el); GLB.rt = GLB.chart = null; el._msg = html; el.innerHTML = `<div class="g-none">${html}${retry ? '<button type="button" data-go="retry">重試</button>' : ''}</div>`; };
// 走勢圖：同一盤只更新資料、不重建（原本每分鐘整張重畫，會閃一下、按著看的十字線也不見）
function glbRtChart(el, id, k, o) {
  const dec = glbDec(k), ax = glbAxDec(k, o.ref), live = GLB.rt && GLB.rt.id === id && GLB.rt.ref === o.ref && el.contains(GLB.rt.lab);
  const pts = o.pts, base = o.ref;
  let R = GLB.rt;
  if (!live) {
    el.innerHTML = ''; el._msg = '';
    const chart = makeChart(el, { ...STATIC_CHART, timeScale: { borderColor: 'rgba(255,255,255,0.1)', timeVisible: true, secondsVisible: false, minBarSpacing: 0.05 } });
    const line = chart.addSeries(LightweightCharts.BaselineSeries, {
      baseValue: { type: 'price', price: base }, topLineColor: UP_COLOR, topFillColor1: 'rgba(255,77,94,0.28)', topFillColor2: 'rgba(255,77,94,0.02)',
      bottomLineColor: DOWN_COLOR, bottomFillColor1: 'rgba(25,211,140,0.02)', bottomFillColor2: 'rgba(25,211,140,0.28)', lineWidth: 2, priceLineVisible: false,
      priceFormat: { type: 'custom', minMove: Math.pow(10, -ax), formatter: v => v.toFixed(ax) },
      autoscaleInfoProvider: f => { const r = f(); if (!r) return r; const hi = Math.max(r.priceRange.maxValue, base), lo = Math.min(r.priceRange.minValue, base), m = (hi - lo) * 0.08 || base * 0.001; return { priceRange: { minValue: lo - m, maxValue: hi + m }, margins: r.margins }; },
    }, 0);
    line.priceScale().applyOptions({ scaleMargins: { top: 0.12, bottom: o.vols ? 0.24 : 0.04 } });
    line.createPriceLine({ price: base, color: '#6B7688', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: o.refNm || '昨收' });
    // 看不見的線：把整個交易時段鋪滿，右邊空白＝還沒走到的時間（圖表套件不認尾端的空白點）
    const pad = chart.addSeries(LightweightCharts.LineSeries, { color: 'rgba(0,0,0,0)', lineVisible: false, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null }, 0);
    let vol = null;
    if (o.vols) {
      vol = chart.addSeries(LightweightCharts.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 0);
      chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
    const lab = document.createElement('div');
    lab.className = 'kl-pl rt-pl'; el.appendChild(lab);
    const idle = () => { lab.innerHTML = `<span class="dim">${o.note || `按住圖看每${o.step > 1 ? ` ${o.step} ` : '一'}分鐘`}</span>`; };
    idle();
    chart.subscribeCrosshairMove(p => {
      const v = p && p.time && p.seriesData ? p.seriesData.get(line) : null;
      if (!v || v.value == null) return idle();
      const vv = vol && p.seriesData.get(vol), pc = (v.value - base) / base * 100, c = glbCls(pc);
      lab.innerHTML = `<span>${glbHM(p.time - 28800)}</span><b class="${c}">${numFmt(v.value, dec)}</b><span class="${c}">${glbPct(pc)}</span>${vv && vv.value ? `<span>${numFmt(vv.value)} ${glbIsTx(k) ? '口' : '股'}</span>` : ''}`;
    });
    R = GLB.rt = { id, ref: base, chart, line, pad, vol, lab };
    GLB.chart = chart;
  }
  let n = pts.length;
  R.line.setData(pts);
  if (o.seg.length) {
    const all = new Map();
    for (const [a, b] of o.seg) for (let t = a + 28800; t <= b + 28800; t += 60) all.set(t, { time: t, value: base });
    for (const p of pts) if (!all.has(p.time)) all.set(p.time, { time: p.time, value: base });
    R.pad.setData([...all.values()].sort((x, y) => x.time - y.time));
    n = all.size;
  }
  if (R.vol) R.vol.setData(o.vols);
  if (R.n !== n) { R.n = n; showAllBars(R.chart, n); }
}

async function glbDrawRt(el, k, seq) {
  if (glbIsFut(k)) {
    const y = GLB.ys[k];
    if (!y || !y.pts || !y.pts.length) return GLB.ysTried ? glbMsg(el, '<b>美股期貨暫時抓不到</b>', true) : null;
    return glbRtChart(el, k + y.pts[0][0], k, { pts: y.pts.map(([t, c]) => ({ time: t + 28800, value: c })), ref: y.prev ?? y.pts[0][1], seg: [], step: 5 });
  }
  const c0 = glbCur(k);
  if (!c0 || Date.now() - c0.at > 25000) {
    try { await glbLoadSess(k); } catch (e) { if (seq === GLB.seq && !glbCur(k)) glbMsg(el, `<b>走勢暫時抓不到</b><span>${errText(e)}</span>`, true); if (!glbCur(k)) return; }  // 更新失敗：留著原本的圖
    if (seq !== GLB.seq) return;
    glbHero();
  }
  const tx = glbIsTx(k), s = tx ? glbShown(k) : Object.assign({ live: true }, GLB.ss[k]), day = s.type === 'day';
  if (s.wait) return glbMsg(el, `<b>${day ? '早盤' : '夜盤'}剛開始，還沒有走勢</b>`);
  if (s.missing) {
    return glbMsg(el, `<b>這支手機沒有${day ? '這一天早盤' : '前一晚夜盤'}的走勢</b><span>${day ? `早盤時（08:45～15:00）${k === GLB_TX ? '開過 App ' : '來這頁看過'}一次，晚上就看得到` : '夜盤時（15:00～05:00）來這頁看過一次，白天就看得到'}</span><button type="button" data-go="D">看日K</button>`);
  }
  const B = s.bars, pts = B.map(b => ({ time: b[0] + 28800, value: b[4] })), q = GLB.q[k], last = pts[pts.length - 1];
  if (s.live && q && q.t + 28800 >= last.time) last.value = q.price;  // 最後一點用即時報價，跟上面的大字一致
  const vols = glbHasVol(k) ? B.map((b, i) => ({ time: b[0] + 28800, value: b[5] || 0, color: b[4] >= (i ? B[i - 1][4] : b[1]) ? 'rgba(255,77,94,0.55)' : 'rgba(25,211,140,0.55)' })) : null;
  const note = s.live || s.whole ? '' : `走勢只存到 ${glbHM(B[B.length - 1][0])}`;
  glbRtChart(el, `${k}|${s.type}|${B[0][0]}|${note}`, k, { pts, vols, ref: s.ref, seg: s.seg || [], step: 1, note, refNm: tx ? (day ? '昨結算' : '早盤結算') : '昨收' });
}

// ---------------------------------------------------------------- K 線（2026-12-12）：5 分（最近一個交易時段）／日（約 3.5 年，先看 60 根）／週（日 K 彙總，先看 52 根）
// 量的換算：renderKLine 會把 Trading_Volume ÷1000 再顯示
function glbVol(k) {
  if (k.startsWith('GI:') || glbIsFx(k)) return null;            // 指數、匯率不畫量
  if (k.startsWith('TWS:')) return { f: v => v / 1e5, u: '億' };   // 加權／櫃買：成交值（元）→ 億
  if (glbIsTx(k) || glbIsFut(k)) return { f: v => v * 1000, u: '口' };
  return { f: v => v, u: '千股' };                                 // 美股、ADR
}
async function glbKRows(k, mode) {
  const ck = `${k}|${mode}`, c = GLB.kc[ck];
  if (c && Date.now() - c.at < 50000) return c.rows;
  const intra = mode === '5', vol = glbVol(k) || { f: () => 0 };
  let rows = [];
  if (glbIsFut(k)) {
    const { bars } = await glbBack(`action=ychart&s=${encodeURIComponent(k)}&i=${intra ? '5m' : '1d'}`, 10000);
    rows = bars.map(([t, o, h, l, cl, v]) => ({ date: intra ? t + 28800 : glbNy(t * 1000).d, open: o, max: h, min: l, close: cl, Trading_Volume: vol.f(v || 0) }));  // 每根照當時的紐約時間換日期（夏令、冬令差 1 小時）
  } else {
    const now = Math.floor(glbNow());
    const d = await glbRetry(ms => cnyesGet(`/v1/charting/history?resolution=${intra ? '5' : 'D'}&symbol=${k}&from=${now}&to=${now - 86400 * (intra ? 4 : 1300)}`, ms));
    for (let i = (d.t || []).length - 1; i >= 0; i--) {
      if (d.c[i] == null || d.o[i] == null) continue;
      rows.push({ date: intra ? d.t[i] + 28800 : twTime(d.t[i]).date, open: d.o[i], max: d.h[i], min: d.l[i], close: d.c[i], Trading_Volume: vol.f(d.v && d.v[i] || 0) });
    }
  }
  // 由舊到新、日期不重複（同一天留最後一筆）
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  rows = rows.filter((r, i) => i === rows.length - 1 || rows[i + 1].date !== r.date);
  if (intra && rows.length) rows = rows.slice(glbLastSess(k, rows.map(r => r.date)));
  if (mode === 'W') rows = ixAggregate(rows, 'w');
  GLB.kc[ck] = { at: Date.now(), rows };
  return rows;
}
async function glbDrawK(el, k, mode, seq) {
  const key = `${k}|${mode}`, same = () => GLB.chart && GLB.chart._glbKey === key;
  let rows;
  try { rows = await glbKRows(k, mode); } catch (e) {
    if (seq !== GLB.seq || same()) return;  // 更新失敗：留著原本的圖
    return glbMsg(el, `<b>${glbIsFut(k) ? '美股期貨的 ' : ''}K 線暫時抓不到</b><span>${errText(e)}</span>`, true);
  }
  if (seq !== GLB.seq) return;
  if (!rows.length) return glbMsg(el, '<b>沒有 K 線資料</b>');
  if (same() && el._qcHold && el._qcHold()) return;  // 手指在圖上，不要換掉
  let range = null;
  if (same()) { try { range = GLB.chart.timeScale().getVisibleLogicalRange(); } catch (e) {} }
  const vol = glbVol(k), ax = glbAxDec(k, rows[rows.length - 1].close), f = v => numFmt(v, ax), cl = rows.map(r => r.close);
  const ma = (mode === 'W' ? [[10, '#f2c744'], [26, '#7aa2f7']] : [[5, '#f2c744'], [20, '#7aa2f7'], [60, '#e0a3ff']]).map(([n, color]) => ({ n, color, v: sma(cl, n) }));
  // 圖上按到哪一根，上面第三行就換成那根的開高低收；均線的數字寫在圖的左上角
  const pick = i => {
    const x = rows[i], p = i ? rows[i - 1].close : null, c = v => p == null ? '' : signClass(v - p);
    GLB.kl = `<span>${mode === '5' ? glbHM(x.date - 28800) : mdTxt(x.date) + (mode === 'W' ? ' 週' : '')}</span>` + [['開', x.open], ['高', x.max], ['低', x.min], ['收', x.close]].map(([t, v]) => `<span>${t} <b class="${c(v)}">${f(v)}</b></span>`).join('');
    if (same()) glbHero();
    return ma.map(m => m.v[i] == null ? '' : `<span style="color:${m.color}">MA${m.n}${mode === 'W' ? '週' : ''} ${f(m.v[i])}</span>`).join('');
  };
  GLB.rt = null; el._msg = '';
  GLB.chart = renderKLine(el, rows, { showInst: false, intraday: mode === '5', maList: ma, noVol: !vol, volUnit: vol ? vol.u : '', dec: glbDec(k), axDec: ax, topLab: pick,
    paneLabels: true, hiLo: true, visibleBars: mode === 'D' ? 60 : mode === 'W' ? 52 : null });
  GLB.chart._glbKey = key;
  glbHero();
  if (range) { try { GLB.chart.timeScale().setVisibleLogicalRange(range); } catch (e) {} }
}
async function glbDraw(fresh) {
  const el = $('#glb-chart'), k = GLB.sel, id = `${k}|${GLB.mode}`;
  if (!fresh && el._qcHold && el._qcHold() && el.querySelector('canvas')) return;
  if (!fresh && GLB.ing && GLB.ing.id === id && Date.now() - GLB.ing.at < 25000) return;  // 同一張圖還在抓：等它，不要重來
  const seq = ++GLB.seq, ing = GLB.ing = { id, at: Date.now() };
  if (fresh) { disposeChart(el); GLB.rt = GLB.chart = GLB.kl = null; el._msg = ''; el.innerHTML = '<div class="loading">載入中…</div>'; }
  glbHero();
  try { return await (GLB.mode === 'rt' ? glbDrawRt(el, k, seq) : glbDrawK(el, k, GLB.mode, seq)); } finally { if (GLB.ing === ing) GLB.ing = null; }
}

// ---------------------------------------------------------------- 操作
function glbPick(k) {
  if (!k) return;
  const same = k === GLB.sel;
  GLB.sel = k;
  if (!same) { GLB.txWant = null; glbDraw(true); }
  glbPaint();
  const sc = $('#screen-global .pf-scroll'), top = $('#glb-hero').offsetTop - sc.offsetTop;
  if (sc.scrollTop > top) sc.scrollTo({ top, behavior: 'smooth' });  // 上面的圖被捲出去了才往上捲
}
function glbSetMode(m) {
  if (m === GLB.mode) return;
  GLB.mode = m; GLB.txWant = null;
  try { localStorage.glb_mode = m; } catch (e) {}
  glbDraw(true);
}
$('#glb-tiles').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) glbPick(b.dataset.k); });
$('#glb-body').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) glbPick(b.dataset.k); });
$('#glb-grp').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  GLB.grp = b.dataset.g;
  try { localStorage.glb_grp = GLB.grp; } catch (err) {}
  glbPaint();
});
$('#glb-mode').addEventListener('click', e => { const b = e.target.closest('button'); if (b) glbSetMode(b.dataset.v); });
$('#glb-hero').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b || b.classList.contains('on')) return; GLB.txWant = b.dataset.s; glbDraw(true); });
$('#glb-chart').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (!b) return; if (b.dataset.go === 'D') return glbSetMode('D'); if (!glbIsFut(GLB.sel)) return glbDraw(true); GLB.ysTried = false; glbDraw(true); glbGetYs(); });
$('#glb-now').addEventListener('click', async e => {
  if (!e.target.closest('.g-bad')) return;
  GLB.again = true; glbPaint();
  try { await glbTick(); } finally { GLB.again = false; }
  glbPaint();
  if (!$('#glb-chart canvas')) glbDraw(true); else glbDraw();
});
$('#btn-glb-i').addEventListener('click', () => {
  const P = [['金色小點', '正在交易。漲跌都是跟前一次收盤比，紅漲綠跌。'], ['台指期', '台股大盤的期貨。早盤 08:45～13:45，夜盤 15:00～隔天 05:00。晚上先看它，大概知道大家對隔天台股的看法。夜盤是跟早盤的結算價比；「口」是期貨的單位。'],
    ['費城半導體', '30 家在美國掛牌的半導體公司，台積電 ADR、輝達、美光都在裡面。'], ['美股期', '美股指數的期貨，幾乎整天都在交易。美股還沒開盤時先看它，大約慢 5～10 分鐘。'],
    ['ADR', '台灣公司在美國掛牌的股票。1 股 ADR＝台積電 5 股、聯電 5 股、日月光 2 股、中華電 10 股。換成台幣再跟台股比；台積電 ADR 長期都比較貴，看「變多還是變少」就好。'],
    ['美元/台幣', '往下＝台幣升值。外資匯錢進來時常升值，匯出時常貶值。'], ['K 線', '左右滑看更早，兩指放大縮小，按住看那一根。最右邊那根還沒收完會變；日K 把夜盤算在下一個交易日，所以可能是明天的日期。5分K 只有最近一盤。期貨換月那天可能跳空。']];
  showModal(`<div class="modal-title">國際怎麼看</div>${P.map(([a, b]) => `<p class="rk-hp"><b>${a}</b>　${b}</p>`).join('')}<p class="rk-hp">資料：鉅亨網、Yahoo（美股期），每 20 秒更新，可能延遲。只整理資訊，不是買賣建議。</p><button class="modal-btn sh-no" id="glb-x">關閉</button>`);
  $('#glb-x').onclick = closeModal;
});

const glbOn = () => !document.hidden && $('#screen-global').classList.contains('active');
const glbTick = () => { glbGetYs(); return glbGetCn(); };
async function openGlobal() {
  showScreen('screen-global');
  glbLoadCache();   // 先秀上次的數字，不要整頁空白
  const had = !!$('#glb-chart canvas');
  glbDraw(!had);
  glbPaint();
  clearInterval(GLB.timer);
  let n = 0;
  // 數字每 20 秒更新；圖每 60 秒（還沒有圖的話每次都試）
  GLB.timer = setInterval(async () => { if (!glbOn()) return; await glbTick(); if (glbOn() && (++n % 3 === 0 || !$('#glb-chart canvas'))) glbDraw(); }, 20000);
  await glbTick();
  if (glbOn()) glbDraw();  // 圖的最後一點跟上面的大字對齊
}
document.addEventListener('visibilitychange', () => { if (glbOn()) glbTick().then(() => glbDraw()); });
$('#btn-glb-back').addEventListener('click', () => { clearInterval(GLB.timer); goHome(); });

// ---------------------------------------------------------------- 首頁小條（v132 起首頁不顯示，除非 localStorage.home_full='1'）
// 早盤時段（含收盤後到夜盤開始前）打開 App 就順手把台指期早盤 1 分資料存手機，晚上切「早盤」才看得到；最多 5 分鐘存一次
async function paintGlobalBar() {
  const n = glbLocal('Asia/Taipei');
  if (n.w >= 1 && n.w <= 5 && n.m >= 530 && n.m < 900 && Date.now() - (GLB.daySaved || 0) > 300000) { GLB.daySaved = Date.now(); glbLoadSess(GLB_TX).catch(() => {}); }
  const box = $('#glb-bar');
  if (!box || localStorage.home_full !== '1') return;
  try {
    const by = {};
    for (const x of await cnyesGet('/v2/quote/quotes/TWF:TXF:FUTURES,GI:SOX:INDEX,USS:TSM:STOCK') || []) by[x['200010']] = x;
    const item = (x, lbl) => x ? `<span class="gb-item"><span class="dim">${lbl}</span> <b class="${signClass(x['11'])}">${pctFmt(x['56'])}</b></span>` : '';
    box.innerHTML = item(by.TXF, `台指${glbTxName({ t: by.TXF && by.TXF['200007'] })}`) + item(by.SOX, '費半') + item(by.TSM, '台積電 ADR') + '<span class="gb-more">國際 ›</span>';
    box.hidden = false;
  } catch (e) { /* 抓不到就不顯示 */ }
}
$('#glb-bar').addEventListener('click', () => openGlobal());
paintGlobalBar();
setInterval(() => { if (!document.hidden && $('#screen-home').classList.contains('active')) paintGlobalBar(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) paintGlobalBar(); });