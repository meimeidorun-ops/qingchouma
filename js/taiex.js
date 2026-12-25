// 「大盤」頁（2026-10-22）：加權／櫃買指數的即時走勢與日K（疊三大法人合計），三大法人買賣金額、融資融券。
// 首頁大盤指數列（#idx-bar）點一下進來。
// 指數走勢、K 線：鉅亨（TWS:TSE01:INDEX／TWS:OTC01:INDEX，手機直連）。
// 法人買賣金額、融資融券：mk/market.json（台股AI盯盤Agent/market_export.py 抓證交所 BFI82U、MI_MARGN、櫃買 insti/summary、margin/balance）。
const Ix = { mkt: localStorage.getItem('ix_mkt') || 'tse', view: localStorage.getItem('ix_view') || 'd', range: Number(localStorage.getItem('ix_range') || 125),
  showInst: localStorage.getItem('ix_inst') !== '0', ind: localStorage.getItem('ix_ind') || '', who: 'all', charts: {}, rt: null, timer: null,
  // 2026-12-02 週K／月K：指標另外記（週月預設 MACD）；tmp＝從首頁「週MACD」提醒帶進來，只改記憶體、不改使用者存的設定
  indW: localStorage.getItem('ix_ind_w') ?? 'macd', tmp: false };
const IX_PERIOD = { w: { name: '週', show: 52, ma: [{ n: 10, color: '#f2c744', label: 'MA10週' }, { n: 26, color: '#7aa2f7', label: 'MA26週' }] },
                    m: { name: '月', show: 36, ma: [{ n: 6, color: '#f2c744', label: 'MA6月' }, { n: 12, color: '#7aa2f7', label: 'MA12月' }] } };
const ixIsPeriod = () => Ix.view === 'w' || Ix.view === 'm';
const IX_SYM = { tse: 'TWS:TSE01:INDEX', otc: 'TWS:OTC01:INDEX' };
const IX_NAME = { tse: '加權指數', otc: '櫃買指數' };

