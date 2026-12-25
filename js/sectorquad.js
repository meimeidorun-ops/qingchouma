// 族群輪動四象限（2026-12-03，前端 v101；許願池路線圖第 5 步）
// 排行 →「類股」列表上方一條可收合的列（#rk-quad），展開是一張 SVG 散佈圖：
//   Y＝族群 5 日漲跌（day.json pct5，用 20 日均成交值加權）
//   X＝外資＋投信 5 日買賣超金額 ÷ 族群 5 日成交值（%；2026-12-26 改用真正這 5 天的成交值 day.json money5，原本用 20 日平均×5，爆量時會高估）→ 大小族群可以放在同一張圖比
//   點大小＝20 日均成交值。只用「收盤後」資料（day.json＋inst.json 最後 5 天），不用盤中即時價，兩軸同一批交易日。
// 專家小組定的口徑：自營不算（含避險）；產業 ≥3 檔且日均成交值合計 ≥15 億、概念 ≥3 檔；象限名稱中性，不畫軌跡；
// 只描述已發生的事，不是買賣訊號。點一個點 → 下方資訊條＋「看成分股 ›」。
// 收合狀態 localStorage.rq_open（'1'＝展開）。關閉整個功能：localStorage.rq_off='1'。
const RQ_RULE = { days: 5, minN: 3, minMoney20: 1500 /* 百萬＝15 億 */, labels: 6 };
const RQ = { pts: null, sel: null, kind: null, info: '' };

