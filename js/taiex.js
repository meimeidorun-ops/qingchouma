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
// 跟個股 K 線同一套：副圖左上角標籤、畫面內最高最低價
const IX_LOOK = { paneLabels: true, hiLo: true, axDec: 0 };
const IX_SYM = { tse: 'TWS:TSE01:INDEX', otc: 'TWS:OTC01:INDEX' };
const IX_NAME = { tse: '加權指數', otc: '櫃買指數' };

function ixPaintBars() {
  $$('#ix-mkt .range-btn').forEach(b => b.classList.toggle('active', b.dataset.m === Ix.mkt));
  $$('#ix-view [data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === Ix.view));
  $$('#ix-view [data-r]').forEach(b => b.classList.toggle('active', Number(b.dataset.r) === Ix.range));
  $('#ix-rg').style.display = Ix.view === 'd' ? '' : 'none';
  const kl = Ix.view !== 'rt', per = IX_PERIOD[Ix.view];
  $('#ix-layers').style.display = kl ? '' : 'none';
  $('#ix-kl-info').style.display = kl ? '' : 'none';
  // 週K／月K 不疊法人（法人是每日資料，對不上週／月的 K 棒）
  $('#ix-layers [data-layer="inst"]').style.display = per ? 'none' : '';
  $('#ix-layers [data-layer="inst"]').classList.toggle('active', Ix.showInst);
  const ind = per ? Ix.indW : Ix.ind;
  $$('#ix-layers [data-ind]').forEach(b => b.classList.toggle('active', b.dataset.ind === ind));
  $$('#ix-inst-who .range-btn').forEach(b => b.classList.toggle('active', b.dataset.w === Ix.who));
}

async function ixHeader() {
  const mkt = Ix.mkt, box = $('#ix-head');   // 等報價回來時可能已經切到另一個指數（2026-12-31 修：櫃買底下出現加權的數字）
  if (box._mkt !== mkt) { box._mkt = mkt; box._ok = null; box.innerHTML = ansWait('指數'); }
  try {
    const d = (await cnyesGet('/v1/quote/quotes/' + IX_SYM[mkt]))[0];
    if (Ix.mkt !== mkt) return;
    const cls = signClass(d['11']), t = twTime(d['200007']), md = mdTxt(t.date);
    box._ok = mkt;
    box.innerHTML = `<div class="ans"><div class="ix-l"><b class="${cls}">${numFmt(d['6'], 2)}</b><span class="${cls}">${d['11'] > 0 ? '▲' : d['11'] < 0 ? '▼' : ''} ${numFmt(Math.abs(d['11']), 2)}　${pctFmt(d['56'])}</span></div>
      <div class="ans-s">成交 ${numFmt((d['200067'] || 0) / 1e8)} 億<span>${twMarketOpen() ? t.hms.slice(0, 5) : `${md} 收盤`}</span></div></div>`;
  } catch (e) {
    if (Ix.mkt === mkt && box._ok !== mkt) box.innerHTML = `<div class="error-msg can-retry">指數報價抓不到：${errText(e)}</div>`;   // 有舊數字就留著，下一輪再試
  }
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
  let off = false; try { off = localStorage.getItem('tw_closed_day') === today.replace(/-/g, ''); } catch (e) {}
  return wd === 6 || wd === 0 || (wd === 5 && (hm >= 1330 || off));
}
// 這個月還有沒有交易日：今天收盤後，後面到月底都是週末就算走完了
function ixMonthOpen() {
  const now = new Date(Date.now() + (480 + new Date().getTimezoneOffset()) * 60000), m = now.getMonth(), d = new Date(now);
  let off = false; try { off = localStorage.getItem('tw_closed_day') === twToday(); } catch (e) {}
  if (off || now.getHours() * 100 + now.getMinutes() >= 1330) d.setDate(d.getDate() + 1);
  while (d.getMonth() === m) { if (d.getDay() % 6) return true; d.setDate(d.getDate() + 1); }
  return false;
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
  if (box._ixMkt !== mkt + view) { box.innerHTML = ''; }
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
      box._ixMkt = mkt + view;
      $('#ix-note').textContent = '';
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
      Ix.charts.k = renderKLine(box, rows, { ...IX_LOOK, showInst: false, indicator: Ix.indW || null, infoEl: $('#ix-kl-info'), volUnit: '億', maList: per.ma, visibleBars: per.show,
        liveLast: twMarketOpen() });
      Ix.charts.k._ixKey = key; box._ixMkt = mkt + view;
      if (range) { try { Ix.charts.k.timeScale().setVisibleLogicalRange(range); } catch (e) {} }
      const last = rows[rows.length - 1];
      $('#ix-note').textContent = view === 'w' ? (ixWeekClosed(last) ? '' : '這週還沒收完') : last.date.slice(0, 7) === twDateStr().slice(0, 7) && ixMonthOpen() ? '這個月還沒過完' : '';
      return;
    }
    const [rows, m] = await Promise.all([ixDaily(Ix.range), Mk.load('market').catch(() => null)]);
    if (!tabLive('ix-main', tk)) return;
    if (!rows.length) { box.innerHTML = '<div class="error-msg">查無指數資料</div>'; return; }
    const extra = (Ix.showInst ? 1 : 0) + (Ix.ind ? 1 : 0);
    box.style.height = `${260 + extra * 90}px`;
    let range = null;
    if (Ix.charts.k && Ix.charts.k._ixKey === `${mkt}_${Ix.range}`) { try { range = Ix.charts.k.timeScale().getVisibleLogicalRange(); } catch (e) {} }
    Ix.charts.k = renderKLine(box, rows, { instRows: Ix.showInst ? ixInstRows(m, 'all', 1000) : [], showInst: Ix.showInst, ...IX_LOOK, indicator: Ix.ind || null, infoEl: $('#ix-kl-info'), volUnit: '億', liveLast: twMarketOpen() });
    Ix.charts.k._ixKey = `${mkt}_${Ix.range}`; box._ixMkt = mkt + view;
    if (range) { try { Ix.charts.k.timeScale().setVisibleLogicalRange(range); } catch (e) {} }
    $('#ix-note').textContent = Ix.showInst && !m ? '法人資料暫時抓不到' : '';
  } catch (e) {
    if (tabLive('ix-main', tk) && !(box.querySelector('canvas') && box._ixMkt === mkt + view)) box.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

async function ixDrawChips() {
  const tk = tabTicket('ix-chips');
  const instBox = $('#ix-inst-chart'), mgBox = $('#ix-margin-chart');
  try {
    const pxP = ixDaily(130).catch(() => []), m = await Mk.load('market');
    if (!tabLive('ix-chips', tk)) return;
    const s = m[Ix.mkt];
    ixWho3(m, s);   // 數字先換，指數線慢慢等（2026-12-31 修：切到加權，下面幾秒內還是櫃買的數字）
    ixMgAns(m, s);
    const px = await pxP;
    if (!tabLive('ix-chips', tk)) return;
    // 法人
    Ix.charts.inst = renderInstitutional(instBox, ixInstRows(m, Ix.who, 1), 1, { name: { all: '合計', f: '外資', t: '投信', d: '自營' }[Ix.who] || '', unit: '億', dec: 1 });
    const sum = i => [s.f[i], s.t[i], s.d[i]].every(v => v == null) ? null : (s.f[i] || 0) + (s.t[i] || 0) + (s.d[i] || 0);
    const td = v => `<td class="${v == null ? 'flat' : signClass(v)}">${v == null ? '—' : (v > 0 ? '+' : '') + numFmt(v, 2)}</td>`;
    const idx = m.days.map((d, i) => i).reverse().filter(i => s.f[i] != null || s.mg[i] != null);
    $('#ix-inst-table tbody').innerHTML = idx.filter(i => s.f[i] != null).slice(0, 30).map(i => `<tr><td>${m.days[i].slice(5).replace('-', '/')}</td>${td(s.f[i])}${td(s.t[i])}${td(s.d[i])}${td(sum(i))}</tr>`).join('');
    foldTable($('#ix-inst-table'), '天');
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
      return `<tr><td>${m.days[i].slice(5).replace('-', '/')}</td><td>${numFmt(s.mg[i], 2)}</td>${td(dm == null ? null : Math.round(dm * 100) / 100)}<td>${numFmt(s.sh[i])}</td>${dsh == null ? '<td class="flat">—</td>' : `<td class="${signClass(dsh)}">${dsh > 0 ? '+' : ''}${numFmt(dsh)}</td>`}<td>${ratio}</td></tr>`;
    }).join('');
    foldTable($('#ix-margin-table'), '天');
  } catch (e) {
    if (!tabLive('ix-chips', tk)) return;
    const msg = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
    if (!$('#ix-who3').innerHTML) $('#ix-who3').innerHTML = msg; mgBox.innerHTML = msg;
  }
}