function ixPaintBars() {
  $$('#ix-mkt .range-btn').forEach(b => b.classList.toggle('active', b.dataset.m === Ix.mkt));
  $$('#ix-view [data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === Ix.view));
  $$('#ix-view [data-r]').forEach(b => { b.classList.toggle('active', Number(b.dataset.r) === Ix.range); b.style.display = Ix.view === 'd' ? '' : 'none'; });
  const kl = Ix.view !== 'rt', per = IX_PERIOD[Ix.view];
  $('#ix-layers').style.display = kl ? '' : 'none';
  $('#ix-legend').style.display = kl ? '' : 'none';
  $('#ix-kl-info').style.display = kl ? '' : 'none';
  // 週K／月K 不疊法人（法人是每日資料，對不上週／月的 K 棒）
  $('#ix-layers [data-layer="inst"]').style.display = per ? 'none' : '';
  $('#ix-layers [data-layer="inst"]').classList.toggle('active', Ix.showInst);
  const ind = per ? Ix.indW : Ix.ind;
  $$('#ix-layers [data-ind]').forEach(b => b.classList.toggle('active', b.dataset.ind === ind));
  const ma = per ? per.ma : [{ label: 'MA5', color: '#f2c744' }, { label: 'MA20', color: '#7aa2f7' }];
  $('#ix-legend').innerHTML = ma.map(m => `<span><span class="dot" style="background:${m.color}"></span>${m.label}</span>`).join('') +
    `<span class="dim">${per ? `量＝成交值（億）；一根＝一${per.name}，最右邊一根若還沒過完會跟著變` : '量＝成交值（億）；法人＝三大法人合計（億）'}</span>`;
  $$('#ix-inst-who .range-btn').forEach(b => b.classList.toggle('active', b.dataset.w === Ix.who));
}

async function ixHeader() {
  try {
    const d = (await cnyesGet('/v1/quote/quotes/' + IX_SYM[Ix.mkt]))[0];
    const cls = signClass(d['11']);
    const t = twTime(d['200007']);
    $('#ix-head').innerHTML = `<div class="ix-name">${IX_NAME[Ix.mkt]}</div>
      <div><b class="ix-px ${cls}">${numFmt(d['6'], 2)}</b> <span class="${cls}">${d['11'] >= 0 ? '+' : ''}${numFmt(d['11'], 2)}（${pctFmt(d['56'])}）</span></div>
      <div class="dim" style="font-size:12px">開 ${numFmt(d['19'], 2)}｜高 ${numFmt(d['12'], 2)}｜低 ${numFmt(d['13'], 2)}｜成交值 ${numFmt((d['200067'] || 0) / 1e8)} 億｜${t.date.slice(5).replace('-', '/')} ${t.hms.slice(0, 5)}</div>`;
  } catch (e) { $('#ix-head').innerHTML = `<div class="error-msg">指數報價抓不到：${e.message}</div>`; }
}

// 指數日K：鉅亨 resolution=D（由新到舊）→ renderKLine 用的列；量＝成交值，換成「億」（renderKLine 會再 /1000）
async function ixDaily(days, mkt = Ix.mkt) {
  const now = Math.floor(Date.now() / 1000);
  const d = await cnyesGet(`/v1/charting/history?resolution=D&symbol=${IX_SYM[mkt]}&from=${now}&to=${now - 86400 * Math.ceil(days * 1.5 + 30)}`, 8000);
  const rows = [];
  for (let i = (d.t || []).length - 1; i >= 0; i--) {
    if (d.c[i] == null || d.o[i] == null) continue;
    rows.push({ date: twTime(d.t[i]).date, open: d.o[i], max: d.h[i], min: d.l[i], close: d.c[i], Trading_Volume: (d.v[i] || 0) / 1e5 });
  }
  return rows.slice(-days);
}

// 2026-12-02：日K → 週K（週一到週五同一根）／月K。K 棒日期＝該週（月）第一個交易日，end＝最後一個交易日。
function ixWeekKey(date) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); }
function ixAggregate(rows, kind) {
  const out = [];
  let cur = null, key = null;
  for (const r of rows) {
    const k = kind === 'w' ? ixWeekKey(r.date) : r.date.slice(0, 7);
    if (k !== key) { cur = { date: r.date, end: r.date, open: r.open, max: r.max, min: r.min, close: r.close, Trading_Volume: r.Trading_Volume }; out.push(cur); key = k; continue; }
    cur.end = r.date; cur.close = r.close; cur.max = Math.max(cur.max, r.max); cur.min = Math.min(cur.min, r.min); cur.Trading_Volume += r.Trading_Volume;
  }
  return out;
}
// 最後一根週K 是否已收完（今天台北時間已經是下一週，或本週五 13:30 後／週末）
function ixWeekClosed(bar) {
  const now = new Date(Date.now() + (480 + new Date().getTimezoneOffset()) * 60000);
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (ixWeekKey(today) !== ixWeekKey(bar.date)) return true;
  const wd = now.getDay(), hm = now.getHours() * 100 + now.getMinutes();
  return wd === 6 || wd === 0 || (wd === 5 && hm >= 1330);
}

// 法人買賣金額 → aggregateInstitutionalByDate 用的列（buy/sell，單位隨 scale）
function ixInstRows(m, who, scale) {
  const out = [];
  if (!m) return out;
  const s = m[Ix.mkt];
  m.days.forEach((date, i) => {
    const parts = who === 'all' ? [s.f[i], s.t[i], s.d[i]] : [s[who][i]];
    if (parts.every(v => v == null)) return;
    const net = parts.reduce((a, v) => a + (v || 0), 0) * scale;
    out.push({ date, buy: net > 0 ? net : 0, sell: net < 0 ? -net : 0 });
  });
  return out;
}

