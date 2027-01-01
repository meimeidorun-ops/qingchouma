// 個股頁「基本面」頁籤：營收、獲利（含預估 EPS）。從 app.js 拆出（2026-09-29）。

// ---- 營收 ----
async function loadRevenue() {
  const container = $('#chart-revenue');
  const stock = currentStock, tk = tabTicket('revenue');
  $('#table-revenue tbody').innerHTML = '';  // 換股後別留著上一檔的數字
  paneEmpty('revenue', true);
  $('#rev-ans').innerHTML = ansWait('月營收');
  container.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const [rows, val] = await Promise.all([Api.monthRevenue(stock.stock_id, 36), Promise.race([Mk.load('val').catch(() => null), new Promise(r => setTimeout(() => r(null), 1500))])]);
    if (!tabLive('revenue', tk, stock)) return;
    if (!rows.length) { $('#rev-ans').innerHTML = ''; container.innerHTML = `<div class="error-msg plain">${noDataText(stock, '每月營收')}</div>`; return; }
    paneEmpty('revenue', false);

    const sorted = [...rows].sort((a, b) => (b.revenue_year * 100 + b.revenue_month) - (a.revenue_year * 100 + a.revenue_month));
    const byKey = new Map(rows.map(r => [`${r.revenue_year}-${r.revenue_month}`, r.revenue]));
    const yoyOf = r => revYoy(r.revenue, byKey.get(`${r.revenue_year - 1}-${r.revenue_month}`));
    const momOf = r => revYoy(r.revenue, r.revenue_month === 1 ? byKey.get(`${r.revenue_year - 1}-12`) : byKey.get(`${r.revenue_year}-${r.revenue_month - 1}`));
    const pc = v => `<b class="${signClass(v)}">${pctFmt(v, 1)}</b>`;

    // 答案：最新一個月多少、年增；月增、今年累計、創多久新高
    const L = sorted[0], yoy = yoyOf(L), mom = momOf(L);
    let a = 0, b = 0, ok = true;
    for (let m = 1; m <= L.revenue_month; m++) { const x = byKey.get(`${L.revenue_year}-${m}`), y = byKey.get(`${L.revenue_year - 1}-${m}`); if (x == null || y == null) ok = false; else { a += x; b += y; } }
    const ytd = ok ? revYoy(a, b) : null;
    let n = 1; while (n < sorted.length && L.revenue > sorted[n].revenue) n++;
    const V = val && val.s[stock.stock_id], same = V && (V[9] || val.revYm) === `${L.revenue_year}-${String(L.revenue_month).padStart(2, '0')}`, hi = same && V[7] ? V[7] : n;
    const high = L.revenue <= 0 ? '' : hi >= 120 ? '創歷史新高' : hi >= 24 ? `創 ${Math.floor(hi / 12)} 年新高` : hi >= 12 ? '創一年新高' : '';
    const sub = [mom != null ? `月增 ${pc(mom)}` : '', ytd != null && L.revenue_month > 1 ? `${L.revenue_year === new Date().getFullYear() ? '今年' : `${L.revenue_year} 年`}累計年增 ${pc(ytd)}` : ''].filter(Boolean).join('　');
    $('#rev-ans').innerHTML = ansHtml(`${L.revenue_year === new Date().getFullYear() ? '' : L.revenue_year + ' 年 '}${L.revenue_month} 月營收`, sdogLink(stock),
      `${fmtMoney(L.revenue)}${yoy != null ? `<small class="${signClass(yoy)}">年增 ${pctFmt(yoy, 1)}</small>` : ''}`, sub || '&nbsp;', high ? `<b>${high}</b>` : '&nbsp;');
    if (!high) $('#rev-ans .ans').lastElementChild.remove();
    charts.revenue = renderRevenue(container, rows);

    $('#table-revenue tbody').innerHTML = sorted.slice(0, 24).map(r => {
      const y = yoyOf(r), m = momOf(r);
      return `<tr>
        <td>${r.revenue_year}/${String(r.revenue_month).padStart(2, '0')}</td>
        <td>${fmtMoney(r.revenue)}</td>
        <td class="${m != null ? signClass(m) : 'flat'}">${pctFmt(m, 1)}</td>
        <td class="${y != null ? signClass(y) : 'flat'}">${pctFmt(y, 1)}</td>
      </tr>`;
    }).join('');
    foldTable($('#table-revenue'), '個月');
    const neg = rows.some(r => r.revenue < 0);
    $('#rev-note').hidden = !neg;
    if (neg) $('#rev-note').textContent = '證券、金控的營收包含投資賺賠，賠錢的月份會是負的；去年同月是負的，就不算年增。';
  } catch (e) {
    if (!tabLive('revenue', tk, stock)) return;
    $('#rev-ans').innerHTML = '';
    container.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

// ---- 獲利 ----
// 歷年股利（2026-11-21）：FinMind TaiwanStockDividend（手機快取 7 天），「股利」頁籤用（divtab.js）
// 2026-12-25（v146）：①還沒除息的不算進「近一年」；②股票分割、面額變更、減資、一次配股 5 元以上（等於股票變多好幾成）
//   → 之前的股利除以倍數，換算成「現在的一股」，才能跟現在的股價比（原本緯穎殖利率算成 8%、國巨填息永遠填不了）。
const DIV_BIG = 5;
async function divShareEvents(id, list) {
  const ev = list.filter(r => r.stock >= DIV_BIG && r.sExDate).map(r => ({ date: r.sExDate, m: 1 + r.stock / 10 }));
  if (typeof klAdjEvents === 'function') {
    try { const k = await klAdjEvents(id); for (const e of k.ev) if ((e.k === 'split' || e.k === 'red') && e.vf > 0 && Math.abs(e.vf - 1) > 0.001) ev.push({ date: e.date, m: e.vf }); } catch (e) { /* 查不到就當作沒有 */ }
  }
  const today = twDateStr();
  return ev.filter(e => e.date <= today).sort((a, b) => a.date < b.date ? -1 : 1);
}
// date 當天（含）之後，1 股變成幾股
const divMul = (ev, date, to) => ev.reduce((m, e) => e.date >= date && (!to || e.date <= to) ? m * e.m : m, 1);

async function divLoad(stock) {
  const start = `${new Date().getFullYear() - 8}-01-01`;
  let rows, fromMk = false;
  try {
    rows = await finmindGet('TaiwanStockDividend', { data_id: stock.stock_id, start_date: start }, { ttlMs: 7 * 86400e3 });
  } catch (fmErr) {
    // FinMind 失敗（額度、授權碼、逾時）→ 改用電腦做好的除權息紀錄（mk/f）。只配股票的那次（dk＝權）沒有現金，不能當成現金股利
    console.warn('dividend FinMind failed, using mk/f', fmErr);
    let x = null;
    try { x = typeof mkShard === 'function' ? await mkShard(stock.stock_id) : null; } catch (e) { /* 備援也抓不到 */ }
    if (!x) throw fmErr;
    fromMk = true;
    const dk = x.dk || {};
    rows = (x.d || []).filter(([d]) => dk[d] !== '權').map(([date, v]) => ({ year: String(date).slice(0, 4), CashEarningsDistribution: v, CashExDividendTradingDate: String(date), mix: dk[date] === '權息' }));
  }
  const num = v => Number(v) || 0;
  const list = (rows || []).map(r => ({
    period: String(r.year || '').trim(),
    cash: num(r.CashEarningsDistribution) + num(r.CashStatutorySurplus),
    stock: num(r.StockEarningsDistribution) + num(r.StockStatutorySurplus),
    exDate: r.CashExDividendTradingDate || r.StockExDividendTradingDate || '',
    sExDate: r.StockExDividendTradingDate || r.CashExDividendTradingDate || '',
    payDate: r.CashDividendPaymentDate || '',
    mix: !!r.mix,
  })).filter(r => r.cash || r.stock).sort((a, b) => (a.exDate || a.period) < (b.exDate || b.period) ? 1 : -1);
  const ev = list.length ? await divShareEvents(stock.stock_id, list) : [];
  list.forEach(r => { r.adj = r.exDate ? r.cash / divMul(ev, r.exDate) : r.cash; });
  return { list, ev, fromMk };
}

// 近一年、連續幾年、每年合計（都換算成現在的一股）
function divSummary(D) {
  const today = twDateStr(), lastYear = daysAgo(365), done = D.list.filter(r => r.exDate && r.exDate <= today);
  const byYear = new Map();
  for (const r of done) { const y = r.exDate.slice(0, 4), v = byYear.get(y) || { cash: 0, stock: 0, n: 0 }; v.cash += r.adj; v.stock += r.stock; v.n++; byYear.set(y, v); }
  const ys = [...byYear.keys()].sort().reverse();
  let run = 0; for (let i = 0; i < ys.length; i++) { if (byYear.get(ys[i]).cash > 0 && (i === 0 || Number(ys[i - 1]) - Number(ys[i]) === 1)) run++; else break; }
  const yr = done.filter(r => r.exDate >= lastYear); if (!yr.some(r => r.cash > 0)) run = 0;   // 近一年沒配現金就不能說「連續 N 年」
  const sy = D.fromMk ? [] : D.list.filter(r => r.sExDate && r.sExDate >= lastYear && r.sExDate <= today && r.stock);
  return { ttm: yr.reduce((a, r) => a + r.adj, 0), n: yr.filter(r => r.cash > 0).length, small: sy.filter(r => r.stock < DIV_BIG).reduce((a, r) => a + r.stock, 0), big: sy.filter(r => r.stock >= DIV_BIG).reduce((a, r) => a + r.stock, 0), run, byYear, ys, conv: D.list.some(r => Math.abs(r.adj - r.cash) > 0.0001) };
}

function divPaintTable(D, S) {
  const years = S.ys.slice(0, 8), today = twDateStr(), ds = d => d ? d.slice(2).replace(/-/g, '/') : '—';
  // 2026-12-31（v154）：先看長條；中間沒配的年份也留一格（灰色短線），不會看起來像連續
  const y1 = Number(S.ys[0]), y0 = Math.max(Number(S.ys[S.ys.length - 1]), y1 - 7), Y = []; for (let y = y0; y <= y1; y++) Y.push(y);
  const cur = new Date().getFullYear(), bars = S.ys.length > 1 ? `<div class="vz-card div-b">${vzBars(Y.map(y => { const v = S.byYear.get(String(y)); return { v: v ? v.cash : 0, k: `'${String(y).slice(2)}`, on: y === y1 }; }), { fmt: v => numFmt(v, v >= 10 ? 1 : 2) })}</div>` : '';
  $('#div-tab').innerHTML = `<div class="section-label"><span>歷年現金股利${infoBtn('股利怎麼算', `現金殖利率＝近一年已經除息的現金股利 ÷ 現在的股價。總覽的殖利率是證交所公布的，用最近一個會計年度算，所以會有一點不一樣。股票股利 1 元＝每 1,000 股配 100 股。${D.fromMk ? '<br>FinMind 暫時連不上，這次用電腦每天整理的除權息紀錄；同一天配現金和股票的，兩個合在一起算。' : ''}`)}</span> <small>元${y1 === cur ? `・${cur} 年到今天為止` : ''}</small></div>${bars}${bars ? '<details class="ix-more"><summary>看表格</summary>' : ''}
    <div class="table-wrap"><table class="data-table compact"><thead><tr><th>年度</th><th>現金股利</th><th>股票股利</th><th>配幾次</th></tr></thead><tbody>
      ${years.map(y => { const v = S.byYear.get(y); return `<tr><td>${y}</td><td>${numFmt(v.cash, 2)}</td><td>${v.stock ? numFmt(v.stock, 2) : '—'}</td><td>${v.n}</td></tr>`; }).join('')}
    </tbody></table></div>${bars ? '</details>' : ''}
    ${S.conv ? '<p class="hint pad">股票後來變多或變少過（分割、大量配股、減資），以前的現金股利已換算成現在的一股。</p>' : ''}
    <details class="mh-more"><summary>每一次的明細${S.conv ? '（當時公布的金額）' : ''}</summary><div class="table-wrap"><table class="data-table compact"><thead><tr><th>期別</th><th>除息日</th><th>現金</th><th>股票</th><th>發放日</th></tr></thead><tbody>
      ${D.list.slice(0, 24).map(r => `<tr><td>${r.period}</td><td>${ds(r.exDate)}${r.exDate > today ? '<span class="dim">（還沒到）</span>' : ''}</td><td>${r.cash ? numFmt(r.cash, 3) : '—'}</td><td>${r.stock ? numFmt(r.stock, 2) : '—'}</td><td>${ds(r.payDate)}</td></tr>`).join('')}
    </tbody></table></div></details>`;
}

async function loadProfit() {
  const container = $('#chart-profit');
  const stock = currentStock, tk = tabTicket('profit');
  $('#table-profit tbody').innerHTML = '';
  paneEmpty('profit', true);
  $('#prof-ans').innerHTML = ansWait('近四季 EPS');
  loadEpsEstimate();  // 2026-12-24 修：一換股就先清空、停用 EPS 欄（原本等財報抓完才清，這段時間按儲存會把上一檔的 EPS 存到這一檔）
  // 2026-12-03：歷年股利搬到獨立的「股利」頁籤（divtab.js），這裡留一行入口
  const dp = $('#div-profit');
  if (dp) {
    dp.innerHTML = '<div class="div-goto" role="button">股利、下次除息、幾天填息 ›</div>';
    dp.firstChild.onclick = () => { const b = document.querySelector('.tab-btn[data-tab="div"]'); if (b) b.click(); };
  }
  container.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const [rows, shard] = await Promise.all([Api.financials(stock.stock_id, 3), typeof mkShard === 'function' ? mkShard(stock.stock_id).catch(() => null) : null]);
    if (!tabLive('profit', tk, stock)) return;
    if (!rows.length) { $('#prof-ans').innerHTML = ''; container.innerHTML = `<div class="error-msg plain">${noDataText(stock, '財報')}</div>`; return; }
    paneEmpty('profit', false);

    const byDate = new Map();
    for (const r of rows) {
      if (!byDate.has(r.date)) byDate.set(r.date, {});
      byDate.get(r.date)[r.type] = r.value;
    }
    const dates = Array.from(byDate.keys()).sort();
    // 沒有 EPS 的那一季不畫（原本畫成 0，看起來像沒賺錢）
    const quarters = dates.map(d => ({ date: d, eps: byDate.get(d).EPS })).filter(q => q.eps != null && isFinite(q.eps));
    // 興櫃公司半年才公布一次財報 → 近一年＝最近 2 筆（加 4 筆會變成兩年）；中間缺一季也不硬加
    const gapD = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
    const per = quarters.length >= 2 && quarters.slice(-4).every((q, i, a) => !i || gapD(a[i - 1].date, q.date) > 150) ? 2 : 4, lab = per === 2 ? hLab : qLab;
    $$('#pane-profit .q-nm').forEach(e => { e.textContent = per === 2 ? '每半年' : '每季'; });
    if (quarters.length) charts.profit = renderEPS(container, quarters, per);
    else container.innerHTML = '<div class="error-msg plain">查不到每股盈餘</div>';

    // 累計EPS：公司公布的當年累計（本站的檔有）；沒有才把單季加起來（資料最早那一年不是從 Q1 開始就不算）
    const cumEps = new Map(((shard && shard.q) || []).filter(q => q[5] != null).map(q => [q[0], q[5]]));
    let runYear = null, runSum = 0, runOk = false;
    for (const d of dates) {
      const y = d.slice(0, 4);
      if (y !== runYear) { runYear = y; runSum = 0; runOk = d.slice(5, 7) === (per === 2 ? '06' : '03'); }
      const e = byDate.get(d).EPS;
      if (e != null && isFinite(e)) runSum += e;
      if (!cumEps.has(d)) cumEps.set(d, runOk ? Math.round(runSum * 100) / 100 : null);
    }

    // 答案：近四季合計、跟前四季比、最新一季
    const mg = d => { const v = byDate.get(d); return v && v.Revenue && v.GrossProfit != null ? v.GrossProfit / v.Revenue * 100 : null; };  // 金融股沒有毛利
    const sum = a => a.reduce((x, q) => x + q.eps, 0), k = quarters.length, lq = quarters[k - 1];
    if (lq) {
      const yr = a => a.length === per && gapD(a[0].date, a[per - 1].date) < 365 / per * (per - 1) + 25 ? sum(a) : null;
      const four = yr(quarters.slice(-per)), prev = k >= per * 2 ? yr(quarters.slice(-per * 2, -per)) : null, m = mg(lq.date), was = per === 2 ? '前一年' : '前四季';
      const last = `最新 ${lab(lq.date)}：EPS <b class="${lq.eps < 0 ? 'down' : ''}">${numFmt(lq.eps, 2)}</b> 元${m != null ? `・毛利率 <b>${m.toFixed(1)}%</b>` : ''}`;
      const chg = prev > 0 && four > 0 && four / prev < 6 ? `<small class="${signClass(four - prev)}">比${was} ${pctFmt((four / prev - 1) * 100, 1)}</small>` : '';
      $('#prof-ans').innerHTML = ansHtml(four != null ? (per === 2 ? '近一年 EPS' : '近四季 EPS') : `${lab(lq.date)} EPS`, sdogLink(stock), `<span><span class="${(four != null ? four : lq.eps) < 0 ? 'down' : ''}">${numFmt(four != null ? four : lq.eps, 2)}</span> 元</span>${chg}`,
        prev != null && !chg ? `${was} <b>${numFmt(prev, 2)}</b> 元　${last}` : last);
    } else $('#prof-ans').innerHTML = '';

    const neg = v => v < 0 ? 'down' : '';  // 只有虧損才上色（原本賺錢的全部紅字，整張表都是紅的）
    $('#table-profit tbody').innerHTML = dates.slice().reverse().slice(0, 12).map(d => {
      const v = byDate.get(d), cum = cumEps.get(d), margin = mg(d);
      return `<tr>
        <td>${lab(d)}</td>
        <td>${fmtYi(v.Revenue)}</td>
        <td>${fmtYi(v.GrossProfit)}</td>
        <td>${margin != null ? margin.toFixed(1) + '%' : '—'}</td>
        <td class="${neg(v.IncomeAfterTaxes)}">${fmtYi(v.IncomeAfterTaxes)}</td>
        <td class="${neg(v.EPS)}">${numFmt(v.EPS, 2)}</td>
        <td class="${neg(cum)}">${numFmt(cum, 2)}</td>
      </tr>`;
    }).join('');
    const qa = shard && shard.qa, note = $('#profit-note');
    if (note) { note.hidden = !(qa && dates.some(d => d < qa)); note.textContent = qa ? `${dates[dates.length - 1] < qa ? '表上' : `${qLab(qa)} 以前`}的 EPS 已換算成現在的股數（配股、股票分割或減資過），會跟當時公布的數字不一樣。` : ''; }
  } catch (e) {
    if (!tabLive('profit', tk, stock)) return;
    $('#prof-ans').innerHTML = '';
    container.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

let epsYearShown = 2026;  // 個股頁 EPS 欄位目前顯示的第一年（儲存時帶給後端核對）

function peColorClass(pe) {
  if (pe == null || !isFinite(pe) || pe <= 0) return null;
  if (pe < 15) return 'pe-green';
  if (pe < 25) return 'pe-yellow';
  if (pe < 40) return 'pe-orange';
  return 'pe-red';
}

async function loadEpsEstimate() {
  $('#eps-status').textContent = '';
  $('#eps-pe-row').innerHTML = '';
  // 先清掉上一檔的數字（讀取期間按儲存才不會把上一檔的 EPS 存到這一檔）
  $('#eps-2026-input').value = '';
  $('#eps-2027-input').value = '';
  $('#btn-save-eps').disabled = true;  // 讀到這一檔的數字前不能按（空白＝清除，會誤刪）
  const stock = currentStock, tk = tabTicket('eps');
  try {
    const [backendList, quotes] = await Promise.all([
      Backend.list(),
      Backend.quote([stock]).catch(() => ({})),
    ]);
    const entry = backendList.find(s => s.stock_id === stock.stock_id);
    const q = quotes[stock.stock_id];
    let price = q && q.price != null ? q.price : null;
    if (price == null) {
      const rows = await Api.daily(stock, 10).catch(() => []);
      price = rows.length ? rows[rows.length - 1].close : null;
    }
    // 換了股票：別把上一檔的 EPS 填進這一檔的欄位（之後按儲存會存錯股票）
    if (!tabLive('eps', tk, stock)) return;

    // 年份跟著後端（定錨換年度後 epsYear 會 +1）；舊後端沒有 epsYear 就當 2026
    const Y = Number((entry && entry.epsYear) || (backendList[0] && backendList[0].epsYear)) || 2026;
    epsYearShown = Y;
    const a = entry ? (entry.epsA !== undefined ? entry.epsA : entry.eps2026) : null;
    const b = entry ? (entry.epsB !== undefined ? entry.epsB : entry.eps2027) : null;
    $('#eps-y1-label').textContent = Y;
    $('#eps-y2-label').textContent = Y + 1;
    $('#eps-2026-input').value = a != null ? a : '';
    $('#eps-2027-input').value = b != null ? b : '';
    $('#btn-save-eps').disabled = false;  // 讀取失敗時維持不能按（避免空白欄位把原本的 EPS 清掉）

    const chips = [];
    if (price && entry) {
      for (const [year, eps] of [[String(Y), a], [String(Y + 1), b]]) {
        if (eps == null || eps <= 0) continue;
        const pe = price / eps;
        const cls = peColorClass(pe);
        chips.push(`<span class="pe-chip ${cls}">${year} 本益比 ${pe.toFixed(1)}</span>`);
      }
    }
    $('#eps-pe-row').innerHTML = chips.join('');
    if (isOwner()) epsRollHint(Y);
  } catch (e) {
    if (tabLive('eps', tk, stock)) failLine($('#eps-status'), '預估 EPS ', () => loadEpsEstimate());  // 沒讀到之前「儲存」維持不能按
  }
}

// 12/18（v138，許願池「要2027了，2026和2027 EPS 這個寫死的格子請調整」）：
// 年度本來只會在「定錨週報匯入時出現新年度」才切換。改成：每年 12/1 起（或已經過了第一年），擁有者在這裡看到一行「換成 Y+1／Y+2」，
// 自己按＋確認才切（後端 epsRollover：先備份工作表、全部股票第二年搬到第一格、第二格清空、年份 +1）。一年一次，所有股票一起換。
function epsRollHint(Y) {
  const now = new Date();
  const cy = now.getFullYear();
  if (!(cy > Y || (cy === Y && now.getMonth() === 11))) return;
  const msg = cy > Y ? `已經 ${cy} 年了` : `${Y + 1} 快到了`;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'eps-roll';
  btn.textContent = `${msg}・換成 ${Y + 1}／${Y + 2} ›`;
  btn.addEventListener('click', async () => {
    if (!confirm(`把預估 EPS 年度換成 ${Y + 1}／${Y + 2}？\n\n・所有股票一起換：${Y + 1} 的數字搬到第一格、第二格（${Y + 2}）空白待填\n・${Y} 的預估會從格子拿掉（試算表會先自動備份一份）\n・一年只要做一次`)) return;
    btn.disabled = true;
    $('#eps-status').textContent = '切換中…';
    try {
      await Backend.epsRollover(Y + 1);
      if (typeof BK !== 'undefined' && BK.drop) BK.drop('list');
      await loadEpsEstimate();
      $('#eps-status').textContent = `已換成 ${Y + 1}／${Y + 2}`;
      if (typeof renderWatchlist === 'function') renderWatchlist();
    } catch (e) {
      btn.disabled = false;
      $('#eps-status').textContent = `切換失敗：${errText(e)}`;
    }
  });
  $('#eps-pe-row').appendChild(btn);
}

