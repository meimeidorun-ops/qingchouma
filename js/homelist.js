// 首頁自選清單的操作（2026-12-25，v145；使用者「團隊再針對自選這裡的系統功能和頁面反覆琢磨」）
// ① 排序與顯示（openWlPanel，點表頭左邊）② 清單上方：持股今天／累積損益、快速篩選（wlTopPaint）
// ③ 長按一檔（openRowSheet）④ 編輯模式：多選、拖曳排序（wlEditOpen）⑤ 彈窗共用：輸入名稱 askName、確認 askSheet、往下拉關閉
// 清單本身的繪製、分頁、報價在 app.js；代號旁邊的數字在 wlextra.js；1/5/20 日小格子在 wltrend.js。
// localStorage：wl_opts＝{清單id:{s:排序, x:代號旁邊顯示}}；釘選存在分頁設定 g.pin，會跟著同步到其他裝置。

// ================= 算數字用的小工具（都是同步、拿手上有的資料算）=================
const wlQAll = {};                       // 這次開 App 拿到的每檔最後報價
const wlQ = id => wlQAll[id];
const wlMk = n => (Mk.cache[n] && Mk.cache[n].data) || null;
const wlDayOf = id => { const d = wlMk('day'); return d && d._map ? d._map.get(id) : null; };
const wlPx = id => { const q = wlQ(id), d = wlDayOf(id); return q && q.price != null ? q.price : d && d.close != null ? d.close : null; };

let wlEpsAt = 0, wlEpsMemo = null;
function wlEpsMap() {  // 後端清單（含預估 EPS）；寫入後那份暫存會被清掉，這時先沿用上一份
  if (Date.now() - wlEpsAt > 1000) {
    wlEpsAt = Date.now();
    const c = isOwner() ? BK.read('list') : null;
    if (c && c.d) wlEpsMemo = new Map(c.d.map(x => [x.stock_id, x]));
  }
  return wlEpsMemo;
}
// 預估 EPS 看哪一年：1～6 月看今年，7 月起看明年。手上只有 epsYear 和下一年兩格，跨年後還沒按「換年度」時，要看的那年在第二格。
function fwdYear(y0) { const now = new Date(); return now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0) > y0 ? y0 + 1 : y0; }
function fwdEps(e) {
  const a = e.epsA !== undefined ? e.epsA : e.eps2026, b = e.epsB !== undefined ? e.epsB : e.eps2027, y0 = Number(e.epsYear) || 2026;
  return fwdYear(y0) > y0 && b != null && b !== '' ? b : a;
}
// 本益比：有填預估 EPS 用預估（f:true），沒有就用交易所公布的近四季實際值。v<=0＝虧損。ETF 沒有。
function wlPe(id) {
  if (/^00/.test(id)) return null;
  const m = wlEpsMap(), e = m && m.get(id), px = wlPx(id), eps = e ? Number(fwdEps(e)) : 0;
  if (px && eps) return { v: eps > 0 ? px / eps : -1, f: true };
  const V = wlMk('val'), r = V && V.s[id], d = wlDayOf(id);
  if (!r) return null;
  return { v: r[0] > 0 ? r[0] * (px && d && d.close ? px / d.close : 1) : -1, f: false };
}
// 外資＋投信近 5 日買賣超金額（億）＝張數 × 最近收盤，概算
function wlInstMoney(id) {
  const I = wlMk('inst'), a = I && I.s[id], d = wlDayOf(id);
  return a && d && d.close ? (wlxSum(a[0], 5) + wlxSum(a[1], 5)) * d.close / 1e5 : null;
}

// ---- 我的持股（擁有者才有；用「持股損益」頁記錄的買賣）
let wlLotsRead = false;
function wlLots() {
  if (!isOwner() || typeof Portfolio === 'undefined') return [];
  if (!wlLotsRead) { wlLotsRead = true; if (!Portfolio.lots.length) Portfolio.loadCache(); }
  return Portfolio.openLots();
}
function wlPnl(id) {
  const L = wlLots().filter(l => l.stock_id === id), px = wlPx(id);
  const cost = L.reduce((t, l) => t + l.buy_price * l.shares, 0), n = L.reduce((t, l) => t + Number(l.shares), 0);
  return cost > 0 && px != null ? { pct: (px * n / cost - 1) * 100 } : null;
}
function wlMostlyHeld() {  // 這個清單有六成以上是持股 → 當成「持股清單」
  const held = new Set(wlLots().map(l => l.stock_id));
  return wlRendered.length > 0 && wlRendered.filter(s => held.has(s.stock_id)).length >= wlRendered.length * 0.6;
}
if (isOwner()) setTimeout(() => {  // 背景更新一次買賣紀錄（有持股 30 分鐘一次、沒有就一天一次），不擋畫面
  const at = Number(lsGet('pf_bg_at') || 0);
  if (Date.now() - at < (wlLots().length ? 30 * 60e3 : 864e5)) return;
  Portfolio.load().then(() => { lsSet('pf_bg_at', Date.now()); if (homeActive()) { wlPaintExtra(); wlTopPaint(); } }).catch(() => {});
}, 5000);

