// Chart rendering helpers built on lightweight-charts v5 (loaded from CDN as
// global LightweightCharts). v5 series are created via chart.addSeries(Type,
// options, paneIndex) — Type constructors (CandlestickSeries, LineSeries,
// HistogramSeries) live on the LightweightCharts namespace in the standalone build.

const UP_COLOR = '#FF4D5E';   // Taiwan convention: red = up / buy
const DOWN_COLOR = '#19D38C'; // green = down / sell

// 同一個容器再畫新圖前，先把舊圖和它的 ResizeObserver 清掉。
// （2026-10-03 前從沒清過：每次重畫都多一張圖 + 一個監聽器，K 線每分鐘自動更新後會越用越慢。）
function disposeChart(container) {
  if (container._qcRo) container._qcRo.disconnect();
  if (container._qcChart) { try { container._qcChart.remove(); } catch (e) {} }
  if (container._qcRo2) container._qcRo2.disconnect();
  container._qcRo = null;
  container._qcRo2 = null;
  container._qcChart = null;
}

// 2026-12-25（v146）軸上的數字用台灣單位（原本是 K／M／B）。小數位數看這張圖的範圍決定，不會兩格都寫「2.2萬」。
// money＝元（最小單位寫萬）；其他＝張、人、口
function qtyFmt(vals, money) {
  const a = vals.filter(v => v != null && isFinite(v));
  const hi = Math.max(0, ...a), lo = Math.min(...(a.length ? a : [0])), max = Math.max(hi, -lo), step = (hi - lo) / 6 || max / 6 || 1;
  const u = max >= (money ? 1e8 : 1e9) ? 1e8 : money || max >= 1e5 ? 1e4 : 1;
  const d = u === 1 ? (max < 10 ? 1 : 0) : step >= u ? 0 : step >= u / 10 ? 1 : 2;
  const f = v => { const x = Number((v / u).toFixed(d)); return x ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + (u === 1e8 ? '億' : u === 1e4 ? '萬' : '') : '0'; };
  return { type: 'custom', minMove: u === 1 && d ? 0.1 : 1, formatter: f };
}
const tmParts = t => {
  if (typeof t === 'number') { const s = new Date(t * 1000).toISOString(); return [s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10), s.slice(11, 16)]; }
  if (typeof t === 'string') { const s = t.split('-'); return [s[0], +s[1], +s[2]]; }
  return [t.year, t.month, t.day];
};
const tmTick = (t, type) => { const [y, m, d, hm] = tmParts(t); return type === 0 ? String(y) : type === 1 ? `${m}月` : type === 2 ? `${m}/${d}` : hm || `${m}/${d}`; };
const tmFull = t => { const [y, m, d, hm] = tmParts(t); return hm ? `${m}/${d} ${hm}` : `${y}/${m}/${d}`; };

// 圖表程式庫還沒下載好就先記下來，好了把正在看的那一頁重畫一次
let lwMissed = false;
window.addEventListener('lw-ready', () => {
  if (!lwMissed) return;
  lwMissed = false;
  const id = (document.querySelector('.screen.active') || {}).id;
  if (id === 'screen-detail') { const b = document.querySelector('.tab-btn.active'); if (b) b.click(); }
  else if (id === 'screen-index') openIndex(Ix.mkt);
  else if (id === 'screen-global') openGlobal();
});
function makeChart(container, opts = {}) {
  disposeChart(container);
  if (!window.LightweightCharts) { lwMissed = true; throw new Error('圖表元件還在下載，好了會自動出現'); }
  const chart = LightweightCharts.createChart(container, {
    layout: {
      attributionLogo: false,  // 標誌會蓋住圖；出處與連結寫在「使用說明」最下面（授權要求，不要拿掉）
      background: { color: 'transparent' },
      textColor: '#9AA6BC',
      fontSize: 12,
      panes: { separatorColor: 'rgba(255,255,255,0.06)', separatorHoverColor: 'rgba(255,255,255,0.12)' },
    },
    grid: {
      vertLines: { color: 'rgba(255,255,255,0.05)' },
      horzLines: { color: 'rgba(255,255,255,0.05)' },
    },
    rightPriceScale: { borderColor: 'rgba(255,255,255,0.1)', entireTextOnly: true },  // 最上面、最下面的刻度放不下整個字就不寫（原本切一半）
    timeScale: { borderColor: 'rgba(255,255,255,0.1)', timeVisible: false },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    // 手機：長按進入「十字線模式」，滑動是移動十字線（不是捲動圖），放開後點一下圖才離開
    trackingMode: { exitMode: LightweightCharts.TrackingModeExitMode ? LightweightCharts.TrackingModeExitMode.OnNextTap : 1 },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: false },
    width: container.clientWidth,
    height: container.clientHeight,
    ...opts,
  });
  chart.applyOptions({ localization: { locale: 'zh-TW', timeFormatter: tmFull }, timeScale: { tickMarkFormatter: tmTick } });

  let roW = container.clientWidth, roH = container.clientHeight;
  const ro = new ResizeObserver(() => {
    // 2026-12-11：尺寸沒變就不動（避免拖曳中被重設顯示範圍）
    if (container.clientWidth === roW && container.clientHeight === roH) return;
    roW = container.clientWidth; roH = container.clientHeight;
    chart.applyOptions({ width: container.clientWidth, height: container.clientHeight });
    // 自動更新時要保留使用者的縮放範圍（redrawKline 會設 _keepRange），否則照預設顯示全部
    if (chart._keepRange) chart.timeScale().setVisibleLogicalRange(chart._keepRange);
    else if (chart._barCount) showAllBars(chart, chart._barCount);
  });
  ro.observe(container);
  chartTouchGuard(container);
  container._qcOff();
  container._qcChart = chart;
  container._qcRo = ro;

  return chart;
}

// 2026-12-11（許願池「K 線長按左右拖曳螢幕會跳動」）：長按進十字線後，手指移動時擋住整頁上下捲動。
// 長按＝按住 260ms 內沒移動超過 8px（圖表套件 240ms 進十字線）。放開後十字線還在（點一下才離開），
// 這時再拖曳若以左右為主也擋；點一下（短按沒移動）就解除。同一個容器只掛一次（重畫圖不重掛）。
function chartTouchGuard(el) {
  if (el._qcTouch) return;
  el._qcTouch = true;
  let x0 = 0, y0 = 0, t0 = 0, moved = false, pressing = false, sticky = false, timer = null, last = 0, down = false;
  el._qcOff = () => { down = false; if (!pressing) sticky = false; };  // 圖重建後十字線已經不在，別再擋捲動
  // 手指還在圖上（拖曳、兩指縮放）或剛離開 1 秒內（還在滑動）也算，免得圖在手勢中途被換掉
  el._qcHold = () => { const t = Date.now() - last; return pressing || (down && t < 30000) || t < 1000 || (sticky && t < 120000); };  // 十字線留著時 2 分鐘內不換新圖（2026-12-31 前 30 秒，看到一半線會不見）
  el.addEventListener('touchstart', e => {
    last = Date.now(); down = true;
    if (e.touches.length !== 1) { pressing = false; clearTimeout(timer); return; }
    const t = e.touches[0];
    x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); moved = false; pressing = false;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!moved) { pressing = true; sticky = true; } }, 260);
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    last = Date.now();
    if (e.touches.length !== 1) return;
    const t = e.touches[0], dx = Math.abs(t.clientX - x0), dy = Math.abs(t.clientY - y0);
    if (!pressing && dx + dy > 8) moved = true;
    if (pressing || (sticky && dx > dy)) { if (e.cancelable) e.preventDefault(); }
  }, { passive: false });
  const end = e => {
    clearTimeout(timer); last = Date.now(); down = e.touches.length > 0;
    if (!pressing && !moved && Date.now() - t0 < 260) sticky = false; // 點一下：十字線離開
    pressing = false;
  };
  el.addEventListener('touchend', end, { passive: true });
  el.addEventListener('touchcancel', end, { passive: true });
}

