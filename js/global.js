// 國際盤／電子盤（2026-11-21）：台指期（含夜盤）、美股指數、美股期貨（電子盤）、台股 ADR 折溢價。
// 鉅亨（手機直連）：台指期 TWF:TXF、小台 TWF:MXF、美股指數 GI:*、ADR USS:*、匯率 FX:USDTWD。
// 美股期貨：鉅亨沒有 → 快速後端 action=yspark（Yahoo ES=F／NQ=F／YM=F／RTY=F）。
const GLB = { timer: null, sel: null, chart: null, q: {}, ys: {} };
const GLB_TW = [
  ['TWS:TSE01:INDEX', '加權指數'], ['TWS:OTC01:INDEX', '櫃買指數'],
  ['TWF:TXF:FUTURES', '台指期（近月）'], ['TWF:MXF:FUTURES', '小台指期'],
];
const GLB_US = [['GI:DJI:INDEX', '道瓊'], ['GI:INX:INDEX', 'S&P 500'], ['GI:IXIC:INDEX', '那斯達克'], ['GI:NDX:INDEX', '那斯達克100'], ['GI:SOX:INDEX', '費城半導體']];
const GLB_FUT = [['YM=F', '道瓊期'], ['ES=F', 'S&P 期'], ['NQ=F', '那斯達克期'], ['RTY=F', '羅素2000期']];
// ADR：美股代號、台股代號、1 張 ADR＝幾股台股
const GLB_ADR = [['USS:TSM:STOCK', '2330', 5, '台積電'], ['USS:UMC:STOCK', '2303', 5, '聯電'], ['USS:ASX:STOCK', '3711', 2, '日月光投控'], ['USS:CHT:STOCK', '2412', 10, '中華電']];
// 匯市（2026-12-19，許願池「我要可以看到匯市的狀況」）：鉅亨 FX:*:FOREX，代號、名稱、小數位、說明
const GLB_FX = [
  // 美元指數 FX:DXY:FOREX 鉅亨時有時無（12/19 實測報價、K 線多半回空的），沒放
  ['FX:USDTWD:FOREX', '美元/台幣', 3, '漲＝台幣貶值'],
  ['FX:USDJPY:FOREX', '美元/日圓', 2, '漲＝日圓貶值'], ['FX:JPYTWD:FOREX', '日圓/台幣', 4, ''],
  ['FX:EURUSD:FOREX', '歐元/美元', 4, '漲＝美元走弱'], ['FX:USDCNH:FOREX', '美元/人民幣（離岸）', 4, '漲＝人民幣貶值'],
  ['FX:USDKRW:FOREX', '美元/韓元', 2, '漲＝韓元貶值'],
];
const glbIsFx = k => k.startsWith('FX:');

const gTime = sec => { if (!sec) return ''; const s = new Date((sec + 28800) * 1000).toISOString(); return `${s.slice(5, 10).replace('-', '/')} ${s.slice(11, 16)}`; };
const gSg = v => v == null ? '' : `${v > 0 ? '+' : ''}${numFmt(v, 2)}`;

// 台指期現在是日盤（08:45～13:45）還是夜盤（15:00～隔天 05:00）
function txSession(sec) {
  if (!sec) return '';
  const h = new Date((sec + 28800) * 1000).getUTCHours() + new Date((sec + 28800) * 1000).getUTCMinutes() / 60;
  return h >= 8.75 && h <= 13.75 ? '日盤' : (h >= 15 || h <= 5) ? '夜盤' : '收盤';
}