// ================= 清單上方：損益一行＋快速篩選；清單下方：檔數與資料日期 =================
const WL_FILTERS = [['im', '異動'], ['turn', '法人轉向'], ['ex', '快除息'], ['pe', '本益比<15']];
let wlFilter = null, wlTopSeq = 0;
const wlHit = {};
function wlFilterClear() { wlFilter = null; Object.keys(wlHit).forEach(k => delete wlHit[k]); }
const wlSet = (box, html) => { if (box._h !== html) { box._h = html; box.innerHTML = html; } };

function wlPnlHtml() {
  if (!wlMostlyHeld()) return '';
  const ids = new Set(wlRendered.map(s => s.stock_id)), all = wlLots(), L = all.filter(l => ids.has(l.stock_id));
  let cost = 0, mv = 0, chg = 0, day = '', n = 0;
  L.forEach(l => { const q = wlQ(l.stock_id); if (q && q.change != null && q.date > day) day = q.date; });
  L.forEach(l => {
    const px = wlPx(l.stock_id), q = wlQ(l.stock_id);
    if (px == null) { cost += l.buy_price * l.shares; mv += l.buy_price * l.shares; return; }  // 沒報價的用成本算，跟「持股損益」頁一致
    n++; cost += l.buy_price * l.shares; mv += px * l.shares;
    if (!q || q.change == null || q.date !== day) return;  // 今天沒成交的不算今天損益
    chg += (String(l.buy_date || '').replace(/-/g, '') === q.date ? px - l.buy_price : q.change) * l.shares;  // 當天才買的從買價算
  });
  if (!n || !cost) return '';
  const sg = v => `${v > 0 ? '+' : ''}${numFmt(Math.round(v))}`;
  const part = L.length < all.length ? `${new Set(L.map(l => l.stock_id)).size} 檔` : '';  // 這個清單只放了一部分持股 → 寫明是幾檔的
  return `<button type="button" class="wl-pnl" id="wl-pnl">${day ? `<span>${part}${day === twToday() ? '今天' : `${day.slice(4, 6)}/${day.slice(6)}`} <b class="${signClass(chg)}">${sg(chg)}</b></span>` : ''}<span>${day ? '' : part}累積 <b class="${signClass(mv - cost)}">${sg(mv - cost)}</b> <b class="${signClass(mv - cost)}">${wlxSg((mv / cost - 1) * 100)}%</b></span>${icon('open')}</button>`;
}

// 這個清單漲／平／跌各幾檔：一條比例條，點了看熱力圖（2027-01-01，v156）
function wlUdHtml(list) {
  let u = 0, e = 0, d = 0;
  list.forEach(s => { const q = wlQ(s.stock_id); if (!q || q.change == null || wlOldQ(q.date)) return; if (q.change > 0) u++; else if (q.change < 0) d++; else e++; });
  return u + e + d < 5 ? '' : `<button type="button" class="wl-ud" id="wl-ud" aria-label="漲 ${u} 檔、平盤 ${e} 檔、跌 ${d} 檔，點了看熱力圖"><b class="up">漲 ${u}</b><span><i class="u" style="flex:${u}"></i><i style="flex:${e}"></i><i class="d" style="flex:${d}"></i></span><b class="down">跌 ${d}</b></button>`;
}