// chart.timeScale().fitContent() is unreliable here (it can grossly overestimate
// the logical range, especially with multiple price scales, squeezing all bars
// into a sliver of the chart). We always know exactly how many bars we set, so
// set the visible range explicitly instead.
function showAllBars(chart, count) {
  if (count <= 0) return;
  chart._barCount = count;
  const from = chart._window ? Math.max(0, count - chart._window) : 0;
  // 左右各留約 16px，最旁邊的日期才不會被切掉一半
  const n = count - from, sp = Math.max(1, (chart.timeScale().width() || 320) - 32) / n, pad = Math.max(0, 16 / sp - 0.5);
  chart.timeScale().setVisibleLogicalRange({ from: from - pad, to: count - 1 + pad });
}

// 圖裡每一格左上角寫「這格是什麼＋數字」；長按圖會換成那一天的數字，放開後點一下回到最新一筆（跟 K 線同一套）。
// labs：[{pane, dot 顏色, name, val(i), top 上面留白比例}]；dates：每一根的時間
const tmLab = t => { const [, m, d, hm] = tmParts(t); return hm || `${m}/${d}`; };
const lbSg = (v, f, u = '') => v == null || !isFinite(v) ? '<span class="dim">—</span>' : `<b class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${f(v)}</b>${u ? ' ' + u : ''}`;
const lbN = (v, f, u = '') => v == null || !isFinite(v) ? '<span class="dim">—</span>' : `<b>${f(v)}</b>${u ? ' ' + u : ''}`;
function labelPanes(chart, container, dates, labs, dateTxt = tmLab) {
  const seen = new Set();
  const subs = labs.map((l, k) => {
    if (!seen.has(l.pane)) { seen.add(l.pane); try { chart.priceScale('right', l.pane).applyOptions({ scaleMargins: { top: l.top ?? 0.2, bottom: l.bottom ?? 0.05 } }); } catch (e) {} }
    return { pane: l.pane, name: `${l.dot ? `<i class="kl-dot" style="background:${l.dot}"></i>` : ''}${l.name}`, val: i => l.val(i) + (k === 0 ? ` <span class="dim">${dateTxt(dates[i])}</span>` : '') };
  });
  try { klOverlay(chart, container, null, dates.map(date => ({ date })), subs, {}); } catch (e) { /* 標籤失敗不影響圖 */ }
}
// 全部資料都已經在畫面裡的圖：不能左右拖（原本一滑就把圖拖走、留一片空白），手指滑動＝捲整頁；長按看數字照常
const STATIC_CHART = { handleScroll: false, handleScale: false };
const CO = { gold: '#f2c744', blue: '#7aa2f7', gray: '#c9d1d9' };  // 第一條線金、第二條藍、股價灰；紅綠只用在漲跌、買賣超
const MC_COLOR = '#c9d1d9';  // 主力買方均價（虛線）
const zeroLine = s => s.createPriceLine({ price: 0, color: 'rgba(255,255,255,0.28)', lineWidth: 1, lineStyle: 2, axisLabelVisible: false });


function sma(values, period) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out.push(sum / period);
    else out.push(null);
  }
  return out;
}

function seriesLine(dates, values) {
  return dates.map((d, i) => ({ time: d, value: values[i] })).filter(p => p.value != null);
}

// rows: array of {date, name, buy, sell} -> Map<date, net> aggregated across all names.
function aggregateInstitutionalByDate(rows, div = 1) {
  const byDate = new Map();
  for (const r of rows) {
    const net = (r.buy - r.sell) / div;
    byDate.set(r.date, (byDate.get(r.date) || 0) + net);
  }
  return byDate;
}

function setPaneHeights(chart, extraPaneCount) {
  const panes = chart.panes();
  if (panes[0]) panes[0].setStretchFactor(3);
  if (panes[1]) panes[1].setStretchFactor(1);
  for (let i = 2; i < panes.length; i++) panes[i].setStretchFactor(1.3);
}