// 2026-12-14（許願池「無法讀取資料」：手機上鉅亨一次沒回應，整頁台股、美股指數都變「—」）：
// 失敗先等 1.5 秒再試一次（時間放寬到 12 秒）；成功的資料存手機（localStorage.glb_q），抓不到時先顯示上次的並標時間。
async function glbRetry(fn) {
  try { return await fn(8000); } catch (e) { await new Promise(r => setTimeout(r, 1500)); return fn(12000); }
}
function glbLoadCache() {
  try {
    const c = JSON.parse(localStorage.glb_q || 'null');
    if (c && c.q && !Object.keys(GLB.q).length) { GLB.q = c.q; GLB.qAt = c.at; }
    if (c && c.ys && !Object.keys(GLB.ys).length) GLB.ys = c.ys;
  } catch (e) {}
}
async function glbFetch() {
  const syms = [...GLB_TW, ...GLB_US].map(x => x[0]).concat(GLB_ADR.map(a => a[0]), GLB_ADR.map(a => `TWS:${a[1]}:STOCK`), GLB_FX.map(f => f[0]));
  const [cn, ys] = await Promise.allSettled([
    glbRetry(ms => cnyesGet('/v2/quote/quotes/' + syms.join(','), ms)),
    (async () => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      try {
        const j = await (await fetch(`${FAST_URL}?action=yspark&s=${encodeURIComponent(GLB_FUT.map(f => f[0]).join(','))}`, { signal: ctl.signal, cache: 'no-store' })).json();
        return j.status === 200 ? j.data : {};
      } finally { clearTimeout(t); }
    })(),
  ]);
  if (cn.status === 'fulfilled') {
    for (const d of cn.value || []) {
      // 回傳的 200010 是代號（不含前綴），用名稱以外的欄位對回完整代號
      const key = syms.find(s => s.split(':')[1] === d['200010']);  // 回傳的 200010 只有中間那段代號
      if (key) GLB.q[key] = { price: d['6'], chg: d['11'], pct: d['56'], prev: d['21'], t: d['200007'], name: d['200009'],
        o: d['19'], h: d['12'], l: d['13'], vol: d['200013'], amt: d['200067'] };
    }
  }
  if (ys.status === 'fulfilled' && ys.value && Object.keys(ys.value).length) GLB.ys = ys.value;
  // 台幣成交量：日K 最後一根的量（美元），10 分鐘抓一次，失敗就不顯示
  if (!GLB.fxVolAt || Date.now() - GLB.fxVolAt > 600000) {
    GLB.fxVolAt = Date.now();
    const now = Math.floor(Date.now() / 1000);
    cnyesGet(`/v1/charting/history?resolution=D&symbol=FX:USDTWD:FOREX&from=${now}&to=${now - 86400 * 10}`, 8000).then(d => {
      if (d && d.t && d.t.length && d.v && d.v[0]) { GLB.fxVol = { d: twTime(d.t[0]).date, v: d.v[0] }; glbPaint(); }
    }).catch(() => {});
  }
  const ok = cn.status === 'fulfilled' && (cn.value || []).length > 0;
  if (ok) {
    GLB.qAt = Date.now(); GLB.fail = 0;
    try { localStorage.glb_q = JSON.stringify({ at: GLB.qAt, q: GLB.q, ys: GLB.ys }); } catch (e) {}
  } else {
    GLB.fail = (GLB.fail || 0) + 1;
    glbLoadCache();
  }
  glbWarn();
  return ok;
}
function glbWarn() {
  const w = $('#glb-warn');
  if (!w) return;
  if (!GLB.fail) { w.innerHTML = ''; return; }
  const at = GLB.qAt ? new Date(GLB.qAt + 28800000).toISOString().slice(5, 16).replace('-', '/').replace('T', ' ') : '';
  w.innerHTML = `<div class="glb-warn">⚠︎ 報價來源（鉅亨網）暫時沒回應${at ? `，先顯示 ${at} 的資料` : ''}；每 20 秒會自動再抓。<button class="range-btn" id="glb-warn-retry">立刻重試</button></div>`;
  $('#glb-warn-retry').onclick = async () => { w.innerHTML = '<div class="glb-warn">重新抓取中…</div>'; await glbFetch(); glbPaint(); glbDrawChart(true); };
}

function glbRow(key, label, q, extra = '') {
  if (!q || q.price == null) return `<div class="glb-row dim" data-k="${key}"><span>${label}</span><span>—</span></div>`;
  const cls = signClass(q.chg), dec = glbIsFx(key) ? glbDec(key) : 2;
  const sg = q.chg == null ? '' : `${q.chg > 0 ? '+' : ''}${numFmt(q.chg, dec)}`;
  return `<div class="glb-row${GLB.sel === key ? ' on' : ''}" data-k="${key}">
    <div class="glb-name">${label}<span class="dim">${extra}${q.t ? ' ' + gTime(q.t) : ''}</span></div>
    <div class="glb-val"><b class="${cls}">${numFmt(q.price, dec)}</b><span class="${cls}">${sg}（${pctFmt(q.pct)}）</span></div>
  </div>`;
}