async function wlTopPaint() {
  const box = $('#wl-top');
  if (!box) return;
  const my = ++wlTopSeq, list = wlRendered, many = list.length >= 10;
  wlPaintSortBtn();
  wlFootPaint();
  if (!box.children.length) box.innerHTML = '<div id="wl-top-p"></div><div class="wl-chips" id="wl-chips"></div>';
  const chips = $('#wl-chips');
  wlSet($('#wl-top-p'), list.length ? (many ? wlUdHtml(list) : '') + wlPnlHtml() : '');
  chips.hidden = !many;   // 先把位置留好，資料回來才不會把清單往下推
  if (!many) { wlFilter = null; wlApplyFilter(); }
  box.hidden = !many && !$('#wl-top-p').innerHTML;
  if (!many) return;
  const [C, N] = await Promise.all([turnData().catch(() => null), Mk.load('notice').catch(() => null), Mk.load('val').catch(() => null), Mk.dayMap().catch(() => null)]);
  if (my !== wlTopSeq) return;
  const ids = list.map(s => s.stock_id), today = twDateStr(), soon = new Date(Date.parse(today) + 10 * 864e5).toISOString().slice(0, 10);
  const ex = new Set(N ? N.exdiv.filter(x => x[0] >= today && x[0] <= soon).map(x => x[1]) : []);
  const im = new Set(typeof imNow !== 'undefined' ? imNow.map(x => x.id) : []);
  const pick = f => new Set(ids.filter(f));
  wlHit.im = pick(id => im.has(id));
  wlHit.turn = pick(id => C && turnFor(C, id).inst.length);
  wlHit.ex = pick(id => ex.has(id));
  wlHit.pe = pick(id => { const p = wlPe(id); return p && p.v > 0 && p.v < 15; });
  if (wlFilter && !wlHit[wlFilter].size) wlFilter = null;
  const on = WL_FILTERS.filter(([k]) => wlHit[k].size);
  wlSet(chips, on.map(([k, l]) => `<button type="button" class="wl-chip${wlFilter === k ? ' on' : ''}" data-f="${k}" aria-pressed="${wlFilter === k}">${l.replace('<', '&lt;')} <b>${wlHit[k].size}</b>${wlFilter === k ? '<i>✕</i>' : ''}</button>`).join(''));
  chips.hidden = !on.length;
  box.hidden = !on.length && !$('#wl-top-p').innerHTML;
  wlApplyFilter();
}
function wlApplyFilter() {
  const hit = wlFilter && wlHit[wlFilter];
  $$('#watchlist .wl-item').forEach(el => el.classList.toggle('wl-off', !!hit && !hit.has(el.dataset.id)));
  wlFootPaint();
}
function wlFootPaint() {
  const n = wlRendered.length, I = wlMk('inst'), d = I && I.days[I.days.length - 1], hit = wlFilter && wlHit[wlFilter];
  wlSet($('#wl-foot-t'), !n ? '' : hit ? `<button type="button" class="wl-all" data-f="">看全部 ${n} 檔</button>`
    : `${n} 檔${d ? `・法人資料到 ${d.slice(5).replace('-', '/')}` : ''}${qNote.src ? `・股價 ${qNote.src}` : ''}<br>左滑移除・右滑換清單・頂端下拉新增・長按更多<br><button type="button" class="wl-add" data-add>＋ 新增股票</button>`);
}
$('#wl-scroll').addEventListener('click', e => {
  const f = e.target.closest('[data-f]');
  if (f) {
    wlFilter = f.dataset.f && f.dataset.f !== wlFilter ? f.dataset.f : null;
    if (typeof imPaintTags === 'function') imPaintTags();
    wlTopPaint();
    if (!f.dataset.f) $('#wl-scroll').scrollTop = 0;
    return;
  }
  if (e.target.closest('#wl-ud')) { const b = $('#wl-view'); if (b) b.click(); return; }
  if (e.target.closest('#wl-pnl')) openPortfolio(true);
});

