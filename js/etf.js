// ETF：折溢價、規模、申購贖回、受益人數（2026-11-20）
// 即時：快速後端 action=etf（證交所 MIS all_etf.txt，各投信預估淨值，約 15 秒更新）；失敗用 mk/etf.json（每天收盤後）。
// 歷史：mk/etf_hist.json（Agent etf_export.py 每天存一份，2026-11-20 起累積）；受益人數：集保股權分散表（每週，Backend.holders）。
const ETF = { live: null, liveAt: 0 };
const isEtfId = id => /^00/.test(String(id || ''));

// 回傳 Map(代號 → {id, units, dUnits, price, nav, prem, prevNav, date, time, live})
async function etfData(force = false) {
  if (!force && ETF.live && Date.now() - ETF.liveAt < 20000) return ETF.live;
  let rows = null, live = false;
  if (localStorage.getItem('fast_off') !== '1') {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const j = await (await fetch(`${FAST_URL}?action=etf`, { signal: ctl.signal, cache: 'no-store' })).json();
      clearTimeout(t);
      if (j.status === 200 && j.data && j.data.length) { rows = j.data; live = true; }
    } catch (e) { /* 改用每日檔 */ }
  }
  const m = new Map();
  if (live) {
    for (const r of rows) m.set(r[0], { id: r[0], units: r[1], dUnits: r[2], price: r[3] || null, nav: r[4] || null, prem: r[3] && r[4] ? r[5] : null, prevNav: r[6] || null, date: r[7], time: r[8], live: true });
  } else {
    const d = await Mk.load('etf');
    for (const r of d.rows) m.set(r[0], { id: r[0], name: r[1], units: r[2], dUnits: r[3], price: r[4], nav: r[5], prem: r[6], prevNav: r[7], date: (d.date || '').replace(/-/g, ''), time: '', live: false });
  }
  ETF.live = m;
  ETF.liveAt = Date.now();
  return m;
}

const yi = v => v == null ? '—' : numFmt(v / 1e8, Math.abs(v) >= 1e10 ? 0 : 1);  // 元 → 億
const premCls = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
const premTxt = v => v == null ? '—' : `${v > 0 ? '溢價 ' : v < 0 ? '折價 ' : ''}${Math.abs(v).toFixed(2)}%`;

