// 新手引導＋使用說明（2026-12-24，v144；使用者「讓第一次使用這個系統的人也能知道該如何使用」）
// ① 第一次打開（訪客、清單是空的、沒看過）→ 三頁介紹，可左右滑、可跳過。看過記在 localStorage.ob_done。
// ② 空清單 → 教怎麼加第一檔，附四檔示範（guideEmpty，app.js renderWatchlist 呼叫）。
// ③ 個股頁每個頁籤第一次打開，下面一行「這頁在看什麼」，看過或按 ✕ 就不再出現。只給走過 ① 的裝置（localStorage.th_on）。
// ④ 使用說明 #screen-help（更多 → 使用說明）：想做什麼、每個頁籤、名詞小辭典、顏色與更新時間。
// 文案原則：一句話講完、不用行話解釋行話；只說明資料，不寫買賣建議。

const GUIDE_TABS = [
  ['ov', '總覽', '一個畫面看完這家公司。點任何一塊，看那一塊的詳細。'],
  ['rt', '即時', '今天的走勢和五檔，往下滑有籌碼總覽。'],
  ['etf', 'ETF', '市價和實際價值差多少，還有配息。', 1],
  ['kline', 'K 線', '每一根代表一段時間的漲跌，紅漲綠跌。長按圖可以看那一天的數字。'],
  ['inst', '法人', '外資、投信、自營商這三種大型機構，每天是買多還是賣多。點四格其中一格，圖就換成它。'],
  ['margin', '資券', '有多少人借錢買（融資）、有多少人借股票來賣（融券）。'],
  ['branch', '分點', '哪些券商分公司買最多、賣最多。點一下看它近 20 天的進出。'],
  ['holders', '大戶', '持股很多的人，手上的比例變多還是變少。每週更新。'],
  ['revenue', '營收', '公司每個月做了多少生意。最下面可以跟同業比。'],
  ['profit', '獲利', '公司每股賺多少錢、現在的本益比高不高、分析師怎麼看。'],
  ['div', '股利', '每年配多少、下次什麼時候除息、除息後幾天漲回來。'],
  ['news', '新聞', '這檔最近的新聞，點了開原文。'],
  ['forum', '同學會', '網友在股市同學會的討論。沒有人查證過，看看就好。'],
  ['gift', '紀念品', '股東會哪天開、最後哪天買進才領得到紀念品。'],
];

