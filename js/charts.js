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

function makeChart(container, opts = {}) {
  disposeChart(container);
  const chart = LightweightCharts.createChart(container, {
    layout: {
      background: { color: 'transparent' },
      textColor: '#9AA6BC',
      fontSize: 12,
      panes: { separatorColor: 'rgba(255,255,255,0.06)', separatorHoverColor: 'rgba(255,255,255,0.12)' },
    },
    grid: {
      vertLines: { color: 'rgba(255,255,255,0.05)' },
      horzLines: { color: 'rgba(255,255,255,0.05)' },
    },
    rightPriceScale: { borderColor: 'rgba(255,255,255,0.1)' },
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
  let x0 = 0, y0 = 0, t0 = 0, moved = false, pressing = false, sticky = false, timer = null, last = 0;
  el._qcHold = () => pressing || (sticky && Date.now() - last < 30000);
  el.addEventListener('touchstart', e => {
    last = Date.now();
    if (e.touches.length !== 1) { pressing = false; clearTimeout(timer); return; }
    const t = e.touches[0];
    x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); moved = false; pressing = false;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!moved) { pressing = true; sticky = true; } }, 260);
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0], dx = Math.abs(t.clientX - x0), dy = Math.abs(t.clientY - y0);
    if (!pressing && dx + dy > 8) moved = true;
    if (pressing || (sticky && dx > dy)) { if (e.cancelable) e.preventDefault(); }
  }, { passive: false });
  const end = () => {
    clearTimeout(timer); last = Date.now();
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
  chart.timeScale().setVisibleLogicalRange({ from, to: count - 1 });
}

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
  const plTop = (idx, id = 'right') => { if (PL) { try { chart.priceScale(id, idx).applyOptions({ scaleMargins: { top: 0.24, bottom: 0.02 } }); } catch (e) {} } };
  const nf = (v, d = 0) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sg = (v, d = 0) => v == null || !isFinite(v) ? '—' : `<b class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${nf(v, d)}</b>`;

  // ---- Pane 0: candles + MA5/MA20 + optional Bollinger Bands ----
  const candleSeries = chart.addSeries(LightweightCharts.CandlestickSeries, {
    upColor: UP_COLOR, downColor: DOWN_COLOR,
    borderUpColor: UP_COLOR, borderDownColor: DOWN_COLOR,
    wickUpColor: UP_COLOR, wickDownColor: DOWN_COLOR,
    // 匯率要 3～4 位小數（opts.dec），其他照預設 2 位
    ...(opts.dec > 2 ? { priceFormat: { type: 'price', precision: opts.dec, minMove: Math.pow(10, -opts.dec) } } : {}),
  }, 0);
  candleSeries.setData(priceRows.map(r => ({ time: r.date, open: r.open, high: r.max, low: r.min, close: r.close })));
  // 2026-12-03：K 線型態標註（js/kpattern.js 算好傳進來；金色小箭頭＋一個字）
  const patterns = opts.patterns || [];
  if (patterns.length && LightweightCharts.createSeriesMarkers && typeof kpMarkers === 'function') {
    try { LightweightCharts.createSeriesMarkers(candleSeries, kpMarkers(patterns)); } catch (e) { /* 標記失敗不影響 K 線 */ }
  }

  // 2026-11-26：均線可自訂（opts.maList = [{n:天數, color}]，使用者在 K 線「均線」設定）；沒給就 MA5、MA20
  const maList = (opts.maList && opts.maList.length ? opts.maList : [{ n: 5, color: '#f2c744' }, { n: 20, color: '#7aa2f7' }])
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
      const mcs = chart.addSeries(LightweightCharts.LineSeries, { color: 'rgba(255,143,171,0.9)', lineWidth: 1, lineStyle: 2,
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
    const volSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'volume' } }, 1);
    volSeries.setData(priceRows.map(r => ({
      time: r.date,
      value: r.Trading_Volume / 1000,
      color: r.close >= r.open ? 'rgba(255,77,94,0.5)' : 'rgba(25,211,140,0.5)',
    })));
    plTop(1);
    subs.push({ pane: 1, name: '成交量', val: i => `<b>${nf(priceRows[i].Trading_Volume / 1000)}</b> ${opts.volUnit || '張'}` });
  }

  let paneIdx = opts.noVol ? 1 : 2;

  // ---- Pane 2 (optional): 三大法人買賣超 ----
  if (showInst && instRows.length) {
    const byDate = aggregateInstitutionalByDate(instRows, 1000);
    // 只畫有 K 棒的日子：法人資料若比 K 棒多幾天，圖表會把多的天數也算進去，最右邊幾根就被擠出畫面（大盤日K 原本就是這樣，看 3 個月會差兩個多月）
    const dts = Array.from(byDate.keys()).filter(d => inDates.has(d)).sort();
    const barSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'volume' } }, paneIdx);
    barSeries.setData(dts.map(d => ({ time: d, value: byDate.get(d), color: byDate.get(d) >= 0 ? UP_COLOR : DOWN_COLOR })));
    let cum = 0;
    const cumSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#f2c744', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceScaleId: 'inst-cum' }, paneIdx);
    chart.priceScale('inst-cum', paneIdx).applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } });
    const cumBy = new Map();
    cumSeries.setData(dts.map(d => { cum += byDate.get(d); cumBy.set(d, cum); return { time: d, value: cum }; }));
    if (PL) {
      plTop(paneIdx); plTop(paneIdx, 'inst-cum');
      subs.push({ pane: paneIdx, name: '法人', val: i => { const d = priceRows[i].date; return byDate.has(d) ? `${sg(byDate.get(d))} 張<span class="dim">・累計 </span>${sg(cumBy.get(d))}` : '<span class="dim">—</span>'; } });
    }
    paneIdx++;
  }

  // ---- (optional) 主力買賣超：前 15 大買超分點合計 − 前 15 大賣超（張，近 20 個交易日）（2026-11-26） ----
  const mainRows = (opts.mainRows || []).filter(r => inDates.has(r.date));
  if (opts.showMain && mainRows.length) {
    const ms = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'volume' } }, paneIdx);
    ms.setData(mainRows.map(r => ({ time: r.date, value: r.net, color: r.net >= 0 ? 'rgba(255,143,171,0.85)' : 'rgba(62,230,255,0.75)' })));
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
    const chgSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'mg-chg' }, paneIdx);
    chgSeries.setData(marginRows.filter(r => r.chg != null).map(r => ({ time: r.date, value: r.chg, color: r.chg >= 0 ? 'rgba(255,77,94,0.6)' : 'rgba(25,211,140,0.6)' })));
    const balSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#e0a3ff', lineWidth: 2, priceLineVisible: false, lastValueVisible: true, priceFormat: { type: 'volume' } }, paneIdx);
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
    const holdSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#7aa2f7', lineWidth: 2, lineType: 1, pointMarkersVisible: true, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, paneIdx);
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
    const kSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#FF4D5E', lineWidth: 1 }, paneIdx);
    const dSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#7aa2f7', lineWidth: 1 }, paneIdx);
    kSeries.setData(seriesLine(dates, k));
    dSeries.setData(seriesLine(dates, d));
    if (PL) { plTop(paneIdx); subs.push({ pane: paneIdx, name: 'KD', sel: true, val: i => `<span style="color:#FF4D5E">K ${nf(k[i], 2)}</span> <span style="color:#7aa2f7">D ${nf(d[i], 2)}</span>` }); }
    paneIdx++;
  } else if (indicator === 'rsi') {
    const rsiS = chart.addSeries(LightweightCharts.LineSeries, { color: '#ffd166', lineWidth: 1, priceFormat: { type: 'price', precision: 1, minMove: 0.1 } }, paneIdx);
    const rsiV = computeRSI(closes, 14);
    rsiS.setData(seriesLine(dates, rsiV));
    [70, 30].forEach(v => rsiS.createPriceLine({ price: v, color: v === 70 ? 'rgba(255,77,94,0.5)' : 'rgba(25,211,140,0.5)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true }));
    if (PL) { plTop(paneIdx); subs.push({ pane: paneIdx, name: 'RSI', sel: true, val: i => `<span style="color:#ffd166">RSI14 ${nf(rsiV[i], 1)}</span>` }); }
    paneIdx++;
  } else if (indicator === 'macd') {
    const { macd, signal, hist } = computeMACD(closes);
    const histSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, paneIdx);
    histSeries.setData(dates.map((d, i) => ({ time: d, value: hist[i], color: (hist[i] || 0) >= 0 ? UP_COLOR : DOWN_COLOR })).filter(p => p.value != null));
    const macdSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#f2c744', lineWidth: 1 }, paneIdx);
    const signalSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#7aa2f7', lineWidth: 1 }, paneIdx);
    macdSeries.setData(seriesLine(dates, macd));
    signalSeries.setData(seriesLine(dates, signal));
    if (PL) { plTop(paneIdx); subs.push({ pane: paneIdx, name: 'MACD', sel: true, val: i => `<span style="color:#f2c744">DIF ${nf(macd[i], 2)}</span> <span style="color:#7aa2f7">MACD ${nf(signal[i], 2)}</span> OSC ${sg(hist[i], 2)}` }); }
    paneIdx++;
  }

  setPaneHeights(chart, paneIdx - 2);
  if (opts.visibleBars) chart._window = opts.visibleBars;
  showAllBars(chart, priceRows.length);
  if (opts.infoEl) klineInfo(chart, opts.infoEl, priceRows, { maList, instRows, showInst, volUnit: opts.noVol ? '' : (opts.volUnit || '張'), dec: opts.dec > 2 ? opts.dec : 2, intraday, liveLast: opts.liveLast,
    marginRows: opts.showMargin ? marginRows : [], holdingRows: showHolding ? holdingRows : [], mainRows: opts.showMain ? mainRows : [], patterns, mainCost: mc, compact: PL });
  // 還原權息小標（2026-12-22）：主圖左上角，不佔高度
  if (opts.adjBadge) subs.push({ pane: 0, name: '還原價', val: opts.adjBadge });
  if (PL || opts.hiLo || opts.adjBadge) { try { klOverlay(chart, container, candleSeries, priceRows, subs, opts); } catch (e) { /* 疊層失敗不影響 K 線 */ } }
  return chart;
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
    el.innerHTML = `<span class="kl-pl-n">${s.sel && opts.onIndicator ? `${s.name} ▾${selHtml(cur)}` : s.name}</span><span class="kl-pl-v"></span>${add}`;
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
  const fmt = v => Number(v).toLocaleString('zh-TW', { minimumFractionDigits: v >= 1000 ? 0 : 2, maximumFractionDigits: v >= 1000 ? 0 : 2 });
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
  const D2 = o.dec || 2;
  const f = (v, d = D2) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
  const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
  const when = t => {
    // 分 K 的時間戳在畫圖前已經 +8 小時（圖表套件只顯示 UTC），這裡不要再加（2026-11-26 修：原本 13:30 顯示成 21:30）
    if (typeof t === 'number') { const s = new Date(t * 1000).toISOString(); return `${s.slice(5, 10).replace('-', '/')} ${s.slice(11, 16)}`; }
    return String(t).slice(5).replace('-', '/');
  };
  const html = i => {
    const r = rows[i];
    if (!r) return '';
    const prev = i > 0 ? rows[i - 1].close : null;
    const chg = prev ? r.close - prev : null, pct = prev ? chg / prev * 100 : null;
    const isLive = o.liveLast && i === rows.length - 1;
    const inst = instBy && !o.intraday ? instBy.get(r.date) : null;
    const c = cls(chg);
    return `<span class="kli-date">${when(r.date)}${isLive ? ' <span class="dim">盤中</span>' : ''}</span>` +
      `<span>開 <b class="${cls(prev ? r.open - prev : 0)}">${f(r.open)}</b></span>` +
      `<span>高 <b class="${cls(prev ? r.max - prev : 0)}">${f(r.max)}</b></span>` +
      `<span>低 <b class="${cls(prev ? r.min - prev : 0)}">${f(r.min)}</b></span>` +
      `<span>${isLive ? '現價' : '收'} <b class="${c}">${f(r.close)}</b></span>` +
      (o.compact ? '<span class="kli-br"></span>' : '') +
      (chg != null ? `<span class="${c}">${o.compact ? (chg > 0 ? '▲' : chg < 0 ? '▼' : '') + f(Math.abs(chg)) : (chg > 0 ? '+' : '') + f(chg)}（${pct > 0 ? '+' : ''}${f(pct, 2)}%）</span>` : '') +
      // 2026-12-17：compact（個股 K 線，仿籌碼K線）＝量、法人、主力、融資、大戶改放副圖標籤；均線換到第二行
      (o.compact || o.volUnit === '' ? '' : `<span>量 ${f(r.Trading_Volume / 1000, o.volUnit === '億' ? 0 : 0)} ${o.volUnit}</span>`) +
      o.maList.map(m => m.v[i] != null ? `<span style="color:${m.color}">${m.label || 'MA' + m.n} ${f(m.v[i])}</span>` : '').join('') +
      (inst != null && !o.compact ? `<span>法人 <b class="${cls(inst)}">${inst > 0 ? '+' : ''}${f(inst, 0)}</b> ${o.volUnit === '億' ? '億' : '張'}</span>` : '') +
      (mainBy.has(r.date) && !o.compact ? `<span>主力 <b class="${cls(mainBy.get(r.date))}">${mainBy.get(r.date) > 0 ? '+' : ''}${f(mainBy.get(r.date), 0)}</b> 張</span>` : '') +
      // 主力買進均價：只在最新一根顯示（「現價差距」對歷史那根沒意義）；不上紅綠色
      (o.mainCost && i === rows.length - 1 && !o.intraday ? `<span style="color:#ff8fab">主力均價 ${f(o.mainCost.avg)}（${isLive ? '現價' : '收盤'}${r.close >= o.mainCost.avg ? '高' : '低'} ${f(Math.abs(r.close / o.mainCost.avg - 1) * 100, 1)}%）</span>` : '') +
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
    const scored = rows.map((_, i) => [i, w(html(i))]).sort((a, b) => b[1] - a[1]);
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

function renderInstitutional(container, rows, div = 1) {
  container.innerHTML = '';
  const chart = makeChart(container);

  const byDate = aggregateInstitutionalByDate(rows, div);
  const dates = Array.from(byDate.keys()).sort();

  const barSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'volume' } }, 0);
  barSeries.setData(dates.map(d => ({
    time: d,
    value: byDate.get(d),
    color: byDate.get(d) >= 0 ? UP_COLOR : DOWN_COLOR,
  })));

  let cum = 0;
  const cumSeries = chart.addSeries(LightweightCharts.LineSeries, { color: '#f2c744', lineWidth: 2, priceScaleId: 'inst-cum', priceFormat: { type: 'volume' } }, 0);
  chart.priceScale('inst-cum', 0).applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } });
  cumSeries.setData(dates.map(d => {
    cum += byDate.get(d);
    return { time: d, value: cum };
  }));

  showAllBars(chart, dates.length);
  return chart;
}