// ================= 排序 =================
const WL_NEED = { up: ['day'], down: ['day'], money: ['day'], pe: ['val', 'day'], inst: ['inst', 'day'] };
const wlNarrow = matchMedia('(max-width:350px)');
const wlLoad = names => Promise.all((names || []).map(n => (n === 'day' ? Mk.dayMap() : Mk.load(n)).catch(() => null)));
function wlPaintSortBtn() {
  const o = WL_SORTS.find(x => x[0] === wlSortMode) || WL_SORTS[0], b = $('#wl-sort'), c = $('#wl-head-chg');
  const t = wlNarrow.matches ? o[2] : o[1];
  if (b.firstElementChild.textContent !== t) b.firstElementChild.textContent = t;
  b.setAttribute('aria-label', `排序：${o[1]}。點了改排序和顯示`);
  const u = wlSortMode === 'up' || wlSortMode === 'down';
  c.classList.toggle('on', u);
  c.textContent = wlSortMode === 'up' ? '漲跌 ↓' : wlSortMode === 'down' ? '漲跌 ↑' : '漲跌';
  const need = WL_NEED[wlSortMode];
  if (need && need.some(n => !wlMk(n))) wlLoad(need).then(() => { if (need === WL_NEED[wlSortMode]) applyWatchlistSort(wlRendered, true); });
}
let wlPrevSort = null;
async function wlSetSort(mode) {
  const sc = $('#wl-scroll'), H = window.innerHeight;
  if (['up', 'down'].includes(mode) && !['up', 'down'].includes(wlSortMode)) wlPrevSort = wlSortMode;
  wlOpt('s', mode);
  if (wlOpt('x') === '') wlOpt('x', null);  // 換排序：讓那個數字可以自動顯示出來
  wlSortMode = mode;
  await wlLoad(WL_NEED[mode]);
  if (wlSortMode !== mode) return;
  const was = new Map($$('#watchlist .wl-item').map(el => [el, el.getBoundingClientRect().top]));
  applyWatchlistSort(wlRendered);
  sc.scrollTop = 0;
  wlPaintExtra();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $$('#watchlist .wl-item').forEach(el => {  // 看得到的那幾列滑到新位置
    const now = el.getBoundingClientRect().top, dy = Math.max(-H, Math.min(H, was.get(el) - now));
    if (now < H && dy && el.animate) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.32,.72,0,1)' });
  });
}
$('#wl-sort').addEventListener('click', () => openWlPanel());
$('#wl-head-chg').addEventListener('click', () => wlSetSort(wlSortMode === 'up' ? 'down' : wlSortMode === 'down' ? wlPrevSort || 'score' : 'up'));

function openWlPanel() {
  const grid = (k, a) => `<div class="sh-grid">${a.map(x => `<button type="button" data-${k}="${x[0]}">${x[x.length - 1]}</button>`).join('')}</div>`;
  const X = WLX.filter(x => x[0] !== 'pnl' || wlLots().length);
  showModal(`<div class="sh-hd"><b>排序與顯示</b><button type="button" data-x>完成</button></div>
    <div class="sh-g">排序</div>${grid('s', WL_SORTS)}
    <div class="sh-g">代號旁邊顯示</div>${grid('v', X)}
    <p class="sh-note">只套用在「${escHtml(activeGroup().name)}」，其他清單可以選不一樣的。</p>
    <div class="sh-g">分數怎麼算</div>
    <div class="sh-seg"><button type="button" data-m="aggr">積極</button><button type="button" data-m="safe">穩健</button></div>
    <p class="sh-note">穩健多看一項「股價波動小」：大跌的機會比較低，大漲的也比較少。</p>`);
  const paint = () => {
    const x = wlExtraNow(), v = x === 'instm' ? 'inst5' : x;
    $$('#modal-card [data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === wlSortMode));
    $$('#modal-card [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    $$('#modal-card [data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === scoreMode));
  };
  paint();
  $('#modal-card').querySelectorAll('.sh-grid button, .sh-seg button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.s) wlSetSort(b.dataset.s);
    else if (b.dataset.m) { scoreMode = b.dataset.m; lsSet('score_mode', scoreMode); paintScores(wlRendered); }
    else { wlOpt('x', b.dataset.v); wlPaintExtra(); }
    paint();
  }));
}

