// 個股頁「籌碼」頁籤：法人買賣超、大戶、資券（融資融券）、分點。從 app.js 拆出（2026-09-29），共用 app.js 的全域狀態與工具函式。

// ---- 法人買賣超 ----
// 2026-11-21：圖可以切 合計／外資／投信／自營商（表格照舊四欄都列）
let instWho = 'all';
const INST_NAMES = { f: ['Foreign_Investor', 'Foreign_Dealer_Self'], t: ['Investment_Trust'], d: ['Dealer_self', 'Dealer_Hedging', 'Dealer'] };
let instRows = [];  // 目前這檔的資料：切 合計／外資／投信／自營 只重畫圖，不重抓
const lots = v => { const x = Math.round(v) || 0; return `${x > 0 ? '+' : ''}${numFmt(x)}`; };  // 買賣超、增減：一律帶正負號、整數張
const INST_LBL = { all: '合計', f: '外資', t: '投信', d: '自營' };
function drawInst() {
  if (!instRows.length) return;
  const pick = instWho === 'all' ? instRows : instRows.filter(r => INST_NAMES[instWho].includes(r.name));
  // 這段期間這個法人沒有進出過 → 每天都是 0（原本會偷偷改畫合計，看起來像這個法人在買）
  const rows = pick.length ? pick : [...new Set(instRows.map(r => r.date))].map(date => ({ date, buy: 0, sell: 0 }));
  charts.inst = renderInstitutional($('#chart-inst'), rows, 1000, { name: INST_LBL[instWho] });
}
// 上面四格：近 5 日合計＋連買／連賣幾天。days 由舊到新
function paintInstWho(byDate, days) {
  const L = days.length;
  $('#inst-when').textContent = L ? `到 ${mdTxt(days[L - 1])}` : '';
  $$('#inst-who [data-who]').forEach(b => {
    const k = b.dataset.who;
    if (!L) { b.innerHTML = `${INST_LBL[k]}<b>—</b><i>&nbsp;</i>`; return; }
    const at = i => { const v = byDate.get(days[i]); return Math.round(k === 'all' ? v.f + v.t + v.d : v[k]); };
    let sum = 0; for (let i = Math.max(0, L - 5); i < L; i++) sum += at(i);
    const sg = Math.sign(at(L - 1)); let n = 0;
    while (sg && n < L && Math.sign(at(L - 1 - n)) === sg) n++;
    const w = sg > 0 ? '買' : '賣';
    b.innerHTML = `${INST_LBL[k]}<b class="${signClass(sum)}">${lots(sum)}</b>${!sg ? '<i>最近一天 0</i>' : n === 1 ? `<i>${mdTxt(days[L - 1])} 轉${w}</i>` : `<i>連${w} ${n} 天${n === L ? '以上' : ''}</i>`}`;
  });
}
async function loadInstitutional() {
  const container = $('#chart-inst');
  const stock = currentStock, tk = tabTicket('inst');
  instRows = [];
  $('#table-inst tbody').innerHTML = '';  // 換股後別留著上一檔的數字
  paneEmpty('inst', true);
  paintInstWho(null, []);
  container.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const rows = await Api.institutional(stock.stock_id, instRange);
    if (!tabLive('inst', tk, stock)) return;
    if (!rows.length) { paneEmpty('inst', true, true); container.innerHTML = `<div class="error-msg plain">${noDataText(stock, '法人買賣超')}</div>`; return; }
    instRows = rows;
    paneEmpty('inst', false);

    // 每天：外資／投信／自營（含避險）
    const byDate = new Map();
    for (const r of rows) {
      if (!byDate.has(r.date)) byDate.set(r.date, { f: 0, t: 0, d: 0 });
      const k = Object.keys(INST_NAMES).find(x => INST_NAMES[x].includes(r.name));
      if (k) byDate.get(r.date)[k] += (r.buy - r.sell) / 1000;
    }
    const days = Array.from(byDate.keys()).sort();
    paintInstWho(byDate, days);
    drawInst();
    $('#table-inst tbody').innerHTML = days.slice(-30).reverse().map(d => {
      const v = byDate.get(d);
      return `<tr><td>${d.slice(5).replace('-', '/')}</td>${[v.f, v.t, v.d, v.f + v.t + v.d].map(x => `<td class="${signClass(Math.round(x))}">${lots(x)}</td>`).join('')}</tr>`;
    }).join('');
    foldTable($('#table-inst'), '天');
  } catch (e) {
    if (tabLive('inst', tk, stock)) container.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}
// 沒有資料的頁籤：表格標題、說明一起藏起來，不要留一張空表
// none＝確定沒有（不是還在載入）→ 連答案、切換鈕都收掉
function paneEmpty(tab, on, none) { const p = $(`#pane-${tab}`); if (p) { p.classList.toggle('no-data', on); p.classList.toggle('is-none', !!none); } }
// 為什麼沒有資料（興櫃是最常見的原因）
function noDataText(stock, what) {
  if (isEmergingStock(stock.stock_id)) return `${stock.stock_name}是興櫃股票，沒有${what}資料`;
  return `查不到這檔的${what}資料`;
}

// ---- 大戶 ----
// TDCC tiers (index 0..14): 1-999 / 1,000-5,000 / ... / 1,000,001+ shares. Boundaries in 張:
// tier index 9 = >100張, 10 = >200張, 11 = >400張, 12 = >600張, 13 = >800張.
const HOLD_BIG_START = { 100: 9, 200: 10, 400: 11, 600: 12, 800: 13, 1000: 14 };
const HOLD_RETAIL_END = { 10: 2, 50: 7, 100: 8, 200: 9, 400: 10 };
// 2026-12-25：預設 大戶 400 張以上、散戶 50 張以下（原本兩邊都是 400 → 兩條線剛好上下顛倒，等於只有一條）；選過的會記住
let holdBig = 400, holdRetail = 50, holdMode = 'pct';
try {
  const s = JSON.parse(localStorage.getItem('hold_set') || 'null');
  if (s && HOLD_BIG_START[s.b] != null && HOLD_RETAIL_END[s.r] != null) { holdBig = s.b; holdRetail = s.r; holdMode = s.m === 'ppl' ? 'ppl' : 'pct'; }
} catch (e) {}
// quick：本站每週累積的檔（mk/td，2026-11-13 起；只有 400／1000 張以上、50 張以下的比例）；weeks：Google 後端查來的 26 週、15 個級距
let holdData = { weeks: [], quick: null, prices: [], full: '' };