// 三大法人：最新一天三條中線長條＋合計；近 5 天合計放右邊
function ixWho3(m, s) {
  let i = m.days.length - 1; while (i >= 0 && s.f[i] == null) i--;
  const box = $('#ix-who3');
  if (i < 0) { box.innerHTML = '<div class="empty-hint">沒有資料</div>'; $('#ix-who-d').textContent = ''; return; }
  const R = [['外資', s.f], ['投信', s.t], ['自營', s.d]], v = R.map(r => r[1][i]), mx = Math.max(...v.map(x => Math.abs(x || 0)), 1), sum = v.reduce((a, x) => a + (x || 0), 0);
  const s5 = a => a.slice(Math.max(0, i - 4), i + 1).reduce((x, y) => x + (y || 0), 0), n = Math.min(5, i + 1), sg = x => x == null ? '—' : `${x > 0 ? '+' : ''}${numFmt(x, Math.abs(x) >= 100 ? 0 : 1)}`;
  $('#ix-who-d').textContent = `${Ix.mkt === 'otc' ? '上櫃' : '上市'}・${mdTxt(m.days[i])}`;
  box.innerHTML = `<div class="vz-big"><b class="${signClass(sum)}">${sg(sum)}</b> 億<small>合計</small></div>
    <div class="w3"><p class="h"><span></span><span></span><span>當天</span><span>近 ${n} 天</span></p>${R.map((r, k) => `<p><span>${r[0]}</span>${vzDiv(v[k], mx)}<b class="${signClass(v[k])}">${sg(v[k])}</b><em class="${signClass(s5(r[1]))}">${sg(s5(r[1]))}</em></p>`).join('')}</div>`;
}
// 融資餘額：剩多少、比前一天、比 5 天前
function ixMgAns(m, s) {
  const d = m.days.map((x, i) => i).filter(i => s.mg[i] != null), i = d[d.length - 1], box = $('#ix-mg-ans');
  if (i == null) { box.innerHTML = ''; $('#ix-mg-d').textContent = ''; return; }
  const a = d[d.length - 2], b = d[d.length - 6], df = j => j == null ? '—' : `${s.mg[i] - s.mg[j] > 0 ? '+' : ''}${numFmt(s.mg[i] - s.mg[j], 1)} 億`;
  $('#ix-mg-d').textContent = mdTxt(m.days[i]);
  box.innerHTML = `<div class="vz-big"><b>${numFmt(s.mg[i], 0)}</b> 億<small>融資餘額</small></div><div class="vz-3"><span>比前一天<b>${df(a)}</b></span><span>比 5 天前<b>${df(b)}</b></span><span>融券<b>${s.sh[i] == null ? '—' : numFmt(s.sh[i] / 1e4, 1) + ' 萬張'}</b></span></div>`;
}
// 兩個儀表：冷熱（盤勢溫度）、貴不貴（大盤本益比百分位）；點了在下面展開細節
async function ixNow() {
  const box = $('#ix-now'), otc = Ix.mkt === 'otc';
  const [t, v] = await Promise.all([Mk.load('temp').catch(() => null), Mk.load('valmkt').catch(() => null)]), m = t && t.mkt, p = v && v.pct && v.pct.pe;
  if (!m && p == null) { box.innerHTML = ''; return; }
  const lv = p == null ? '沒有資料' : p >= 80 ? '很貴' : p >= 60 ? '偏貴' : p >= 40 ? '中間' : p >= 20 ? '偏便宜' : '很便宜';
  const html = `<button type="button" data-f="temp" aria-expanded="false">${vzGauge(m && m.temp, { label: '盤勢冷熱' })}<b>${m && m.temp != null ? m.label.replace(/（.*/, '') : '沒有資料'}</b><small>冷熱${otc ? '（上市）' : ''}</small></button>
    <button type="button" data-f="val" aria-expanded="false">${vzGauge(p, { label: '本益比在歷史上的位置' })}<b>${lv}</b><small>${otc ? '上市' : ''}本益比 ${v ? v.now.pe : '—'} 倍</small></button>`;
  if (box._h !== html.replace(/vg[a-z0-9]{6}/g, '')) { box._h = html.replace(/vg[a-z0-9]{6}/g, ''); box.innerHTML = html; ixFoldShow(null); }
}
function ixFoldShow(k) {
  ['temp', 'val'].forEach(x => { const on = x === k; $('#ix-' + x).hidden = !on; const b = $(`#ix-now [data-f="${x}"]`); if (b) b.setAttribute('aria-expanded', on); });
  if (k && typeof paintIndexTemp === 'function') (k === 'temp' ? paintIndexTemp : paintIndexVal)();
}
$('#ix-now').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) ixFoldShow(b.getAttribute('aria-expanded') === 'true' ? null : b.dataset.f); });
$('#ix-inst-i').addEventListener('click', () => { showModal('<div class="modal-title">三大法人</div><div class="vz-info">外資、投信、自營商當天「買進 − 賣出」的金額，單位是億元。這裡只算上面選到的那個市場；「盤後報告」是上市加上櫃，所以數字不一樣。紅色＝買比較多，綠色＝賣比較多。<br><br>證交所晚上會再修正一次數字，所以傍晚看到的可能跟晚上不一樣。<br><br>資料：證交所（上市）、櫃買中心（上櫃）；指數走勢來自鉅亨。</div><button class="modal-btn" id="ii-ok" style="text-align:center">知道了</button>'); $('#ii-ok').onclick = closeModal; });