// ================= 長按一檔 =================
{
  const box = $('#watchlist'), sc = $('#wl-scroll');
  let t = 0, x = 0, y = 0, eat = 0;
  const stop = () => { clearTimeout(t); t = 0; };
  box.addEventListener('pointerdown', e => {
    const el = e.target.closest('.wl-item');
    stop();
    if (!el || e.button) return;
    x = e.clientX; y = e.clientY;
    t = setTimeout(() => {
      t = 0; eat = Date.now() + 4000;
      if (navigator.vibrate) navigator.vibrate(12);
      openRowSheet(el.dataset.id);
    }, 480);
  });
  box.addEventListener('pointermove', e => { if (t && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(k => box.addEventListener(k, stop));
  window.addEventListener('pointerup', () => { if (eat) eat = Date.now() + 350; }, true);
  window.addEventListener('pointercancel', () => { eat = 0; }, true);  // 長按後手指又滑開：不會有那次點擊，別吃掉選單的第一下
  // 長按後放開手指會多送一次「點擊」，吃掉它（不然會點進個股，或把剛開的選單關掉）
  document.addEventListener('click', e => { if (eat && Date.now() < eat) { e.stopPropagation(); e.preventDefault(); } eat = 0; }, true);
  box.addEventListener('contextmenu', e => {
    const el = e.target.closest('.wl-item');
    if (!el) return;
    e.preventDefault();
    if (e.pointerType === 'mouse' || !('ontouchstart' in window)) openRowSheet(el.dataset.id);  // 電腦按右鍵
  });
  // 手指放在清單上、剛捲動完的 3 秒內，不要自動重排（app.js wlHold）
  const touch = e => { wlTouch.on = e.touches.length > 0; wlTouch.at = Date.now(); };
  ['touchstart', 'touchend', 'touchcancel'].forEach(k => sc.addEventListener(k, touch, { passive: true }));
  sc.addEventListener('scroll', () => { wlTouch.at = Date.now(); stop(); }, { passive: true });
}
const wlStock = id => getWatchlist().find(s => s.stock_id === id) || { stock_id: id, stock_name: id };
const wlNames = a => (a.length > 1 ? `${a.length} 檔` : a[0].stock_name);
function wlPin(ids, on, gid = activeGroupId) {
  const g = groups.find(x => x.id === gid);
  if (!g) return;
  const old = g.pin || [];
  g.pin = on ? [...new Set(old.concat(ids))] : old.filter(id => !ids.includes(id));
  if (!g.pin.length) delete g.pin;
  saveGroups();
  renderWatchlist();
}
function openRowSheet(id) {
  const s = wlStock(id), g = activeGroup(), q = wlQ(id), pinned = (g.pin || []).includes(id);
  const others = groups.filter(x => x !== g && x.ids.includes(id)).map(x => x.name);
  showModal(`<div class="sh-hd"><b>${escHtml(s.stock_name)}<small>${id}</small></b>${q && q.price != null ? `<span class="sh-px">${wlFmt(q.price, q.price >= 500)} <i class="${signClass(q.change)}">${pctFmt(q.changePercent)}</i></span>` : ''}</div>
    <div class="sh-list">
      <button type="button" class="sh-row" data-r="pin">${icon('pin')}${pinned ? '取消釘選' : '釘在最上面'}</button>
      <button type="button" class="sh-row" data-r="move">${icon('folder')}放到其他清單${others.length ? `<small>也在 ${escHtml(others.join('、'))}</small>` : ''}</button>
      <button type="button" class="sh-row" data-r="edit">${icon('edit')}一次整理多檔</button>
      <button type="button" class="sh-row red" data-r="del">${icon('trash')}從「${escHtml(g.name)}」移除</button>
    </div>`);
  $$('#modal-card [data-r]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.r;
    if (k === 'move') { openMoveSheet([s]); return; }
    closeModal();
    if (k === 'pin') { wlPin([id], !pinned, g.id); if (!pinned) $('#wl-scroll').scrollTop = 0; if (!pinned) toastOk(`已把 ${s.stock_name} 釘在最上面`, () => wlPin([id], false, g.id)); }
    if (k === 'edit') wlEditOpen([id]);
    if (k === 'del') dropStocks([s], g.id);
  }));
}
// 放到其他清單：上面選「加進去／搬過去」，點一個清單就完成
function openMoveSheet(list, done) {
  const g = activeGroup(), to = groups.filter(x => x !== g);
  let cut = false;
  const put = dst => {
    const src = groups.find(x => x.id === g.id), to = groups.find(x => x.id === dst.id), gid = g.id, did = dst.id;
    closeModal();
    if (!to || !src) { toastWarn('這個清單已經在別的裝置刪掉了'); return; }
    const fresh = list.filter(s => !to.ids.includes(s.stock_id));
    const was = list.map(s => [s, src.ids.indexOf(s.stock_id), !!(src.pin && src.pin.includes(s.stock_id))]).filter(x => x[1] >= 0).sort((p, q) => p[1] - q[1]);
    list.forEach(s => addToGroup(s, did));
    if (cut) list.forEach(s => removeFromGroup(s.stock_id, gid));
    wlRepaint();
    toastOk(`${wlNames(list)}${cut ? '已搬到' : fresh.length ? '已加入' : '本來就在'}「${to.name}」`, cut || fresh.length ? () => {
      if (cut) putBack(was, gid);
      fresh.forEach(s => removeFromGroup(s.stock_id, did));
      wlRepaint();
    } : null);
    if (done) done();
  };
  showModal(`<div class="sh-hd"><b>${escHtml(wlNames(list))}放到哪個清單？</b><button type="button" data-x>取消</button></div>
    <div class="sh-seg" id="mv-seg"><button type="button" class="on" data-cut="">加進去</button><button type="button" data-cut="1">搬過去</button></div>
    <p class="sh-note" id="mv-note"></p>
    <div class="sh-list">${to.map(x => `<button type="button" class="sh-row" data-to="${x.id}">${escHtml(x.name)}<small>${list.every(s => x.ids.includes(s.stock_id)) ? '已經在裡面' : `${x.ids.length} 檔`}</small></button>`).join('')}
      ${groups.length < 10 ? `<button type="button" class="sh-row" data-to="">${icon('plus')}新增清單</button>` : ''}</div>`);
  const note = () => { $('#mv-note').textContent = cut ? `會從「${g.name}」拿掉` : `「${g.name}」裡也會留著`; };
  note();
  $$('#mv-seg button').forEach(b => b.addEventListener('click', () => { cut = !!b.dataset.cut; $$('#mv-seg button').forEach(x => x.classList.toggle('on', x === b)); note(); }));
  $$('#modal-card [data-to]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.to) { put({ id: b.dataset.to }); return; }
    newGroup(put);
  }));
}

