// 同業比較（2026-11-26，仿籌碼K線「同業」）：同產業（mk/ind.json）成交值前 12 大＋本檔，
// 比較漲跌、20 日漲跌、本益比、殖利率、月營收年增、評分。點一列開那檔（上一檔／下一檔跟著同業順序）。
// 2026-11-26（v89）：上方「本益比比較」← mk/pe_grp.json（每月同業本益比中位數）＋ mk/pe/<前兩碼>.json（個股每月本益比）。
//   群組可切：官方產業別／自訂概念（例如記憶體，pe_grp.mem）。有概念時預設用概念。
let peerGroupSel = {};   // 代號 → 選的群組
let peerPeRange = 60;    // 走勢圖顯示幾個月（36／60／全部）
const PeShard = {};
async function peShard(id) {
  const k = String(id).slice(0, 2);
  if (!PeShard[k] || Date.now() - PeShard[k].at > 6 * 3600e3) {
    const ent = PeShard[k] = { at: Date.now() };  // 沒抓到就不留（原本斷線一次，6 小時內都看不到）
    ent.p = fetchT(`mk/pe/${k}.json?t=${Math.floor(Date.now() / 36e5)}`).then(r => { if (!r.ok) ent.at = 0; return r.ok ? r.json() : null; }).catch(() => { ent.at = 0; return null; });
  }
  return PeShard[k].p;
}

// 百分位：v 在 arr 裡比幾 % 的值還高（0＝歷史最低、100＝最高）
function pePctile(arr, v) {
  const a = arr.filter(x => x != null);
  if (!a.length || v == null) return null;
  return Math.round(a.filter(x => x < v).length / a.length * 100);
}

// 有本益比資料的那段期間有幾年（中間虧損的月份也算在期間裡；原本一處扣掉虧損月、一處沒扣，同一檔會寫 8 年又寫 11 年）
function peYears(ser) { const i = ser.findIndex(x => x != null); return i < 0 ? 0 : Math.round((ser.length - i) / 12); }