function openIndex(mkt, opt) {
  if (mkt) { Ix.mkt = mkt; lsSet('ix_mkt', mkt); }
  // 從首頁「週MACD」提醒進來：暫時切到週K＋MACD（不改使用者存的設定；按了其他按鈕就照常存）
  if (opt && opt.view) { Ix.view = opt.view; Ix.tmp = true; if (!Ix.indW) Ix.indW = 'macd'; }
  else if (Ix.tmp && !opt) { Ix.tmp = false; Ix.view = localStorage.getItem('ix_view') || 'd'; Ix.indW = localStorage.getItem('ix_ind_w') ?? 'macd'; }
  showScreen('screen-index');
  ixPaintBars();
  ixHeader();
  ixDrawMain();
  ixDrawChips();
  ixNow();
  // 提醒帶進來 → 直接捲到 K 線（上方溫度區晚一點才畫好會把 K 線往下推，所以 1 秒後再捲一次）
  if (opt && opt.view) [50, 1000].forEach(ms => setTimeout(() => { const el = $('#ix-view'); if (el && Ix.tmp) el.scrollIntoView({ block: 'start' }); }, ms));
  clearInterval(Ix.timer);
  // 盤中：指數報價與即時走勢 20 秒、日K 60 秒更新一次
  let n = 0;
  Ix.timer = setInterval(() => {
    if (document.hidden || !$('#screen-index').classList.contains('active')) return;
    if (!twMarketOpen()) return;
    ixHeader();
    if ((Ix.view === 'rt' || ++n % 3 === 0) && !($('#ix-chart')._qcHold && $('#ix-chart')._qcHold())) ixDrawMain();   // 手指按著看十字線時不換圖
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
  if (ds.v) { Ix.view = ds.v; Ix.tmp = false; lsSet('ix_view', ds.v); }
  else if (ds.r) { Ix.range = Number(ds.r); lsSet('ix_range', ds.r); }
  else return;
  ixPaintBars();
  $('#ix-chart').innerHTML = '';
  ixDrawMain();
});
$('#ix-layers').addEventListener('click', e => {
  const ds = e.target.dataset;
  if (ds.layer === 'inst') { Ix.showInst = !Ix.showInst; lsSet('ix_inst', Ix.showInst ? '1' : '0'); }
  else if (ds.ind !== undefined && ixIsPeriod()) { Ix.indW = Ix.indW === ds.ind ? '' : ds.ind; if (!Ix.tmp) lsSet('ix_ind_w', Ix.indW); }
  else if (ds.ind !== undefined) { Ix.ind = Ix.ind === ds.ind ? '' : ds.ind; lsSet('ix_ind', Ix.ind); }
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
  if (!document.hidden && $('#screen-index').classList.contains('active')) { ixHeader(); if (!($('#ix-chart')._qcHold && $('#ix-chart')._qcHold())) ixDrawMain(); }
});