function renderKLine(container, priceRows, opts = {}) {
  const { instRows = [], holdingRows = [], showInst = true, showHolding = false, showBBand = false, indicator = null, intraday = false } = opts;
  container.innerHTML = '';
  const chart = makeChart(container, intraday ? { timeScale: { borderColor: 'rgba(255,255,255,0.1)', timeVisible: true, secondsVisible: false } } : {});

  const dates = priceRows.map(r => r.date);
  const inDates = new Set(dates);
  const closes = priceRows.map(r => r.close);
  const highs = priceRows.map(r => r.max);
  const lows = priceRows.map(r => r.min);
  // 2026-12-17（許願池「可以改成這樣」，仿籌碼K線）：opts.paneLabels＝每個副圖左上角一個標籤（名稱＋數值，跟十字線那根變）；
  // 副圖 series 頂端留 22% 給標籤，免得蓋住柱子。只有個股 K 線開，大盤／國際照舊。
  const PL = !!opts.paneLabels;
  const subs = [];
  const plTop = (idx, id = 'right') => { if (PL) { try { chart.priceScale(id, idx).applyOptions({ scaleMargins: { top: 0.3, bottom: 0.02 } }); } catch (e) {} } };
  const nf = (v, d = 0) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sg = (v, d = 0) => v == null || !isFinite(v) ? '—' : `<b class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${nf(v, d)}</b>`;

  // ---- Pane 0: candles + MA5/MA20 + optional Bollinger Bands ----
  const candleSeries = chart.addSeries(LightweightCharts.CandlestickSeries, {
    upColor: UP_COLOR, downColor: DOWN_COLOR,
    borderUpColor: UP_COLOR, borderDownColor: DOWN_COLOR,
    wickUpColor: UP_COLOR, wickDownColor: DOWN_COLOR, priceLineVisible: false, lastValueVisible: false,
    // 匯率要 3～4 位小數、500 元以上的個股不用小數（opts.dec），其他照預設 2 位
    ...((opts.axDec ?? opts.dec ?? 2) !== 2 ? { priceFormat: { type: 'price', precision: opts.axDec ?? opts.dec, minMove: Math.pow(10, -(opts.axDec ?? opts.dec)) } } : {}),
  }, 0);
  candleSeries.setData(priceRows.map(r => ({ time: r.date, open: r.open, high: r.max, low: r.min, close: r.close })));
  const lastBar = priceRows[priceRows.length - 1], pb = priceRows[priceRows.length - 2], rf = lastBar && opts.refBy && opts.refBy.get(lastBar.date), prevBar = rf ? { close: rf } : pb;
  if (lastBar) candleSeries.createPriceLine({ price: lastBar.close, color: prevBar && lastBar.close < prevBar.close ? '#0E8F5E' : prevBar && lastBar.close > prevBar.close ? '#D93647' : '#4A556B', lineWidth: 1, lineStyle: 1, lineVisible: true, axisLabelVisible: true });
  // 2026-12-03：K 線型態標註（js/kpattern.js 算好傳進來；金色小箭頭＋一個字）
  const patterns = opts.patterns || [];
  if (patterns.length && LightweightCharts.createSeriesMarkers && typeof kpMarkers === 'function') {
    try { LightweightCharts.createSeriesMarkers(candleSeries, kpMarkers(patterns)); } catch (e) { /* 標記失敗不影響 K 線 */ }
  }

  // 2026-11-26：均線可自訂（opts.maList = [{n:天數, color}]，使用者在 K 線「均線」設定）；沒給就 MA5、MA20
  const maList = (opts.maList ? opts.maList : [{ n: 5, color: '#f2c744' }, { n: 20, color: '#7aa2f7' }])
    .map(m => ({ n: m.n, color: m.color, label: m.label, v: sma(closes, m.n) }));
  for (const m of maList) {
    const s = chart.addSeries(LightweightCharts.LineSeries, { color: m.color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 0);
    s.setData(seriesLine(dates, m.v));
  }

  // 2026-12-03：主力買進均價（粉色細虛線，只畫在有資料的那段近 20 日，不橫貫全圖；右軸只標數字）
  const mc = opts.mainCost;
  if (mc && isFinite(mc.avg)) {
    const pts = dates.filter(d => d >= mc.from).map(d => ({ time: d, value: mc.avg }));
    if (pts.length) {
      const mcs = chart.addSeries(LightweightCharts.LineSeries, { color: MC_COLOR, lineWidth: 1, lineStyle: 2,
        priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false }, 0);
      mcs.setData(pts);
    }
  }

  if (showBBand) {
    const bb =computeBollingerBands(closes, 20, 2);
    const bandOpts = { lineWidth: 1, priceLineVisible: false, lastValueVisible: false };
    const upSeries = chart.addSeries(LightweightCharts.LineSeries, { ...bandOpts, color: 'rgba(242,199,68,0.6)' }, 0);
    const midSeries = chart.addSeries(LightweightCharts.LineSeries, { ...bandOpts, color: 'rgba(255,255,255,0.35)' }, 0);
    const lowSeries = chart.addSeries(LightweightCharts.LineSeries, { ...bandOpts, color: 'rgba(242,199,68,0.6)' }, 0);
    upSeries.setData(seriesLine(dates, bb.upper));
    midSeries.setData(seriesLine(dates, bb.mid));
    lowSeries.setData(seriesLine(dates, bb.lower));
  }

  // ---- Pane 1: volume ----
  // 2026-12-12：opts.noVol（國際指數沒有成交量）→ 不畫量那一格
  if (!opts.noVol) {
    const volSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: qtyFmt(priceRows.map(r => r.Trading_Volume / 1000)), priceLineVisible: false, lastValueVisible: !PL }, 1);
    volSeries.setData(priceRows.map(r => ({
      time: r.date,
      value: r.Trading_Volume / 1000,
      color: r.close >= r.open ? 'rgba(255,77,94,0.5)' : 'rgba(25,211,140,0.5)',
    })));
    plTop(1);
    subs.push({ pane: 1, name: '成交量', val: i => intraday && !priceRows[i].Trading_Volume ? '<span class="dim">這根沒有量的資料</span>' : `<b>${nf(priceRows[i].Trading_Volume / 1000)}</b> ${opts.volUnit || '張'}` });
  }

  let paneIdx = opts.noVol ? 1 : 2;

  // ---- Pane 2 (optional): 三大法人買賣超 ----
  if (showInst && instRows.length) {
    const byDate = aggregateInstitutionalByDate(instRows, 1000);
    // 只畫有 K 棒的日子：法人資料若比 K 棒多幾天，圖表會把多的天數也算進去，最右邊幾根就被擠出畫面（大盤日K 原本就是這樣，看 3 個月會差兩個多月）
    const dts = Array.from(byDate.keys()).filter(d => inDates.has(d)).sort();
    const barSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: qtyFmt(dts.map(d => byDate.get(d))), priceLineVisible: false, lastValueVisible: !PL }, paneIdx);
    barSeries.setData(dts.map(d => ({ time: d, value: byDate.get(d), color: byDate.get(d) >= 0 ? UP_COLOR : DOWN_COLOR })));
    let cum = 0;
    const cumSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#f2c744', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceScaleId: 'inst-cum' }, paneIdx);
    chart.priceScale('inst-cum', paneIdx).applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } });
    const cumBy = new Map();
    cumSeries.setData(dts.map(d => { cum += byDate.get(d); cumBy.set(d, cum); return { time: d, value: cum }; }));
    if (PL) {
      plTop(paneIdx); plTop(paneIdx, 'inst-cum');
      subs.push({ pane: paneIdx, name: '法人', val: i => { const d = priceRows[i].date; return byDate.has(d) ? `${sg(byDate.get(d), opts.volUnit === '億' ? 1 : 0)} ${opts.volUnit === '億' ? '億' : '張'}<span class="dim">・累計 </span>${sg(cumBy.get(d), 0)}` : '<span class="dim">—</span>'; } });
    }
    paneIdx++;
  }

  // ---- (optional) 主力買賣超：前 15 大買超分點合計 − 前 15 大賣超（張，近 20 個交易日）（2026-11-26） ----
  const mainRows = (opts.mainRows || []).filter(r => inDates.has(r.date));
  if (opts.showMain && mainRows.length) {
    const ms = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: qtyFmt(mainRows.map(r => r.net)), priceLineVisible: false, lastValueVisible: false }, paneIdx);
    ms.setData(mainRows.map(r => ({ time: r.date, value: r.net, color: r.net >= 0 ? UP_COLOR : DOWN_COLOR })));
    if (PL) {
      const mBy = new Map(mainRows.map(r => [r.date, r.net]));
      plTop(paneIdx);
      subs.push({ pane: paneIdx, name: '主力', val: i => mBy.has(priceRows[i].date) ? `${sg(mBy.get(priceRows[i].date))} 張` : '<span class="dim">近 20 日才有</span>' });
    }
    paneIdx++;
  }

  // ---- (optional) 融資：每日增減（柱）＋餘額（線，右軸另一個刻度）（2026-11-21） ----
  const marginRows = (opts.marginRows || []).filter(r => inDates.has(r.date));
  if (opts.showMargin && marginRows.length) {
    const chgSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'mg-chg', lastValueVisible: false, priceLineVisible: false }, paneIdx);
    chgSeries.setData(marginRows.filter(r => r.chg != null).map(r => ({ time: r.date, value: r.chg, color: r.chg >= 0 ? 'rgba(255,77,94,0.6)' : 'rgba(25,211,140,0.6)' })));
    const balSeries = chart.addSeries(LightweightCharts.LineSeries, { color: CO.gold, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceFormat: qtyFmt(marginRows.map(r => r.bal)) }, paneIdx);
    balSeries.setData(marginRows.filter(r => r.bal != null).map(r => ({ time: r.date, value: r.bal })));
    chart.priceScale('mg-chg', paneIdx).applyOptions({ visible: false, scaleMargins: { top: 0.55, bottom: 0 } });
    if (PL) {
      const gBy = new Map(marginRows.map(r => [r.date, r]));
      plTop(paneIdx);
      subs.push({ pane: paneIdx, name: '融資', val: i => { const m = gBy.get(priceRows[i].date); return m && m.bal != null ? `<b>${nf(m.bal)}</b> 張${m.chg != null ? `（${sg(m.chg)}）` : ''}` : '<span class="dim">—</span>'; } });
    }
    paneIdx++;
  }

  // ---- Pane 3 (optional): 大戶持股比例 ----
  if (showHolding && holdingRows.length) {
    const hr = holdingRows.filter(r => inDates.has(r.date));
    const holdSeries = chart.addSeries(LightweightCharts.LineSeries, { color: CO.gold, lineWidth: 2, lineType: 1, pointMarkersVisible: true, priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, paneIdx);
    holdSeries.setData(hr.map(r => ({ time: r.date, value: r.percent })));
    if (PL) {
      const hs = holdingRows.slice().sort((a, b) => a.date < b.date ? -1 : 1);
      plTop(paneIdx);
      subs.push({ pane: paneIdx, name: '大戶', val: i => { const d = priceRows[i].date; let h = null; for (const x of hs) { if (x.date <= d) h = x; else break; } return h ? `<b>${nf(h.percent, 2)}</b>%<span class="dim">（${String(h.date).slice(5)} 週）</span>` : '<span class="dim">—</span>'; } });
    }
    paneIdx++;
  }

  // ---- Pane 4 (optional): KD or MACD ----
  if (indicator === 'kd') {
    const { k, d } = computeKD(highs, lows, closes);
    const kSeries = chart.addSeries(LightweightCharts.LineSeries, { color: CO.gold, lineWidth: 1, priceLineVisible: false, lastValueVisible: !PL }, paneIdx);
    const dSeries = chart.addSeries(LightweightCharts.LineSeries, { color: CO.blue, lineWidth: 1, priceLineVisible: false, lastValueVisible: !PL }, paneIdx);
    kSeries.setData(seriesLine(dates, k));
    dSeries.setData(seriesLine(dates, d));
    if (PL) { plTop(paneIdx); subs.push({ pane: paneIdx, name: 'KD', sel: true, val: i => `<span style="color:#f2c744">K ${nf(k[i], 2)}</span> <span style="color:#7aa2f7">D ${nf(d[i], 2)}</span>` }); }
    paneIdx++;
  } else if (indicator === 'rsi') {
    const rsiS = chart.addSeries(LightweightCharts.LineSeries, { color: '#ffd166', lineWidth: 1, priceLineVisible: false, lastValueVisible: !PL, priceFormat: { type: 'price', precision: 1, minMove: 0.1 } }, paneIdx);
    const rsiV = computeRSI(closes, 14);
    rsiS.setData(seriesLine(dates, rsiV));
    [70, 30].forEach(v => rsiS.createPriceLine({ price: v, color: 'rgba(201,209,217,0.4)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true }));
    if (PL) { plTop(paneIdx); subs.push({ pane: paneIdx, name: 'RSI', sel: true, val: i => `<span style="color:#ffd166">RSI14 ${nf(rsiV[i], 1)}</span>` }); }
    paneIdx++;
  } else if (indicator === 'macd') {
    const { macd, signal, hist } = computeMACD(closes);
    const histSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceLineVisible: false, lastValueVisible: !PL, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, paneIdx);
    histSeries.setData(dates.map((d, i) => ({ time: d, value: hist[i], color: (hist[i] || 0) >= 0 ? UP_COLOR : DOWN_COLOR })).filter(p => p.value != null));
    const macdSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#f2c744', lineWidth: 1, priceLineVisible: false, lastValueVisible: !PL }, paneIdx);
    const signalSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#7aa2f7', lineWidth: 1, priceLineVisible: false, lastValueVisible: !PL }, paneIdx);
    macdSeries.setData(seriesLine(dates, macd));
    signalSeries.setData(seriesLine(dates, signal));
    if (PL) { plTop(paneIdx); subs.push({ pane: paneIdx, name: 'MACD', sel: true, val: i => `<span style="color:#f2c744">DIF ${nf(macd[i], 2)}</span> <span style="color:#7aa2f7">MACD ${nf(signal[i], 2)}</span> OSC ${sg(hist[i], 2)}` }); }
    paneIdx++;
  }

  setPaneHeights(chart, paneIdx - 2);
  klCloseLine(chart, container, candleSeries, priceRows);
  if (opts.visibleBars) chart._window = opts.visibleBars;
  showAllBars(chart, priceRows.length);
  if (opts.infoEl) klineInfo(chart, opts.infoEl, priceRows, { refBy: opts.refBy, refNm: opts.refNm, auto: opts.auto, maList, instRows, showInst, volUnit: opts.noVol ? '' : (opts.volUnit || '張'), dec: opts.dec ?? 2, intraday, liveLast: opts.liveLast,
    marginRows: opts.showMargin ? marginRows : [], holdingRows: showHolding ? holdingRows : [], mainRows: opts.showMain ? mainRows : [], patterns, mainCost: mc, compact: PL });
  // 還原權息小標（2026-12-22）：主圖左上角，不佔高度
  if (opts.adjBadge) subs.push({ pane: 0, name: '還原價', val: opts.adjBadge });
  // 2026-12-26（國際頁）：opts.topLab＝主圖左上角一行字（均線數字），跟十字線那根變；上面多留一點給它
  if (opts.topLab) { subs.push({ pane: 0, name: '', val: opts.topLab }); candleSeries.priceScale().applyOptions({ scaleMargins: { top: 0.32, bottom: 0.1 } }); }
  if (PL || opts.hiLo || opts.adjBadge) { try { klOverlay(chart, container, candleSeries, priceRows, subs, opts); } catch (e) { /* 疊層失敗不影響 K 線 */ } }
  return chart;
}

// 2026-12-31（許願池「長按 K 棒要像籌碼K線一樣，十字標在當天收盤價」）：橫線不跟手指高度，固定停在選到那根的收盤價，右軸標數字。
// 不用套件的磁吸模式：會吸到最近的均線，手指在副圖時也不會標主圖。setCrosshairPosition 不會再觸發事件，不會繞圈。
// 拖到最右邊空白＝最新一根（跟上方資訊列一致）；點一下離開時沒有 point，線由套件自己清掉。
function klCloseLine(chart, container, candle, rows) {
  const W = 'rgba(255,255,255,0.85)', LB = '#000000', ln = { color: W, width: 1, style: 0, labelBackgroundColor: LB };
  chart.applyOptions({ crosshair: { horzLine: ln, vertLine: ln } });
  const by = new Map(rows.map(r => [String(r.date), r])), last = rows[rows.length - 1];
  container.classList.remove('kl-on');
  chart.subscribeCrosshairMove(p => {
    const r = !p || !p.point ? null : p.time != null ? by.get(String(p.time)) : p.logical >= rows.length ? last : null;
    const on = !!r && Number.isFinite(r.close);
    if (on) chart.setCrosshairPosition(r.close, r.date, candle);
    container.classList.toggle('kl-on', on);
  });
}

// 2026-12-17（許願池「可以改成這樣」，仿籌碼K線）：K 線上面的 HTML 疊層
// ①副圖左上角標籤（subs：{pane, name, sel, val(i)}；跟十字線那根變，沒選時＝最新一根）；sel＝指標副圖，名稱可下拉切換（原生 select，透明疊在字上）
// ②opts.hiLo：主圖標出「目前畫面內」最高價（K 棒高點）與最低價（低點），左右滑／縮放時重算；靠右半邊時字放在 K 棒左邊、箭頭朝右
// 疊層 pointer-events:none，只有 select 吃得到點擊（不搶長按十字線）
const KL_IND_OPTS = [['', '無指標'], ['kd', 'KD'], ['macd', 'MACD'], ['rsi', 'RSI']];
function klOverlay(chart, container, candle, rows, subs, opts) {
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const lay = document.createElement('div');
  lay.className = 'kl-ovl';
  container.appendChild(lay);
  const n = rows.length;
  const noInd = !subs.some(s => s.sel);
  const selHtml = cur => `<select aria-label="切換指標">${KL_IND_OPTS.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  const labs = subs.map((s, k) => {
    const el = document.createElement('div');
    el.className = 'kl-pl';
    const cur = { KD: 'kd', MACD: 'macd', RSI: 'rsi' }[s.name] || '';
    // 沒開指標時，第一個副圖（成交量）後面多一個「＋指標 ▾」，不用捲到圖下面找按鈕
    const add = noInd && k === 0 && opts.onIndicator ? `<span class="kl-pl-n kl-pl-add">＋指標 ▾${selHtml('')}</span>` : '';
    el.innerHTML = `${s.name ? '' : '<i hidden>'}<span class="kl-pl-n">${s.sel && opts.onIndicator ? `${s.name} ▾${selHtml(cur)}` : s.name}</span>${s.name ? '' : '</i>'}<span class="kl-pl-v"></span>${add}`;
    const sel = el.querySelector('select');
    if (sel) sel.addEventListener('change', () => opts.onIndicator(sel.value));
    lay.appendChild(el);
    return { s, el, v: el.querySelector('.kl-pl-v') };
  });
  let shown = -2;
  const paintVals = i => {
    if (i === shown || !n) return;
    shown = i;
    for (const L of labs) { try { L.v.innerHTML = L.s.val(i); } catch (e) { L.v.textContent = ''; } }
  };
  const idx = new Map(rows.map((r, i) => [String(r.date), i]));
  paintVals(n - 1);
  if (labs.length) chart.subscribeCrosshairMove(p => { const i = p && p.time != null ? idx.get(String(p.time)) : undefined; paintVals(i == null ? n - 1 : i); });

  // 每個 pane 在容器裡的位置（pane.getHTMLElement 沒有就用高度累加＋1px 分隔線）
  const paneBox = k => {
    const panes = chart.panes();
    const cr = container.getBoundingClientRect();
    const pe = panes[k] && panes[k].getHTMLElement ? panes[k].getHTMLElement() : null;
    if (pe) { const r = pe.getBoundingClientRect(); if (r.height > 0) return { top: r.top - cr.top, left: r.left - cr.left, h: r.height }; }
    let top = 0; for (let j = 0; j < k; j++) top += (panes[j] ? panes[j].getHeight() : 0) + 1;
    return { top, left: 4, h: panes[k] ? panes[k].getHeight() : 0 };
  };
  let hi = null, lo = null;
  if (opts.hiLo) {
    hi = document.createElement('div'); lo = document.createElement('div');
    hi.className = lo.className = 'kl-hl';
    lay.appendChild(hi); lay.appendChild(lo);
  }
  const fmt = v => { const fd = (opts.dec ?? 2) === 2 && opts.auto && Math.abs(v) >= 500 ? 0 : opts.dec ?? 2; return Number(v).toLocaleString('zh-TW', { minimumFractionDigits: fd, maximumFractionDigits: fd }); };
  const place = () => {
    if (!container.isConnected) return;
    for (const L of labs) { const b = paneBox(L.s.pane); L.el.style.top = `${b.top + 2}px`; L.el.style.left = `${b.left + 6}px`; L.el.style.display = b.h > 24 ? '' : 'none'; }
    if (!hi || !n) return;
    const ts = chart.timeScale(), r = ts.getVisibleLogicalRange();
    if (!r) return;
    const a = Math.max(0, Math.ceil(r.from)), z = Math.min(n - 1, Math.floor(r.to));
    if (z < a) { hi.style.display = lo.style.display = 'none'; return; }
    let ih = a, il = a;
    for (let i = a; i <= z; i++) { if (rows[i].max > rows[ih].max) ih = i; if (rows[i].min < rows[il].min) il = i; }
    const b0 = paneBox(0), w = ts.width();
    const put = (el, i, price, up) => {
      const x = ts.logicalToCoordinate(i), y = candle.priceToCoordinate(price);
      if (x == null || y == null || y < 0 || y > b0.h) { el.style.display = 'none'; return; }
      const right = x > w * 0.6;
      el.textContent = right ? `${fmt(price)} →` : `← ${fmt(price)}`;
      el.style.display = '';
      el.style.left = `${b0.left + x + (right ? -4 : 4)}px`;
      el.style.top = `${b0.top + y + (up ? -2 : 2)}px`;
      el.style.transform = `translate(${right ? '-100%' : '0'}, ${up ? '-100%' : '0'})`;
    };
    put(hi, ih, rows[ih].max, true);
    put(lo, il, rows[il].min, false);
  };
  let tmr = null;
  const later = (ms = 40) => { clearTimeout(tmr); tmr = setTimeout(place, ms); };
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => later());
  if (container._qcRo2) container._qcRo2.disconnect();
  container._qcRo2 = new ResizeObserver(() => later(60));
  container._qcRo2.observe(container);
  requestAnimationFrame(() => place());
  later(120); setTimeout(place, 500);
}

// 2026-11-10：K 線上方資訊列。手指長按 K 線（或滑鼠移上去）→ 顯示那一根的日期、開高低收、漲跌、量、MA、法人；
// 放開後十字線留著，點一下圖才消失；沒選時顯示最新一根。
function klineInfo(chart, el, rows, o) {
  const idx = new Map(rows.map((r, i) => [String(r.date), i]));
  const instBy = o.showInst && o.instRows.length ? aggregateInstitutionalByDate(o.instRows, 1000) : null;
  const mgBy = new Map((o.marginRows || []).map(r => [r.date, r]));
  const mainBy = new Map((o.mainRows || []).map(r => [r.date, r.net]));
  const patBy = new Map((o.patterns || []).map(p => [String(p.time), p.desc]));
  const hold = (o.holdingRows || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
  const holdAt = d => { let v = null; for (const h of hold) { if (h.date <= d) v = h; else break; } return v; };
  const D2 = o.dec ?? 2;
  const dp = v => o.compact && Math.abs(v) >= 1e4 ? 0 : D2 === 2 && o.auto && Math.abs(v) >= 500 ? 0 : D2;  // 500 元以上沒有小數（週月K 會同時有 500 上下的價格）
  const f = (v, d = dp(v)) => v == null || !isFinite(v) ? '—' : nfmt(d).format(Number(v));
  const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
  const when = t => {
    // 分 K 的時間戳在畫圖前已經 +8 小時（圖表套件只顯示 UTC），這裡不要再加（2026-11-26 修：原本 13:30 顯示成 21:30）
    if (typeof t === 'number') { const s = new Date(t * 1000).toISOString(); return `${s.slice(5, 10).replace('-', '/')} ${s.slice(11, 16)}`; }
    return String(t).slice(5).replace('-', '/');
  };
  const html = i => {
    const r = rows[i];
    if (!r) return '';
    const ref = o.refBy ? o.refBy.get(r.date) : null, prev = ref || (i > 0 ? rows[i - 1].close : null);  // 除權息那天跟參考價比
    const chg = prev ? r.close - prev : null, pct = prev ? chg / prev * 100 : null;
    const isLive = o.liveLast && i === rows.length - 1;
    const inst = instBy && !o.intraday ? instBy.get(r.date) : null;
    const c = cls(chg);
    return `<span class="kli-date">${when(r.date)}${isLive && !o.compact ? ' <span class="dim">盤中</span>' : ''}</span>` +
      `<span>開 <b class="${cls(prev ? r.open - prev : 0)}">${f(r.open)}</b></span>` +
      `<span>高 <b class="${cls(prev ? r.max - prev : 0)}">${f(r.max)}</b></span>` +
      `<span>低 <b class="${cls(prev ? r.min - prev : 0)}">${f(r.min)}</b></span>` +
      `<span>${isLive && !o.compact ? '現價' : '收'} <b class="${c}">${f(r.close)}</b></span>` +
      (o.compact ? '<span class="kli-br"></span>' : '') +
      (chg != null ? `<span class="${c}">${o.compact ? (chg > 0 ? '▲' : chg < 0 ? '▼' : '') + f(Math.abs(chg), dp(r.close)) : (chg > 0 ? '+' : '') + f(chg, dp(r.close))}（${pct > 0 ? '+' : ''}${f(pct, 2)}%）${ref ? (o.refNm && o.refNm.get(r.date)) || '除權息' : ''}</span>` : '') +
      // 2026-12-17：compact（個股 K 線，仿籌碼K線）＝量、法人、主力、融資、大戶改放副圖標籤；均線換到第二行
      (o.compact || o.volUnit === '' ? '' : `<span>量 ${f(r.Trading_Volume / 1000, o.volUnit === '億' ? 0 : 0)} ${o.volUnit}</span>`) +
      o.maList.map(m => m.v[i] != null ? `<span style="color:${m.color}">${m.label || 'MA' + m.n} ${f(m.v[i], dp(m.v[i]) || 1)}</span>` : '').join('') +
      (inst != null && !o.compact ? `<span>法人 <b class="${cls(inst)}">${inst > 0 ? '+' : ''}${f(inst, 0)}</b> ${o.volUnit === '億' ? '億' : '張'}</span>` : '') +
      (mainBy.has(r.date) && !o.compact ? `<span>主力 <b class="${cls(mainBy.get(r.date))}">${mainBy.get(r.date) > 0 ? '+' : ''}${f(mainBy.get(r.date), 0)}</b> 張</span>` : '') +
      // 主力買進均價：只在最新一根顯示（「現價差距」對歷史那根沒意義）；不上紅綠色
      (o.mainCost && i === rows.length - 1 && !o.intraday ? `<span style="color:${MC_COLOR}">主力均價 ${f(o.mainCost.avg, dp(o.mainCost.avg) || 1)}</span>` : '') +
      (() => { const m = mgBy.get(r.date); return m && m.bal != null && !o.compact ? `<span class="kli-mg">融資 ${f(m.bal, 0)} 張${m.chg != null ? `（<b class="${cls(m.chg)}">${m.chg > 0 ? '+' : ''}${f(m.chg, 0)}</b>）` : ''}</span>` : ''; })() +
      (() => { if (o.intraday || !hold.length || o.compact) return ''; const h = holdAt(String(r.date)); return h ? `<span class="kli-hold">大戶 ${f(h.percent)}%<span class="dim">（${h.date.slice(5)} 週）</span></span>` : ''; })() +
      (patBy.has(String(r.date)) ? `<span class="kli-pat">型態：${patBy.get(String(r.date))}</span>` : '');
  };
  // 2026-12-11：資訊列高度先「預留」成最高那根的高度，拖十字線時行數變了也不會把下面的圖推上推下；
  // 只會長高不會縮（沒量到的更高那根出現時再長一次）。同一根不重寫。
  let shown = -2, reserved = 0;
  el.style.minHeight = '';
  const fit = () => { const h = el.offsetHeight; if (h > reserved) { reserved = h; el.style.minHeight = h + 'px'; } };
  const paint = i => {
    if (i === shown) return;
    shown = i;
    el.innerHTML = html(i);
    fit();
  };
  if (rows.length && el.offsetParent !== null) {
    const w = s => { const t = s.replace(/<[^>]*>/g, ''); let n = 0; for (const ch of t) n += ch.charCodeAt(0) > 255 ? 2 : 1; return n; };
    const cand = new Set([rows.length - 1]);
    const from = Math.max(0, rows.length - 90);   // 只量最近看得到的，更早的滑到時再長高（原本整年都量，手機會停半秒）
    const scored = rows.slice(from).map((_, k) => [from + k, w(html(from + k))]).sort((a, b) => b[1] - a[1]);
    scored.slice(0, 6).forEach(s => cand.add(s[0]));
    if (patBy.size) rows.forEach((r, i) => { if (patBy.has(String(r.date)) && cand.size < 14) cand.add(i); });
    cand.forEach(i => { el.innerHTML = html(i); fit(); });
  }
  paint(rows.length - 1);
  chart.subscribeCrosshairMove(p => {
    const i = p && p.time != null ? idx.get(String(p.time)) : undefined;
    paint(i == null ? rows.length - 1 : i);
  });
}

// 法人買賣超：上格＝每天、下格＝這段期間累計（2026-12-25 前是同一格兩個刻度，累計線的刻度沒有畫出來，會對著右邊看錯）
// o：{name 誰, unit 單位, dec 小數}
function renderInstitutional(container, rows, div = 1, o = {}) {
  container.innerHTML = '';
  const chart = makeChart(container, STATIC_CHART);
  const byDate = aggregateInstitutionalByDate(rows, div);
  const dates = Array.from(byDate.keys()).sort();
  const day = dates.map(d => byDate.get(d));
  let c = 0;
  const cum = day.map(v => (c += v));
  const f = v => numFmt(v, o.dec || 0), u = o.unit || '張', qo = { priceLineVisible: false, lastValueVisible: false };
  const fmt = v => (o.dec ? { type: 'price', precision: 0, minMove: 1 } : qtyFmt(v));
  chart.addSeries(LightweightCharts.HistogramSeries, { ...qo, priceFormat: fmt(day) }, 0)
    .setData(dates.map((d, i) => ({ time: d, value: day[i], color: day[i] >= 0 ? UP_COLOR : DOWN_COLOR })));
  const line = chart.addSeries(LightweightCharts.LineSeries, { ...qo, color: CO.gold, lineWidth: 2, priceFormat: fmt(cum) }, 1);
  line.setData(dates.map((d, i) => ({ time: d, value: cum[i] })));
  zeroLine(line);
  const p = chart.panes(); p[0].setStretchFactor(3); p[1].setStretchFactor(2);
  labelPanes(chart, container, dates, [
    { pane: 0, name: `${o.name || ''}每天`, top: 0.24, val: i => lbSg(day[i], f, u) },
    { pane: 1, name: dates.length ? `${tmLab(dates[0])} 起累計` : '累計', dot: CO.gold, top: 0.36, val: i => lbSg(cum[i], f, u) }]);
  showAllBars(chart, dates.length);
  return chart;
}

// Intraday (即時) chart: a baseline line around 昨收 (red above / green below) over a
// fixed 09:00-13:30 axis, with per-minute volume underneath. Returns a handle;
// call setRealtimeData(handle, intra) to (re)fill it without rebuilding the chart.
function renderRealtime(container, prevClose) {
  container.innerHTML = '';
  const chart = makeChart(container, { ...STATIC_CHART, timeScale: { borderColor: 'rgba(255,255,255,0.1)', timeVisible: true, secondsVisible: false } });
  const big = Math.abs(prevClose) >= 500;
  const line = chart.addSeries(LightweightCharts.BaselineSeries, {
    baseValue: { type: 'price', price: prevClose },
    topLineColor: UP_COLOR, topFillColor1: 'rgba(255,77,94,0.28)', topFillColor2: 'rgba(255,77,94,0.02)',
    bottomLineColor: DOWN_COLOR, bottomFillColor1: 'rgba(25,211,140,0.02)', bottomFillColor2: 'rgba(25,211,140,0.28)',
    lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
    priceFormat: { type: 'price', precision: big ? 0 : 2, minMove: big ? 1 : 0.01 },
    // 一定看得到昨收，其餘照當天高低（原本昨收固定在正中間，只漲不跌的日子有一半是空的）
    autoscaleInfoProvider: (original) => {
      const r = original();
      if (!r) return r;
      const hi = Math.max(r.priceRange.maxValue, prevClose), lo = Math.min(r.priceRange.minValue, prevClose), m = Math.max((hi - lo) * 0.06, prevClose * 0.002);
      return { priceRange: { minValue: lo - m, maxValue: hi + m }, margins: r.margins };
    },
  }, 0);
  line.createPriceLine({ price: prevClose, color: '#8b949e', lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: '昨收' });
  const vol = chart.addSeries(LightweightCharts.HistogramSeries, {
    priceLineVisible: false, lastValueVisible: false,
  }, 1);
  const panes = chart.panes();
  panes[0].setStretchFactor(3);
  if (panes[1]) panes[1].setStretchFactor(1);
  // 左上角：平常寫提示，按住圖＝那一分鐘的價、漲跌、量
  const lab = document.createElement('div');
  lab.className = 'kl-pl rt-pl';
  container.style.position = 'relative';
  container.appendChild(lab);
  const idle = () => { lab.innerHTML = '<span class="dim">按住圖看每一分鐘</span>'; };
  idle();
  chart.subscribeCrosshairMove(p => {
    const v = p && p.time && p.seriesData ? p.seriesData.get(line) : null;
    if (!v || v.value == null) return idle();
    const q = p.seriesData.get(vol), d = v.value - prevClose, c = d > 0 ? 'up' : d < 0 ? 'down' : '';
    lab.innerHTML = `<span>${tmLab(p.time)}</span><b class="${c}">${numFmt(v.value, big && Number.isInteger(v.value) ? 0 : 2)}</b><span class="${c}">${pctFmt(d / prevClose * 100)}</span>${q && q.value != null ? `<span>${numFmt(q.value)} ${handle.unit || '張'}</span>` : ''}`;
  });
  const handle = { chart, line, vol, filled: false };
  return handle;
}

function setRealtimeData(handle, intra) {
  const off = intra.gmtoffset;
  const dayStart = Math.floor((intra.bars[0].t + off) / 86400) * 86400;
  const open = dayStart + 9 * 3600;
  const close = dayStart + 13.5 * 3600;
  const byT = new Map(intra.bars.map(b => [b.t + off, b]));
  const lineData = [], volData = [];
  for (let t = open; t <= close; t += 60) {
    const b = byT.get(t);
    if (b) {
      lineData.push({ time: t, value: b.close });
      volData.push({ time: t, value: b.vol / 1000, color: b.close >= b.open ? 'rgba(255,77,94,0.6)' : 'rgba(25,211,140,0.6)' });
    } else {
      lineData.push({ time: t });
      volData.push({ time: t });
    }
  }
  handle.line.setData(lineData);
  handle.vol.applyOptions({ priceFormat: qtyFmt(volData.map(v => v.value)) });
  handle.vol.setData(volData);
  showAllBars(handle.chart, lineData.length);
}

// 兩條線各一格、股價（灰）疊在上面那格當背景。A、B：{data:[{time,value}], name, dot, f 數字寫法, unit, fmt 軸格式}
function twoLines(container, A, B, price, pxName) {
  container.innerHTML = '';
  const chart = makeChart(container, STATIC_CHART);
  const base = { lineWidth: 2, priceLineVisible: false, lastValueVisible: false };
  const dates = [...new Set(A.data.concat(B.data).map(r => r.time))].sort(), on = new Set(dates);
  const px = (price || []).filter(r => on.has(r.time));  // 籌碼還沒公布的那天不畫，不然最右邊會被切掉
  if (px.length) {
    const s = chart.addSeries(LightweightCharts.LineSeries, { ...base, color: 'rgba(201,209,217,0.45)', lineWidth: 1, priceScaleId: 'px', crosshairMarkerVisible: false }, 0);
    chart.priceScale('px', 0).applyOptions({ visible: false, scaleMargins: { top: 0.22, bottom: 0.06 } });
    s.setData(px);
  }
  const few = dates.length <= 12;
  [A, B].forEach((x, k) => chart.addSeries(LightweightCharts.LineSeries, { ...base, color: x.dot, priceFormat: x.fmt, pointMarkersVisible: few }, k).setData(x.data));
  const p = chart.panes(); p[0].setStretchFactor(3); if (p[1]) p[1].setStretchFactor(2);
  const m = [A.data, B.data, px].map(d => new Map(d.map(r => [r.time, r.value])));
  labelPanes(chart, container, dates, [
    { pane: 0, name: A.name, dot: A.dot, top: 0.22, bottom: 0.06, val: i => lbN(m[0].get(dates[i]), A.f, A.unit) + (px.length ? ` <span class="dim">${pxName || '股價'} ${m[2].has(dates[i]) ? numFmt(m[2].get(dates[i]), m[2].get(dates[i]) >= 500 ? 0 : 2) : '—'}</span>` : '') },
    { pane: 1, name: B.name, dot: B.dot, top: 0.28, bottom: 0.08, val: i => lbN(m[1].get(dates[i]), B.f, B.unit) }]);
  showAllBars(chart, dates.length);
  return chart;
}
const spanFmt = vals => { const a = vals.filter(v => v != null), r = Math.max(...a) - Math.min(...a), d = r < 0.5 ? 2 : r < 6 ? 1 : 0; return { type: 'price', precision: d, minMove: Math.pow(10, -d) }; };

// 大戶（上）、散戶（下）
function renderHolders(container, big, retail, price, digits, names) {
  const pct = digits > 0, vb = big.map(r => r.value), vr = retail.map(r => r.value), f = v => numFmt(v, digits);
  return twoLines(container,
    { data: big, name: names[0], dot: CO.gold, f, unit: pct ? '%' : '人', fmt: pct ? spanFmt(vb) : qtyFmt(vb) },
    { data: retail, name: names[1], dot: CO.blue, f, unit: pct ? '%' : '人', fmt: pct ? spanFmt(vr) : qtyFmt(vr) }, price);
}

// 融資（上）、融券（下）。o：大盤頁用（融資單位是億、灰線是指數）
function renderMargin(container, margin, short, price, o = {}) {
  const vm = margin.map(r => r.value), vs = short.map(r => r.value);
  return twoLines(container,
    { data: margin, name: '融資餘額', dot: CO.gold, f: v => numFmt(v, o.mdec || 0), unit: o.munit || '張', fmt: o.munit ? spanFmt(vm) : qtyFmt(vm) },
    { data: short, name: '融券餘額', dot: CO.blue, f: v => numFmt(v), unit: '張', fmt: qtyFmt(vs) }, price, o.pxName);
}

// 月營收：上格＝營收、下格＝跟去年同月比。去年同月 ≤0（證券業常見）算不出有意義的年增率 → 不畫
function revYoy(cur, base) { return base > 0 && cur >= 0 ? (cur - base) / base * 100 : null; }
// 單一數量的長條：最新一根亮金、近一年暗金、更早灰；負的藍灰（紅綠只給漲跌）
const barTone = (v, i, n, yr) => v < 0 ? '#6B7690' : i === n - 1 ? '#FFD166' : i >= n - yr ? '#A98A48' : '#565347';
function renderRevenue(container, rows) {
  container.innerHTML = '';
  const chart = makeChart(container, STATIC_CHART);
  const s = [...rows].sort((a, b) => (a.revenue_year * 100 + a.revenue_month) - (b.revenue_year * 100 + b.revenue_month));
  const by = new Map(s.map(r => [`${r.revenue_year}-${r.revenue_month}`, r.revenue]));
  const time = r => `${r.revenue_year}-${String(r.revenue_month).padStart(2, '0')}-01`;
  const yoy = s.map(r => revYoy(r.revenue, by.get(`${r.revenue_year - 1}-${r.revenue_month}`)));
  const ok = yoy.some(v => v != null), qo = { priceLineVisible: false, lastValueVisible: false };
  chart.addSeries(LightweightCharts.HistogramSeries, { ...qo, priceFormat: qtyFmt(s.map(r => r.revenue), true) }, 0)
    .setData(s.map((r, i) => ({ time: time(r), value: r.revenue, color: barTone(r.revenue, i, s.length, 12) })));
  if (ok) {
    // 去年基期很低時會衝到好幾百 %，把其他月份壓扁 → 圖上最多畫到 ±150%（左上角的數字是真的）
    chart.addSeries(LightweightCharts.HistogramSeries, { ...qo, priceFormat: { type: 'custom', minMove: 1, formatter: v => `${Math.round(v)}%` } }, 1)
      .setData(s.map((r, i) => yoy[i] == null ? { time: time(r) } : { time: time(r), value: Math.max(-100, Math.min(150, yoy[i])), color: yoy[i] >= 0 ? UP_COLOR : DOWN_COLOR }));
    const p = chart.panes(); p[0].setStretchFactor(3); p[1].setStretchFactor(2);
  }
  const labs = [{ pane: 0, name: '單月營收', dot: CO.gold, top: 0.18, bottom: s.some(r => r.revenue < 0) ? 0.05 : 0, val: i => lbN(s[i].revenue, fmtMoney) }];
  if (ok) labs.push({ pane: 1, name: '年增', top: 0.26, val: i => lbSg(yoy[i], v => numFmt(v, 1) + '%') });
  labelPanes(chart, container, s.map(time), labs, t => { const [y, m] = tmParts(t); return `${y}年${m}月`; });
  showAllBars(chart, s.length);
  return chart;
}

function renderEPS(container, quarters, per = 4) {
  const lab = per === 2 ? hLab : qLab;
  container.innerHTML = '';
  const chart = makeChart(container, STATIC_CHART);
  const bar = chart.addSeries(LightweightCharts.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'price', precision: Math.max(0, ...quarters.map(q => Math.abs(q.eps))) >= 10 ? 0 : 1, minMove: 0.1 } }, 0);
  bar.setData(quarters.map((q, i) => ({ time: q.date, value: q.eps, color: barTone(q.eps, i, quarters.length, per) })));
  // 日期軸寫「哪一季」（原本寫 12月、3月，要自己換算）
  chart.applyOptions({ timeScale: { tickMarkFormatter: t => lab(t) } });
  labelPanes(chart, container, quarters.map(q => q.date), [{ pane: 0, name: per === 2 ? '每半年 EPS' : '每季 EPS', top: 0.14, bottom: quarters.some(q => q.eps < 0) ? 0.05 : 0, dot: CO.gold, val: i => lbN(quarters[i].eps, v => numFmt(v, 2), '元') }], lab);
  showAllBars(chart, quarters.length);
  return chart;
}
const hLab = t => { const [y, m] = tmParts(t); return `${String(y).slice(2)}${m <= 6 ? '上半' : '下半'}`; };  // 興櫃：半年報
const qLab = t => { const [y, m] = tmParts(t); return `${String(y).slice(2)}Q${Math.ceil(m / 3)}`; };