async function paintPeers(stock) {
  const box = $('#peer-box');
  if (!box) return;
  box.innerHTML = ''; $('#pe-cmp').innerHTML = '';
  if (/^00/.test(stock.stock_id)) return;
  try {
    const [I, V, S, day, G] = await Promise.all([Mk.load('ind'), Mk.load('val').catch(() => null), Mk.load('scores').catch(() => null), Mk.dayMap(), Mk.load('pe_grp').catch(() => null)]);
    if (currentStock !== stock) return;
    const sid = stock.stock_id;
    // 可選群組：概念（有包含這檔的）＋官方產業
    const opts = [];
    if (G && G.mem) for (const [k, ids] of Object.entries(G.mem)) if (ids.includes(sid)) opts.push(k);
    if (I.s[sid]) opts.push(I.s[sid]);
    if (!opts.length) return;
    let grp = peerGroupSel[sid];
    if (!opts.includes(grp)) grp = opts[0];
    const isConcept = /^c_/.test(grp);
    const gname = (G && G.names[grp]) || I.names[grp] || grp;
    let ids = isConcept ? G.mem[grp].filter(id => day.has(id)) : Object.keys(I.s).filter(id => I.s[id] === grp && day.has(id));
    if (ids.length < 2) return;
    ids.sort((a, b) => (day.get(b).money || 0) - (day.get(a).money || 0));
    let pick = ids.slice(0, isConcept ? 20 : 12);
    if (!pick.includes(sid)) pick = pick.slice(0, pick.length - 1).concat(sid);
    const sg = v => v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
    // 預估本益比：自選清單裡有定錨 EPS 的（擁有者才有；後端最多等 4 秒，等不到就不顯示這欄）
    const backendList = isOwner() ? await Promise.race([Backend.list().catch(() => []), new Promise(r => setTimeout(() => r([]), 4000))]) : [];
    if (currentStock !== stock) return;
    const Y = Number(backendList[0] && backendList[0].epsYear) || 2026;
    const fwdPe = (id, close) => {
      const e = backendList.find(s => s.stock_id === id);
      if (!e || !close) return null;
      const eps = fwdEps(e);   // 7 月起看下一年（homelist.js）
      return eps > 0 ? Math.round(close / eps * 10) / 10 : null;
    };
    const rows = pick.map(id => {
      const d = day.get(id), v = V && V.s[id], s = S && S.items[id];
      return { id, name: d.name, pct: d.pct, pct20: d.pct20, pe: v ? v[0] : null, fpe: fwdPe(id, d.close), yld: v ? v[1] : null, yoy: v ? v[5] : null, score: s ? s[0] : null };
    });
    const hasF = rows.some(r => r.fpe != null);
    // 產業平均（中位數比較不受極端值影響）
    const med = key => { const a = rows.map(r => r[key]).filter(x => x != null && isFinite(x)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
    const m = { pct20: med('pct20'), yoy: med('yoy') };
    const me = rows.find(r => r.id === sid);
    const cmp = [];
    if (me) {
      if (me.yoy != null && m.yoy != null) cmp.push(`月營收年增 ${sg(me.yoy)}，同業中位數 ${sg(m.yoy)}`);
      if (me.pct20 != null && m.pct20 != null) cmp.push(`近 20 日 ${sg(me.pct20)}，同業中位數 ${sg(m.pct20)}`);
    }
    const chips = opts.length > 1 ? `<div class="two-seg"><div class="range-bar kl-seg peer-grp">${opts.map(k => `<button class="range-btn ${k === grp ? 'active' : ''}" data-grp="${k}">${mkEsc((G && G.names[k]) || I.names[k] || k)}</button>`).join('')}</div></div>` : '';
    box.innerHTML = `<div class="section-label">同業比較 <small>${mkEsc(gname)} ${ids.length} 檔${ids.length > pick.length ? `，列成交值前 ${pick.length}` : ''}</small></div>
      ${chips}
      ${cmp.length ? `<div class="peer-sum">${cmp.map(x => `<div>${x}</div>`).join('')}</div>` : ''}
      ${peerBars(rows, sid)}
      <details class="ix-more"><summary>看完整表格</summary><div class="table-wrap"><table class="data-table compact peer-tbl"><thead><tr><th>股票</th><th>漲跌</th><th>本益比</th>${hasF ? '<th>預估</th>' : ''}<th>殖利率</th><th>營收年增</th><th>評分</th><th>近20日</th></tr></thead><tbody>
      ${rows.map(r => `<tr data-id="${r.id}" class="${r.id === sid ? 'me' : ''}"><td><b>${mkEsc(r.name)}</b><br><span class="dim">${r.id}</span></td>
        <td class="${signClass(r.pct)}">${r.pct == null ? '—' : pctFmt(r.pct)}</td>
        <td>${r.pe ?? '<span class="dim">—</span>'}</td>${hasF ? `<td>${r.fpe ?? '—'}</td>` : ''}<td>${r.yld == null ? '—' : r.yld + '%'}</td><td class="${signClass(r.yoy)}">${sg(r.yoy)}</td><td>${r.score ?? '—'}</td><td class="${signClass(r.pct20)}">${sg(r.pct20)}</td></tr>`).join('')}
      </tbody></table></div></details>
      ${howTo(`本益比＝股價 ÷ 近四季 EPS；「—」＝虧損，或還沒有四季的財報。殖利率是交易所算的（最近年度，含配股）。${hasF ? `「預估」＝收盤 ÷ 你填的 ${fwdYear(Y)} 年預估 EPS，沒填的是「—」。` : ''}${isConcept ? '概念股名單是自訂的。' : '產業分類用證交所、櫃買公布的。'}評分只有成交金額前 350 大才有。`)}`;
    box.querySelectorAll('.peer-grp [data-grp]').forEach(b => b.addEventListener('click', () => { peerGroupSel[sid] = b.dataset.grp; paintPeers(stock); }));
    box.querySelectorAll('[data-id]').forEach(tr => tr.addEventListener('click', () => {
      if (tr.dataset.id === sid) return;
      navStocks = rows.map(r => ({ stock_id: r.id, stock_name: r.name }));
      const cur = ($('.tab-btn.active') || {}).dataset;
      openStock({ stock_id: tr.dataset.id, stock_name: day.get(tr.dataset.id).name }, { keepTab: cur && cur.tab });
    }));
    if (G && G.g[grp]) paintPeCompare(stock, G, grp, gname, rows, me);
  } catch (e) { console.warn('peers failed', e); if (currentStock === stock) { box.innerHTML = '<div class="section-label">同業比較</div><div></div>'; failLine(box.lastChild, '同業資料', () => paintPeers(stock)); } }
}

// 營收年增長條：這檔＋成交值最大的 5 檔，由高到低（超過 ±100% 畫滿，數字照實寫）
function peerBars(rows, sid) {
  const a = rows.filter(r => r.id !== sid).slice(0, 5).concat(rows.filter(r => r.id === sid)).filter(r => r.yoy != null).sort((x, y) => y.yoy - x.yoy);
  if (a.length < 3) return '';
  const mx = Math.min(100, Math.max(...a.map(r => Math.abs(r.yoy)), 10));
  return `<div class="vz-card pb"><div class="cs-h"><span>月營收年增</span></div>${a.map(r => `<p data-id="${r.id}" role="button" tabindex="0"${r.id === sid ? ' class="me"' : ''}><span>${mkEsc(r.name)}</span>${vzDiv(Math.max(-mx, Math.min(mx, r.yoy)), mx)}<b class="${signClass(r.yoy)}">${pctFmt(r.yoy, Math.abs(r.yoy) >= 100 ? 0 : 1)}</b></p>`).join('')}</div>`;
}

let peOpen = false;
// 本益比比較：現在 vs 同業、本檔與同業各自在歷史的位置、每月走勢圖
async function paintPeCompare(stock, G, grp, gname, rows, me) {
  const el = $('#pe-cmp');
  if (!el) return;
  const [sh, fin] = await Promise.all([peShard(stock.stock_id), mkShard(stock.stock_id).catch(() => null)]);
  if (currentStock !== stock || !el.isConnected) return;
  const e4 = coEps((fin && fin.q) || []).e4;
  const months = G.m, gser = G.g[grp].map(x => x[0]);
  const my = sh && sh.s[stock.stock_id] && sh.m.join() === months.join() ? sh.s[stock.stock_id] : null;
  const nowG = G.g[grp][G.g[grp].length - 1];   // [中位數, 有本益比, 虧損]
  const myNow = me && me.pe != null ? me.pe : (my ? my[my.length - 1] : null);
  const gNow = nowG[0];
  // 每列：項目｜現在｜跟誰比（2026-12-25 前是四段長句，要自己從句子裡找數字）
  const lines = [], add = (k, v, note, sub) => lines.push(`<div class="pe-r"><span>${k}</span><b>${v}</b><i>${note || ''}${sub ? `<small>${sub}</small>` : ''}</i></div>`);
  const yrs = my ? peYears(my) : 0, gyrs = peYears(gser);
  const pMy = my && myNow != null ? pePctile(my, myNow) : null, pG = pePctile(gser, gNow);
  const fmtRange = arr => { const a = arr.filter(x => x != null && x <= 300).sort((x, y) => x - y); return a.length ? `最低 ${a[0]}・中間 ${a[Math.floor(a.length / 2)]}・最高 ${a[a.length - 1]}` : ''; };
  const pctTxt = (p, y) => p == null ? '' : p <= 0 ? `過去 ${y} 年最低` : p >= 100 ? `過去 ${y} 年最高` : `比過去 ${y} 年 ${p}% 的月份高`;
  if (myNow != null) add('這檔', `${myNow} 倍`, pctTxt(pMy, yrs), pMy != null ? fmtRange(my) : '');
  else add('這檔', '—', e4 != null && e4 <= 0 ? '近四季加起來是虧損' : e4 == null ? '還沒有四季的財報（新上市或剛換代號）' : '獲利太少，算不出來');
  if (gNow != null) add('同業中位數', `${gNow} 倍`, pctTxt(pG, gyrs), fmtRange(gser));
  if (myNow != null && gNow) {
    const gap = r => { const x = Math.round((r - 1) * 100); return x < 0 ? `低 ${-x}%` : x > 0 ? `高 ${x}%` : '一樣'; };
    // 相對本益比：本檔 ÷ 同業中位數，跟自己過去 5 年比
    const rel5 = my ? my.map((v, i) => v != null && gser[i] ? v / gser[i] : null).slice(-60).filter(x => x != null).sort((x, y) => x - y) : [];
    const withPe = rows.filter(r => r.pe != null), rank = withPe.filter(r => r.pe < myNow).length + 1;
    add('比同業', gap(myNow / gNow), rel5.length >= 24 ? `近 5 年通常${gap(rel5[Math.floor(rel5.length / 2)])}` : '', `同業 ${withPe.length} 檔裡第 ${rank} 低${nowG[2] ? `；另有 ${nowG[2]} 檔虧損沒算` : ''}`);
  }
  // 景氣循環提醒：整個族群都在歷史低檔時
  const note = pG != null && pG <= 25
    ? `<div class="pe-note">整個${mkEsc(gname)}族群的本益比都在自己歷史的低檔。景氣循環股常常是<b>賺最多的時候本益比最低</b>，所以低不代表便宜。${infoBtn('循環股的本益比', '像記憶體這類景氣循環股，獲利在高峰時本益比最低、獲利谷底時最高（甚至虧損）。市場會提前反應「獲利之後可能下滑」，所以本益比低，股價不一定漲。<br><br>可以搭配看：月營收年增有沒有放緩、預估 EPS 有沒有繼續往上修、同業虧損家數的變化。<br><br>這是數據說明，不是買賣建議。')}</div>`
    : '';
  // 上面「本益比位置」已經有結論 → 細節和走勢圖收起來，點開才畫圖
  el.innerHTML = `<details class="ix-more pe-dt"${peOpen ? ' open' : ''}><summary>本益比走勢、跟同業比</summary><div class="pe-box">
      ${lines.join('')}
      <div class="two-seg"><div class="range-bar kl-seg pe-rng">${[[36, '3年'], [60, '5年'], [0, '全部']].map(([n, t]) => `<button class="range-btn ${n === peerPeRange ? 'active' : ''}" data-n="${n}">${t}</button>`).join('')}</div></div>
      <div id="pe-chart" class="chart-box" style="height:200px"></div>
      <div class="hint" style="padding:0">每月最後一個交易日的本益比。線斷掉＝那段期間虧損；超過 60 倍畫在 60。</div>
      ${note}</div></details>`;
  const dt = el.firstChild;
  dt.addEventListener('toggle', () => { peOpen = dt.open; if (dt.open && !$('#pe-chart').querySelector('canvas')) draw(); });
  el.querySelectorAll('.pe-rng [data-n]').forEach(b => b.addEventListener('click', () => { peerPeRange = +b.dataset.n; paintPeCompare(stock, G, grp, gname, rows, me); }));
  const draw = () => {
  const n = peerPeRange || months.length, from = Math.max(0, months.length - n);
  // 獲利很小時本益比會衝到上百、把圖壓扁 → 圖上超過 60 倍畫成 60（文字數字不受影響）
  const pts = (arr) => arr.slice(from).map((v, i) => { const ym = months[from + i], time = `${ym.slice(0, 4)}-${ym.slice(4)}-01`; return v != null && v <= 300 ? { time, value: Math.min(v, 60) } : { time }; });
  const box = $('#pe-chart');
  const chart = makeChart(box, STATIC_CHART);
  const o = { lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'price', precision: 0, minMove: 1 } };
  chart.addSeries(LightweightCharts.LineSeries, { ...o, color: CO.blue }).setData(pts(gser));
  if (my) chart.addSeries(LightweightCharts.LineSeries, { ...o, color: CO.gold }).setData(pts(my));
  const ms = months.slice(from), x = v => v == null ? '虧損' : `${v} 倍`;
  labelPanes(chart, box, ms.map(ym => `${ym.slice(0, 4)}-${ym.slice(4)}-01`), [{ pane: 0, dot: CO.gold, name: '本檔', top: 0.18,
    val: i => `<b>${my ? x(my[from + i]) : '—'}</b> <span class="kl-pl-n"><i class="kl-dot" style="background:${CO.blue}"></i>同業中位數</span> <b>${x(gser[from + i])}</b>` }], t => { const [y, m] = tmParts(t); return `${y}/${m}`; });
  showAllBars(chart, ms.length);
  };
  if (peOpen) draw();
}

// 獲利頁籤最上面：現在貴不貴（2026-12-24，v144）。新手最常問的一題，原本要滑到營收最下面才看得到。
// 只說「現在的本益比在哪裡」：跟自己過去比（mk/pe）、跟同業中位數比（mk/pe_grp）。不寫便宜／昂貴、不是買賣建議。
async function paintPeNow(stock) {
  const box = $('#pe-now');
  if (!box) return;
  const sid = stock.stock_id;
  box.innerHTML = isEmergingStock(sid) ? '' : '<div class="pn"><div class="pn-h"><span>本益比位置</span><b class="dim">—</b></div></div>';  // 先占好位置，圖才不會被往下推
  try {
    const [V, G, I, sh] = await Promise.all([Mk.load('val'), Mk.load('pe_grp').catch(() => null), Mk.load('ind').catch(() => null), peShard(sid)]);
    const v = V.s[sid];
    if (currentStock !== stock) return;
    if (!v) { box.innerHTML = ''; return; }
    const pe = v[0], pb = v[2], fq = pe == null ? coEps(((await mkShard(sid).catch(() => null)) || {}).q || []) : null;
    if (currentStock !== stock) return;
    const mine = sh && sh.s[sid], ser = mine ? mine.filter(x => x != null) : [];
    const p = pe != null && ser.length >= 24 ? pePctile(ser, pe) : null, yrs = mine ? peYears(mine) : 0;
    const grp = G && G.mem ? Object.keys(G.mem).find(k => G.mem[k].includes(sid)) || (I && I.s[sid]) : null;
    const g = grp && G.g[grp] ? G.g[grp][G.g[grp].length - 1][0] : null, gn = grp ? (G.names[grp] || (I && I.names[grp]) || '') : '';
    const peer = g != null ? `同業（${mkEsc(gn)}）本益比中間值 <b>${g}</b> 倍${pe != null ? `，這檔比較${Math.abs(pe / g - 1) < 0.05 ? '接近' : pe > g ? '高' : '低'}` : ''}` : '';
    box.innerHTML = `<div class="pn">
      <div class="pn-h"><span>本益比位置${infoBtn('本益比位置', '用交易所每天公布的本益比（股價 ÷ 近四季 EPS），看現在落在自己過去的哪個位置。虧損的月份沒有本益比，不算。<br><br>交易所用的股數或財報季別，有時跟這頁的 EPS 不一樣（例如剛配股、減資），所以自己用股價除 EPS 可能會對不起來。')}</span><b>${pe != null ? `${pe} 倍` : '沒有本益比'}</b></div>
      ${pe == null ? `<p>${fq && fq.e4 > 0 ? '獲利太少，算不出本益比' : fq && fq.e4 == null ? '還沒有四季的財報，算不出本益比' : '近四季加起來是虧損，所以沒有本益比'}${pb ? `。股價淨值比 <b>${pb}</b> 倍` : ''}。</p>` : ''}
      ${p != null ? `<div class="pn-bar" role="img" aria-label="過去 ${yrs} 年裡，比 ${p}% 的月份高"><i style="left:${Math.min(98, Math.max(2, p))}%"></i></div>
        <div class="pn-ax"><span>過去最低</span><span>過去最高</span></div>
        <p>${p <= 0 ? `是自己過去 ${yrs} 年<b>最低</b>` : p >= 100 ? `是自己過去 ${yrs} 年<b>最高</b>` : `比自己過去 ${yrs} 年 <b>${p}%</b> 的月份高`}${ser.length < mine.length - mine.findIndex(x => x != null) ? '（虧損的月份不算）' : ''}。</p>` : ''}
      ${peer ? `<p>${peer}。</p>` : ''}
      <button type="button" class="pn-go">跟同業一檔一檔比 ›</button></div>`;
    box.querySelector('.pn-go').addEventListener('click', () => {
      if (!jumpTab('revenue')) return;  // 按 ‹ 會回到「獲利」這裡
      // 直接停在股票表；上面的圖晚一點才畫好、會往下推 → 對三次位置，手指碰到就停
      let n = 0, hit = 0, stop = false;
      document.addEventListener('touchstart', () => { stop = true; }, { once: true, passive: true });
      const go = () => {
        if (stop || n++ > 30 || !$('#pane-revenue').classList.contains('active') || currentStock !== stock) return;
        const el = $('#peer-box .pb') || $('#peer-box .peer-sum') || $('#peer-box .table-wrap');
        if (el) { el.scrollIntoView({ block: 'start' }); if (++hit >= 3) return; }
        setTimeout(go, el ? 350 : 150);
      };
      setTimeout(go, 60);
    });
  } catch (e) { console.warn('pe now failed', e); if (currentStock === stock) failLine(box, '本益比', () => paintPeNow(stock)); }
}
