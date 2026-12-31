// 底部導覽列（2026-11-22）：仿籌碼K線，把首頁上方的 📊🎯💼⚙ 和各大功能收到最下面一排。
// 主要畫面（自選、大盤、排行、國際）顯示；個股頁、設定頁、搜尋時不顯示（不擋內容）。
const NAV_SCREENS = { 'screen-home': 'home', 'screen-index': 'index', 'screen-rank': 'rank', 'screen-global': 'global', 'screen-radar': 'more', 'screen-portfolio': 'more', 'screen-panic': 'more', 'screen-report': 'more', 'screen-xg': 'more', 'screen-fn': 'more', 'screen-help': 'more' };

(() => {
  const nav = document.createElement('nav');
  nav.id = 'bottom-nav';
  nav.innerHTML = [
    // 12/18（v137）：「排行」「選股」開同一個畫面 → 合成一顆「排行選股」（排行頁第一個分類就是 🔎選股，記住上次看的分類）
    ['home', '自選'], ['index', '大盤'], ['rank', '排行選股'], ['global', '國際'], ['more', '更多'],
  ].map(([k, lb]) => `<button data-nav="${k}"><span class="bn-ic">${icon(k)}</span><span class="bn-lb">${lb}</span></button>`).join('');
  document.body.appendChild(nav);
  document.body.classList.add('has-bnav');

  const markActive = id => {
    const k = NAV_SCREENS[id];
    nav.hidden = !k;
    document.body.classList.toggle('bnav-on', !!k);
    const key = k;
    nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.nav === key));
  };
  // 包住 showScreen：每次換畫面同步導覽列
  const orig = showScreen;
  showScreen = id => { orig(id); markActive(id); };  // eslint-disable-line no-global-assign
  markActive((document.querySelector('.screen.active') || {}).id);

  const openMore = () => {
    // 訪客：使用說明放第一個、不列「持股損益」（那是擁有者的紀錄）；擁有者：使用說明放在設定上面
    const own = isOwner(), help = ['help', '使用說明', '怎麼用、查名詞'];
    const A = [...(own ? [['portfolio', '持股損益', '買賣紀錄、賺賠']] : [help]), ['report', '盤後報告', '今天盤勢重點'], ['finnews', '財經新聞', '台股、國際、匯市'],
      ...(own ? [help] : []), ['settings', '設定', own ? '密碼、匯入自選' : '登入、一次加很多檔']];
    const B = [['radar', '權證分點雷達', '哪些分點在買權證'], ['xiaoge', '小哥戰法', '跌深、處置、回檔'], ['panic', '極端行情選股', '大跌的時候看']];
    const row = ([k, t, s]) => `<button data-m="${k}"><span>${icon(k)}</span>${t}<small>${s}</small></button>`;
    showModal(`<div class="modal-title">更多</div>
      <div class="bn-more">${A.map(row).join('')}</div>
      <div class="bn-sub">進階</div>
      <div class="bn-more">${B.map(row).join('')}</div>
      <button class="modal-btn" id="bn-more-close" style="text-align:center;margin-top:12px">關閉</button>`);
    $('#bn-more-close').addEventListener('click', closeModal);
    document.querySelectorAll('.bn-more [data-m]').forEach(b => b.addEventListener('click', () => {
      closeModal();
      const m = b.dataset.m;
      if (m === 'help') { openHelp(); return; }
      if (m === 'panic') { if (typeof openPanic === 'function') openPanic(); return; }
      if (m === 'xiaoge') { if (typeof openXiaoge === 'function') { Xg.fromStock = false; openXiaoge(); } return; }
      if (m === 'finnews') { if (typeof openFinNews === 'function') openFinNews(); return; }
      if (m === 'report') { if (typeof openReport === 'function') openReport(); return; }
      const btn = document.getElementById(`btn-${m}`);
      if (btn) btn.click();
    }));
  };

  nav.addEventListener('click', e => {
    const b = e.target.closest('button[data-nav]');
    if (!b) return;
    const k = b.dataset.nav;
    $('#settings-panel').classList.remove('active');  // 設定頁蓋在最上面，不先關掉會像沒反應
    if (k !== 'more') closeModal();
    if (typeof Ix !== 'undefined' && Ix.timer && k !== 'index' && k !== 'more') clearInterval(Ix.timer);
    if (typeof GLB !== 'undefined' && GLB.timer && k !== 'global' && k !== 'more') clearInterval(GLB.timer);
    if (k === 'home') goHome();
    else if (k === 'index') openIndex('tse');
    else if (k === 'global') openGlobal();
    else if (k === 'rank') {
      Rank.cat = localStorage.getItem('rk_cat') || Rank.cat || 'up';
      Rank.secCode = null; Rank.heatSec = null;
      rkLeaveRep(); Rank.fromRank = false; rkScroll().scrollTop = 0;
      openRank();
    } else if (k === 'more') openMore();
    window.scrollTo({ top: 0 });
  });
})();