// Intraday (即時) chart: a baseline line around 昨收 (red above / green below) over a
// fixed 09:00-13:30 axis, with per-minute volume underneath. Returns a handle;
// call setRealtimeData(handle, intra) to (re)fill it without rebuilding the chart.
function renderRealtime(container, prevClose) {
  container.innerHTML = '';
  const chart = makeChart(container, { timeScale: { borderColor: 'rgba(255,255,255,0.1)', timeVisible: true, secondsVisible: false } });
  const line = chart.addSeries(LightweightCharts.BaselineSeries, {
    baseValue: { type: 'price', price: prevClose },
    topLineColor: UP_COLOR, topFillColor1: 'rgba(255,77,94,0.28)', topFillColor2: 'rgba(255,77,94,0.02)',
    bottomLineColor: DOWN_COLOR, bottomFillColor1: 'rgba(25,211,140,0.02)', bottomFillColor2: 'rgba(25,211,140,0.28)',
    lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
    priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    autoscaleInfoProvider: (original) => {
      const r = original();
      if (!r) return r;
      const dev = Math.max(Math.abs(r.priceRange.maxValue - prevClose), Math.abs(prevClose - r.priceRange.minValue), prevClose * 0.005);
      return { priceRange: { minValue: prevClose - dev * 1.1, maxValue: prevClose + dev * 1.1 }, margins: r.margins };
    },
  }, 0);
  line.createPriceLine({ price: prevClose, color: '#8b949e', lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: '昨收' });
  const vol = chart.addSeries(LightweightCharts.HistogramSeries, {
    priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false,
  }, 1);
  const panes = chart.panes();
  panes[0].setStretchFactor(3);
  if (panes[1]) panes[1].setStretchFactor(1);
  return { chart, line, vol, filled: false };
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
  handle.vol.setData(volData);
  showAllBars(handle.chart, lineData.length);
}