function rqOpen() { try { return localStorage.getItem('rq_open') === '1'; } catch (e) { return false; } }
function rqShort(s) { s = String(s || '').split('／')[0].replace(/業$/, ''); return s.length > 4 ? s.slice(0, 4) : s; }
function rqPct(v, d = 1) { return v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`; }
function rqYi(v) { return `${v > 0 ? '+' : ''}${(v / 1e5).toFixed(1)} 億`; }   // 千元 → 億

async function rqCompute(kind) {
  const con = kind === 'con';
  const [dayFile, I, inst, C] = await Promise.all([Mk.load('day'), Mk.load('ind'), Mk.load('inst'), con ? Mk.load('concept') : null]);
  const day = await Mk.dayMap();
  const L = inst.days.length, N = Math.min(RQ_RULE.days, L);
  const names = con ? C.names : I.names;
  const members = new Map();
  if (con) for (const [g, ids] of Object.entries(C.mem)) members.set(g, ids);
  else for (const [id, code] of Object.entries(I.s)) { if (!members.has(code)) members.set(code, []); members.get(code).push(id); }
  const pts = [];
  for (const [code, ids] of members) {
    let n = 0, w = 0, w5 = 0, wp = 0, amt = 0, lead = null;
    for (const id of ids) {
      const d = day.get(id);
      if (!d || d.pct5 == null || !(d.money20 > 0) || !d.close) continue;   // 兩軸都要有資料才算（分子分母同一批股票）
      const s = inst.s[id];
      let lots = 0;
      if (s) for (let i = L - N; i < L; i++) lots += ((s[0] && s[0][i]) || 0) + ((s[1] && s[1][i]) || 0);
      const avgPx = (d.close + d.close / (1 + d.pct5 / 100)) / 2;          // inst 沒有逐日收盤 → 用 5 日頭尾均價近似
      n++; w += d.money20; w5 += d.money5 != null ? d.money5 : d.money20 * N; wp += d.pct5 * d.money20; amt += lots * avgPx;  // 張×元＝千元
      if (!lead || d.money20 > lead.m) lead = { id, m: d.money20, name: d.name };
    }
    if (n < RQ_RULE.minN || (!con && w < RQ_RULE.minMoney20)) continue;
    pts.push({ code, name: names[code] || code, n, y: wp / w, amt, x: w5 > 0 ? amt / (w5 * 1000) * 100 : 0, money20: w,
      lead: lead && { name: lead.name || lead.id, share: lead.m / w * 100 } });
  }
  const instDay = inst.days[L - 1];
  return { pts, from: inst.days[L - N], to: instDay, dayDate: dayFile.date, aligned: instDay === dayFile.date };
}

function rqQuad(p) { return p.y >= 0 ? (p.x >= 0 ? 'q1' : 'q2') : (p.x >= 0 ? 'q4' : 'q3'); }
const RQ_NAME = { q1: '同向走強', q2: '漲價・法人減碼', q3: '同向走弱', q4: '回檔・法人承接' };

function rqRange(vals, min) {
  const a = vals.map(Math.abs).sort((p, q) => p - q);
  const p90 = a.length ? a[Math.min(a.length - 1, Math.floor(a.length * 0.9))] : 0;
  return Math.max(min, p90 * 1.15);
}

function rqSvg(res) {
  const pts = res.pts, W = Math.max(280, Math.min(560, ($('#rk-quad') || {}).clientWidth - 24 || 343)), H = 270, P = 14;
  // 兩軸正負兩邊各自決定範圍（整週大多上漲時，下半部不會空一大塊）；0 線位置限制在 25%～75%
  const side = (vals, min) => [rqRange(vals.filter(v => v < 0), min), rqRange(vals.filter(v => v > 0), min)];
  const [xlo, xhi] = side(pts.map(p => p.x), 1), [ylo, yhi] = side(pts.map(p => p.y), 2);
  const fx = Math.max(.25, Math.min(.75, xlo / (xlo + xhi))), fy = Math.max(.25, Math.min(.75, yhi / (ylo + yhi)));
  const cx = P + fx * (W - 2 * P), cy = P + fy * (H - 2 * P), xr = Math.max(xlo, xhi), yr = Math.max(ylo, yhi);
  const sx = v => v >= 0 ? cx + Math.min(1, v / xhi) * (W - P - cx) : cx - Math.min(1, -v / xlo) * (cx - P);
  const sy = v => v >= 0 ? cy - Math.min(1, v / yhi) * (cy - P) : cy + Math.min(1, -v / ylo) * (H - P - cy);
  const mMax = Math.max(...pts.map(p => p.money20), 1);
  pts.forEach(p => { p.px = sx(p.x); p.py = sy(p.y); p.r = 4 + 8 * Math.sqrt(p.money20 / mMax); p.pin = p.x > xhi || -p.x > xlo || p.y > yhi || -p.y > ylo; });
  // 標籤：選中的＋離中心最遠的前幾個（畫面上的距離），碰撞就略過
  const order = [...pts].sort((a, b) => Math.hypot(b.px - cx, b.py - cy) - Math.hypot(a.px - cx, a.py - cy));
  const want = new Set(order.slice(0, RQ_RULE.labels).map(p => p.code));
  if (RQ.sel) want.add(RQ.sel);
  // 左右兩端的刻度字：上下哪一邊沒有圓點就放哪邊；族群名字也要避開它
  const axY = x => [cy + 13, cy - 4, cy + 27].find(y => !pts.some(p => p.px + p.r > x && p.px - p.r < x + 42 && p.py + p.r > y - 11 && p.py - p.r < y + 3)) || cy + 13, axL = axY(4), axR = axY(W - 46);
  const boxes = [[4, axL - 11, 42, 14], [W - 46, axR - 11, 42, 14]], labels = [];
  for (const p of [...pts].sort((a, b) => (b.code === RQ.sel) - (a.code === RQ.sel))) {
    if (!want.has(p.code)) continue;
    const t = rqShort(p.name), tw = t.length * 11 + 2, left = p.px > cx;   // 右半邊的點字放左邊（朝內）
    const x0 = left ? p.px - p.r - 3 - tw : p.px + p.r + 3, y0 = p.py - 7;
    const bx = [Math.max(2, Math.min(W - tw - 2, x0)), y0, tw, 14];
    if (p.code !== RQ.sel && boxes.some(b => bx[0] < b[0] + b[2] && b[0] < bx[0] + bx[2] && bx[1] < b[1] + b[3] && b[1] < bx[1] + bx[3])) continue;
    boxes.push(bx);
    labels.push(`<text x="${bx[0]}" y="${y0 + 11}" class="rq-lbl${p.code === RQ.sel ? ' sel' : ''}">${mkEsc(t)}</text>`);
  }
  const dots = [...pts].sort((a, b) => b.r - a.r).map(p => {
    const c = p.y > 0 ? 'var(--up)' : p.y < 0 ? 'var(--down)' : 'var(--text-dim)';
    return `<g data-code="${mkEsc(p.code)}"><circle cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${Math.max(14, p.r).toFixed(1)}" fill="transparent"/>` +
      `<circle cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${p.r.toFixed(1)}" fill="${c}" fill-opacity=".6" stroke="${p.code === RQ.sel ? 'var(--accent)' : c}" stroke-width="${p.code === RQ.sel ? 2.5 : 1}"${p.pin ? ' stroke-dasharray="2 2"' : ''}/></g>`;
  }).join('');
  const corner = (x, y, anchor, t) => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="rq-q">${t}</text>`;
  return `<svg class="rq-svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="touch-action:manipulation">
    <rect x="${cx}" y="0" width="${W - cx}" height="${cy}" fill="var(--up)" fill-opacity=".05"/>
    <rect x="0" y="${cy}" width="${cx}" height="${H - cy}" fill="var(--down)" fill-opacity=".05"/>
    <line x1="0" y1="${cy}" x2="${W}" y2="${cy}" class="rq-axis"/><line x1="${cx}" y1="0" x2="${cx}" y2="${H}" class="rq-axis"/>
    ${corner(W - 4, 12, 'end', RQ_NAME.q1)}${corner(4, 12, 'start', RQ_NAME.q2)}${corner(4, H - 5, 'start', RQ_NAME.q3)}${corner(W - 4, H - 5, 'end', RQ_NAME.q4)}
    ${dots}
    <text x="${cx + 3}" y="${P - 2}" class="rq-ax">+${yhi.toFixed(0)}%</text><text x="${cx + 3}" y="${H - P + 10}" class="rq-ax">−${ylo.toFixed(0)}%</text>
    <text x="${W - 4}" y="${axR}" text-anchor="end" class="rq-ax">買 ${xhi.toFixed(0)}%</text><text x="4" y="${axL}" class="rq-ax">賣 ${xlo.toFixed(0)}%</text>
    ${labels.join('')}</svg>`;
}

function rqInfo(p) {
  if (!p) return '<div class="rq-info dim">點圓點看是哪個族群</div>';
  return `<div class="rq-info"><div><b>${mkEsc(p.name)}</b><span class="rq-tag">${RQ_NAME[rqQuad(p)]}</span><br>5 日 <b class="${signClass(p.y)}">${rqPct(p.y)}</b>　外資投信 <b class="${signClass(p.amt)}">${rqYi(p.amt)}</b>（占成交 ${rqPct(p.x)}）${p.lead && p.lead.share >= 50 ? `<br><span class="rq-warn">${mkEsc(p.lead.name)} 就占了成交的 ${p.lead.share.toFixed(0)}%，位置主要是它造成的</span>` : ''}</div>
    <button type="button" class="rq-go" data-go="${mkEsc(p.code)}">看 ${p.n} 檔</button></div>`;
}

function rqSummary(res) {
  // 每個象限挑「離中心最遠」（兩軸各自依圖的範圍正規化）的前兩名；沒有走弱的族群時改列「法人減碼」
  const xr = rqRange(res.pts.map(p => p.x), 1), yr = rqRange(res.pts.map(p => p.y), 2);
  const dist = (a, b) => (Math.abs(b.x / xr) + Math.abs(b.y / yr)) - (Math.abs(a.x / xr) + Math.abs(a.y / yr));
  // 一檔占七成以上的族群不放進摘要
  const top = (q, k) => res.pts.filter(p => rqQuad(p) === q && !(p.lead && p.lead.share >= 70)).sort(dist).slice(0, k).map(p => rqShort(p.name)).join('、');
  const a = top('q1', 2), b = top('q3', 2), c = b ? '' : top('q2', 1);
  const parts = [a && `<span class="up">走強 ${mkEsc(a)}</span>`, b && `<span class="down">走弱 ${mkEsc(b)}</span>`, c && `<span class="dim">法人減碼 ${mkEsc(c)}</span>`].filter(Boolean);
  return parts.join('') || '—';
}

function rqPaint() {
  const box = $('#rk-quad');
  if (!box) return;
  const show = Rank.cat === 'sector' && !Rank.secCode;
  let off = false; try { off = localStorage.getItem('rq_off') === '1'; } catch (e) {}
  if (!show || off) { box.hidden = true; return; }
  box.hidden = false;
  const res = RQ.res, open = rqOpen(), bar = (h, a = '') => `<div class="rq-bar"${a}><span>5 日強弱</span>${h}</div>`;
  if (RQ.err) { box.innerHTML = bar('<span class="dim">暫時抓不到，點這裡重試</span>', ' data-again="1" role="button"'); return; }
  if (!res) { box.innerHTML = bar('<span class="dim">載入中…</span>'); return; }
  if (!res.pts.length) { box.innerHTML = bar('<span class="dim">資料不足</span>'); return; }
  const sel = res.pts.find(p => p.code === RQ.sel) || null;
  box.innerHTML = bar(`<span class="rq-sum">${rqSummary(res)}</span><span class="rq-arw${open ? ' up' : ''}"></span>`, ` data-tog="1" role="button" aria-expanded="${open}"`) +
    (open ? `<div class="rq-ax-t"><span>${mdTxt(res.from)}～${mdTxt(res.to)}　上下＝漲跌　左右＝法人買賣</span><button type="button" class="rk-i" data-help="1" aria-label="說明">i</button></div>${rqSvg(res)}${rqInfo(sel)}${res.aligned ? '' : `<div class="rq-note">法人資料到 ${mdTxt(res.to)}、股價到 ${mdTxt(res.dayDate)}，日期不同</div>`}` : '');
}

async function rqLoad() {
  const kind = Rank.secKind === 'con' ? 'con' : 'ind';
  if (RQ.res && RQ.kind === kind && RQ.at && Date.now() - RQ.at < 5 * 60e3) return rqPaint();
  if (RQ.busy === kind) return;
  RQ.busy = kind; if (RQ.kind !== kind) RQ.sel = null;
  RQ.kind = kind; RQ.err = false; if (!RQ.res || RQ.res.kind !== kind) RQ.res = null; rqPaint();
  try { const res = await rqCompute(kind); res.kind = kind; if (RQ.kind === kind) { RQ.res = res; RQ.at = Date.now(); } }
  catch (e) { if (RQ.kind === kind && !RQ.res) { RQ.err = true; RQ.at = 0; } }
  RQ.busy = '';
  if (RQ.kind === kind) rqPaint();
}

$('#rk-quad').addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) return rkEnterSec(go.dataset.go);
  if (e.target.closest('[data-again]')) { RQ.at = 0; return rqLoad(); }
  if (e.target.closest('[data-help]')) {
    showModal(`<div class="modal-title">族群 5 日強弱圖</div><p class="rk-hp a">最近 5 天，哪些族群一起漲、法人也在買；哪些一起跌、法人也在賣。</p>
      <p class="rk-hp">上下＝5 日漲跌（成交多的股票影響大）。左右＝外資＋投信這 5 天買賣超，占族群成交值幾 %，大小族群可以放在一起比；不含自營商。圓點越大＝平常成交值越大。</p>
      <p class="rk-hp">四個角：同向走強＝漲、法人買；漲價・法人減碼＝漲、法人賣；同向走弱＝跌、法人賣；回檔・法人承接＝跌、法人買。虛線的圓點超出圖外，貼在邊上。</p>
      <p class="rk-hp">產業要 3 檔以上、平常一天成交 15 億以上才列。${RQ.kind === 'con' ? '概念股是自訂名單，一檔可以在好幾個概念裡。' : ''}只描述已經發生的事；法人買賣在 10 年回測裡沒有統計優勢，不能當買賣依據。</p>
      <button class="modal-btn sh-no" id="rq-close">關閉</button>`);
    $('#rq-close').onclick = closeModal;
    return;
  }
  if (e.target.closest('[data-tog]')) { rkLs('rq_open', rqOpen() ? '0' : '1'); rqPaint(); return; }
  const g = e.target.closest('g[data-code]');
  if (g) { RQ.sel = RQ.sel === g.dataset.code ? null : g.dataset.code; rqPaint(); }
});