// ================= 編輯模式：多選、拖曳排順序 =================
const wlEd = { on: false, sel: new Set(), drag: null };
function wlEditOpen(sel) {
  const home = $('#screen-home');
  if (!activeGroup().ids.length) return;
  let box = $('#wl-edit');
  if (!box) {
    box = document.createElement('div');
    box.id = 'wl-edit';
    box.innerHTML = `<div class="we-top"><span id="we-t"></span><button type="button" id="we-done">完成</button></div>
      <div class="we-list" id="we-list"></div>
      <div class="we-bar"><button type="button" data-e="pin">釘在最上面</button><button type="button" data-e="move">放到其他清單</button><button type="button" class="red" data-e="del">移除</button></div>`;
    home.appendChild(box);
    $('#we-done').addEventListener('click', wlEditClose);
    $('#we-list').addEventListener('click', e => {
      const r = e.target.closest('.we-row');
      if (!r || e.target.closest('.we-h')) return;
      const id = r.dataset.id;
      wlEd.sel.has(id) ? wlEd.sel.delete(id) : wlEd.sel.add(id);
      wlEditPaint();
    });
    $('#we-list').addEventListener('pointerdown', wlDragStart);
    box.querySelectorAll('[data-e]').forEach(b => b.addEventListener('click', () => {
      const ids = [...wlEd.sel], list = ids.map(wlStock), k = b.dataset.e;
      if (k === 'pin') { const all = ids.every(id => (activeGroup().pin || []).includes(id)); wlEd.sel.clear(); wlPin(ids, !all); }
      if (k === 'move') openMoveSheet(list, () => { wlEd.sel.clear(); wlEditSync(); });
      if (k === 'del') dropStocks(list, activeGroupId, ok => { if (ok) { wlEd.sel.clear(); wlEditSync(); } });
    }));
  }
  wlEd.on = true;
  wlEd.gid = activeGroupId;
  wlEd.sel = new Set(sel || []);
  // 一進來的順序＝清單現在看到的順序
  wlEd.order = $$('#watchlist .wl-item').map(el => el.dataset.id);
  home.classList.add('wl-editing');
  wlEditSync();
  const first = sel && $(`#we-list [data-id="${sel[0]}"]`);
  $('#we-list').scrollTop = first ? first.offsetTop - 120 : 0;
}
function wlEditClose() {
  wlEd.on = false;
  $('#screen-home').classList.remove('wl-editing');
  renderWatchlist();
}
// 清單有變（移除、別台同步過來）時重畫；拖曳中先不動
function wlEditSync() {
  if (!wlEd.on || wlEd.drag) return;
  const g = activeGroup(), pin = new Set(g.pin || []), have = new Set(g.ids);
  if (!g.ids.length || g.id !== wlEd.gid) { wlEd.on = false; $('#screen-home').classList.remove('wl-editing'); return; }
  const base = (wlEd.order || g.ids).filter(id => have.has(id));
  const seen = new Set(base), order = base.concat(g.ids.filter(id => !seen.has(id)));
  wlEd.order = order.filter(id => pin.has(id)).concat(order.filter(id => !pin.has(id)));
  wlEd.sel.forEach(id => { if (!have.has(id)) wlEd.sel.delete(id); });
  $('#we-list').innerHTML = wlEd.order.map(id => { const s = wlStock(id); return `<div class="we-row${pin.has(id) ? ' pinned' : ''}" data-id="${id}" role="checkbox" tabindex="0"><span class="we-ck">✓</span><span class="we-nm">${escHtml(s.stock_name)}</span><span class="we-id">${id}${pin.has(id) ? '　已釘選' : ''}</span><span class="we-h" aria-label="按住拖曳排順序"><i></i></span></div>`; }).join('');
  wlEditPaint();
}
function wlEditPaint() {
  const n = wlEd.sel.size, g = activeGroup();
  $('#we-t').innerHTML = `<b>編輯「${escHtml(g.name)}」</b><small>${n ? `已選 ${n} 檔` : '點股票選取，按住右邊 ≡ 拖曳排順序'}</small>`;
  $$('#we-list .we-row').forEach(r => { const on = wlEd.sel.has(r.dataset.id); r.classList.toggle('on', on); r.setAttribute('aria-checked', on); });
  $$('#wl-edit [data-e]').forEach(b => { b.disabled = !n; });
  $('#wl-edit [data-e="pin"]').textContent = n && [...wlEd.sel].every(id => (g.pin || []).includes(id)) ? '取消釘選' : '釘在最上面';
}
// 拖曳：被拖的那列跟著手指，其他列讓位；只能在「已釘選」或「沒釘選」自己那一段裡移動；拖到上下邊緣會自動捲
function wlDragStart(e) {
  const h = e.target.closest('.we-h');
  if (!h || wlEd.drag || e.button) return;
  e.preventDefault();
  const list = $('#we-list'), rows = [...list.querySelectorAll('.we-row')], row = h.closest('.we-row'), i0 = rows.indexOf(row), H = row.offsetHeight;
  const isPin = row.classList.contains('pinned'), np = rows.filter(r => r.classList.contains('pinned')).length;
  const lo = isPin ? 0 : np, hi = isPin ? np - 1 : rows.length - 1;
  const D = wlEd.drag = { to: i0, y: e.clientY }, y0 = e.clientY, s0 = list.scrollTop, box = list.getBoundingClientRect();
  try { h.setPointerCapture(e.pointerId); } catch (err) {}
  if (navigator.vibrate) navigator.vibrate(8);
  row.classList.add('lift');
  list.classList.add('dragging');
  const place = () => {
    const dy = Math.max((lo - i0) * H, Math.min((hi - i0) * H, D.y - y0 + list.scrollTop - s0));
    row.style.transform = `translateY(${dy}px) scale(1.02)`;
    const to = Math.max(lo, Math.min(hi, i0 + Math.round(dy / H)));
    if (to === D.to) return;
    D.to = to;
    rows.forEach((r, i) => { if (r !== row) r.style.transform = i > i0 && i <= to ? `translateY(${-H}px)` : i < i0 && i >= to ? `translateY(${H}px)` : ''; });
  };
  const tick = () => {
    if (wlEd.drag !== D || D.done) return;
    const a = box.top + 56 - D.y, b = D.y - (box.bottom - 56);
    if (a > 0) list.scrollTop -= Math.min(14, a / 4); else if (b > 0) list.scrollTop += Math.min(14, b / 4);
    if (a > 0 || b > 0) place();
    D.raf = requestAnimationFrame(tick);
  };
  const move = ev => { D.y = ev.clientY; place(); };
  const end = () => {
    ['pointermove', 'pointerup', 'pointercancel'].forEach((k, i) => h.removeEventListener(k, i ? end : move));
    cancelAnimationFrame(D.raf);
    D.done = true;
    row.classList.remove('lift');
    row.style.transform = `translateY(${(D.to - i0) * H}px)`;
    const o = rows.map(r => r.dataset.id);
    o.splice(D.to, 0, o.splice(i0, 1)[0]);
    setTimeout(() => { list.classList.remove('dragging'); wlEd.drag = null; wlDragSave(D.to === i0 ? null : o); }, 160);  // 動畫走完才能再拖，不然會移錯檔
  };
  h.addEventListener('pointermove', move);
  h.addEventListener('pointerup', end);
  h.addEventListener('pointercancel', end);
  D.raf = requestAnimationFrame(tick);
}
// 照 order 排；拖的時候別台剛加的接在後面、剛刪的不會跑回來
function wlReorder(g, order) {
  const have = new Set(g.ids), o = order.filter(id => have.has(id)), seen = new Set(o);
  g.ids = o.concat(g.ids.filter(id => !seen.has(id)));
  if (g.pin) g.pin = g.ids.filter(id => g.pin.includes(id));
}
function wlDragSave(o) {
  const gid = wlEd.gid, g = groups.find(x => x.id === gid);
  if (!o || !g) { renderWatchlist(); return; }  // 沒動，或這個清單剛被別台刪掉
  const was = g.ids.slice(), sort = wlOpt('s', undefined, gid), change = wlSortMode !== 'custom';
  wlReorder(g, o);
  wlEd.order = g.ids.slice();
  wlOpt('s', 'custom', gid);
  saveGroups();
  renderWatchlist();
  if (change) toastOk('已改成照「自己排」的順序', () => {
    const x = groups.find(y => y.id === gid);
    if (!x) return;
    wlReorder(x, was);
    wlOpt('s', sort === undefined ? null : sort, gid);
    if (wlEd.gid === gid) wlEd.order = null;
    saveGroups();
    renderWatchlist();
  });
}