// big/retail/price: arrays of {time:'YYYY-MM-DD', value}. Big on the right axis,
// retail on the left axis, price as a hidden-axis overlay.
function renderHolders(container, big, retail, price, precision = 2) {
  container.innerHTML = '';
  const chart = makeChart(container, { leftPriceScale: { visible: true, borderColor: 'rgba(255,255,255,0.1)' } });
  const fmt = { type: 'price', precision, minMove: Math.pow(10, -precision) };
  const opts = { lineWidth: 2, priceLineVisible: false, lastValueVisible: true, priceFormat: fmt };

  const pxSeries = chart.addSeries(LightweightCharts.LineSeries, { ...opts, color: '#c9d1d9', lineWidth: 1, priceScaleId: 'px', lastValueVisible: false, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, 0);
  chart.priceScale('px', 0).applyOptions({ visible: false, scaleMargins: { top: 0.1, bottom: 0.1 } });
  const retailSeries = chart.addSeries(LightweightCharts.LineSeries, { ...opts, color: '#19D38C', priceScaleId: 'left' }, 0);
  const bigSeries = chart.addSeries(LightweightCharts.LineSeries, { ...opts, color: '#FF4D5E', priceScaleId: 'right' }, 0);
  pxSeries.setData(price);
  retailSeries.setData(retail);
  bigSeries.setData(big);

  showAllBars(chart, big.length);
  return chart;
}

// 融資融券：融資餘額（紅，右軸）、融券餘額（綠，左軸）、股價（灰，隱藏軸）。單位：張
function renderMargin(container, margin, short, price) {
  container.innerHTML = '';
  const chart = makeChart(container, { leftPriceScale: { visible: true, borderColor: 'rgba(255,255,255,0.1)' } });
  const fmt = { type: 'price', precision: 0, minMove: 1 };
  const opts = { lineWidth: 2, priceLineVisible: false, lastValueVisible: true, priceFormat: fmt };
  const px = chart.addSeries(LightweightCharts.LineSeries, { ...opts, color: '#c9d1d9', lineWidth: 1, priceScaleId: 'px', lastValueVisible: false, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, 0);
  chart.priceScale('px', 0).applyOptions({ visible: false, scaleMargins: { top: 0.1, bottom: 0.1 } });
  const shortSeries = chart.addSeries(LightweightCharts.LineSeries, { ...opts, color: DOWN_COLOR, priceScaleId: 'left' }, 0);
  const marginSeries = chart.addSeries(LightweightCharts.LineSeries, { ...opts, color: UP_COLOR, priceScaleId: 'right' }, 0);
  const mgT = new Set(margin.map(r => r.time));
  px.setData(price.filter(r => mgT.has(r.time)));  // 融資還沒公布的那天不畫，不然最右邊會被切掉
  shortSeries.setData(short);
  marginSeries.setData(margin);
  showAllBars(chart, margin.length);
  return chart;
}

function renderRevenue(container, rows) {
  container.innerHTML = '';
  const chart = makeChart(container);

  const sorted = [...rows].sort((a, b) => (a.revenue_year * 100 + a.revenue_month) - (b.revenue_year * 100 + b.revenue_month));
  const barSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'volume' } }, 0);
  barSeries.setData(sorted.map(r => ({
    time: r.date,
    value: r.revenue,
    color: 'rgba(122,162,247,0.7)',
  })));

  // YoY line
  const byKey = new Map(sorted.map(r => [`${r.revenue_year}-${r.revenue_month}`, r.revenue]));
  const yoy = chart.addSeries(LightweightCharts.LineSeries, { color: '#f2c744', lineWidth: 2, priceScaleId: 'yoy' }, 0);
  chart.priceScale('yoy', 0).applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } });
  const yoyData = [];
  for (const r of sorted) {
    const prevKey = `${r.revenue_year - 1}-${r.revenue_month}`;
    const prev = byKey.get(prevKey);
    if (prev) yoyData.push({ time: r.date, value: ((r.revenue - prev) / prev) * 100 });
  }
  yoy.setData(yoyData);

  showAllBars(chart, sorted.length);
  return chart;
}

function renderEPS(container, quarters) {
  container.innerHTML = '';
  const chart = makeChart(container);
  const barSeries = chart.addSeries(LightweightCharts.HistogramSeries, { priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, 0);
  barSeries.setData(quarters.map(q => ({
    time: q.date,
    value: q.eps,
    color: q.eps >= 0 ? UP_COLOR : DOWN_COLOR,
  })));
  showAllBars(chart, quarters.length);
  return chart;
}
