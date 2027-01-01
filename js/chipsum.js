// 籌碼總覽（2026-11-21）：個股「即時」頁籤下方，一眼看完法人、融資券、借券、當沖、大戶。
// 全部用手機上已有的全市場檔（mk/inst、margin、dt、tdcc），不用另外等後端。點每一列跳到對應頁籤。
// 2026-12-31（v154）：法人改成三條中線長條，近 5 日／20 日可切；本益比、營收拿掉（同一頁最上面的「公司介紹」和各自的頁籤已經有）
const CS = { n: 5 };
async function paintChipSummary(stock, keep) {
  const box = $('#rt-chips');
  if (!box) return;
  if (!keep) box.innerHTML = '';
  const id = stock.stock_id;
  let bad = 0;
  const [inst, mg, dtd, td] = await Promise.all(['inst', 'margin', 'dt', 'tdcc', 'day'].map(n => Mk.load(n).catch(() => { bad++; return null; })));
  if (currentStock !== stock) return;
  const sum = (a, n) => { if (!a) return null; let s = 0, k = 0; for (let i = Math.max(0, a.length - n); i < a.length; i++) if (a[i] != null) { s += a[i]; k++; } return k ? Math.round(s) : null; };
  const run = (a) => { if (!a || !a.length) return 0; const sg = Math.sign(a[a.length - 1] || 0); if (!sg) return 0; let n = 0; while (n < a.length && Math.sign(a[a.length - 1 - n] || 0) === sg) n++; return sg * n; };
  const I = inst && inst.s[id];
  const n0 = CS.n;
  let instHtml = '';
  if (I) {
    const R = ['外資', '投信', '自營'].map((nm, k) => [nm, rkInstRow(inst, id, k)]), v = R.map(([, a]) => sum(a, n0)), mx = Math.max(...v.map(x => Math.abs(x || 0)), 1), tot = v.reduce((a, x) => a + (x || 0), 0);
    instHtml = `<div class="vz-card" data-go="inst"><div class="cs-h"><span>法人 <b class="${signClass(tot)}">${tot > 0 ? '+' : ''}${numFmt(tot)}</b> 張</span><small>到 ${mdTxt(inst.days[inst.days.length - 1])}</small></div>
      <div class="w3">${R.map(([nm, a], k) => { const r = run(a); return `<p><span>${nm}</span>${vzDiv(v[k], mx)}<b class="${signClass(v[k])}">${v[k] == null ? '—' : (v[k] > 0 ? '+' : '') + numFmt(v[k])}</b><em>${Math.abs(r) >= 2 ? `連${r > 0 ? '買' : '賣'} ${Math.abs(r)}${Math.abs(r) >= a.length ? '+' : ''}` : ''}</em></p>`; }).join('')}</div></div>`;
  }
  const pills = [];
  const M = mg && mg.s[id];
  if (M && M[0]) {
    const L = mg.days.length, m0 = M[0][L - 1], m5 = M[0][L - 6] ? M[0][L - 6] * Mk.capSh(id, mg.days[L - 6]) : 0, s0 = M[1] && M[1][L - 1];
    if (m0 != null) pills.push(['margin', '融資', `${numFmt(m0)} 張`, m5 ? `5 日 ${pctFmt((m0 / m5 - 1) * 100, 1)}` : '', m5 ? m0 - m5 : 0]);
    if (s0 != null && m0) pills.push(['margin', '券資比', `${(s0 / m0 * 100).toFixed(1)}%`, `融券 ${numFmt(s0)} 張`, 0]);
  }
  const D = dtd && dtd.s[id];
  if (D) {
    const L = dtd.days.length, r0 = D[0][L - 1], b0 = D[1][L - 1], b5 = D[1][L - 6] == null ? null : Math.round(D[1][L - 6] * Mk.capSh(id, dtd.days[L - 6]));
    const otc = typeof marketFor === 'function' && marketFor(id) === 'TWO';
    if (r0 != null) { const av = dtd.mkt[otc ? 'otc' : 'tse'][L - 1]; pills.push(['margin', '當沖', `${r0}%`, av == null ? '' : vzTrack(r0 / 100, { tick: av / 100, fill: true, label: `當沖 ${r0}%，${otc ? '上櫃' : '上市'}平均 ${av}%` }), 0]); }
    if (b0 != null) pills.push(['margin', '借券餘額', `${numFmt(b0)} 張`, b5 != null ? `5 日 ${b0 - b5 >= 0 ? '+' : ''}${numFmt(b0 - b5)}` : '', b5 != null ? b0 - b5 : 0]);
  }
  const T = td && td.s[id];
  if (T) {
    const W = td.weeks.length, b = T[0][W - 1], b1 = T[0][W - 2], p = T[3][W - 1], p1 = T[3][W - 2];
    if (b != null) pills.push(['holders', '大戶持股', `${b.toFixed(1)}%`, b1 != null ? `週 ${b - b1 >= 0 ? '+' : ''}${(b - b1).toFixed(2)}` : `${td.weeks[W - 1].slice(5)} 週`, b1 != null ? b - b1 : 0]);
    if (p) pills.push(['holders', '股東人數', numFmt(p), p1 ? `週 ${p - p1 >= 0 ? '+' : ''}${numFmt(p - p1)}` : '', p1 ? p - p1 : 0]);
  }
  if (!instHtml && !pills.length) { if (bad) { box.innerHTML = '<div class="section-label">籌碼總覽</div><div></div>'; failLine(box.lastChild, '籌碼資料', () => paintChipSummary(stock)); } return; }
  // 顏色只代表數字變多（紅）或變少（綠），跟「資券」「大戶」頁籤同一套（2026-12-25 前融資、借券是反過來的，兩頁對不起來）
  const seg = I ? `<span class="kl-seg cs-seg">${[5, 20].map(n => `<button class="range-btn${n === n0 ? ' active' : ''}" data-n="${n}">近 ${n} 日</button>`).join('')}</span>` : '';
  box.innerHTML = `<div class="section-label"><span>籌碼總覽${infoBtn('籌碼總覽', '紅色＝變多（或買超），綠色＝變少（或賣超），不代表好壞。<br><br><b>法人</b>：外資、投信、自營商近幾天買賣相抵的張數；「連買 3」＝連續 3 天都買超。<br><b>券資比</b>：融券 ÷ 融資。<br><b>當沖</b>：當天買當天賣的量占成交量多少；金色刻度＝全市場平均。<br><b>大戶持股</b>：持有 400 張以上的人合計占多少，每週公布一次。<br><br>點任一格，看完整的圖和表。')}</span>${seg}</div>${instHtml}
    <div class="cs-pills">${pills.map(([go, k, v, sub, sg]) => `<div class="cs-pill" data-go="${go}"><span class="dim">${k}</span><b>${v}</b><span class="${sg ? signClass(sg) : 'dim'}">${sub}</span></div>`).join('')}</div>
    ${M && inst && mg.days[mg.days.length - 1] < inst.days[inst.days.length - 1] ? `<p class="cs-d">融資、當沖、借券到 ${mdTxt(mg.days[mg.days.length - 1])}，今天的約 21:40 更新</p>` : ''}
    ${bad ? '<div id="cs-bad"></div>' : ''}`;
  box.querySelectorAll('.cs-seg [data-n]').forEach(b => b.addEventListener('click', () => { CS.n = Number(b.dataset.n); paintChipSummary(stock, true); }));
  if (bad) failLine($('#cs-bad'), '有一部分資料', () => paintChipSummary(stock));
  box.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => {
    const b = document.querySelector(`.tab-btn[data-tab="${el.dataset.go}"]`);
    if (b) { b.click(); window.scrollTo({ top: 0 }); }
  }));
}
