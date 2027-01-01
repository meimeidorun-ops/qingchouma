// 自選清單手勢（v152，許願池「能讓我快速用手勢的方式更換新增刪除」）
// 左滑一檔＝移除（滑一小段停住按鈕，滑超過一半直接移除，6 秒內可復原）；右滑＝換清單；清單頂端往下拉＝新增股票。
// 移除／搬移沿用 app.js、homelist.js 原本的 dropStocks、openMoveSheet（填過預估 EPS 一樣會先問）。在 homelist 後載入。
const wlSwipe = { row: null, bar: null };
const wlSwipeOpen = () => !!(wlSwipe.row && wlSwipe.row.isConnected && wlSwipe.bar.isConnected);

function wlSwipeClose(now) {
  const { row, bar } = wlSwipe;
  wlSwipe.row = wlSwipe.bar = null;
  if (!row) return;
  const done = () => { if (wlSwipe.row !== row) { row.classList.remove('sw', 'sw-anim'); row.style.transform = ''; } bar.remove(); };
  if (now || !row.isConnected) { done(); return; }
  row.classList.add('sw-anim');
  row.style.transform = '';
  setTimeout(done, 200);
}

{
  const sc = $('#wl-scroll'), box = $('#watchlist');
  const OPEN = 88, MOVE = 72, PULL = 100, EDGE = 24;  // 按鈕寬、換清單門檻、下拉門檻、螢幕邊緣（留給 iPhone 的返回手勢）
  let g = null, swallow = 0, pull = null;
  const buzz = () => { if (navigator.vibrate) navigator.vibrate(10); };
  const full = () => box.clientWidth * 0.55;

  function barFor(row) {
    if (wlSwipe.row === row && wlSwipeOpen()) return wlSwipe.bar;
    wlSwipeClose(true);
    const bar = document.createElement('div');
    bar.className = 'sw-bar';
    bar.style.top = `${row.offsetTop}px`;
    bar.style.height = `${row.offsetHeight}px`;
    bar.innerHTML = '<span class="sw-move">換清單</span><button type="button" class="sw-del">移除</button>';
    box.appendChild(bar);
    row.classList.remove('sw-anim');
    row.classList.add('sw');
    wlSwipe.row = row;
    wlSwipe.bar = bar;
    bar.querySelector('.sw-del').addEventListener('click', () => remove(row.dataset.id));
    return bar;
  }
  function remove(id) {
    const gid = activeGroupId;
    wlSwipeClose(true);
    dropStocks([wlStock(id)], gid);
  }

  function pullPaint(h, armed) {
    if (!pull) {
      pull = document.createElement('div');
      pull.id = 'wl-pull';
      sc.insertBefore(pull, sc.firstChild);
    }
    pull.style.height = `${h}px`;
    pull.textContent = armed ? '放開，新增股票' : '下拉新增股票';
    pull.classList.toggle('on', armed);
  }
  function pullDrop() { if (pull) { pull.remove(); pull = null; } }
  function openSearch() {  // 要在手指放開的當下呼叫 focus，iPhone 才會跳鍵盤
    if (!$('#screen-home').classList.contains('search-open')) { const b = $('#home-tools [data-k="search"]'); if (b) b.click(); }
    $('#search-input').focus();
  }

  sc.addEventListener('touchstart', e => {
    g = null;
    pullDrop();
    if (e.touches.length !== 1 || $('#modal').classList.contains('active')) return;
    const t = e.touches[0], row = e.target.closest('#watchlist .wl-item');
    g = { x: t.clientX, y: t.clientY, row, mode: '', top: sc.scrollTop <= 0, dx: 0, base: row && row === wlSwipe.row ? -OPEN : 0, armed: false };
    if (e.target.closest('button, input') && !row) g.top = false;
  }, { passive: true });

  sc.addEventListener('touchmove', e => {
    if (!g) return;
    if (e.touches.length !== 1 || $('#modal').classList.contains('active')) { g = null; pullDrop(); wlSwipeClose(); return; }
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (!g.mode) {
      // 頂端往下拉要在第一下就擋住，不然 iPhone 會先開始彈性捲動
      if (g.top && dy > 0 && dy >= Math.abs(dx) && e.cancelable) e.preventDefault();
      if (Math.hypot(dx, dy) < 10) return;
      if (g.row && Math.abs(dx) > Math.abs(dy) * 1.4 && g.x > EDGE && g.x < window.innerWidth - EDGE) { g.mode = 'row'; barFor(g.row); }
      else if (g.top && dy > 0 && dy > Math.abs(dx) * 1.4) g.mode = 'pull';
      else { g = null; wlSwipeClose(); return; }
    }
    if (e.cancelable) e.preventDefault();
    if (g.mode === 'pull') {
      const armed = dy >= PULL;
      if (armed && !g.armed) buzz();
      g.armed = armed;
      pullPaint(Math.max(0, Math.min(56, dy * 0.5)), armed);
      return;
    }
    if (!wlSwipeOpen()) { g = null; return; }  // 滑到一半清單被重畫
    let x = g.base + dx;
    if (x > 0) x = g.base ? 0 : Math.min(x, MOVE + (x - MOVE) * 0.2);  // 已經打開的那列往右滑只是收回去
    const armed = x <= -full() || x >= MOVE;
    if (armed && !g.armed) buzz();
    g.armed = armed;
    g.dx = x;
    g.row.style.transform = `translateX(${x}px)`;
    wlSwipe.bar.className = `sw-bar ${x > 0 ? 'right' : 'left'}${armed ? ' armed' : ''}`;
    wlSwipe.bar.querySelector('.sw-del').textContent = x <= -full() ? '放開移除' : '移除';
  }, { passive: false });

  const end = cancel => () => {
    const s = g;
    g = null;
    if (!s || !s.mode) { pullDrop(); return; }
    swallow = Date.now() + 400;
    if (s.mode === 'pull') { pullDrop(); if (!cancel && s.armed) openSearch(); return; }
    if (!wlSwipeOpen()) return;
    const id = s.row.dataset.id;
    if (!cancel && s.dx <= -full()) { remove(id); return; }
    if (!cancel && s.dx >= MOVE) { wlSwipeClose(); openMoveSheet([wlStock(id)]); return; }
    if (!cancel && s.dx < -OPEN / 2) {
      s.row.classList.add('sw-anim');
      s.row.style.transform = `translateX(${-OPEN}px)`;
      wlSwipe.bar.className = 'sw-bar left';
      wlSwipe.bar.querySelector('.sw-del').textContent = '移除';
      return;
    }
    wlSwipeClose();
  };
  sc.addEventListener('touchend', end(false), { passive: true });
  sc.addEventListener('touchcancel', end(true), { passive: true });

  // 滑完手指放開多出來的那次點擊要吃掉；有一列開著時，點別的地方只是收起來、不進個股
  document.addEventListener('click', e => {
    const inBar = e.target.closest('.sw-bar .sw-del');
    if (Date.now() < swallow && sc.contains(e.target)) { swallow = 0; e.stopPropagation(); e.preventDefault(); return; }
    if (!wlSwipeOpen() || inBar) return;
    const onList = box.contains(e.target);
    wlSwipeClose();
    if (onList) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  $('#wl-foot').addEventListener('click', e => { if (e.target.closest('[data-add]')) openSearch(); });

  // 第一次用新版時提示一次
  const hint = () => {
    if ($('#toast') && $('#toast').classList.contains('show')) { setTimeout(hint, 8000); return; }   // 別蓋掉正在顯示的「復原」（2026-12-31 修：剛移除的股票會救不回來）
    if (lsGet('sw_hint') || !homeActive() || $('#screen-home').classList.contains('hm-on') || !box.querySelector('.wl-item') || $('#modal').classList.contains('active')) return;
    lsSet('sw_hint', '1');
    toastOk('新手勢：左滑移除・右滑換清單・下拉新增');
  };
  setTimeout(hint, 6000);
}