async function ixDrawMain() {
  const box = $('#ix-chart');
  const mkt = Ix.mkt, view = Ix.view;
  const tk = tabTicket('ix-main');
  if (!box.querySelector('canvas')) box.innerHTML = '<div class="loading">載入中…</div>';
  try {
    if (view === 'rt') {
      const now = Math.floor(Date.now() / 1000);
      const d = await cnyesGet(`/v1/charting/history?resolution=1&symbol=${IX_SYM[mkt]}&from=${now}&to=${now - 86400 * 6}&quote=1`, 8000);
      if (!tabLive('ix-main', tk)) return;
      const rows = cnyesRows(d);
      if (!rows.length) { box.innerHTML = '<div class="error-msg">目前沒有走勢資料</div>'; return; }
      // 只留最後一個交易日
      const lastDay = twTime(rows[rows.length - 1].t).date;
      const bars = rows.filter(r => twTime(r.t).date === lastDay).map(r => ({ t: r.t, open: r.o, high: r.h, low: r.l, close: r.c, vol: r.v / 1e5 }));
      const prev = (d.quote && d.quote['21']) || bars[0].open;
      box.style.height = '340px';
      Ix.rt = renderRealtime(box, prev); Ix.rt.unit = '億';
      setRealtimeData(Ix.rt, { gmtoffset: 28800, prevClose: prev, bars });
      $('#ix-note').textContent = `資料時間 ${twTime(bars[bars.length - 1].t).hms.slice(0, 5)}（盤中每 20 秒自動更新）`;
      return;
    }
    const per = IX_PERIOD[view];
    if (per) {
      // 週K／月K：抓約 5 年日K 彙總（指標用全部資料算，畫面先顯示最近 52 週／36 個月，可左滑看更早）
      const rows = ixAggregate(await ixDaily(1300), view);
      if (!tabLive('ix-main', tk)) return;
      if (!rows.length) { box.innerHTML = '<div class="error-msg">查無指數資料</div>'; return; }
      box.style.height = `${260 + (Ix.indW ? 90 : 0)}px`;
      const key = `${mkt}_${view}`;
      let range = null;
      if (Ix.charts.k && Ix.charts.k._ixKey === key) { try { range = Ix.charts.k.timeScale().getVisibleLogicalRange(); } catch (e) {} }
      Ix.charts.k = renderKLine(box, rows, { showInst: false, indicator: Ix.indW || null, infoEl: $('#ix-kl-info'), volUnit: '億', maList: per.ma, visibleBars: per.show,
        liveLast: twMarketOpen() });
      Ix.charts.k._ixKey = key;
      if (range) { try { Ix.charts.k.timeScale().setVisibleLogicalRange(range); } catch (e) {} }
      const last = rows[rows.length - 1];
      $('#ix-note').textContent = `最右邊一根＝${last.date.slice(5).replace('-', '/')}～${last.end.slice(5).replace('-', '/')}` +
        (view === 'w' && !ixWeekClosed(last) ? '（本週還沒收完，數字會變）' : view === 'm' ? '（本月若還沒過完，數字會變）' : '');
      return;
    }
    const [rows, m] = await Promise.all([ixDaily(Ix.range), Mk.load('market').catch(() => null)]);
    if (!tabLive('ix-main', tk)) return;
    if (!rows.length) { box.innerHTML = '<div class="error-msg">查無指數資料</div>'; return; }
    const extra = (Ix.showInst ? 1 : 0) + (Ix.ind ? 1 : 0);
    box.style.height = `${260 + extra * 90}px`;
    let range = null;
    if (Ix.charts.k && Ix.charts.k._ixKey === `${mkt}_${Ix.range}`) { try { range = Ix.charts.k.timeScale().getVisibleLogicalRange(); } catch (e) {} }
    Ix.charts.k = renderKLine(box, rows, { instRows: Ix.showInst ? ixInstRows(m, 'all', 1000) : [], showInst: Ix.showInst, indicator: Ix.ind || null, infoEl: $('#ix-kl-info'), volUnit: '億', liveLast: twMarketOpen() });
    Ix.charts.k._ixKey = `${mkt}_${Ix.range}`;
    if (range) { try { Ix.charts.k.timeScale().setVisibleLogicalRange(range); } catch (e) {} }
    $('#ix-note').textContent = Ix.showInst && !m ? '三大法人資料暫時抓不到' : '';
  } catch (e) {
    if (tabLive('ix-main', tk)) box.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

async function ixDrawChips() {
  const tk = tabTicket('ix-chips');
  const instBox = $('#ix-inst-chart'), mgBox = $('#ix-margin-chart');
  try {
    const [m, px] = await Promise.all([Mk.load('market'), ixDaily(130).catch(() => [])]);
    if (!tabLive('ix-chips', tk)) return;
    const s = m[Ix.mkt];
    // 法人
    Ix.charts.inst = renderInstitutional(instBox, ixInstRows(m, Ix.who, 1), 1, { name: { all: '合計', f: '外資', t: '投信', d: '自營' }[Ix.who] || '', unit: '億', dec: 1 });
    const sum = i => [s.f[i], s.t[i], s.d[i]].every(v => v == null) ? null : (s.f[i] || 0) + (s.t[i] || 0) + (s.d[i] || 0);
    const td = v => `<td class="${v == null ? 'flat' : signClass(v)}">${v == null ? '—' : (v > 0 ? '+' : '') + numFmt(v, 2)}</td>`;
    const idx = m.days.map((d, i) => i).reverse().filter(i => s.f[i] != null || s.mg[i] != null);
    $('#ix-inst-table tbody').innerHTML = idx.filter(i => s.f[i] != null).slice(0, 30).map(i => `<tr><td>${m.days[i].slice(5)}</td>${td(s.f[i])}${td(s.t[i])}${td(s.d[i])}${td(sum(i))}</tr>`).join('');
    // 融資融券
    const pxMap = new Map(px.map(r => [r.date, r.close]));
    const mgDays = m.days.map((d, i) => i).filter(i => s.mg[i] != null);
    Ix.charts.mg = renderMargin(mgBox,
      mgDays.map(i => ({ time: m.days[i], value: s.mg[i] })),
      mgDays.filter(i => s.sh[i] != null).map(i => ({ time: m.days[i], value: s.sh[i] })),
      mgDays.filter(i => pxMap.has(m.days[i])).map(i => ({ time: m.days[i], value: pxMap.get(m.days[i]) })), { munit: '億', mdec: 0, pxName: '指數' });
    $('#ix-margin-table tbody').innerHTML = mgDays.slice().reverse().slice(0, 30).map((i, k, arr) => {
      const j = mgDays[mgDays.indexOf(i) - 1];
      const dm = j != null ? s.mg[i] - s.mg[j] : null;
      const dsh = j != null && s.sh[i] != null && s.sh[j] != null ? s.sh[i] - s.sh[j] : null;
      const ratio = s.mgl[i] ? (s.sh[i] / s.mgl[i] * 100).toFixed(2) + '%' : '—';
      return `<tr><td>${m.days[i].slice(5)}</td><td>${numFmt(s.mg[i], 2)}</td>${td(dm == null ? null : Math.round(dm * 100) / 100)}<td>${numFmt(s.sh[i])}</td>${dsh == null ? '<td class="flat">—</td>' : `<td class="${signClass(dsh)}">${dsh > 0 ? '+' : ''}${numFmt(dsh)}</td>`}<td>${ratio}</td></tr>`;
    }).join('');
  } catch (e) {
    if (!tabLive('ix-chips', tk)) return;
    const msg = `<div class="error-msg can-retry">載入失敗：${errText(e)}（大盤籌碼每個交易日傍晚更新）</div>`;
    instBox.innerHTML = msg; mgBox.innerHTML = msg;
  }
}

function openIndex(mkt, opt) {
  if (mkt) { Ix.mkt = mkt; localStorage.setItem('ix_mkt', mkt); }
  // 從首頁「週MACD」提醒進來：暫時切到週K＋MACD（不改使用者存的設定；按了其他按鈕就照常存）
  if (opt && opt.view) { Ix.view = opt.view; Ix.tmp = true; if (!Ix.indW) Ix.indW = 'macd'; }
  else if (Ix.tmp && !opt) { Ix.tmp = false; Ix.view = localStorage.getItem('ix_view') || 'd'; Ix.indW = localStorage.getItem('ix_ind_w') ?? 'macd'; }
  showScreen('screen-index');
  ixPaintBars();
  ixHeader();
  ixDrawMain();
  ixDrawChips();
  if (typeof paintIndexTemp === 'function') paintIndexTemp();
  if (typeof paintIndexVal === 'function') paintIndexVal();
  // 提醒帶進來 → 直接捲到 K 線（上方溫度區晚一點才畫好會把 K 線往下推，所以 1 秒後再捲一次）
  if (opt && opt.view) [50, 1000].forEach(ms => setTimeout(() => { const el = $('#ix-mkt'); if (el && Ix.tmp) el.scrollIntoView({ block: 'start' }); }, ms));
  clearInterval(Ix.timer);
  // 盤中：指數報價與即時走勢 20 秒、日K 60 秒更新一次
  let n = 0;
  Ix.timer = setInterval(() => {
    if (document.hidden || !$('#screen-index').classList.contains('active')) return;
    if (!twMarketOpen()) return;
    ixHeader();
    if (Ix.view === 'rt' || ++n % 3 === 0) ixDrawMain();
  }, 20000);
}

$('#idx-bar').addEventListener('click', e => {
  const item = e.target.closest('.idx-item');
  openIndex(item && /櫃買/.test(item.innerText) ? 'otc' : 'tse');
});
$('#btn-ix-back').addEventListener('click', () => { clearInterval(Ix.timer); goHome(); });
$('#ix-mkt').addEventListener('click', e => { const m = e.target.dataset.m; if (!m || m === Ix.mkt) return; openIndex(m, Ix.tmp ? { keep: 1 } : null); });
$('#ix-view').addEventListener('click', e => {
  const ds = e.target.dataset;
  if (ds.v) { Ix.view = ds.v; Ix.tmp = false; localStorage.setItem('ix_view', ds.v); }
  else if (ds.r) { Ix.range = Number(ds.r); localStorage.setItem('ix_range', ds.r); }
  else return;
  ixPaintBars();
  $('#ix-chart').innerHTML = '';
  ixDrawMain();
});
$('#ix-layers').addEventListener('click', e => {
  const ds = e.target.dataset;
  if (ds.layer === 'inst') { Ix.showInst = !Ix.showInst; localStorage.setItem('ix_inst', Ix.showInst ? '1' : '0'); }
  else if (ds.ind !== undefined && ixIsPeriod()) { Ix.indW = ds.ind; if (!Ix.tmp) localStorage.setItem('ix_ind_w', ds.ind); }
  else if (ds.ind !== undefined) { Ix.ind = ds.ind; localStorage.setItem('ix_ind', ds.ind); }
  else return;
  ixPaintBars();
  ixDrawMain();
});
$('#ix-inst-who').addEventListener('click', e => { const w = e.target.dataset.w; if (!w) return; Ix.who = w; ixPaintBars(); ixDrawChips(); });
// ---------------------------------------------------------------- 首頁「週MACD」一行提醒（2026-12-02，#wk-bar，盤勢卡收合時也顯示）
// 加權指數週K 的 MACD(12,26,9)：以「已收完的最後一週」為準（避免週間來回跳），另註明本週目前的柱子顏色。只描述狀態，不是買賣訊號。
async function paintWeekHint() {
  const box = $('#wk-bar');
  if (!box) return;
  try { if (localStorage.getItem('wk_hint') === '0') { box.hidden = true; return; } } catch (e) {}
  try {
    const w = ixAggregate(await ixDaily(1300, 'tse'), 'w');
    if (w.length < 60) return;
    const { macd, hist } = computeMACD(w.map(r => r.close));
    let i = w.length - 1;
    const curOpen = !ixWeekClosed(w[i]);
    if (curOpen) i--;
    const red = hist[i] >= 0;
    let n = 0;
    for (let j = i; j >= 0 && hist[j] != null && (hist[j] >= 0) === red; j--) n++;
    const grow = Math.abs(hist[i]) >= Math.abs(hist[i - 1] || 0);
    const c = red ? 'up' : 'down';
    const now = curOpen ? hist[w.length - 1] >= 0 : null;
    box.innerHTML = `<span class="dim">週MACD</span> <b class="${c}">柱${red ? '紅' : '綠'}</b><span class="${c}">${n === 1 ? '（上週剛翻' + (red ? '紅' : '綠') + '）' : `連 ${n} 週`}・${grow ? '變長' : '縮短'}</span>` +
      `<span class="dim">・DIF 在 0 軸${macd[i] >= 0 ? '上' : '下'}</span>` +
      (curOpen && now !== red ? `<span class="${now ? 'up' : 'down'}">・本週暫翻${now ? '紅' : '綠'}</span>` : '');
    box.hidden = false;
  } catch (e) { /* 抓不到就不顯示 */ }
}
$('#wk-bar') && $('#wk-bar').addEventListener('click', e => { e.stopPropagation(); openIndex('tse', { view: 'w' }); });
setTimeout(paintWeekHint, 1500);
setInterval(() => { if (!document.hidden && twMarketOpen()) paintWeekHint(); }, 5 * 60000);

// 切回 App 時在大盤頁 → 重抓
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && $('#screen-index').classList.contains('active')) { ixHeader(); ixDrawMain(); }
});