function fmtWeek(d) { return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`; }

function holdPaintBar() {
  [['#hold-big', holdBig, '張以上'], ['#hold-retail', holdRetail, '張以下']].forEach(([s, v, t]) => { const el = $(s); el.value = String(v); el.parentElement.querySelector('b').textContent = `${v} ${t}`; el.parentElement.title = s === '#hold-big' ? '大戶門檻' : '散戶門檻'; });
  $$('#hold-mode .range-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === holdMode));
}
function holdSet(k, v) {
  if (k === 'b') holdBig = v; else if (k === 'r') holdRetail = v; else holdMode = v;
  try { localStorage.setItem('hold_set', JSON.stringify({ b: holdBig, r: holdRetail, m: holdMode })); } catch (e) {}
  holdPaintBar();
  redrawHolders();
  if (currentStock && !holdData.weeks.length && holdData.full !== 'wait') holdLoadFull(currentStock);
}
holdPaintBar();

// 目前選的門檻，每週的 大戶／散戶
function holdRows() {
  const byDate = new Map();
  const Q = holdData.quick, qb = { 400: 0, 1000: 1 }[holdBig];
  if (Q && holdMode === 'pct' && qb != null && holdRetail === 50) Q.weeks.forEach((d, i) => { if (Q.s[qb][i] != null && Q.s[2][i] != null) byDate.set(d, { date: d, big: Q.s[qb][i], retail: Q.s[2][i] }); });
  const arr = holdMode === 'pct' ? 'pct' : 'ppl';
  const sum = (a, from, to) => { let s = 0; for (let i = from; i <= to; i++) s += a[i] || 0; return s; };
  for (const w of holdData.weeks) {
    if (!w[arr] || !w[arr].length) continue;
    byDate.set(fmtWeek(w.d), { date: fmtWeek(w.d), big: sum(w[arr], HOLD_BIG_START[holdBig], 14), retail: sum(w[arr], 0, HOLD_RETAIL_END[holdRetail]) });
  }
  return [...byDate.values()].sort((a, b) => a.date < b.date ? -1 : 1);
}

function redrawHolders() {
  const container = $('#chart-holders'), note = $('#hold-note');
  const rows = holdRows(), st = holdData.full;
  note.hidden = !(rows.length && !holdData.weeks.length && st);
  note.className = `hint pad${st === 'fail' ? ' can-retry' : ''}`;
  note.textContent = st === 'fail' ? '更早的資料這次沒抓到　點這裡重試' : '更早的資料載入中，約 30 秒…';
  paneEmpty('holders', !rows.length, !rows.length && st === 'none');
  if (!rows.length) {
    disposeChart(container);
    container.innerHTML = st === 'fail' ? '<div class="error-msg can-retry">這次沒抓到</div>'
      : st === 'none' ? `<div class="error-msg plain">${noDataText(currentStock, '大戶持股')}</div>` : '<div class="loading">載入中，第一次查約 30 秒…</div>';
    return;
  }
  // 那一週最後一個交易日的收盤價
  const px = holdData.prices;
  let j = 0, lastClose = null;
  const priceSeries = rows.map(r => {
    while (j < px.length && px[j].date <= r.date) { lastClose = px[j].close; j++; }
    return lastClose == null ? null : { time: r.date, value: lastClose };
  }).filter(Boolean);
  const isPct = holdMode === 'pct', digits = isPct ? 2 : 0;
  charts.holders = renderHolders(container, rows.map(r => ({ time: r.date, value: r.big })), rows.map(r => ({ time: r.date, value: r.retail })), priceSeries, digits,
    [`大戶 ${holdBig} 張以上`, `散戶 ${holdRetail} 張以下`]);

  const u = isPct ? '%' : '人';
  $('#table-holders thead').innerHTML = `<tr><th>日期</th><th>大戶（${u}）</th><th>增減</th><th>散戶（${u}）</th><th>增減</th></tr>`;
  const fmt = v => numFmt(v, digits);
  const chg = v => { if (v == null) return '<td class="flat">—</td>'; const x = Number(v.toFixed(digits)); return `<td class="${signClass(x)}">${x > 0 ? '+' : ''}${fmt(x)}</td>`; };
  $('#table-holders tbody').innerHTML = rows.map((r, i) => {
    const p = rows[i - 1];
    return `<tr><td>${r.date.slice(5).replace('-', '/')}</td><td>${fmt(r.big)}</td>${chg(p ? r.big - p.big : null)}<td>${fmt(r.retail)}</td>${chg(p ? r.retail - p.retail : null)}</tr>`;
  }).reverse().join('');
  foldTable($('#table-holders'), '週');
}

async function loadHolders() {
  const container = $('#chart-holders');
  const stock = currentStock, tk = tabTicket('holders');
  holdData = { weeks: [], quick: null, prices: [], full: 'wait' };  // 載入中點級距按鈕時，別畫出上一檔
  $('#table-holders tbody').innerHTML = '';
  $('#hold-note').hidden = true;
  paneEmpty('holders', true);
  disposeChart(container);
  container.innerHTML = '<div class="loading">載入中…</div>';
  holdersQuick(stock);
  const live = () => tabLive('holders', tk, stock);
  // 先畫本站的（不到 1 秒），股價晚到再補灰線
  try {
    const d = await fetchJsonRetry(`mk/td/${String(stock.stock_id).slice(0, 2)}.json`);
    if (!live()) return;
    if (d && d.s[stock.stock_id]) holdData.quick = { weeks: d.weeks, s: d.s[stock.stock_id] };
  } catch (e) { /* 沒有就等完整的 */ }
  if (!live()) return;
  redrawHolders();
  Api.daily(stock, 220).then(px => { if (live()) { holdData.prices = px; if (holdRows().length) redrawHolders(); } }).catch(() => {});
  // 本站已經累積滿半年、選的門檻也有 → 不用再問 Google 後端
  if (holdRows().length >= 26) { holdData.full = ''; return; }
  holdLoadFull(stock, tk);
}
async function holdLoadFull(stock, tk) {
  const live = () => currentStock === stock && (tk == null || tabLive('holders', tk, stock));
  holdData.full = 'wait';
  redrawHolders();
  try {
    const weeks = await Backend.holders(stock.stock_id, 26);
    if (!live()) return;
    holdData.weeks = weeks || [];
    holdData.full = holdData.weeks.length ? '' : 'none';
  } catch (e) {
    if (!live()) return;
    holdData.full = 'fail';
  }
  redrawHolders();
}

// 大戶頁籤最上面的答案（mk/tdcc.json）：400 張以上占多少、這週增減、跟其他股票比
async function holdersQuick(stock) {
  const box = $('#holders-quick');
  if (!box) return;
  const pill = (nm, v, u, x, n) => `<div class="cs-pill flat"><span class="dim">${nm}</span><b>${v == null ? '—' : numFmt(v, n) + u}</b><span class="${x ? signClass(x) : 'dim'}">${x == null ? '&nbsp;' : x === 0 ? '這週沒變' : `這週 ${x > 0 ? '+' : ''}${numFmt(x, n)}`}</span></div>`;
  const draw = (when, big, sub, a) => { box.innerHTML = ansHtml('400 張以上的大戶持股', when, big, sub) + `<div class="cs-pills">${pill('千張以上', a[0], '%', a[1], 2)}${pill('50 張以下', a[2], '%', a[3], 2)}${pill('股東人數', a[4], '', a[5], 0)}</div>`; };
  draw('', '<span class="dim">—</span>', '&nbsp;', []);
  try {
    const td = await Mk.load('tdcc');
    if (currentStock !== stock) return;
    const s = td.s[stock.stock_id];
    if (!s) { box.innerHTML = ''; return; }
    const W = td.weeks.length, id0 = /^00/.test(stock.stock_id);
    // 大戶比例在全市場普通股的排名（前 X%）
    const all = Object.entries(td.s).filter(([id, v]) => /^[1-9]\d{3}$/.test(id) && v[0][W - 1] != null && v[3][W - 1] >= 100).map(([, v]) => v[0][W - 1]);
    const at = (a, n) => { const v = a[W - 1], p = a[W - 2]; return [v, v != null && p != null ? Number((v - p).toFixed(n)) : null]; };
    const [b, bx] = at(s[0], 2), rank = b == null || id0 ? null : Math.min(99, Math.round(all.filter(x => x < b).length / all.length * 100));
    draw(`${mdTxt(td.weeks[W - 1])} 集保`, `${b == null ? '—' : numFmt(b, 2) + '%'}${bx == null ? '' : `<small class="${signClass(bx)}">${bx === 0 ? '這週沒變' : `這週 ${bx > 0 ? '+' : ''}${numFmt(bx, 2)}`}</small>`}`,
      rank != null ? `比 <b>${rank}%</b> 的上市櫃股票高` : id0 ? 'ETF 的大戶多半是法人、壽險' : '&nbsp;', [...at(s[1], 2), ...at(s[2], 2), ...at(s[3], 0)]);
  } catch (e) { if (currentStock === stock) failLine(box, '大戶摘要', () => holdersQuick(stock)); }
}

// ---- 資券（融資融券，FinMind）----
// 答案：融資剩多少、5 日增減、券資比／當沖／借券。增減不上紅綠（融資變多不是好也不是壞）
async function paintMarginAns(stock, tk, rows) {
  const box = $('#margin-ans'), n = rows.length, r = rows[n - 1], m = r.MarginPurchaseTodayBalance, s = r.ShortSaleTodayBalance;
  const draw = more => {
    const sh = n > 5 ? Mk.capSh(stock.stock_id, rows[n - 6].date) : 1, p = n > 5 ? Math.round(rows[n - 6].MarginPurchaseTodayBalance * sh) : null, x = p != null ? m - p : null, cp = sh !== 1 ? Mk.capOf(stock.stock_id) : null;
    box.innerHTML = ansHtml('融資餘額', mdTxt(r.date), `${numFmt(m)} 張${x == null ? '' : `<small class="${signClass(x)}">5 日 ${lots(x)}${p ? `（${pctFmt(x / p * 100, 1)}）` : ''}</small>`}`, `券資比 <b>${m ? (s / m * 100).toFixed(1) + '%' : '—'}</b>${more}`, ...(cp ? [`${mdTxt(cp[0])} ${cp[2] < 1 ? '減資' : '分割'}，之前的張數已換算再比`] : [])); };
  draw('');
  try {
    const d = await Mk.load('dt'), v = d.s[stock.stock_id];
    if (!v || !tabLive('margin', tk, stock)) return;
    const last = a => { for (let k = a.length - 1; k >= 0; k--) if (a[k] != null) return a[k]; return null; }, a = last(v[0]), b = last(v[1]), dl = a => { for (let k = a.length - 1; k >= 0; k--) if (a[k] != null) return d.days[k]; return ''; }, w = z => z && z !== r.date ? `<span class="dim">（${mdTxt(z)}）</span>` : '';
    draw(`${a == null ? '' : `・當沖 <b>${a.toFixed(1)}%</b>${w(dl(v[0]))}`}${b == null ? '' : `・借券 <b>${numFmt(b)}</b> 張${w(dl(v[1]))}`}`);
  } catch (e) { /* 下面「當沖和借券」那段會寫沒抓到 */ }
}
async function loadMargin() {
  const container = $('#chart-margin');
  const stock = currentStock, tk = tabTicket('margin');
  $('#table-margin tbody').innerHTML = '';
  paneEmpty('margin', true);
  $('#margin-ans').innerHTML = ansWait('融資餘額');
  container.innerHTML = '<div class="loading">載入中…</div>';
  $('#dt-sbl').innerHTML = '';
  try {
    const [rows, px] = await Promise.all([
      Api.margin(stock.stock_id, marginRange),
      Api.daily(stock, marginRange).catch(() => []),
      Mk.load('day').catch(() => null),  // 減資／分割的換算倍率在這裡
    ]);
    if (!tabLive('margin', tk, stock)) return;
    if (!rows.length) {
      paneEmpty('margin', true, true);
      container.innerHTML = `<div class="error-msg plain">${isEmergingStock(stock.stock_id) ? `${stock.stock_name}是興櫃股票，不能融資融券` : '這檔不能融資融券，所以沒有資料'}</div>`;
    } else {
      paneEmpty('margin', false);
      rows.sort((a, b) => (a.date < b.date ? -1 : 1));
      paintMarginAns(stock, tk, rows);
      const dates = new Set(rows.map(r => r.date));
      charts.margin = renderMargin(container,
        rows.map(r => ({ time: r.date, value: r.MarginPurchaseTodayBalance })),
        rows.map(r => ({ time: r.date, value: r.ShortSaleTodayBalance })),
        px.filter(r => dates.has(r.date)).map(r => ({ time: r.date, value: r.close })));
      const chg = v => `<td class="${signClass(v)}">${lots(v)}</td>`;
      $('#table-margin tbody').innerHTML = rows.slice(-30).reverse().map(r => {
        const m = r.MarginPurchaseTodayBalance, s = r.ShortSaleTodayBalance, k = Mk.capDay(stock.stock_id, r.date);
        return `<tr><td>${r.date.slice(5).replace('-', '/')}</td><td>${numFmt(m)}</td>${chg(m - Math.round(r.MarginPurchaseYesterdayBalance * k))}
          <td>${numFmt(s)}</td>${chg(s - Math.round(r.ShortSaleYesterdayBalance * k))}<td>${m ? (s / m * 100).toFixed(1) + '%' : '—'}</td></tr>`;
      }).join('');
      foldTable($('#table-margin'), '天');
    }
  } catch (e) {
    if (tabLive('margin', tk, stock)) container.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
  loadDtSbl(stock, tk);
}

// 當沖占比、借券賣出（2026-11-21）：mk/dt.json（Agent chip_extra.py，近 20 個交易日）
async function loadDtSbl(stock, tk) {
  const box = $('#dt-sbl');
  if (!box || !tabLive('margin', tk, stock)) return;
  box.innerHTML = '';
  let d;
  try { [d] = await Promise.all([Mk.load('dt'), Mk.load('day').catch(() => null)]); } catch (e) { if (tabLive('margin', tk, stock)) failLine(box, '當沖和借券', () => loadDtSbl(stock, tk)); return; }
  if (!tabLive('margin', tk, stock)) return;
  const s = d.s[stock.stock_id];
  if (!s) return;  // 沒有當沖、借券（興櫃、少數股票）→ 整段不顯示
  const [ratio, bal, sell] = s, L = d.days.length;
  const last = a => { for (let k = L - 1; k >= 0; k--) if (a[k] != null) return [a[k], k]; return [null, -1]; };
  const [r0] = last(ratio), [b0, bi] = last(bal);
  const b5 = bi >= 5 && bal[bi - 5] != null ? Math.round(bal[bi - 5] * Mk.capSh(stock.stock_id, d.days[bi - 5])) : null;
  const mk = d.mkt[(typeof marketFor === 'function' && marketFor(stock.stock_id) === 'TWO') ? 'otc' : 'tse'] || [];
  const v20 = ratio.filter(x => x != null), r20 = v20.length ? v20.reduce((a, b) => a + b, 0) / v20.length : null;
  const pc = v => v == null ? '—' : `${(+v).toFixed(1)}%`;
  box.innerHTML = `<div class="section-label">當沖和借券 <small>近 ${L} 個交易日</small></div>
    <div class="ans-s pad">當沖占成交 <b>${pc(r0)}</b>（20 日平均 ${pc(r20)}、大盤 ${pc(mk[mk.length - 1])}）</div>
    <div class="ans-s pad">借券賣出餘額 <b>${b0 == null ? '—' : numFmt(b0)}</b> 張${b5 != null && b0 != null ? `（5 日 <b class="${signClass(b0 - b5)}">${lots(b0 - b5)}</b>）` : ''}</div>
    <div class="chart-container" id="chart-dtsbl"></div>
    <div class="table-wrap"><table class="data-table compact" id="table-dtsbl"><thead><tr><th>日期</th><th>當沖占比</th><th>借券賣出</th><th>借券餘額</th><th>增減</th></tr></thead><tbody>
    ${d.days.map((day, i) => i).reverse().map(i => `<tr><td>${d.days[i].slice(5).replace('-', '/')}</td><td>${pc(ratio[i])}</td><td>${sell[i] == null ? '—' : numFmt(sell[i])}</td>
      <td>${bal[i] == null ? '—' : numFmt(bal[i])}</td>${i > 0 && bal[i] != null && bal[i - 1] != null ? (x => `<td class="${signClass(x)}">${lots(x)}</td>`)(bal[i] - Math.round(bal[i - 1] * Mk.capDay(stock.stock_id, d.days[i]))) : '<td>—</td>'}</tr>`).join('')}
    </tbody></table></div>
    ${howTo('當沖占比越高，短線客越多、股價通常晃得越大。借券賣出＝向別人借股票來賣（看空或避險），餘額變多代表空方加碼。盤後更新。')}`;
  foldTable($('#table-dtsbl'), '天');
  const el = $('#chart-dtsbl'), chart = makeChart(el, STATIC_CHART), qo = { priceLineVisible: false, lastValueVisible: false };
  chart.addSeries(LightweightCharts.HistogramSeries, { ...qo, color: 'rgba(122,162,247,0.7)', priceFormat: { type: 'custom', minMove: 0.1, formatter: v => `${Math.round(v)}%` } }, 0)
    .setData(d.days.map((t, i) => ratio[i] == null ? { time: t } : { time: t, value: ratio[i] }));
  chart.addSeries(LightweightCharts.LineSeries, { ...qo, color: CO.gold, lineWidth: 2, priceFormat: qtyFmt(bal) }, 1)
    .setData(d.days.map((t, i) => ({ time: t, value: bal[i] })).filter(p => p.value != null));
  labelPanes(chart, el, d.days, [
    { pane: 0, name: '當沖占比', dot: CO.blue, top: 0.24, bottom: 0, val: i => lbN(ratio[i], v => numFmt(v, 1) + '%') },
    { pane: 1, name: '借券賣出餘額', dot: CO.gold, top: 0.42, val: i => lbN(bal[i], numFmt, '張') }]);
  showAllBars(chart, L);
}

// ---- 分點 ----
const BRANCH_LABEL = { 1: '1 日', 2: '近 5 日', 3: '近 10 日', 4: '近 20 日' };
const BRANCH_NOTE_STOCK = '主力＝買超最多的 15 個分點，減掉賣超最多的 15 個分點（張）。點分點看它最近 20 個交易日在這檔的進出。資料：券商公開的「主力進出」頁，盤後約傍晚更新。';
const BRANCH_NOTE_WB = '把同一個分點在這檔股票所有權證的買賣加總（金額＝張數 × 權證收盤價）。買認購＝看多，買認售＝看空。只算當天成交 30 萬元以上的權證，已扣掉發行商自己造市的席位；「總公司」常是券商自營。約 20:10 更新。點分點看每天明細和買了哪些權證。';
let branchMode = localStorage.getItem('branch_mode') === 'warrant' ? 'warrant' : 'stock';

// 「股票分點 | 權證分點」切換（期間按鈕共用：權證分點時＝近 N 個掃描日）
function paintBranchMode() {
  $$('#branch-mode .range-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === branchMode));
  const note = $('#branch-note');
  if (note) note.innerHTML = howTo(branchMode === 'warrant' ? BRANCH_NOTE_WB : BRANCH_NOTE_STOCK, '這些數字怎麼來');
}
$$('#branch-mode .range-btn').forEach(btn => btn.addEventListener('click', () => {
  branchMode = btn.dataset.mode;
  lsSet('branch_mode', branchMode);
  paintBranchMode();
  loadBranch();
}));
paintBranchMode();

const wbCache = {};
async function fetchWarrantBranch(id) {
  const key = `${id}_${Math.floor(Date.now() / 6e5)}`;  // 10 分鐘內同一份
  if (wbCache[key]) return wbCache[key];
  const d = await fetchJsonRetry(`wb/${encodeURIComponent(id)}.json`);
  if (d) wbCache[key] = d;
  return d;
}

// 左右兩欄名單：先看誰在買、誰在賣；買進賣出張數按「明細」才看
let brDetail = false;
const brCol = (title, unit, dir, list) => `<div class="${dir}"><h4>${title}<small>${unit}</small></h4>${list.slice(0, 10).map(r => `<p class="br-go" role="button" data-i="${r.i}"><i style="width:${r.w}%"></i><span>${r.tag || ''}${r.name}</span><b>${r.v}</b></p>`).join('') || '<p><span class="dim">沒有</span></p>'}</div>`;
function brWire(body, pick) {
  const two = body.querySelector('.br2'), full = body.querySelector('.br-full'), b = body.querySelector('.br-more');
  const paint = () => { two.hidden = brDetail; full.hidden = !brDetail; b.textContent = brDetail ? '收起明細' : b.dataset.t; };
  b.onclick = () => { brDetail = !brDetail; paint(); };
  paint();
  body.querySelectorAll('.br-go, .br-link').forEach(el => el.addEventListener('click', () => pick(el.dataset.i)));
}
const wan = v => `${v > 0 ? '+' : ''}${numFmt(Math.round(v / 1e4))}`;

async function loadWarrantBranch() {
  const body = $('#branch-body');
  const sum = $('#branch-summary');
  const stock = currentStock, tk = tabTicket('branch');
  body.innerHTML = '<div class="loading">載入中…</div>';
  sum.innerHTML = ansWait('認購權證買賣相抵');
  try {
    const d = await fetchWarrantBranch(stock.stock_id);
    if (!tabLive('branch', tk, stock)) return;
    if (!d || !d.br.length) {
      sum.innerHTML = '';
      body.innerHTML = '<div class="error-msg plain">沒有權證分點資料<br>這檔沒有權證，或最近 20 天沒有分點大量買賣</div>';
      return;
    }
    const want = { 1: 1, 2: 5, 3: 10, 4: 20 }[branchPeriod];
    const days = d.days.slice(0, want);
    const rows = d.br.map(b => {
      let call = 0, put = 0, buyD = 0, sellD = 0;
      days.forEach(dt => {
        const v = b.d[dt];
        if (!v) return;
        call += v[0]; put += v[1];
        if (v[0] > 0) buyD++; else if (v[0] < 0) sellD++;
      });
      return { ...b, call, put, buyD, sellD };
    }).filter(r => r.call || r.put);
    const buy = rows.filter(r => r.call > 0).sort((a, b) => b.call - a.call).slice(0, 15);
    const sell = rows.filter(r => r.call < 0).sort((a, b) => a.call - b.call).slice(0, 15);
    const bear = rows.filter(r => r.put > 0).sort((a, b) => b.put - a.put).slice(0, 5);
    const tot = a => a.reduce((s, r) => s + r.call, 0);
    const span = days.length > 1 ? `近 ${days.length} 天・到 ${mdTxt(d.days[0])}` : mdTxt(d.days[0]);
    const net = tot(rows);
    sum.innerHTML = !buy.length && !sell.length ? ansHtml('認購權證買賣相抵', span, '沒有大買賣', '這段時間沒有分點大買或大賣這檔的認購權證') : ansHtml('認購權證買賣相抵', span, `<span><span class="${signClass(net)}">${wan(net)}</span> 萬元</span>`,
      `買最多的 ${buy.length} 個分點 <b class="up">${wan(tot(buy))}</b>・賣最多的 ${sell.length} 個 <b class="down">${wan(tot(sell))}</b> 萬元`);
    const all = buy.concat(sell), max = Math.max(1, ...all.map(r => Math.abs(r.call)));
    const tag = r => typeof branchTypeTag === 'function' ? branchTypeTag(r) : '';
    const short = r => { const k = { 隔日沖: ['沖', 't-c'], 波段: ['波', 't-b'], 混合: ['混', 't-m'] }[r.t]; return k ? `<span class="brt-tag ${k[1]}">${k[0]}</span>` : ''; };
    const col = list => list.map(r => ({ i: all.indexOf(r), name: r.n, tag: short(r), v: wan(r.call), w: Math.round(Math.abs(r.call) / max * 100) }));
    const table = (list, dir) => !list.length ? '' : `
      <div class="branch-title ${dir}">${dir === 'up' ? '買認購' : '賣認購'}（萬元）</div>
      <div class="table-wrap">
        <table class="data-table compact branch-table">
          <thead><tr><th>分點</th><th>認購淨額</th><th>買/賣天</th><th>認售</th></tr></thead>
          <tbody>${list.map(r => `<tr>
            <td><span class="br-link" data-i="${all.indexOf(r)}">${r.n}</span>${r.hq ? ' <span class="dim">總公司</span>' : ''}${tag(r)}</td>
            <td class="barcell ${dir}"><div class="bar ${dir}" style="width:${Math.round(Math.abs(r.call) / max * 100)}%"></div><span>${wan(r.call)}</span></td>
            <td>${r.buyD}/${r.sellD}</td>
            <td>${r.put ? wan(r.put) : '—'}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>`;
    body.innerHTML = `<div class="br2">${brCol('買認購', '萬元', 'up', col(buy))}${brCol('賣認購', '萬元', 'down', col(sell))}</div>
      <div class="br-full" hidden>${table(buy, 'up')}${table(sell, 'down')}</div>
      <button type="button" class="tb-more br-more" data-t="看前 15 名和買賣天數"></button>
      ${bear.length ? `<div class="section-label">買認售 <small>看空・萬元</small></div><div class="ans-s pad">${bear.map(r => `${r.n} ${wan(r.put)}`).join('、')}</div>` : ''}`;
    brWire(body, i => openWarrantBranchHist(stock, d, all[i].n));
  } catch (e) {
    if (tabLive('branch', tk, stock)) body.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

const M_CLOSE = '<button class="modal-btn" data-close style="text-align:center;margin-top:12px">關閉</button>';
// 彈窗裡載入失敗：留著標題、重試、關閉（原本只剩一行字，關不掉）
function modalFail(head, e, again) {
  $('#modal-card').innerHTML = `${head}<div class="error-msg can-retry">載入失敗：${errText(e)}</div>${M_CLOSE}`;
  $('#modal-card .can-retry').addEventListener('click', ev => { ev.stopPropagation(); again(); });
}
function openWarrantBranchHist(stock, d, name) {
  const b = d.br.find(x => x.n === name);
  if (!b) return;
  const rows = d.days.filter(dt => b.d[dt]).map(dt => ({ dt, call: b.d[dt][0], put: b.d[dt][1] }));
  const max = Math.max(1, ...rows.map(r => Math.abs(r.call)));
  showModal(`
    <div class="modal-title">${name}｜${stock.stock_name} 權證</div>
    <div class="brh-sum">買最多的權證：${b.w.join('、') || '—'}</div>
    <div class="table-wrap brh-wrap">
      <table class="data-table compact branch-table">
        <thead><tr><th>日期</th><th>認購淨額（萬）</th><th>認售（萬）</th></tr></thead>
        <tbody>${rows.map(r => {
          const dir = r.call >= 0 ? 'up' : 'down';
          return `<tr><td>${r.dt.slice(5).replace('-', '/')}</td>
            <td class="barcell ${dir}"><div class="bar ${dir}" style="width:${Math.round(Math.abs(r.call) / max * 100)}%"></div><span>${wan(r.call)}</span></td>
            <td>${r.put ? wan(r.put) : '—'}</td></tr>`;
        }).join('')}</tbody>
      </table>
    </div>
    ${M_CLOSE}`);
}

// silent＝背景換上剛抓到的新資料（不閃「載入中」）
async function loadBranch(silent) {
  if (branchMode === 'warrant') return loadWarrantBranch();
  const body = $('#branch-body');
  const sum = $('#branch-summary');
  const stock = currentStock, tk = tabTicket('branch');
  if (silent !== true) { body.innerHTML = '<div class="loading">載入中…</div>'; sum.innerHTML = ansWait('主力買賣超', 2); }
  try {
    const d = await Backend.branch(stock.stock_id, branchPeriod);
    if (!tabLive('branch', tk, stock)) return;
    const sig = JSON.stringify([stock.stock_id, branchPeriod, d.date, d.buy, d.sell]), soft = silent === true && !!body.querySelector('.br2');
    if (soft && body._sig === sig) return;
    const old = soft ? { hist: $('#main-hist'), type: $('#br-type'), b20: ($('#br-20') || {}).innerHTML, top: $('.tab-content').scrollTop, h: body.offsetHeight } : null;
    body._sig = '';
    if (!d.buy.length && !d.sell.length) { sum.innerHTML = ''; body.innerHTML = `<div class="error-msg plain">${isEmergingStock(stock.stock_id) ? noDataText(stock, '分點') : '查不到分點資料<br>ETF 通常沒有；一般股票可能是當天沒有成交'}</div>`; return; }
    const net = (d.sumBuy || 0) - (d.sumSell || 0);
    const px = v => v ? numFmt(v, v >= 500 ? 0 : 2) : '—';
    sum.innerHTML = ansHtml(`主力買賣超（${BRANCH_LABEL[branchPeriod]}）`, mdTxt(d.date), `<span><span class="${signClass(net)}">${lots(net)}</span> 張</span>`,
      `買超分點平均買在 <b>${px(d.avgBuyCost)}</b>，賣超分點賣在 <b>${px(d.avgSellCost)}</b>`, '<span id="br-20">近 20 日 …</span>');
    const all = d.buy.concat(d.sell), max = Math.max(1, ...all.map(r => r.net || 0));
    const mark = r => r.bid ? `<em class="brt-b" data-bid="${r.bid}"></em>` : '';
    const col = list => list.map(r => ({ i: all.indexOf(r), name: r.name, tag: mark(r), v: numFmt(r.net), w: Math.round((r.net || 0) / max * 100) }));
    const table = (rows, dir) => `
      <div class="branch-title ${dir}">${dir === 'up' ? '買超分點' : '賣超分點'}（張）</div>
      <div class="table-wrap">
        <table class="data-table compact branch-table">
          <thead><tr><th>分點</th><th>買進</th><th>賣出</th><th>${dir === 'up' ? '買超' : '賣超'}</th><th>占成交</th></tr></thead>
          <tbody>${rows.map(r => `<tr>
            <td>${mark(r)}${r.bid ? `<span class="br-link" data-i="${all.indexOf(r)}">${r.name}</span>` : r.name}</td>
            <td>${numFmt(r.buy)}</td>
            <td>${numFmt(r.sell)}</td>
            <td class="barcell ${dir}"><div class="bar ${dir}" style="width:${Math.round((r.net || 0) / max * 100)}%"></div><span>${numFmt(r.net)}</span></td>
            <td>${r.pct != null ? r.pct.toFixed(2) + '%' : '—'}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>`;
    body.innerHTML = `<div class="br2">${brCol('買超', '張', 'up', col(d.buy))}${brCol('賣超', '張', 'down', col(d.sell))}</div>
      <div class="br-full" hidden>${table(d.buy, 'up')}${table(d.sell, 'down')}</div>
      <button type="button" class="tb-more br-more" data-t="看前 15 名和買進、賣出張數"></button>
      <div id="br-type"></div><div id="main-hist"></div>`;
    brWire(body, i => { const r = all[i]; if (r && r.bid) openBranchHist(stock, r.bid, r.bhid || r.bid, r.name); });
    body._sig = sig;
    if (old) {
      body.style.minHeight = `${old.h}px`;
      if (old.hist && old.hist.firstChild) $('#main-hist').replaceWith(old.hist);
      if (old.b20) $('#br-20').innerHTML = old.b20;
    }
    loadMainHist(stock, tk, d.date, !!old).finally(() => { body.style.minHeight = ''; });
    if (typeof brTypeInit === 'function') brTypeInit(stock, tk, d);
    if (old) $('.tab-content').scrollTop = old.top;
  } catch (e) {
    if (tabLive('branch', tk, stock) && !(silent === true && body.querySelector('.br2'))) body.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

// 主力買賣超歷史（2026-11-21）：每天前 15 大買超分點合計 − 前 15 大賣超分點合計（張），近 20 個交易日。
// 快速後端 action=mainHist（一次抓 20 天、CDN 快取 1 小時）；交易日用 mk/inst.json 的日期＋分點頁最新資料日。
const mainHistCache = {};
// 近 20 個交易日主力買賣超（分點頁與 K 線「主力」疊圖共用；同一檔同一天只抓一次）
async function getMainHist(stockId, latest) {
  let days = [];
  try { days = (await Mk.load('inst')).days.slice(-20); } catch (e) {}
  const lt = latest ? latest.replace(/\//g, '-') : '';
  if (lt && !days.includes(lt) && (!days.length || lt > days[days.length - 1])) days = days.concat(lt).slice(-20);
  if (!days.length) throw new Error('沒有交易日資料');
  const key = `${stockId}_${days[days.length - 1]}`;
  if (!mainHistCache[key]) {
    mainHistCache[key] = (async () => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 15000);
      try {
        const j = await (await fetch(`${FAST_URL}?action=mainHist&id=${stockId}&dates=${days.join(',')}`, { signal: ctl.signal })).json();
        if (j.status !== 200) throw new Error(j.error || '抓不到');
        let rows = j.data;
        const lack = () => days.filter(d => !rows.some(r => r.date === d));
        let miss = lack();
        if (miss.length && miss.length <= 8) {
          try {
            const j2 = await (await fetch(`${FAST_URL}?action=mainHist&id=${stockId}&dates=${miss.join(',')}`, { signal: ctl.signal })).json();
            if (j2.status === 200) { rows = rows.concat(j2.data).sort((a, b) => a.date < b.date ? -1 : 1); miss = lack(); }
          } catch (e) { /* 補不到就照實寫 */ }
        }
        rows.days = days; rows.miss = miss;
        return rows;
      } finally { clearTimeout(t); }
    })();
    mainHistCache[key].catch(() => { delete mainHistCache[key]; });  // 失敗的不要留著，下次重抓
  }
  return mainHistCache[key];
}
// 主力買進均價（2026-12-03，路線圖第 7 步）：近 20 日「前 15 大買超分點」的買進均價，用每天的買超張數加權
// ＝ Σ(合計買超張 × 富邦平均買超成本) ÷ Σ合計買超張。每天前 15 大是不同分點 → 是「最積極買方的買進價」，不是持股成本。
// 專家小組定（不要為了好看調參數）：有效天數 <10 不算；盤中不含今天；ETF 不算。只描述，不是支撐壓力、不是買賣訊號。
const MC_RULE = { minDays: 10 };
function mainAvgCost(rows, stockId) {
  if (stockId && /^00/.test(stockId)) return null;
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const open = typeof twMarketOpen === 'function' && twMarketOpen();
  const cp = stockId ? Mk.capOf(stockId) : null;  // 減資／分割前的價格跟現在不能一起平均
  const ok = (rows || []).filter(r => r.buy > 0 && r.buyCost > 0 && !(open && r.date === today) && !(cp && r.date < cp[0]));
  if (ok.length < MC_RULE.minDays) return null;
  const sb = ok.reduce((a, r) => a + r.buy, 0);
  if (!(sb > 0)) return null;
  return { avg: ok.reduce((a, r) => a + r.buy * r.buyCost, 0) / sb, n: ok.length, from: ok[0].date, to: ok[ok.length - 1].date,
    net: ok.reduce((a, r) => a + (r.net || 0), 0) };
}
async function loadMainHist(stock, tk, latest, soft) {  // soft＝畫面上已經有一份，新的到了再換、展開的表維持展開
  const box = $('#main-hist');
  if (!box) return;
  const head = (n, miss) => `<div class="section-label">主力每天買賣超 <small>近 ${n} 個交易日・張${!miss || !miss.length ? '' : miss.length > 3 ? `（${miss.length} 天沒有資料）` : `（${miss.map(mdTxt).join('、')} 沒有資料）`}</small></div>`;
  if (!soft || !box.querySelector('canvas')) box.innerHTML = `${head(20)}<div class="chart-container" id="chart-main"><div class="loading">載入中，約 6 秒…</div></div>`;
  try {
    const rows = await getMainHist(stock.stock_id, latest);
    if (!tabLive('branch', tk, stock) || !$('#main-hist')) return;
    const D = rows.days, tot = n => rows.filter(r => r.date >= D[Math.max(0, D.length - n)]).reduce((a, r) => a + r.net, 0), up = rows.filter(r => r.net > 0).length;
    const mc = mainAvgCost(rows, stock.stock_id), t20 = tot(20), t5 = tot(5), b20 = $('#br-20');
    // 看 5／10／20 日時上面已經有那段期間的合計（算法不同：那是整段期間的前 15 名），這行就不再列同名的數字
    if (b20) b20.innerHTML = Number(branchPeriod) !== 1 ? `近 ${D.length} 個交易日裡，${up} 天是買超` : `近 5 日 <b class="${signClass(t5)}">${lots(t5)}</b>　近 ${D.length} 日 <b class="${signClass(t20)}">${lots(t20)}</b> 張（買超 ${up} 天）`;
    const opened = !!box.querySelector('.mh-more[open]'), top = $('.tab-content').scrollTop;
    disposeChart($('#chart-main'));
    box.innerHTML = `${head(D.length, rows.miss)}
      <div class="chart-container" id="chart-main"></div>
      ${mc ? `<div class="ans-s pad">買方均價 <b>${numFmt(mc.avg, mc.avg >= 500 ? 0 : 2)}</b>：近 ${mc.n} 日這些買超分點的平均買價。每天的分點不一樣，不是誰的持股成本，也不是支撐或壓力。</div>` : ''}
      <details class="mh-more"${opened ? ' open' : ''}><summary>每天的數字</summary>
        <div class="table-wrap"><table class="data-table compact"><thead><tr><th>日期</th><th>前15買</th><th>前15賣</th><th>主力淨</th><th>買均價</th><th>賣均價</th></tr></thead>
        <tbody>${rows.slice().reverse().map(r => `<tr><td>${r.date.slice(5).replace('-', '/')}</td><td>${numFmt(r.buy)}</td><td>${numFmt(r.sell)}</td>
          <td class="${signClass(r.net)}">${lots(r.net)}</td><td>${numFmt(r.buyCost, r.buyCost >= 500 ? 0 : 2)}</td><td>${numFmt(r.sellCost, r.sellCost >= 500 ? 0 : 2)}</td></tr>`).join('')}</tbody></table></div>
      </details>`;
    renderInstitutional($('#chart-main'), rows.map(r => ({ date: r.date, buy: r.net, sell: 0 })), 1, { name: '主力' });
    if (soft) $('.tab-content').scrollTop = top;
  } catch (e) {
    if (!$('#main-hist') || !tabLive('branch', tk, stock) || (soft && box.querySelector('canvas'))) return;  // 換新失敗：留著原本那份
    if ($('#br-20')) $('#br-20').innerHTML = '&nbsp;';
    box.innerHTML = head(20) + '<div></div>';
    failLine(box.lastChild, '每天的主力買賣超', () => loadMainHist(stock, tk, latest));
  }
}

// 單一分點在這檔股票最近約 20 個交易日的每日進出
async function openBranchHist(stock, bid, bhid, name) {
  const head = `<div class="modal-title">${name}｜${stock.stock_name}</div>`;
  showModal(`${head}<div class="loading">載入中…</div>${M_CLOSE}`);
  const ms = modalSeq;
  try {
    const d = await Backend.branchHist(stock.stock_id, bid, bhid);
    if (!$('#modal').classList.contains('active') || ms !== modalSeq) return;
    if (!d.rows.length) { $('#modal-card').innerHTML = `${head}<div class="error-msg plain">這個分點最近 20 個交易日沒有買賣這檔</div>${M_CLOSE}`; return; }
    const max = Math.max(1, ...d.rows.map(r => Math.abs(r.net || 0)));
    const buyDays = d.rows.filter(r => r.net > 0).length;
    $('#modal-card').innerHTML = `
      <div class="modal-title">${name}｜${stock.stock_name}</div>
      <div class="brh-sum">近 ${d.rows.length} 個交易日累計
        <b class="${signClass(d.total)}">${d.total >= 0 ? '+' : ''}${numFmt(d.total)}</b> 張，買超 ${buyDays} 天／賣超 ${d.rows.filter(r => r.net < 0).length} 天</div>
      ${typeof brTypeLine === 'function' ? brTypeLine(stock.stock_id, bid) : ''}
      <div class="table-wrap brh-wrap">
        <table class="data-table compact branch-table">
          <thead><tr><th>日期</th><th>買進</th><th>賣出</th><th>買賣超</th></tr></thead>
          <tbody>${d.rows.map(r => {
            const dir = r.net >= 0 ? 'up' : 'down';
            return `<tr>
              <td>${r.date.slice(5).replace('-', '/')}</td>
              <td>${numFmt(r.buy)}</td>
              <td>${numFmt(r.sell)}</td>
              <td class="barcell ${dir}"><div class="bar ${dir}" style="width:${Math.round(Math.abs(r.net || 0) / max * 100)}%"></div><span>${r.net > 0 ? '+' : ''}${numFmt(r.net)}</span></td>
            </tr>`;
          }).join('')}</tbody>
        </table>
      </div>
      <button class="modal-btn" id="brh-top" style="text-align:center;margin-top:12px">看「${name}」近期買賣哪些股票 ›</button>
      <button class="modal-btn" data-close style="text-align:center">關閉</button>`;
    $('#brh-top').addEventListener('click', () => openBranchTop(bid, bhid, name, 1, () => openBranchHist(stock, bid, bhid, name)));
  } catch (e) {
    if (ms === modalSeq) modalFail(head, e, () => openBranchHist(stock, bid, bhid, name));
  }
}

// 單一分點近期買超／賣超哪些股票（前 15 名），點股票直接打開
async function openBranchTop(bid, bhid, name, period, back) {
  const head = `${back ? '<button type="button" class="m-back">‹ 每天進出</button>' : ''}<div class="modal-title">${name}｜近期買賣</div>
    <div class="range-bar" style="padding:0 0 8px">
      <button class="range-btn ${period === 1 ? 'active' : ''}" data-p="1">1日</button>
      <button class="range-btn ${period === 5 ? 'active' : ''}" data-p="5">5日</button>
    </div>`;
  showModal(head + '<div class="loading">載入中…</div>' + M_CLOSE);
  modalBack = back || null;  // 手機返回手勢：先退回這家分點的每天進出，再關掉
  const wire = () => {
    $$('#modal-card [data-p]').forEach(b => b.addEventListener('click', () => openBranchTop(bid, bhid, name, Number(b.dataset.p), back)));
    if (back) $('#modal-card .m-back').addEventListener('click', back);
  };
  wire();
  const ms = modalSeq;
  try {
    const d = await Backend.branchTop(bid, bhid, period);
    if (!$('#modal').classList.contains('active') || ms !== modalSeq) return;
    const watched = new Set(getWatchlist().map(s => s.stock_id));
    const list = (rows, dir) => `
      <div class="branch-title ${dir}">${dir === 'up' ? '買超' : '賣超'}前 15 檔（張）</div>
      <table class="data-table compact branch-table"><tbody>${rows.slice(0, 15).map(r => `
        <tr class="brt-row" data-id="${r.id}" data-name="${r.name}">
          <td><span class="br-link">${r.name || r.id}</span> <span class="dim">${r.id}${watched.has(r.id) ? ' ★' : ''}</span></td>
          <td class="${dir}">${r.net > 0 ? '+' : ''}${numFmt(r.net)}</td>
        </tr>`).join('') || '<tr><td>無資料</td></tr>'}</tbody></table>`;
    const day = d.date ? `資料日 ${d.date.slice(0, 4)}/${d.date.slice(4, 6)}/${d.date.slice(6)}` : '';
    $('#modal-card').innerHTML = head + `<div class="brh-sum">${day}　★ = 在自選清單</div>` +
      `<div class="table-wrap brh-wrap">${list(d.buy, 'up')}${list(d.sell, 'down')}</div>` +
      M_CLOSE;
    wire();
    $$('#modal-card .brt-row').forEach(tr => tr.addEventListener('click', () => {
      closeModal();
      openStock({ stock_id: tr.dataset.id, stock_name: tr.dataset.name || tr.dataset.id });
    }));
  } catch (e) {
    if (ms !== modalSeq) return;
    modalFail(head, e, () => openBranchTop(bid, bhid, name, period, back));
    wire();
  }
}


// ===== 分點習性標籤：隔日沖／波段（2026-12-03，路線圖第 10 步）=====
// 沿用 權證超跌反彈/branch_profile.py 的判斷法，改成「這個分點在這檔股票」近約 20 個交易日的進出：
//   每個買超日（淨買 ≥ 20 張）看接下來 2 個交易日，賣出 ≥ 當天買超的 50% → 算一次「快沖」。
//   快沖比例 ≥60% 隔日沖、≤30% 波段、其餘混合；少於 3 次不判斷。
// 專家小組定：交易日曆用 mk/inst.json＋分點頁資料日（沒交易的日子算 0，不用「分點最後交易日」判斷太新）；
//   最近 2 天還沒結果的買超日不算（今天的買超只用來選分點）；不合併權證那邊的跨股分點類型；
//   門檻固定、不要為了好看調；只描述進出習慣，不是買賣訊號、未經回測——不准加進分數、清單訊號、轉折標籤或推播。
//   預設收合，展開才抓（前 10 名買超分點、同時 3 個請求）；結果依「股票＋資料日」存 localStorage。
const BT_RULE = { minNet: 20, sellPct: 0.5, minEv: 3, hi: 0.6, lo: 0.3, solidEv: 6, topN: 10, conc: 3 };
const BT_NAME = { '沖': '隔日沖', '波': '波段', '混': '混合' };
let btCur = { id: '', res: {} };

function brClassify(rows, cal) {
  const by = {};
  (rows || []).forEach(r => { by[String(r.date).replace(/\//g, '-')] = r.net || 0; });
  const idx = {};
  cal.forEach((d, i) => { idx[d] = i; });
  let n = 0, f = 0;
  for (const d in by) {
    if (by[d] < BT_RULE.minNet || idx[d] === undefined) continue;
    const nxt = cal.slice(idx[d] + 1, idx[d] + 3);
    if (nxt.length < 2) continue;  // 後面 2 個交易日還沒有資料（太新）
    const sold = nxt.reduce((a, x) => a + Math.max(-(by[x] || 0), 0), 0);
    n++;
    if (sold >= BT_RULE.sellPct * by[d]) f++;
  }
  const t = n < BT_RULE.minEv ? '' : f / n >= BT_RULE.hi ? '沖' : f / n <= BT_RULE.lo ? '波' : '混';
  return { t, f, n };
}
function brTag(r) {
  if (!r || !r.t) return '';
  const cls = r.t === '沖' ? 't-c' : r.t === '波' ? 't-b' : 't-m';
  return `<span class="brt-tag ${cls}${r.n < BT_RULE.solidEv ? ' obs' : ''}" title="${BT_NAME[r.t]}：買超 ${r.n} 次中 ${r.f} 次在 2 天內賣出一半以上">${r.t}<u>${r.f}/${r.n}</u></span>`;
}
// 分點歷史彈窗用：這個分點在本檔的判斷依據
function brTypeLine(stockId, bid) {
  const r = btCur.id === stockId ? btCur.res[bid] : null;
  if (!r) return '';
  const txt = r.t ? `判斷為「${BT_NAME[r.t]}」` : '次數太少，不判斷';
  return `<div class="brh-sum" style="padding-top:0">習性：近 20 日在本檔買超（≥20 張）${r.n} 次，其中 ${r.f} 次在 2 個交易日內賣出一半以上 → ${txt}（只描述，未經回測）</div>`;
}
function brApplyTags(res) {
  $$('#branch-body .brt-b').forEach(el => { el.innerHTML = brTag(res[el.dataset.bid]); });
}
function brSummary(list, res) {
  const g = { '沖': [0, 0], '波': [0, 0], '混': [0, 0], '': [0, 0] };
  let tot = 0;
  list.forEach(r => { const x = res[r.bid]; if (!x) return; const k = x.t || ''; g[k][0]++; g[k][1] += r.net || 0; tot += r.net || 0; });
  const pc = v => tot > 0 ? Math.round(v / tot * 100) : 0;
  const seg = k => `${BT_NAME[k] || '次數太少'} <b>${g[k][0]}</b> 家 ${numFmt(g[k][1])} 張（${pc(g[k][1])}%）`;
  return `<div class="brt-sum">前 ${list.length} 名買超共 ${numFmt(tot)} 張：${['沖', '波', '混', ''].filter(k => g[k][0]).map(seg).join('｜')}</div>`;
}
function brTypeInit(stock, tk, d) {
  const box = $('#br-type');
  if (!box) return;
  const day = String(d.date || '').replace(/\//g, '-');
  const key = `brt1_${stock.stock_id}_${day}_${branchPeriod}`;
  const list = (d.buy || []).filter(r => r.bid).slice(0, BT_RULE.topN);
  if (!day || !list.length || /^00/.test(stock.stock_id)) return;
  let cached = null;
  try { Object.keys(localStorage).filter(k => k.startsWith('brt1_') && k.split('_')[2] < day).forEach(k => localStorage.removeItem(k)); } catch (e) {}  // 舊資料日的清掉
  try { cached = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
  const open = localStorage.getItem('brt_open') === '1';
  box.innerHTML = `<details class="brt-box"${open ? ' open' : ''}><summary><span class="sm-t">誰是隔日沖、誰是波段</span><span class="dim">${cached ? '' : '點開判斷'}</span></summary>
    <div class="brt-body"></div>
    <p class="hint brt-note">依每個分點<b>近 20 個交易日在這檔</b>的進出：買超 ≥20 張後 2 個交易日內賣出一半以上算一次「快沖」；快沖比例 ≥60%＝<b>沖</b>（隔日沖）、≤30%＝<b>波</b>（波段）、其餘＝<b>混</b>，少於 3 次不判斷。標籤數字＝快沖次數／買超次數，少於 6 次用虛線框（樣本少，參考就好）。只描述進出習慣，不是買賣訊號，未經回測。</p></details>`;
  const det = box.querySelector('details'), out = box.querySelector('.brt-body');
  const show = res => {
    btCur = { id: stock.stock_id, res };
    brApplyTags(res);
    out.innerHTML = brSummary(list, res);
    const hint = det.querySelector('summary .dim');
    if (hint) hint.textContent = '';
  };
  if (cached) { show(cached); return det.addEventListener('toggle', () => lsSet('brt_open', det.open ? '1' : '0')); }
  let started = false;
  const run = async () => {
    if (started) return;
    started = true;
    out.innerHTML = '<div class="brt-sum dim">判斷中…</div>';
    await new Promise(r => setTimeout(r, 1500));  // 讓分點表、主力圖先跑
    let cal = [];
    try { cal = (await Mk.load('inst')).days.slice(); } catch (e) {}
    cal = cal.filter(x => x <= day);
    if (!cal.includes(day)) cal.push(day);
    const res = {};
    let done = 0, fail = 0, i = 0;
    const worker = async () => {
      while (i < list.length) {
        const r = list[i++];
        try { res[r.bid] = brClassify((await Backend.branchHist(stock.stock_id, r.bid, r.bhid || r.bid)).rows, cal); }
        catch (e) { fail++; }
        done++;
        if (!tabLive('branch', tk, stock)) return;
        brApplyTags(res);
        out.innerHTML = `<div class="brt-sum dim">判斷中 ${done}/${list.length}…</div>`;
      }
    };
    await Promise.all(Array.from({ length: BT_RULE.conc }, worker));
    if (!tabLive('branch', tk, stock) || !document.contains(out)) return;
    if (!Object.keys(res).length) { out.innerHTML = '<div class="brt-sum dim">暫時判斷不了（抓不到分點歷史），稍後再點一次</div>'; started = false; return; }
    show(res);
    if (fail) out.insertAdjacentHTML('beforeend', `<div class="brt-sum dim">${fail} 個分點抓不到歷史，沒有標籤</div>`);
    else try { localStorage.setItem(key, JSON.stringify(res)); } catch (e) {}
  };
  det.addEventListener('toggle', () => {
    lsSet('brt_open', det.open ? '1' : '0');
    if (det.open) run();
  });
  if (open) run();
}