async function loadEtf() {
  const stock = currentStock, tk = tabTicket('etf');
  const box = $('#etf-body');
  box.innerHTML = '<div class="loading">載入中…</div>';
  // 12/04：配息改看「股利」頁籤（下次除息、填息天數、歷年配息），這裡留一行入口
  const dv = $('#div-etf');
  if (dv) {
    dv.innerHTML = '<div class="div-goto" role="button">配息紀錄、下次除息、幾天填息 ›</div>';
    dv.firstChild.onclick = () => { const b = document.querySelector('.tab-btn[data-tab="div"]'); if (b) b.click(); };
  }
  try {
    const [m, H] = await Promise.all([etfData(), Mk.load('etf_hist').catch(() => null)]);
    if (!tabLive('etf', tk, stock)) return;
    const e = m.get(stock.stock_id);
    if (!e) { box.innerHTML = '<div class="error-msg">證交所沒有這檔的淨值資料（可能是剛上市或已下市）</div>'; return; }
    const size = e.units != null && e.nav != null ? e.units * e.nav : null;
    const when = e.date ? `${e.date.slice(4, 6)}/${e.date.slice(6, 8)}${e.time ? ' ' + e.time.slice(0, 5) : ''}` : '';
    const h = H && H.s[stock.stock_id];
    // 申購贖回：跟下面表格最新一天同一個算法（這天張數－前一天）。證交所給的「增減」是前一天的，2026-12-31 前兩邊對不起來
    let dU = e.dUnits, dDay = e.date, dNav = e.prevNav || e.nav;
    if (h) { const k = H.days.length - 1; if (k > 0 && h[0][k] != null && h[0][k - 1] != null) { dU = h[0][k] - h[0][k - 1]; dDay = H.days[k].replace(/-/g, ''); dNav = h[1][k] || e.nav; } }
    const flow = dU != null && dNav != null ? dU * dNav : null;
    let histHtml = '';
    if (h) {
      const days = H.days, n = days.length;
      const rows = [];
      for (let i = n - 1; i >= 0 && rows.length < 30; i--) {
        if (h[0][i] == null) continue;
        const du = i > 0 && h[0][i - 1] != null ? h[0][i] - h[0][i - 1] : null;
        rows.push(`<tr><td>${days[i].slice(5).replace('-', '/')}</td><td>${h[2][i] != null ? numFmt(h[2][i], 2) : '—'}</td><td>${h[1][i] != null ? numFmt(h[1][i], 2) : '—'}</td>
          <td class="${premCls(h[3][i])}">${h[3][i] != null ? (h[3][i] > 0 ? '+' : '') + h[3][i].toFixed(2) + '%' : '—'}</td>
          <td class="${signClass(du)}">${du == null ? '—' : (du > 0 ? '+' : '') + numFmt(du / 1000)}</td>
          <td class="${signClass(du)}">${du == null || h[1][i] == null ? '—' : (du > 0 ? '+' : '') + yi(du * h[1][i])}</td>
          <td>${h[1][i] != null ? yi(h[0][i] * h[1][i]) : '—'}</td></tr>`);
      }
      histHtml = `
        <div class="section-label">每天折溢價和規模</div>
        <div class="chart-container" id="chart-etf"></div>
        <div class="table-wrap"><table class="data-table compact" id="table-etf"><thead><tr><th>日期</th><th>市價</th><th>淨值</th><th>折溢價</th><th>張數增減</th><th>約億元</th><th>規模(億)</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
        <p class="hint pad">證交所沒有歷史資料，從 ${mdTxt(days[0])} 開始每天自動存一筆（現在 ${n} 天）。</p>`;
    }
    box.innerHTML = `
      <div class="etf-card">
        ${ansHtml('折溢價', `${e.live ? '即時' : '收盤'} ${when}`, `<span class="${premCls(e.prem)}">${premTxt(e.prem)}</span>`, `市價 <b>${e.price != null ? numFmt(e.price, 2) : '—'}</b>　淨值 <b>${e.nav != null ? numFmt(e.nav, 2) : '—'}</b>（投信估算）`,
          flow == null || !dU ? '沒有人申購或贖回' : `${dU > 0 ? '資金流入' : '資金流出'}約 <b class="${signClass(flow)}">${yi(Math.abs(flow))} 億元</b>（${dU > 0 ? '增加' : '減少'} ${numFmt(Math.abs(dU) / 1000)} 張）`)}
        <div class="etf-grid">
          <div><span class="dim">規模</span><b>${yi(size)} 億</b></div>
          <div><span class="dim">發行張數</span><b>${e.units != null ? numFmt(e.units / 1000) : '—'}</b></div>
          <div><span class="dim">前一天淨值</span><b>${e.prevNav != null ? numFmt(e.prevNav, 2) : '—'}</b></div>
        </div>
        ${howTo(`溢價＝市價比裡面股票的實際價值（淨值）貴，折價＝比較便宜。<b>溢價超過 1% 要特別小心</b>，之後溢價縮小就會吃虧。張數增加＝有人拿錢向投信申購，減少＝贖回；${dDay ? `這是 ${+dDay.slice(4, 6)}/${+dDay.slice(6, 8)} 的變化。` : ''}`)}
      </div>
      <details id="eh-box"><summary><span class="dim">成分股換股 載入中…</span></summary></details>
      ${histHtml}
      <div class="section-label">受益人數 <small>每週</small></div>
      <div class="chart-container" id="chart-etf-ppl"><div class="loading">載入中…</div></div>
      <p class="hint pad" id="etf-ppl-note">人數增加＝持有這檔 ETF 的人變多。</p>`;
    if (h) { etfDrawHist(H, h); foldTable($('#table-etf'), '天'); }
    etfDrawPeople(stock, tk);
  } catch (err) {
    if (tabLive('etf', tk, stock)) box.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(err)}</div>`;
  }
}

function etfDrawHist(H, h) {
  const el = $('#chart-etf');
  if (!el) return;
  const ix = H.days.map((d, i) => i).filter(i => h[0][i] != null || h[3][i] != null);
  if (!ix.length) return;
  const days = ix.map(i => H.days[i]), prem = ix.map(i => h[3][i]), size = ix.map(i => h[0][i] != null && h[1][i] != null ? h[0][i] * h[1][i] : null);
  const chart = makeChart(el, STATIC_CHART), qo = { priceLineVisible: false, lastValueVisible: false };
  chart.addSeries(LightweightCharts.HistogramSeries, { ...qo, priceFormat: { type: 'custom', minMove: 0.01, formatter: v => `${v.toFixed(Math.max(...prem.map(x => Math.abs(x || 0))) < 0.5 ? 2 : 1)}%` } }, 0)
    .setData(days.map((t, i) => prem[i] == null ? { time: t } : { time: t, value: prem[i], color: prem[i] >= 0 ? UP_COLOR : DOWN_COLOR }));
  chart.addSeries(LightweightCharts.LineSeries, { ...qo, color: CO.blue, lineWidth: 2, priceFormat: qtyFmt(size, true) }, 1)
    .setData(days.map((t, i) => ({ time: t, value: size[i] })).filter(p => p.value != null));
  labelPanes(chart, el, days, [
    { pane: 0, name: '折溢價', top: 0.22, val: i => prem[i] == null ? '<span class="dim">—</span>' : `<b class="${premCls(prem[i])}">${premTxt(prem[i])}</b>` },
    { pane: 1, name: '規模', dot: CO.blue, top: 0.42, val: i => lbN(size[i], fmtMoney) }]);
  showAllBars(chart, days.length);
}

// 受益人數：先畫本站每週累積的（mk/td，馬上有），再等 Google 後端的 26 週（約 30 秒）；後端失敗就留著已經畫好的
async function etfDrawPeople(stock, tk) {
  const el = $('#chart-etf-ppl');
  const live = () => tabLive('etf', tk, stock) && el && el.isConnected;
  const by = new Map();
  const draw = () => {
    const data = [...by.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([time, value]) => ({ time, value }));
    if (data.length < 2) return false;
    disposeChart(el);
    el.innerHTML = '';
    const chart = makeChart(el, STATIC_CHART);
    chart.addSeries(LightweightCharts.AreaSeries, { lineColor: CO.blue, topColor: 'rgba(122,162,247,0.30)', bottomColor: 'rgba(122,162,247,0.02)', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, pointMarkersVisible: data.length <= 12, priceFormat: qtyFmt(data.map(d => d.value)) }, 0).setData(data);
    labelPanes(chart, el, data.map(d => d.time), [{ pane: 0, name: '受益人數', dot: CO.blue, top: 0.2, val: i => lbN(data[i].value, numFmt, '人') }]);
    showAllBars(chart, data.length);
    const a = data[0].value, b = data[data.length - 1].value;
    const note = $('#etf-ppl-note');
    if (note && a) note.textContent = `${data.length - 1} 週前 ${numFmt(a)} 人，現在 ${numFmt(b)} 人（${b >= a ? '+' : ''}${((b / a - 1) * 100).toFixed(1)}%）。人數增加＝持有的人變多。`;
    return true;
  };
  let ok = false;
  try {
    const d = await fetchJsonRetry(`mk/td/${String(stock.stock_id).slice(0, 2)}.json`), s = d && d.s[stock.stock_id];
    if (s) d.weeks.forEach((w, i) => { if (s[3][i]) by.set(w, s[3][i]); });
    if (!live()) return;
    ok = draw();
  } catch (e) { /* 等後端的 */ }
  if (by.size >= 26) return;
  try {
    const weeks = await Backend.holders(stock.stock_id, 26);
    if (!live()) return;
    (weeks || []).forEach(w => { const n = (w.ppl || []).slice(0, 15).reduce((a, b) => a + (b || 0), 0); if (n) by.set(fmtWeek(w.d), n); });
    if (!draw() && !ok) el.innerHTML = '<div class="error-msg plain">查不到受益人數</div>';
  } catch (e) {
    if (live() && !ok) el.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

// 清單上 ETF 那一列加折溢價小標籤（有就畫，沒有就算了）
async function etfPaintWatchTags() {
  const rows = $$('#watchlist [data-id]').filter(el => isEtfId(el.dataset.id));
  if (!rows.length) return;
  try {
    const m = await etfData();
    for (const el of rows) {
      const e = m.get(el.dataset.id);
      let tag = el.querySelector('.etf-tag');
      if (!e || e.prem == null) { if (tag) tag.remove(); continue; }
      if (!tag) {
        tag = document.createElement('span');
        tag.className = 'etf-tag';
        const host = el.querySelector('.wl-code, .stock-code, .code') || el.querySelector('div');
        if (!host) continue;
        host.appendChild(tag);
      }
      tag.className = `etf-tag ${premCls(e.prem)}`;
      tag.textContent = `${e.prem > 0 ? '溢價 ' : e.prem < 0 ? '折價 ' : ''}${Math.abs(e.prem).toFixed(2)}%`;
    }
  } catch (e) { /* 不影響清單 */ }
}