function glbPaint() {
  const box = $('#glb-body');
  if (!box) return;
  const Q = GLB.q;
  const tx = Q['TWF:TXF:FUTURES'], twse = Q['TWS:TSE01:INDEX'];
  const sess = tx ? txSession(tx.t) : '';
  // 期現貨價差：只有日盤時加權指數也在跑，才有意義
  const basis = tx && twse && sess === '日盤' ? tx.price - twse.price : null;
  const tw = GLB_TW.map(([k, l]) => glbRow(k, l, Q[k], k.startsWith('TWF:') && sess ? `　${sess}` : '')).join('');
  const us = GLB_US.map(([k, l]) => glbRow(k, l, Q[k])).join('');
  const fut = GLB_FUT.map(([k, l]) => {
    const y = GLB.ys[k];
    const q = y ? { price: y.price, chg: y.prev != null ? y.price - y.prev : null, pct: y.prev ? (y.price / y.prev - 1) * 100 : null, t: y.t } : null;
    return glbRow(k, l, q, '　電子盤');
  }).join('');
  const fx = Q['FX:USDTWD:FOREX'];
  const fxRows = GLB_FX.map(([k, l, , d]) => {
    const q = Q[k];
    let ex = d ? `　${d}` : '';
    // 台幣：成交量（台北外匯經紀，美元）
    if (k === 'FX:USDTWD:FOREX' && q && q.t && GLB.fxVol && GLB.fxVol.d === twTime(q.t).date) ex += `　成交 ${numFmt(GLB.fxVol.v / 1e8, 1)} 億美元`;
    return glbRow(k, l, q, ex);
  }).join('');
  const adr = GLB_ADR.map(([k, tw, ratio, nm]) => {
    const a = Q[k], l = Q[`TWS:${tw}:STOCK`];
    if (!a || a.price == null) return '';
    const twd = fx && fx.price ? a.price * fx.price / ratio : null;
    const prem = twd && l && l.price ? (twd / l.price - 1) * 100 : null;
    const cls = signClass(a.chg);
    return `<div class="glb-row${GLB.sel === k ? ' on' : ''}" data-k="${k}">
      <div class="glb-name">${nm} ADR<span class="dim">　1 ADR＝${ratio} 股${a.t ? '　' + gTime(a.t) : ''}</span>
        <span class="dim">換算 ${twd ? numFmt(twd, 2) : '—'} 元｜台股 ${l && l.price != null ? numFmt(l.price, 2) : '—'}</span></div>
      <div class="glb-val"><b class="${cls}">${numFmt(a.price, 2)}</b><span class="${cls}">${pctFmt(a.pct)}</span>
        <span class="${prem > 0 ? 'up' : prem < 0 ? 'down' : ''}">${prem == null ? '' : `${prem > 0 ? '溢價' : '折價'} ${Math.abs(prem).toFixed(2)}%`}</span></div>
    </div>`;
  }).join('');
  box.innerHTML = `
    <div class="section-label">台股</div>${tw}
    ${basis != null ? `<div class="glb-note">台指期 − 加權＝<b class="${signClass(basis)}">${gSg(basis)}</b> 點（${basis >= 0 ? '正價差' : '逆價差'}）</div>` : ''}
    ${sess === '夜盤' && tx ? `<div class="glb-note">現在是夜盤：台指期漲跌是跟「今天日盤收盤」比，可以先看明天開盤的方向。</div>` : ''}
    <div class="section-label">美股指數</div>${us}
    <div class="section-label">美股期貨（電子盤，幾乎 24 小時交易）</div>${fut}
    <div class="section-label">匯市</div>${fxRows}
    <div class="glb-note">美元/台幣往上＝台幣變弱（貶值），常跟外資匯出、賣台股同時出現；往下＝台幣升值。數字顏色照漲跌（紅漲綠跌），不是好壞。台幣在台北外匯市場 09:00～16:00 交易，其他幣幾乎 24 小時。</div>
    <div class="section-label">台股 ADR（美國掛牌）</div>${adr || '<div class="glb-row dim">—</div>'}
    <div class="glb-note">匯率 美元/台幣 ${fx && fx.price ? numFmt(fx.price, 3) : '—'}。ADR 溢價＝ADR 換算台幣後比台股貴多少；台積電 ADR 長期都有溢價，看「變化」比看絕對值有用。美股盤中（台灣晚上）ADR 的漲跌常被拿來猜隔天台股開盤。</div>`;
  box.querySelectorAll('.glb-row[data-k]').forEach(el => el.addEventListener('click', () => {
    GLB.sel = el.dataset.k;
    glbPaint();
    glbDrawChart(true);
    const c = $('#glb-hero');
    if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  glbHero();
}

// ---------------------------------------------------------------- K 線（2026-12-12，許願池「夜盤和國際的任何一個指數都能有 K 線」）
// 走勢（原本的當天 1 分線）／5分K（最近一個交易時段）／日K（約 3.5 年，畫面先看 120 根）／週K（日K 彙總，先看 104 根）。
// 鉅亨 charting resolution=5／D；美股期貨鉅亨沒有 → 快速後端 action=ychart（Yahoo，白名單代號）。選擇存 localStorage.glb_mode。
GLB.mode = ['rt', '5', 'D', 'W'].includes(localStorage.glb_mode) ? localStorage.glb_mode : 'rt';
GLB.kc = {};    // 記憶體快取：代號|週期 → {at, rows}
GLB.seq = 0;
const glbIsFut = k => GLB_FUT.some(f => f[0] === k);
const glbLabel = k => ([...GLB_TW, ...GLB_US, ...GLB_FUT, ...GLB_FX].find(x => x[0] === k) || [])[1] || ((GLB_ADR.find(a => a[0] === k) || [])[3] + ' ADR');
// 量的換算：renderKLine 會把 Trading_Volume ÷1000 再顯示
function glbVol(k) {
  if (k.startsWith('GI:') || glbIsFx(k)) return null;            // 美股指數、匯率不畫量
  if (k.startsWith('TWS:')) return { f: v => v / 1e5, u: '億' };   // 加權／櫃買：成交值（元）→ 億
  if (k.startsWith('TWF:') || glbIsFut(k)) return { f: v => v * 1000, u: '口' };
  return { f: v => v, u: '千股' };                                 // ADR
}
async function glbKRows(k, mode) {
  const ck = `${k}|${mode}`, c = GLB.kc[ck];
  if (c && Date.now() - c.at < 30000) return c.rows;
  const intra = mode === '5', vol = glbVol(k) || { f: () => 0 };
  let rows = [];
  if (glbIsFut(k)) {
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), 10000);
    let j;
    try { j = await (await fetch(`${FAST_URL}?action=ychart&s=${encodeURIComponent(k)}&i=${intra ? '5m' : '1d'}`, { signal: ctl.signal, cache: 'no-store' })).json(); }
    finally { clearTimeout(tm); }
    if (j.status !== 200) throw new Error(j.error || 'backend');
    const { gmtoffset, bars } = j.data;
    rows = bars.map(([t, o, h, l, cl, v]) => ({ date: intra ? t + 28800 : new Date((t + gmtoffset) * 1000).toISOString().slice(0, 10), open: o, max: h, min: l, close: cl, Trading_Volume: vol.f(v || 0) }));
  } else {
    const now = Math.floor(Date.now() / 1000);
    const d = await cnyesGet(`/v1/charting/history?resolution=${intra ? '5' : 'D'}&symbol=${k}&from=${now}&to=${now - 86400 * (intra ? 4 : 1300)}`, 8000);
    for (let i = (d.t || []).length - 1; i >= 0; i--) {
      if (d.c[i] == null || d.o[i] == null) continue;
      rows.push({ date: intra ? d.t[i] + 28800 : twTime(d.t[i]).date, open: d.o[i], max: d.h[i], min: d.l[i], close: d.c[i], Trading_Volume: vol.f(d.v && d.v[i] || 0) });
    }
  }
  // 由舊到新、日期不重複（同一天留最後一筆）
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  rows = rows.filter((r, i) => i === rows.length - 1 || rows[i + 1].date !== r.date);
  if (intra) {  // 只留最後一個交易時段（中間斷超過 3 小時就切開）
    let start = 0;
    for (let i = rows.length - 1; i > 0; i--) if (rows[i].date - rows[i - 1].date > 3 * 3600) { start = i; break; }
    rows = rows.slice(start);
  }
  if (mode === 'W') rows = ixAggregate(rows, 'w');
  GLB.kc[ck] = { at: Date.now(), rows };
  return rows;
}
async function glbDrawK(el, note, k, mode, seq) {
  const info = $('#glb-kl-info');
  let rows;
  try { rows = await glbKRows(k, mode); } catch (e) {
    if (seq !== GLB.seq) return;
    el.innerHTML = `<div class="error-msg">${glbIsFut(k) ? '美股期貨 K 線暫時抓不到（後端沒回應），先看「走勢」' : 'K 線載入失敗'}　<button class="range-btn" id="glb-retry">重試</button></div>`;
    const rb = $('#glb-retry');
    if (rb) rb.onclick = () => glbDrawChart(true);
    return;
  }
  if (seq !== GLB.seq) return;
  if (!rows.length) { el.innerHTML = '<div class="error-msg">沒有 K 線資料</div>'; return; }
  const vol = glbVol(k);
  const key = `${k}|${mode}`;
  let range = null;
  if (GLB.chart && GLB.chart._glbKey === key) { try { range = GLB.chart.timeScale().getVisibleLogicalRange(); } catch (e) {} }
  el.style.height = vol ? '280px' : '240px';
  info.style.display = '';
  const ma = mode === 'W' ? [{ n: 10, color: '#f2c744', label: 'MA10週' }, { n: 26, color: '#7aa2f7', label: 'MA26週' }]
    : [{ n: 5, color: '#f2c744' }, { n: 20, color: '#7aa2f7' }, { n: 60, color: '#e0a3ff' }];
  GLB.chart = renderKLine(el, rows, { showInst: false, intraday: mode === '5', maList: ma, infoEl: info, noVol: !vol, volUnit: vol ? vol.u : '', dec: glbDec(k),
    visibleBars: mode === 'D' ? 120 : mode === 'W' ? 104 : null });
  GLB.chart._glbKey = key;
  if (range) { try { GLB.chart.timeScale().setVisibleLogicalRange(range); } catch (e) {} }
  const isTx = k.startsWith('TWF:');
  const last = rows[rows.length - 1];
  let txt = `${glbLabel(k)} ${mode === '5' ? '5 分 K（最近一個交易時段）' : mode === 'D' ? '日 K' : '週 K（還沒收完的那週會變）'}。`;
  if (isTx && mode !== '5') txt += '含夜盤：夜盤（15:00～隔天 05:00）算進「下一個交易日」那根，所以最右邊一根可能是明天的日期；換月時可能跳空。';
  if (isTx && mode === '5') txt += '夜盤時段看到的是夜盤，日盤開盤後換成日盤。';
  if (glbIsFut(k) && mode !== '5') txt += '日期是美國時間。';
  if (mode === 'W' && last.end) txt += `最右邊一根 ${last.date.slice(5).replace('-', '/')}～${last.end.slice(5).replace('-', '/')}。`;
  txt += '長按 K 棒看那一根的數字；左右滑看更早。只描述走勢，不是買賣訊號。';
  if (note) note.textContent = txt;
}
function glbPaintModeBtns() {
  document.querySelectorAll('#glb-mode .range-btn').forEach(b => b.classList.toggle('active', b.dataset.v === GLB.mode));
}
$('#glb-mode').addEventListener('click', e => {
  const b = e.target.closest('.range-btn');
  if (!b || b.dataset.v === GLB.mode) return;
  GLB.mode = b.dataset.v;
  try { localStorage.glb_mode = GLB.mode; } catch (err) {}
  glbPaintModeBtns();
  glbDrawChart(true);
});

async function glbDrawChart(force) {
  const el = $('#glb-chart'), note = $('#glb-chart-note');
  const k = GLB.sel;
  if (!el || !k) return;
  const seq = ++GLB.seq;
  glbPaintModeBtns();
  glbHero();
  if (GLB.mode !== 'rt') {
    if (force || !el.querySelector('canvas')) { el.innerHTML = '<div class="loading">載入中…</div>'; GLB.chart = null; }
    return glbDrawK(el, note, k, GLB.mode, seq);
  }
  const info = $('#glb-kl-info');
  GLB.chart = null;
  const label = glbLabel(k), dec = glbDec(k);
  let pts = [], vols = [], ref = null, sess = null, shown = null;
  try {
    if (glbIsFut(k)) {
      const y = GLB.ys[k];
      if (!y) { el.innerHTML = '<div class="error-msg">美股期貨走勢暫時抓不到</div>'; return; }
      pts = y.pts.map(([t, c]) => ({ time: t + 28800, value: c }));
      ref = y.prev;
    } else {
      if (!GLB.ss[k] || force || Date.now() - GLB.ss[k].at > 30000) await glbLoadSess(k);
      if (GLB.sel !== k || seq !== GLB.seq) return;
      shown = glbShownSess(k);
      if (!shown || shown.missing) {
        el.style.height = '120px';
        info.style.display = 'none';
        const nm = shown && shown.type === 'day' ? '早盤' : '夜盤';
        el.innerHTML = `<div class="error-msg">${nm}的每分鐘走勢要在${nm}時段（${shown && shown.type === 'day' ? '08:45～13:45' : '15:00～隔天 05:00'}）打開過這一頁才看得到（鉅亨只給「現在這一盤」的明細，App 會把看過的存在手機）。</div>`;
        if (note) note.textContent = '';
        glbHero();
        return;
      }
      const B = shown.bars;
      pts = B.map(b => ({ time: b[0] + 28800, value: b[4] }));
      ref = shown.ref;
      sess = shown.end && B.length && B[B.length - 1][0] <= shown.end ? [shown.start, shown.end] : null;
      if (glbHasVol(k)) vols = B.map((b, i) => ({ time: b[0] + 28800, value: b[5] || 0, color: b[4] >= (i ? B[i - 1][4] : b[1]) ? 'rgba(255,77,94,0.55)' : 'rgba(25,211,140,0.55)' }));
    }
  } catch (e) {
    el.innerHTML = '<div class="error-msg">走勢暫時抓不到　<button class="range-btn" id="glb-retry">重試</button></div>';
    const rb = $('#glb-retry');
    if (rb) rb.onclick = () => glbDrawChart(true);
    return;
  }
  if (!pts.length) { el.innerHTML = '<div class="error-msg">沒有走勢資料</div>'; return; }
  glbHero();
  el.innerHTML = '';
  el.style.height = vols.length ? '280px' : '230px';
  const chart = makeChart(el, {
    timeScale: { borderColor: 'rgba(255,255,255,0.1)', timeVisible: true, secondsVisible: false, minBarSpacing: 0.05 },
    handleScroll: false, handleScale: false,
  });
  const base = ref ?? pts[0].value;
  const s = chart.addSeries(LightweightCharts.BaselineSeries, {
    baseValue: { type: 'price', price: base },
    topLineColor: UP_COLOR, topFillColor1: 'rgba(255,77,94,0.30)', topFillColor2: 'rgba(255,77,94,0.05)',
    bottomLineColor: DOWN_COLOR, bottomFillColor1: 'rgba(25,211,140,0.05)', bottomFillColor2: 'rgba(25,211,140,0.30)', lineWidth: 2,
    priceFormat: { type: 'price', precision: dec, minMove: Math.pow(10, -dec) },
  }, 0);
  // 這一盤還沒走完的時間留白，像看盤軟體一樣看得出「走到哪裡了」：
  // 另外放一條看不見的線，每分鐘一點鋪滿整個交易時段（圖表套件不認尾端的空白點），不參與價格縮放
  const data = pts;
  s.setData(data);
  let nPos = data.length;
  if (sess) {
    const pad = [];
    for (let t = sess[0] + 28800; t <= sess[1] + 28800; t += 60) pad.push({ time: t, value: base });
    const g = chart.addSeries(LightweightCharts.LineSeries, { color: 'rgba(0,0,0,0)', lineVisible: false, lastValueVisible: false, priceLineVisible: false,
      crosshairMarkerVisible: false, autoscaleInfoProvider: () => null }, 0);
    // 真實資料若有不在整分鐘的時間點，也要放進來，時間軸才不會錯位
    const all = new Map(pad.map(p => [p.time, p]));
    for (const p of pts) if (!all.has(p.time)) all.set(p.time, { time: p.time, value: base });
    g.setData([...all.values()].sort((a, b) => a.time - b.time));
    nPos = all.size;
  }
  s.createPriceLine({ price: base, color: 'rgba(255,255,255,0.45)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '參考' });
  let vs = null;
  if (vols.length) {
    s.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.26 } });
    vs = chart.addSeries(LightweightCharts.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 0);
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    vs.setData(vols);
  }
  showAllBars(chart, nPos);
  GLB.chart = chart;
  // 按住圖：上面一行顯示那一分鐘的時間、價、量、漲跌
  const volU = k.startsWith('TWF:') ? ' 口' : '';
  const hint = `按住圖看每一分鐘的價格${vs ? '、量' : ''}`;
  info.style.display = '';
  info.innerHTML = `<span class="dim">${hint}</span>`;
  chart.subscribeCrosshairMove(p => {
    const v = p && p.time && p.seriesData ? p.seriesData.get(s) : null;
    if (!v || v.value == null) { info.innerHTML = `<span class="dim">${hint}</span>`; return; }
    const vv = vs ? p.seriesData.get(vs) : null;
    const df = v.value - base, cls = signClass(df);
    info.innerHTML = `時 ${glbHM(p.time - 28800)}　價 <b class="${cls}">${numFmt(v.value, dec)}</b>${vv ? `　量 ${numFmt(vv.value, 0)}${volU}` : ''}　<span class="${cls}">${df > 0 ? '▲' : df < 0 ? '▼' : ''}${numFmt(Math.abs(df), dec)}（${pctFmt(base ? df / base * 100 : 0)}）</span>`;
  });
  if (note) {
    let txt = `${label}${shown ? glbSessName(k, shown.type) : ''} 每分鐘走勢：虛線＝參考價（前一盤收盤）`;
    if (sess) txt += `，橫軸是整個交易時段 ${glbHM(sess[0])}～${glbHM(sess[1])}，右邊空白＝還沒走到的時間`;
    if (shown && !shown.live) txt += `。這是 ${glbMD(shown.start)} 存在手機的資料`;
    if (glbIsFut(k)) txt += '（Yahoo 約 5 分鐘一點）';
    note.textContent = txt + '。點下面其他列切換。';
  }
}