const GUIDE_TERMS = [
  ['籌碼', [
    ['籌碼', '股票在誰手上、最近誰在買賣。'],
    ['張', '1 張＝1,000 股。'],
    ['三大法人', '外資、投信、自營商這三種大型機構。'],
    ['外資', '國外的機構投資人。'],
    ['投信', '台灣的基金公司，買賣用的是基金的錢。'],
    ['自營商', '券商用自己的錢買賣，裡面有一部分是避險。'],
    ['買超／賣超', '買的比賣的多，叫買超；賣的比買的多，叫賣超。'],
    ['土洋同買', '外資和投信都是買超。'],
    ['融資', '跟券商借錢買股票。'],
    ['融券', '先借股票來賣，之後再買回來還。'],
    ['券資比', '融券張數 ÷ 融資張數。'],
    ['融資維持率', '擔保股票的市值 ÷ 借的錢。低於 130% 會被通知補錢。'],
    ['當沖占比', '當天買、當天賣掉的量，占全部成交的比例。'],
    ['借券賣出餘額', '借來賣掉、還沒還的張數。'],
    ['分點', '券商的各個分公司，例如「凱基-台北」。'],
    ['主力', '這裡指當天買超、賣超前 15 名分點合起來算，不是某一個人。'],
    ['大戶', '這裡預設是持股 400 張以上的人，可以自己改張數。'],
    ['處置股', '波動異常，被交易所限制交易方式的股票。'],
  ]],
  ['價格與指標', [
    ['月線／季線', '最近 20 天／60 天的平均價。'],
    ['乖離', '股價離均線多遠，用 % 表示。'],
    ['KD／MACD／RSI', '用過去價格算出來的指標，不能預知未來。'],
    ['布林', '用平均價和波動大小畫出來的上下範圍。'],
    ['還原權息', '把配息造成的價格落差補回去，K 線才不會有假的跳空。'],
    ['溢價／折價', 'ETF 的市價比實際價值貴，叫溢價；比較便宜，叫折價。'],
  ]],
  ['公司賺多少', [
    ['EPS', '每一股賺多少錢。'],
    ['本益比', '股價 ÷ 近四季 EPS。數字越高，代表大家願意付越高的價錢。'],
    ['淨值比', '股價 ÷ 每股淨資產。'],
    ['殖利率', '一年的現金股利 ÷ 股價。'],
    ['年增／月增', '跟去年同一個月比／跟上個月比。英文縮寫是 YoY／MoM。'],
    ['毛利率', '營收扣掉製造成本後，剩下的比例。'],
    ['除息', '把股利發出去那天，股價會先扣掉股利的金額。'],
    ['填息', '除息之後，股價回到除息前的價位。'],
  ]],
  ['國際', [
    ['台指期', '台股大盤的期貨。晚上也能交易，叫「夜盤」。'],
    ['口', '期貨的單位，像股票的「張」。'],
    ['費城半導體（費半）', '30 家在美國掛牌的半導體公司組成的指數。'],
    ['ADR', '台灣公司在美國掛牌的股票。1 股台積電 ADR＝5 股台積電。'],
    ['美股期', '美股指數的期貨，美股還沒開盤時也在交易。'],
    ['升值／貶值', '1 美元換到的台幣變少，叫台幣升值；變多，叫貶值。'],
  ]],
  ['這個 App 的數字', [
    ['評分', '在成交金額前 350 大裡，營收、估值、價格位置的排名平均。是排名，不是預測。'],
    ['溫度', '最近漲多還是跌多。0 最冷、100 最熱。'],
    ['百分位', '把所有數字從低排到高，100 個裡面排第幾個。'],
    ['1日／5日／20日', '清單上的小長條：最近幾天外資加投信，往上紅是買、往下綠是賣，越長越多。'],
    ['有統計支持', '用過去的資料算過，扣掉成本後仍比同期其他股票好一些。以後不一定有效。'],
    ['觀察', '用過去的資料算，沒有明顯比較好，只拿來參考。'],
  ]],
];

// [圖示, 想做的事, 路徑, 動作]
const GUIDE_TASKS = [
  ['star', '把股票加進自選', '自選 → 清單頂端往下拉（或右上搜尋）→ 點 ☆', () => guideSearch()],
  ['edit', '整理清單', '自選 → 左滑移除、右滑換清單；右上 ⋯ → 編輯股票', () => { goHome(); if (getWatchlist().length) openGroupMenu(); }],
  ['list', '換排序、多看一個數字', '自選 → 清單左上角的「排序」', () => { goHome(); if (getWatchlist().length) openWlPanel(); }],
  ['report', '看法人今天買賣什麼、錢往哪走', '自選 → 右上盤後報告', () => openReport()],
  ['book', '看公司在做什麼、賺不賺錢', '個股 → 總覽 → 最上面那行', () => { guideStock('ov'); openCompany(currentStock); }],
  ['people', '看是誰在買', '個股 → 法人', () => guideStock('inst')],
  ['scale', '看現在貴不貴', '個股 → 獲利 → 最上面的本益比', () => guideStock('profit')],
  ['coin', '看公司生意好不好', '個股 → 營收', () => guideStock('revenue')],
  ['gift', '看配息', '個股 → 股利', () => guideStock('div')],
  ['rank', '找股票', '排行選股 → 選股', () => guideRank('screen')],
  ['global', '看美股、夜盤、匯率', '國際', () => openGlobal()],
];

const guideLs = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };

function guideSearch() {
  goHome();
  if (!$('#screen-home').classList.contains('search-open')) { const b = $('#home-tools [data-k="search"]'); if (b) b.click(); }
  $('#search-input').focus();
}
// 需要一檔股票才能示範：用自選第一檔（ETF 沒有營收、獲利，跳過），清單是空的就用台積電
function guideStock(tab) {
  const s = getWatchlist().find(x => !/^00/.test(x.stock_id)) || { stock_id: '2330', stock_name: '台積電' };
  navStocks = [];
  openStock({ stock_id: s.stock_id, stock_name: s.stock_name }, { keepTab: tab });
  toastOk(`用「${s.stock_name}」示範，每一檔都有這頁`);
}
function guideRank(cat) {
  Rank.cat = cat; Rank.secCode = null; Rank.heatSec = null;
  guideLs('rk_cat', cat);
  rkLeaveRep(); rkScroll().scrollTop = 0;
  openRank();
}