// ================= 彈窗共用 =================
$('#modal-card').addEventListener('click', e => { if (e.target.closest('[data-x]')) closeModal(); });
// 輸入清單名稱（取代瀏覽器的 prompt）
function askName({ title, value, ok, skip, onOk }) {
  showModal(`<form id="sh-form"><div class="sh-hd"><b>${title}</b><button type="button" data-x>取消</button></div>
    <input id="sh-name" class="sh-in" type="text" maxlength="20" placeholder="例如 觀察、長期持有" autocomplete="off" enterkeyhint="done" aria-label="清單名稱">
    <p class="sh-note" id="sh-err">最多 20 個字，之後可以改。</p>
    <button type="submit" class="modal-btn sh-main">${ok}</button></form>`);
  const inp = $('#sh-name'), err = $('#sh-err');
  inp.value = value;
  inp.focus({ preventScroll: true });
  if (value) inp.select();
  const say = t => { err.textContent = t; err.classList.add('bad'); inp.focus({ preventScroll: true }); };
  $('#sh-form').addEventListener('submit', e => {
    e.preventDefault();
    const v = inp.value.trim();
    if (!v) return say('還沒打名稱');
    if (groups.some(g => g !== skip && g.name === v)) return say(`已經有「${v}」，換一個名字`);
    closeModal();
    onOk(v);
  });
}
// 再確認一次（取代瀏覽器的 confirm）
function askSheet({ title, text, ok, danger, onOk, onCancel }) {
  showModal(`<div class="sh-hd"><b>${escHtml(title)}</b></div><p class="md-p">${escHtml(text)}</p>
    <button type="button" class="modal-btn sh-main${danger ? ' red' : ''}" id="sh-ok">${ok}</button>
    <button type="button" class="modal-btn sh-no" id="sh-no">取消</button>`);
  $('#sh-ok').addEventListener('click', () => { closeModal(); onOk(); });
  $('#sh-no').addEventListener('click', () => { closeModal(); if (onCancel) onCancel(); });
}
// 抓著彈窗上緣往下拉＝關閉
{
  const card = $('#modal-card');
  let y0 = null, dy = 0, t0 = 0;
  card.addEventListener('touchstart', e => {
    y0 = null; dy = 0;
    if (e.touches.length !== 1 || card.scrollTop > 0 || e.touches[0].clientY - card.getBoundingClientRect().top > 60 || e.target.closest('input, select')) return;
    y0 = e.touches[0].clientY; t0 = Date.now();
  }, { passive: true });
  card.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 6) { if (dy < -6) y0 = null; card.style.transform = ''; return; }
    if (e.cancelable) e.preventDefault();
    card.style.transition = 'none';
    card.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    card.style.transition = '';
    card.style.transform = '';
    if (dy > 90 || (dy > 30 && dy / (Date.now() - t0) > 0.5)) closeModal();
  };
  card.addEventListener('touchend', end);
  card.addEventListener('touchcancel', end);
}
// 打字時把彈窗推到鍵盤上面（iPhone 的鍵盤會蓋住畫面下半）
if (window.visualViewport) {
  const vv = window.visualViewport;
  const kb = () => $('#modal').style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`);
  vv.addEventListener('resize', kb);
  vv.addEventListener('scroll', kb);
}

// 每次報價畫好：記下每檔最後報價，跟價格有關的（本益比、損益、篩選）一起更新
{
  const paint = paintWatchlistQuotes;
  paintWatchlistQuotes = async function (list, quotes, cachedOnly) {
    if (quotes) Object.keys(quotes).forEach(id => { if (quotes[id] && quotes[id].price != null) wlQAll[id] = quotes[id]; });
    const r = await paint.apply(this, arguments);
    if (list === wlRendered || list === wlList) { wlPaintExtra(); wlTopPaint(); }
    return r;
  };
}