// ---------------------------------------------------------------- 主報價卡＋早盤／夜盤（2026-12-14，許願池「國際盤改成這樣，夜盤也是」）
// 鉅亨 1 分資料只給「現在這一盤」→ 台指期每抓到一盤就存手機（localStorage.glb_ss_TXF_day／_night），切到另一盤時拿存的來畫。
GLB.ss = {};
GLB.txWant = null;   // 台指期想看哪一盤：'day'／'night'；null＝跟著現在這一盤
const glbHM = sec => new Date((sec + 28800) * 1000).toISOString().slice(11, 16);
const glbMD = sec => new Date((sec + 28800) * 1000).toISOString().slice(5, 10).replace('-', '/');
const glbDec = k => k.startsWith('TWF:') ? 0 : glbIsFx(k) ? ((GLB_FX.find(f => f[0] === k) || [])[2] ?? 4) : 2;
const glbHasVol = k => k.startsWith('TWF:') || k.startsWith('USS:');
const glbSessType = t => { const h = new Date((t + 28800) * 1000).getUTCHours(); return h >= 14 || h < 6 ? 'night' : 'day'; };
const glbSessName = (k, type) => k.startsWith('TWF:') ? (type === 'night' ? ' 夜盤' : ' 早盤') : '';
function glbTxCache(k, type, val) {
  const key = `glb_ss_${k.split(':')[1]}_${type}`;
  if (val === undefined) { try { return JSON.parse(localStorage[key] || 'null'); } catch (e) { return null; } }
  try { localStorage[key] = JSON.stringify(val); } catch (e) {}
}
async function glbLoadSess(k) {
  const now = Math.floor(Date.now() / 1000);
  const d = await glbRetry(ms => cnyesGet(`/v1/charting/history?resolution=1&symbol=${k}&from=${now}&to=${now - 86400 * 4}`, ms));
  let bars = [];
  for (let i = (d.t || []).length - 1; i >= 0; i--) if (d.c[i] != null) bars.push([d.t[i], d.o[i] ?? d.c[i], d.h[i] ?? d.c[i], d.l[i] ?? d.c[i], d.c[i], d.v ? d.v[i] || 0 : 0]);
  if (!bars.length) throw new Error('no bars');
  // 只留最後一個交易時段（中間斷超過 3 小時就切開）
  let st = 0;
  for (let i = bars.length - 1; i > 0; i--) if (bars[i][0] - bars[i - 1][0] > 3 * 3600) { st = i; break; }
  bars = bars.slice(st);
  const first = bars[0][0], last = bars[bars.length - 1][0];
  let start = null, end = null;
  for (const x of d.session || []) { const v = x.value || x; if (v && last >= v[0] && first <= v[1] + 60) { start = v[0]; end = v[1]; break; } }
  const q = GLB.q[k];
  const o = { type: glbSessType(first), start: start || first, end, ref: q && q.prev != null ? q.prev : bars[0][1], bars, at: Date.now() };
  GLB.ss[k] = o;
  if (k.startsWith('TWF:')) glbTxCache(k, o.type, o);
}
function glbShownSess(k) {
  const cur = GLB.ss[k];
  if (!k.startsWith('TWF:') || !GLB.txWant || (cur && cur.type === GLB.txWant)) return cur ? Object.assign({ live: true }, cur) : null;
  const c = glbTxCache(k, GLB.txWant);
  return c ? Object.assign({ live: false }, c) : { type: GLB.txWant, missing: true };
}
function glbQuote(k) {
  if (glbIsFut(k)) { const y = GLB.ys[k]; return y ? { price: y.price, prev: y.prev, chg: y.prev != null ? y.price - y.prev : null, pct: y.prev ? (y.price / y.prev - 1) * 100 : null, t: y.t } : null; }
  return GLB.q[k] || null;
}
function glbHero() {
  const box = $('#glb-hero');
  const k = GLB.sel;
  if (!box || !k) return;
  const isTx = k.startsWith('TWF:'), dec = glbDec(k);
  const sh = isTx ? glbShownSess(k) : null;
  const q = glbQuote(k);
  let st = null, when = '', type = sh ? sh.type : (q && q.t ? glbSessType(q.t) : 'night');
  if (sh && !sh.missing && !sh.live) {             // 另一盤：用存在手機的 1 分資料算
    const B = sh.bars, price = B[B.length - 1][4];
    st = { price, ref: sh.ref, o: B[0][1], h: Math.max(...B.map(b => b[2])), l: Math.min(...B.map(b => b[3])), vol: B.reduce((a, b) => a + (b[5] || 0), 0) };
    when = `${glbMD(sh.start)} 收盤`;
  } else if (sh && sh.missing) {                    // 另一盤沒存過：至少給早盤收盤（＝夜盤的參考價）
    st = type === 'day' && q && q.prev != null && glbSessType(q.t || 0) === 'night' ? { price: q.prev, closeOnly: true } : null;
    when = st ? '收盤（明細要在早盤時段打開過才有）' : '還沒有資料';
  } else if (q && q.price != null) {
    st = { price: q.price, ref: q.prev, o: q.o, h: q.h, l: q.l, vol: q.vol, amt: q.amt, chg: q.chg, pct: q.pct };
    when = q.t ? gTime(q.t) : '';
  }
  if (st && st.ref != null && st.chg == null) { st.chg = st.price - st.ref; st.pct = st.ref ? st.chg / st.ref * 100 : null; }
  const cls = st ? signClass(st.chg) : '';
  const c2 = v => v == null || st.ref == null ? '' : signClass(v - st.ref);
  let vol = '';
  if (st && isTx && st.vol) vol = `<span class="gh-vol">量 <b>${numFmt(st.vol, 0)}</b> 口</span>`;
  else if (st && k.startsWith('TWS:') && st.amt) vol = `<span class="gh-vol">成交 <b>${numFmt(st.amt / 1e8, 0)}</b> 億</span>`;
  const seg = isTx && GLB.mode === 'rt' ? `<div class="gh-seg">${['day', 'night'].map(t => `<button data-s="${t}" class="${type === t ? 'on' : ''}">${t === 'day' ? '早盤' : '夜盤'}</button>`).join('')}</div>` : '';
  box.innerHTML = `
    <div class="gh-top"><div class="gh-name">${glbLabel(k)}${isTx ? glbSessName(k, type) : ''}</div>${seg}</div>
    ${st ? `<div class="gh-main"><b class="gh-px ${cls}">${numFmt(st.price, dec)}</b>
      ${st.chg != null ? `<span class="gh-chg ${cls}">${st.chg > 0 ? '▲' : st.chg < 0 ? '▼' : ''}${numFmt(Math.abs(st.chg), dec)}</span><span class="gh-pct ${cls}">（${pctFmt(st.pct)}）</span>` : ''}${vol}</div>
    ${st.o != null || st.ref != null ? `<div class="gh-ohl">${st.o != null ? `開 <b class="${c2(st.o)}">${numFmt(st.o, dec)}</b>　高 <b class="${c2(st.h)}">${numFmt(st.h, dec)}</b>　低 <b class="${c2(st.l)}">${numFmt(st.l, dec)}</b>　` : ''}${st.ref != null ? `參考 <b>${numFmt(st.ref, dec)}</b>` : ''}</div>` : ''}` : '<div class="gh-main dim">—</div>'}
    <div class="gh-when dim">${when}</div>`;
  box.querySelectorAll('.gh-seg button').forEach(b => b.onclick = () => {
    GLB.txWant = b.dataset.s;
    glbHero();
    glbDrawChart();
  });
}