// ---------------------------------------------------------------- ② 空清單
const GUIDE_DEMO = [['2330', '台積電'], ['2317', '鴻海'], ['2412', '中華電'], ['0050', '元大台灣50']];
function guideEmpty() {
  if (getWatchlist().length) {  // 只有這個分頁是空的
    return `<div class="ge"><div class="ge-ic">${icon('star')}</div><h2>這個清單還沒有股票</h2>
      <button class="ge-main" data-ge="search">${icon('search')}搜尋股票</button></div>`;
  }
  return `<div class="ge"><div class="ge-ic">${icon('star')}</div>
    <h2>先加一檔你想看的股票</h2>
    <p>輸入名稱或代號，點 ☆ 就會出現在這裡。</p>
    <button class="ge-main" data-ge="search">${icon('search')}搜尋股票</button>
    <div class="ge-demo"><div class="ge-demo-t">或先放幾檔試試</div>
      <div class="ge-chips">${GUIDE_DEMO.map(([id, nm]) => `<button data-ge="add" data-id="${id}">${nm}</button>`).join('')}<button class="all" data-ge="all">四檔都加</button></div>
      <div class="ge-note">只是示範，不是推薦，隨時可以移除</div></div>
    <div class="ge-foot">${isOwner() ? '' : '清單只存在這支手機。有擁有者密碼？<button data-ge="login">到設定登入</button>'}</div></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-ge]');
  if (!b) return;
  const k = b.dataset.ge;
  if (k === 'search') return guideSearch();
  if (k === 'login') return $('#btn-settings').click();
  if (k === 'help') return openHelp();
  if (k === 'terms') return openHelp('terms');
  const list = k === 'all' ? GUIDE_DEMO : GUIDE_DEMO.filter(x => x[0] === b.dataset.id);
  list.forEach(([id, nm]) => addToGroup({ stock_id: id, stock_name: nm }, activeGroup().id));
  renderWatchlist();
  toastOk(list.length > 1 ? '加好了，點一檔看看' : `已加入 ${list[0][1]}，點一下看內容`);
});

// ---------------------------------------------------------------- ① 第一次打開
const GUIDE_ART = [
  // 清單＋星星
  `<svg viewBox="0 0 240 180"><rect x="38" y="24" width="164" height="132" rx="18" class="a-card"/>
    <g class="a-row"><rect x="56" y="46" width="54" height="9" rx="4.500"/><rect x="56" y="60" width="28" height="6" rx="3" class="s"/><rect x="146" y="48" width="38" height="12" rx="6" class="u"/></g>
    <path class="a-line" d="M56 78h128"/>
    <g class="a-row"><rect x="56" y="90" width="42" height="9" rx="4.500"/><rect x="56" y="104" width="28" height="6" rx="3" class="s"/><rect x="146" y="92" width="38" height="12" rx="6" class="d"/></g>
    <path class="a-line" d="M56 122h128"/>
    <g class="a-row"><rect x="56" y="134" width="48" height="8" rx="4"/><rect x="146" y="132" width="38" height="12" rx="6" class="u"/></g>
    <g class="a-star"><circle cx="196" cy="30" r="21"/><path d="M196 18.600l3.500 7 7.700 1.100-5.600 5.400 1.300 7.700-6.900-3.600-6.900 3.600 1.300-7.700-5.600-5.400 7.700-1.100z"/></g></svg>`,
  // 三件事
  `<svg viewBox="0 0 240 180"><g class="a-tri"><rect x="14" y="46" width="64" height="88" rx="16" class="a-card"/><rect x="88" y="46" width="64" height="88" rx="16" class="a-card"/><rect x="162" y="46" width="64" height="88" rx="16" class="a-card"/></g>
    <g transform="translate(34 66)" class="a-ic"><path d="${ICO.people}"/></g><g transform="translate(108 66)" class="a-ic"><path d="${ICO.coin}"/></g><g transform="translate(182 66)" class="a-ic"><path d="${ICO.index}"/></g>
    <text x="46" y="118">誰在買</text><text x="120" y="118">賺多少</text><text x="194" y="118">在哪裡</text></svg>`,
  // 紅漲綠跌
  `<svg viewBox="0 0 240 180"><rect x="38" y="24" width="164" height="132" rx="18" class="a-card"/>
    <g class="a-cu"><path d="M66 128V96M84 114V80M102 98V56"/><rect x="60" y="102" width="12" height="20" rx="3"/><rect x="78" y="86" width="12" height="22" rx="3"/><rect x="96" y="64" width="12" height="26" rx="3"/></g>
    <g class="a-cd"><path d="M138 98V56M156 114V80M174 128V96"/><rect x="132" y="64" width="12" height="26" rx="3"/><rect x="150" y="86" width="12" height="22" rx="3"/><rect x="168" y="102" width="12" height="20" rx="3"/></g>
    <text x="84" y="147" class="tu">漲</text><text x="156" y="147" class="td">跌</text></svg>`,
];
const GUIDE_PAGES = [
  ['把想看的股票放一起', '搜尋名稱或代號，點 ☆ 加入自選。<br>清單只存在這支手機。'],
  ['點一檔，看三件事', '最近誰在買賣、公司賺多少錢、<br>股價現在是高還是低。'],
  ['紅色是漲，綠色是跌', '看不懂的詞，到「更多 → 使用說明」查。<br>這裡只整理公開資料，不提供買賣建議。'],
];
function guideWelcome() {
  if ($('#ob')) return;
  const el = document.createElement('div');
  el.id = 'ob';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '使用介紹');
  el.innerHTML = `<button class="ob-skip" type="button">跳過</button>
    <div class="ob-track">${GUIDE_PAGES.map(([t, p], i) => `<section class="ob-page"><div class="ob-art">${GUIDE_ART[i]}</div><h1>${t}</h1><p>${p}</p></section>`).join('')}</div>
    <div class="ob-foot"><div class="ob-dots">${GUIDE_PAGES.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div><button class="ob-next" type="button">下一步</button></div>`;
  document.body.appendChild(el);
  const track = el.querySelector('.ob-track'), next = el.querySelector('.ob-next'), last = GUIDE_PAGES.length - 1;
  let at = 0;
  const mark = i => {
    at = i;
    el.querySelectorAll('.ob-dots i').forEach((d, j) => d.classList.toggle('on', j === i));
    el.querySelectorAll('.ob-page').forEach((p, j) => p.classList.toggle('on', j === i));
    next.textContent = i === last ? '開始使用' : '下一步';
    el.querySelector('.ob-skip').style.visibility = i === last ? 'hidden' : '';
  };
  track.addEventListener('scroll', () => { const i = Math.max(0, Math.min(last, Math.round(track.scrollLeft / track.clientWidth))); if (i !== at) mark(i); }, { passive: true });
  next.addEventListener('click', () => {
    if (at === last) { guideWelcomeDone(); return; }
    const to = at + 1;
    mark(to);
    track.scrollTo({ left: to * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  el.querySelector('.ob-skip').addEventListener('click', guideWelcomeDone);
  mark(0);
  requestAnimationFrame(() => el.classList.add('on'));
}
function guideWelcomeDone() {
  guideLs('ob_done', '1');
  if (!isOwner()) guideLs('th_on', '1');  // 走過介紹的裝置才出現頁籤提示
  const el = $('#ob');
  if (!el) return;
  el.classList.remove('on');
  el.classList.add('off');
  setTimeout(() => el.remove(), 320);
}
document.addEventListener('DOMContentLoaded', () => {
  if (!isOwner() && !getWatchlist().length && !guideLs('ob_done')) guideWelcome();
});

// ---------------------------------------------------------------- ③ 頁籤第一次打開的一行提示
const guideSeen = () => new Set((guideLs('th_seen') || '').split(',').filter(Boolean));
let guideHintTab = null;
function guideHintDone(k) { const s = guideSeen(); s.add(k); guideLs('th_seen', [...s].join(',')); }
function guideTabHint() {
  const box = $('#tab-hint');
  if (!box) return;
  const on = $('#screen-detail').classList.contains('active');
  const act = $('.tab-btn.active');
  const k = on && act ? act.dataset.tab : null;
  if (guideHintTab && k !== guideHintTab) { guideHintDone(guideHintTab); guideHintTab = null; }  // 換頁籤或離開＝看過了
  if (!k || guideLs('th_on') !== '1' || guideSeen().has(k)) { box.hidden = true; return; }
  const t = GUIDE_TABS.find(x => x[0] === k);
  if (!t || guideHintTab === k) return;
  guideHintTab = k;
  box.innerHTML = `<span><b>${t[1]}</b>　${t[2]} <button type="button" data-ge="terms">查名詞</button></span><button type="button" class="th-x" aria-label="關閉提示">✕</button>`;
  box.querySelector('.th-x').addEventListener('click', () => { guideHintDone(k); guideHintTab = null; box.hidden = true; });
  box.hidden = false;
}
{
  let t = 0;
  const later = () => { clearTimeout(t); t = setTimeout(guideTabHint, 40); };
  const mo = new MutationObserver(later);
  mo.observe($('#screen-detail'), { attributes: true, attributeFilter: ['class'] });
  $$('.tab-btn').forEach(b => mo.observe(b, { attributes: true, attributeFilter: ['class'] }));
}

// ---------------------------------------------------------------- ④ 使用說明
function openHelp(where) {
  const first = !$('#help-body').children.length;
  if (first) {
    $('#help-body').innerHTML = `
      <div class="section-label">你想做什麼？</div>
      <div class="hp-list">${GUIDE_TASKS.map(([ic, t, p], i) => `<button class="hp-row" data-ht="${i}"><span class="hp-ic">${icon(ic)}</span><span class="hp-t">${t}<small>${p}</small></span></button>`).join('')}</div>
      <div class="section-label">個股頁的每個頁籤</div>
      <div class="hp-list">${GUIDE_TABS.map(([, n, d, etf]) => `<div class="hp-def"><b>${n}</b><span>${d}${etf ? '（只有 ETF 有）' : ''}</span></div>`).join('')}</div>
      <div class="section-label" id="help-terms">名詞小辭典</div>
      <div class="hp-find"><input type="search" id="help-q" placeholder="查名詞，例如 本益比" autocomplete="off" aria-label="查名詞"></div>
      ${GUIDE_TERMS.map(([g, a]) => `<details class="hp-grp"><summary class="hp-g">${g}<small>${a.length}</small></summary><div class="hp-list">${a.map(([n, d]) => `<div class="hp-def"><b>${n}</b><span>${d}</span></div>`).join('')}</div></details>`).join('')}
      <div class="hp-none" hidden>沒有這個詞，換個說法試試</div>
      <div class="section-label">顏色和更新時間</div>
      <div class="hp-list">
        <div class="hp-def"><b>顏色</b><span><b class="up">紅色</b>是漲、買超；<b class="down">綠色</b>是跌、賣超。跟美股 App 相反。</span></div>
        <div class="hp-def"><b>股價</b><span>開盤時間（09:00～13:30）每 20 秒更新一次。</span></div>
        <div class="hp-def"><b>法人</b><span>收盤後約 17:30～19:30。</span></div>
        <div class="hp-def"><b>融資融券</b><span>約 21:40。</span></div>
        <div class="hp-def"><b>大戶</b><span>每週一次，集保結算所公布後更新。</span></div>
      </div>
      <button class="modal-btn hp-again" id="help-again">重看一次使用介紹</button>
      <p class="hint hp-foot">圖表使用 <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a> Lightweight Charts™（Copyright © 2025 TradingView, Inc.，Apache 2.0 授權）。</p>
      <p class="hint hp-foot">資料來自證交所、櫃買中心、集保結算所等公開來源。只整理資料，不提供買賣建議，也不保證即時或完全正確，下單前請以券商為準。</p>`;
    $('#help-body').addEventListener('click', e => { const b = e.target.closest('[data-ht]'); if (b) GUIDE_TASKS[Number(b.dataset.ht)][3](); });
    $('#help-again').addEventListener('click', () => { guideLs('th_seen', ''); guideLs('th_on', '1'); guideWelcome(); });
    $('#help-q').addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase();
      let n = 0;
      $$('#help-body .hp-grp').forEach(g => {
        let k = 0;
        g.querySelectorAll('.hp-def').forEach(d => { const hit = !q || d.textContent.toLowerCase().includes(q); d.hidden = !hit; if (hit) k++; });
        g.hidden = !k; g.open = !!q; n += k;
      });
      $('.hp-none').hidden = n > 0;
    });
  }
  showScreen('screen-help');
  const sc = $('#screen-help .pf-scroll');
  if (where === 'terms') { const el = $('#help-terms'); sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top; }
  else if (!first) sc.scrollTop = 0;
}
$('#btn-help-back').addEventListener('click', () => goHome());
