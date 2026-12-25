// 分析師目標價（2026-12-11，前端 v125；許願池 change「個股可以看券商有沒有出報告和目標價，並且和現價作比較，然後也幫我分析哪個報告的準確率較高」）
// 資料：mk/tp.json ← Agent target_export.py（鉅亨網「台股預估」＝轉述 FactSet 調查：分析師人數、目標價中位數／最高／最低、評級分布）。
// **沒有個別券商名稱**（FactSet 不公開），所以「哪個準」只能比「最樂觀／中位數／最保守」三種估值，外加目標價達成率對照基準。
// 畫面：獲利頁籤最上面（財報狗連結下面）一行收合 <details id="tgp-box">；class 前綴 tgp-（style.css 已有 .tp-note，別撞名）。
// 只描述分析師怎麼說，不是買賣建議；不做「上漲空間排行」（會被當選股榜）。
let TgpD = null;
async function tgpLoad() { if (!TgpD) TgpD = await Mk.load('tp'); return TgpD; }
// 不是今年的一律帶年份（原本 2025/9/22 只寫 9/22，看起來像上個月的）
const tgpMd = d => d ? `${d.slice(0, 4) === String(new Date().getFullYear()) ? '' : d.slice(0, 4) + '/'}${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '';
const tgpYm = d => d ? `${d.slice(0, 4)}/${Number(d.slice(5, 7))}` : '';
const tgpN = v => v == null ? '—' : (v >= 1000 ? Math.round(v).toLocaleString('en-US') : String(+Number(v).toFixed(v >= 100 ? 1 : 2)));
const tgpPct = v => (v > 0 ? '+' : '') + v.toFixed(1) + '%';
function tgpDays(d) { return Math.round((Date.now() - new Date(d + 'T12:00:00+08:00').getTime()) / 864e5); }

function tgpAxis(lo, med, hi, px) {
  const vals = [lo, med, hi].concat(px ? [px] : []);
  let a = Math.min(...vals), b = Math.max(...vals);
  const pad = (b - a) * 0.06 || a * 0.05 || 1; a -= pad; b += pad;
  const pos = v => ((v - a) / (b - a) * 100).toFixed(1) + '%';
  return `<div class="tgp-axis"><div class="tgp-line" style="left:${pos(lo)};right:calc(100% - ${pos(hi)})"></div>
    <i class="tgp-tick" style="left:${pos(lo)}"></i><i class="tgp-tick" style="left:${pos(hi)}"></i>
    <i class="tgp-med" style="left:${pos(med)}"></i>${px ? `<i class="tgp-px" style="left:${pos(px)}"></i>` : ''}</div>
    <div class="tgp-leg">${px ? `<span class="tgp-c-px">現價<b>${tgpN(px)}</b></span>` : ''}<span>最低<b>${tgpN(lo)}</b></span><span class="tgp-c-med">中位數<b>${tgpN(med)}</b></span><span>最高<b>${tgpN(hi)}</b></span></div>`;
}

function tgpAccHtml(x, A) {
  let h = '';
  const a = x.a || {}, R = (A && A.rule) || {}, need = R.perStock || 5;
  const s12 = a['12'], s6 = a['6'];
  if (s12 && s12[0] >= need) h += `<p>・這檔：過去 ${s12[0]} 次（每次至少隔 60 個交易日）一年內股價碰到中位數目標價 <b>${s12[1]}</b> 次${s6 && s6[0] >= need ? `；半年內 ${s6[1]}/${s6[0]} 次` : ''}。</p>`;
  else h += `<p>・這檔：滿一年的紀錄只有 ${s12 ? s12[0] : 0} 次（要 ${need} 次以上），不判斷。</p>`;
  const o = A && A['12'], o6 = A && A['6'];
  if (o && o.enough) {
    h += `<p>・全部 ${o.stocks} 檔、${o.n} 次（${tgpYm(o.from)}～${tgpYm(o.to)}）：一年內碰到目標價 <b>${o.hit}%</b>；但隨便挑同一天、成交值相近的股票，要漲一樣多也有 <b>${o.base}%</b> 做得到${o.hit - o.base < 3 ? ' → 目標價本身沒有比較準' : ''}。${o6 && o6.enough ? `半年：${o6.hit}%（基準 ${o6.base}%）。` : ''}</p>`;
    if (o.mape) {
      const m = o.mape, d = o.diff_ci || {};
      const verdict = z => {
        const diff = m[z] - m.med, ci = d[z] || [0, 0];
        if (Math.abs(diff) < 2 || (ci[0] <= 0 && ci[1] >= 0)) return `跟中位數沒有明顯差異`;
        return diff > 0 ? `比中位數差（離實際股價較遠）` : `比中位數接近`;
      };
      h += `<p>・<b>哪種估值比較準？</b>一年後股價跟估值的差距（中位數）：最樂觀 ${m.hi}%、中位數 ${m.med}%、最保守 ${m.lo}%。最樂觀的${verdict('hi')}；最保守的${verdict('lo')}。</p>`;
    }
    const g = (A.grp12 || []).map(r => `${r.g} 有 ${r.hit}%（基準 ${r.base}%）`).join('、');
    if (g) h += `<p>・依「目標價比當時股價高多少」分：${g}——目標價喊得越高越難碰到。</p>`;
  } else h += `<p>・全體樣本還不夠，不判斷。</p>`;
  h += `<p class="tgp-warn">沒有個別券商名稱（FactSet 不公開是哪家給的），所以沒辦法比哪一家券商準，只能比「最樂觀／中位數／最保守」。目標價常在股價漲了之後才上調；樣本期間台股多數是多頭，空頭時不一定一樣。歷史統計，不保證未來，非投資建議。</p>`;
  return h;
}

function tgpHtml(id, x, A, px, pxLbl) {
  if (!x) return `<details id="tgp-box"><summary><span class="dim">分析師目標價：沒有 FactSet 共識資料</span></summary><div class="tgp-body"><p class="hint">鉅亨網轉述的 FactSet 調查只涵蓋約 ${TgpD && TgpD.s ? Object.keys(TgpD.s).length : 200} 檔、多為中大型股；這檔目前沒有。</p></div></details>`;
  // 完整的目標價調查比 EPS 調查附帶的目標價舊超過 60 天 → 用新的那份（原本緯穎顯示 5 月的目標價，12 月其實有新的）
  const E = x.eps, newer = x.last && E && E.tp && tgpDays(x.last.d) - tgpDays(E.d) > 60, L = newer ? null : x.last;
  const med = L ? L.med : newer ? E.tp : x.h[0][1], d0 = L ? L.d : newer ? E.d : x.h[0][0], age = tgpDays(d0);
  const nA = L ? L.n : newer ? E.n : x.h[0][5];
  const old = age > 30 ? `<small>${tgpMd(d0)}</small>` : '';  // 超過 30 天才標日期；超過 60 天點開有寫「可能沒反映最近的財報」
  let sum;
  if (nA != null && nA < 3) sum = `分析師目標價 ${tgpN(med)}・僅 ${nA} 位${old}`;
  else if (px && L && L.hi && px > L.hi) sum = `分析師目標價 ${tgpN(med)}・現價更高${old}`;
  else if (px) { const u = (med / px - 1) * 100; sum = `分析師目標價 ${tgpN(med)}・比現價${u >= 0 ? '高' : '低'} ${Math.abs(u).toFixed(1)}%${old}`; }
  else sum = `分析師目標價 ${tgpN(med)}${old}`;
  let body = '';
  if (L && L.hi && L.lo) body += tgpAxis(L.lo, L.med, L.hi, px);
  const meta = [];
  if (L) {
    meta.push(`${tgpMd(L.d)}（${age} 天前），${L.n} 位分析師給目標價`);
    if (L.r) meta.push(`另外統計評等：看多 ${L.r[0]}、中立 ${L.r[1]}、看空 ${L.r[2]}`);
  } else meta.push(`${tgpMd(d0)}（${age} 天前），${nA} 位分析師。這份只有中位數，沒有最高最低`);
  body += `<div class="tgp-meta">${meta.join('<br>')}</div>`;
  const flags = [];
  if (L && L.hi && L.lo && (L.hi - L.lo) / L.med > 0.5) flags.push('最高最低差超過中位數一半：分析師看法分歧大');
  if (nA != null && nA < 6) flags.push(`只有 ${nA} 位分析師，中位數容易被單一報告左右`);
  if (age > 60) flags.push(age > 365 ? '超過一年沒有新的調查，參考就好' : '超過 60 天沒有新的調整，可能沒反映最近的財報或股價');
  if (x.cv) flags.push(`${tgpMd(x.cv)} 股票分割、大量配股或減資過，之前的目標價已換算成現在的股價`);
  if (px) flags.push(`現價用${pxLbl}`);
  body += `<div class="tgp-flags">${flags.map(f => `<div>・${f}</div>`).join('')}</div>`;
  if (x.eps) {
    const e = x.eps, pe = e.v2 > 0 && med ? med / e.v2 : null, pe0 = px && e.v2 > 0 ? px / e.v2 : null;
    body += `<div class="tgp-eps">分析師共識 EPS：${e.y} 年 <b>${tgpN(e.v)}</b> 元${e.v2 != null ? `、${e.y + 1} 年 <b>${tgpN(e.v2)}</b> 元` : ''}（${tgpMd(e.d)}，${e.n} 位）${pe ? `<br>目標價 ÷ ${e.y + 1} 年 EPS ＝ ${pe.toFixed(1)} 倍${pe0 ? `；現價 ÷ ${e.y + 1} 年 EPS ＝ ${pe0.toFixed(1)} 倍` : ''}` : ''}<br><span class="dim">這是 FactSet 分析師共識，跟下面「預估EPS（自行輸入／定錨）」是不同來源。景氣循環股本益比容易失真。</span></div>`;
  }
  const row = r => {
    const [d, m, prev, hi, lo, n, , , k] = r;
    if (k === 'eps') return `<div class="tgp-h"><span class="tgp-hd">${tgpMd(d)}</span><span>${tgpN(m)} <span class="dim">（EPS 調查附帶，${n} 位）</span></span></div>`;
    const ar = prev != null && m !== prev ? (m > prev ? '<b class="up">↑</b>' : '<b class="down">↓</b>') : '';
    return `<div class="tgp-h"><span class="tgp-hd">${tgpMd(d)}</span><span>${prev != null ? tgpN(prev) + ' → ' : ''}<b>${tgpN(m)}</b> ${ar} <span class="dim">${lo != null ? `${tgpN(lo)}～${tgpN(hi)}・` : ''}${n} 位</span></span></div>`;
  };
  // 有完整目標價調查就只列那些（EPS 調查附帶的目標價是另一份快照，混在一起看起來像來回調整）
  const hAll = x.h || [], hTp = hAll.filter(r => r[8] === 'tp');
  const hs = hTp.length ? hTp : hAll;
  body += `<div class="tgp-lab">歷次調整（中位數）</div>${hs.slice(0, 5).map(row).join('')}`;
  if (hs.length > 5) body += `<details class="tgp-sub"><summary>更早 ${hs.length - 5} 筆</summary>${hs.slice(5).map(row).join('')}</details>`;
  body += `<details class="tgp-sub"><summary>過去目標價準不準？</summary><div class="tgp-acc">${tgpAccHtml(x, A)}</div></details>`;
  body += `<p class="hint">資料：FactSet 調查（鉅亨網轉述），只在分析師共識有變動時更新。只描述分析師怎麼說，不是買賣建議。</p>`;
  return `<details id="tgp-box"><summary>${sum}</summary><div class="tgp-body">${body}</div></details>`;
}

let tgpSeq = 0;
async function tgpPaint(stock) {
  const pane = document.getElementById('pane-profit');
  if (!pane || !stock || /^00/.test(stock.stock_id)) return;
  const my = ++tgpSeq;
  { const o = document.getElementById('tgp-box'); if (o && o.dataset.id !== stock.stock_id) o.remove(); }  // 換股就先拿掉上一檔的卡
  const slot = document.getElementById('tgp-slot') || pane;
  if (!document.getElementById('tgp-box')) slot.innerHTML = '<details id="tgp-box" class="wait"><summary><span class="dim">分析師目標價 載入中…</span></summary></details>';  // 先占一行，圖才不會被往下推
  document.getElementById('tgp-box').dataset.id = stock.stock_id;
  let D;
  try { D = await tgpLoad(); } catch (e) { if (my === tgpSeq && currentStock === stock) failLine(slot, '分析師目標價', () => tgpPaint(stock)); return; }
  let px = null, pxLbl = '';
  try {
    const q = (await Backend.quote([stock]))[stock.stock_id];
    if (q && q.price != null) { px = q.price; pxLbl = (typeof twMarketOpen === 'function' && twMarketOpen()) ? '盤中即時價' : '最新收盤／成交價'; }
  } catch (e) {}
  const x = D.s && D.s[stock.stock_id];
  if (px == null && x && x.last && x.last.px) { px = x.last.px; pxLbl = `${tgpMd(x.last.d)} 收盤（即時價抓不到）`; }
  if (my !== tgpSeq || currentStock !== stock) return;
  slot.innerHTML = tgpHtml(stock.stock_id, x, D.acc, px, pxLbl);
  const el = document.getElementById('tgp-box');
  el.dataset.id = stock.stock_id;
  try { if (localStorage.tgp_open === '1') el.open = true; } catch (e) {}
  el.addEventListener('toggle', () => { try { localStorage.tgp_open = el.open ? '1' : '0'; } catch (e) {} });
}
if (typeof loadProfit === 'function') {
  const _tgpLoadProfit = loadProfit;
  loadProfit = async function () { const st = currentStock; tgpPaint(st); return _tgpLoadProfit.apply(this, arguments); };
}