async function openGlobal() {
  showScreen('screen-global');
  if (!GLB.sel) GLB.sel = 'TWF:TXF:FUTURES';
  glbLoadCache();   // 先秀上次的數字，不要整頁空白
  if (Object.keys(GLB.q).length) glbPaint(); else $('#glb-body').innerHTML = '<div class="loading">載入中…</div>';
  await glbFetch();
  glbPaint();
  glbDrawChart();
  clearInterval(GLB.timer);
  let n = 0;
  // 數字每 20 秒更新；走勢圖每 60 秒重畫一次（避免一直閃）
  GLB.timer = setInterval(async () => {
    if (document.hidden || !$('#screen-global').classList.contains('active')) return;
    await glbFetch();
    glbPaint();
    if (++n % 3 === 0) glbDrawChart();
  }, 20000);
}

// ---------------------------------------------------------------- 首頁小條：台指期（日／夜盤）、費半、台積電 ADR
async function paintGlobalBar() {
  const box = $('#glb-bar');
  if (!box) return;
  try {
    const d = await cnyesGet('/v2/quote/quotes/TWF:TXF:FUTURES,GI:SOX:INDEX,USS:TSM:STOCK');
    const by = {};
    for (const x of d || []) by[x['200010']] = x;
    const item = (x, lbl) => x ? `<span class="gb-item"><span class="dim">${lbl}</span> <b class="${signClass(x['11'])}">${pctFmt(x['56'])}</b></span>` : '';
    const tx = by.TXF;
    box.innerHTML = (tx ? `<span class="gb-item"><span class="dim">台指期${txSession(tx['200007']) === '夜盤' ? '夜盤' : ''}</span> <b class="${signClass(tx['11'])}">${numFmt(tx['6'], 0)}</b> <span class="${signClass(tx['11'])}">${pctFmt(tx['56'])}</span></span>` : '') +
      item(by.SOX, '費半') + item(by.TSM, '台積ADR') + '<span class="gb-more">國際盤 ›</span>';
    box.hidden = false;
    // 早盤時段（含收盤後到夜盤開始前）打開 App 就順手把台指期早盤 1 分資料存手機，晚上國際盤切「早盤」才看得到；最多 5 分鐘存一次
    const hm = tx ? new Date((Date.now() / 1000 + 28800) * 1000).getUTCHours() * 60 + new Date(Date.now() + 28800000).getUTCMinutes() : 0;
    if (tx && hm >= 8 * 60 + 50 && hm < 15 * 60 && Date.now() - (GLB.daySaved || 0) > 300000) {
      GLB.daySaved = Date.now();
      GLB.q['TWF:TXF:FUTURES'] = Object.assign({}, GLB.q['TWF:TXF:FUTURES'], { price: tx['6'], chg: tx['11'], pct: tx['56'], prev: tx['21'], t: tx['200007'] });
      glbLoadSess('TWF:TXF:FUTURES').catch(() => {});
    }
  } catch (e) { /* 抓不到就不顯示 */ }
}

$('#glb-bar').addEventListener('click', () => openGlobal());
$('#btn-glb-back').addEventListener('click', () => { clearInterval(GLB.timer); goHome(); });
paintGlobalBar();
setInterval(() => { if (!document.hidden && $('#screen-home').classList.contains('active')) paintGlobalBar(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) paintGlobalBar(); });
