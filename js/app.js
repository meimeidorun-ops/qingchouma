// ---- State ----
let stockIndex = [];        // full TaiwanStockInfo list
let stockIndexReady = false;
let currentStock = null;    // { stock_id, stock_name }
let charts = { kline: null, inst: null, revenue: null, profit: null, holders: null };
let klineRange = 180;
const KL_ZOOM_BARS = 60;   // K 線預設只顯示最近 60 根（約 3 個月），看起來比較大
let klineFull = false;     // true＝顯示選定區間全部（按了區間按鈕之後）
let instRange = 90;
let branchPeriod = 1;
let marginRange = 180;
let klineData = { price: [], inst: [], holding: [], margin: [] };
let klineOpts = { showInst: true, showBBand: false, indicator: null,
  showMargin: localStorage.getItem('kl_margin') === '1', showHolding: localStorage.getItem('kl_hold') === '1',
  showMaExtra: false, showMain: localStorage.getItem('kl_main') === '1', showPat: localStorage.getItem('kl_pat') === '1' };

// ---- 自訂均線（2026-11-26）：最多 6 條，每條可開關、自訂天數；存 localStorage.kl_ma_cfg ----
const MA_COLORS = ['#f2c744', '#ff8fab', '#7aa2f7', '#3ee6ff', '#b98cff', '#ff9f43'];
const MA_DEFAULT = [{ n: 5, on: 1 }, { n: 10, on: 0 }, { n: 20, on: 1 }, { n: 60, on: 0 }, { n: 120, on: 0 }, { n: 240, on: 0 }];
let maCfg = (() => {
  try {
    const c = JSON.parse(localStorage.getItem('kl_ma_cfg') || 'null');
    if (Array.isArray(c) && c.length === 6) return c;
  } catch (e) {}
  const c = MA_DEFAULT.map(x => ({ ...x }));
  if (localStorage.getItem('kl_ma') === '1') { c[1].on = 1; c[3].on = 1; }  // 舊版「均線+」開著 → MA10、MA60 一起開
  return c;
})();
const maActive = () => maCfg.map((m, i) => ({ n: m.n, on: m.on, color: MA_COLORS[i] })).filter(m => m.on && m.n >= 2);

function openMaSettings() {
  const rows = maCfg.map((m, i) => `<div class="ma-row">
      <label class="ma-on"><input type="checkbox" data-i="${i}" ${m.on ? 'checked' : ''}><span class="dot" style="background:${MA_COLORS[i]}"></span></label>
      <span>MA</span><input class="ma-n" type="number" inputmode="numeric" min="2" max="400" step="1" data-i="${i}" value="${m.n}"><span class="dim">日</span>
    </div>`).join('');
  showModal(`<div class="modal-title">均線設定</div>
    <div class="ma-list">${rows}</div>
    <p class="dim" style="font-size:12px;margin:6px 0 10px">勾選要顯示的線、輸入天數（2～400）。日 K 是「天」，60 分 K 是「60 分鐘根數」，5 分 K 是「5 分鐘根數」。設定會記在這支手機。</p>
    <div style="display:flex;gap:8px">
      <button class="modal-btn" id="ma-reset" style="flex:1;text-align:center">恢復預設</button>
      <button class="modal-btn" id="ma-ok" style="flex:1;text-align:center;color:var(--accent)">套用</button>
    </div>`);
  $('#ma-reset').addEventListener('click', () => { maCfg = MA_DEFAULT.map(x => ({ ...x })); saveMa(); closeModal(); });
  $('#ma-ok').addEventListener('click', () => {
    $$('.ma-list input[type=checkbox]').forEach(el => { maCfg[+el.dataset.i].on = el.checked ? 1 : 0; });
    $$('.ma-list .ma-n').forEach(el => { const v = Math.round(Number(el.value)); if (v >= 2 && v <= 400) maCfg[+el.dataset.i].n = v; });
    saveMa();
    closeModal();
  });
}
function saveMa() {
  try { localStorage.setItem('kl_ma_cfg', JSON.stringify(maCfg)); } catch (e) {}
  // 天數變長（例如 MA240）時要多抓暖身資料 → 重新載入；不然只要重畫
  const need = Math.max(...maActive().map(m => m.n), 0);
  if (klineInterval === '1d' && need * 1.5 > (klineData.warm || 130)) loadKline(); else redrawKline(true);
}
let klineInterval = '1d';
// 2026-12-03 個股週K／月K（許願池 change；同大盤 taiex.js 的做法）：抓約 5 年日K 用 ixAggregate 彙總。
// 均線固定 10／26 週、6／12 月；週月指標另外記（kl_ind_w，預設 MACD），不改日K 的指標；週月不疊法人、主力等每日資料。
const KL_PERIOD = { '1w': { kind: 'w', name: '週', show: 52, ma: [{ n: 10, color: '#f2c744', label: 'MA10週' }, { n: 26, color: '#7aa2f7', label: 'MA26週' }] },
                    '1M': { kind: 'm', name: '月', show: 36, ma: [{ n: 6, color: '#f2c744', label: 'MA6月' }, { n: 12, color: '#7aa2f7', label: 'MA12月' }] } };
const klPeriod = () => KL_PERIOD[klineInterval] || null;
klineOpts.indW = (() => { const v = localStorage.getItem('kl_ind_w'); return v == null ? 'macd' : v; })();
// 2026-12-24：從「月K MACD」選股點進來 → 暫時切 月K＋MACD＋還原權息；不寫 localStorage，離開後照存的設定還原
// 2026-12-25：週K MACD 同樣做法；klTmpSet 傳要暫時切的週期 '1w'／'1M'
let klTmp = null;  // 原本的週期；null＝沒有暫時切換
function klSetInterval(v) {
  klineInterval = v;
  $$('#kline-interval .range-btn').forEach(b => b.classList.toggle('active', b.dataset.interval === v));
  $('#kline-range').style.display = v === '1d' ? '' : 'none';
  klPaintPeriodBar();
}
function klTmpSet(on) {
  if (on && klTmp == null) {
    klTmp = klineInterval;
    klineOpts.indW = 'macd';
    klAdjOn = true;
    klSetInterval(on);
  } else if (on) {
    klSetInterval(on);
  } else if (!on && klTmp != null) {
    const v = klTmp, s = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
    klTmp = null;
    klineOpts.indW = s('kl_ind_w') == null ? 'macd' : s('kl_ind_w');
    klAdjOn = s('kl_adj') === '1';
    klSetInterval(v);
  }
}
const klInd = () => klPeriod() ? (klineOpts.indW || null) : klineOpts.indicator;
// 5 年日K 只放記憶體（每檔約 1,200 根，存手機 localStorage 會很快塞滿），盤中 1 分鐘、盤後 10 分鐘內重用
const klLongCache = new Map();
async function klLongDaily(stock) {
  const c = klLongCache.get(stock.stock_id);
  if (c && Date.now() - c.t < (twMarketOpen() ? 60e3 : 10 * 60e3)) return c.rows;
  let rows = null;
  if (localStorage.getItem('cnyes_off') !== '1') {
    try { rows = await withTodayBar(stock, await cnyesDaily(stock, 1850)); } catch (e) { console.warn('cnyes long daily failed', e); }
  }
  if (!rows || !rows.length) rows = await Api.daily(stock, 1850);
  klLongCache.set(stock.stock_id, { t: Date.now(), rows });
  if (klLongCache.size > 6) klLongCache.delete(klLongCache.keys().next().value);
  return rows;
}
let loadedTabs = { rt: false, kline: false, inst: false, margin: false, branch: false, revenue: false, profit: false, holders: false };

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const nfMemo = {};   // 數字格式物件重複用（每次重建很慢，一張 K 線會用到上千次）
const nfmt = d => nfMemo[d] || (nfMemo[d] = new Intl.NumberFormat('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d }));
function numFmt(n, digits = 0) {
  if (n == null || isNaN(n)) return '—';
  return nfmt(digits).format(Number(n));
}
function pctFmt(n, digits = 2) {
  if (n == null || isNaN(n)) return '—';
  const s = n >= 0 ? '+' : '';
  return `${s}${n.toFixed(digits)}%`;
}
// FinMind financial statement values are in 元; show in 億.
function fmtYi(v) {
  if (v == null || isNaN(v)) return '—';
  const yi = v / 1e8;
  return numFmt(yi, Math.abs(yi) >= 100 ? 0 : 1);
}
// 金額（元）→ 自動用億或萬：1,234 億、12.3 億、0.85 億、320 萬
function fmtMoney(v) {
  if (v == null || isNaN(v)) return '—';
  const a = Math.abs(v), y = v / 1e8;
  return a >= 1e8 ? numFmt(y, a >= 1e10 ? 0 : a >= 1e9 ? 1 : 2) + ' 億' : numFmt(v / 1e4, a >= 1e5 || !a ? 0 : 1) + ' 萬';
}
// 股價：500 元以上最小跳動是 1 元 → 不寫 .00（跟首頁清單同一套）；ref＝看哪個價位決定（漲跌用股價當參考）
function pxFmt(v, ref) { return v == null || isNaN(v) ? '—' : wlFmt(Number(v), Math.abs(ref == null ? v : ref) >= 500); }
// 興櫃（沒有盤中走勢、不能融資融券、沒有法人和分點資料）
function isEmergingStock(id) { const s = stockIndex.find(x => x.stock_id === id); return !!s && s.type === 'emerging'; }
// 顯示使用者自己打的字（清單名稱）前先跳脫，避免 < 之類的字把畫面弄壞
function escHtml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function signClass(n) {
  if (n > 0) return 'up';
  if (n < 0) return 'down';
  return 'flat';
}

// ---- Watchlist (localStorage) ----
function getWatchlist() {
  try { const l = JSON.parse(localStorage.getItem('watchlist') || '[]'); return Array.isArray(l) ? l.filter(s => s && s.stock_id) : []; } catch (e) { return []; }
}
function setWatchlist(list) {
  const v = JSON.stringify(list);
  try { localStorage.setItem('watchlist', v); } catch (e) {
    // 空間滿了：清掉可重抓的快取（FinMind、後端暫存）再寫一次
    try { Object.keys(localStorage).filter(k => /^(fmfb_|bk_)/.test(k)).forEach(k => localStorage.removeItem(k)); localStorage.setItem('watchlist', v); } catch (e2) { console.warn('watchlist save failed', e2); toastWarn('手機瀏覽器的空間滿了，這次的修改沒有存起來'); }
  }
}
function isWatched(stockId) {
  return getWatchlist().some(s => s.stock_id === stockId);
}
// ---- Watchlist groups (自選股清單分頁) ----
// `watchlist` stays the flat master list (what the backend/monitoring agent sees);
// `groups` only decides how it is arranged into named tabs. A stock in >=1 group is
// watched; removing it from its last group removes it everywhere (incl. monitoring).
let groups = null; // [{ id, name, ids: [stock_id] }]
let activeGroupId = localStorage.getItem('active_group');

function loadGroupsLocal() {
  try { const g = JSON.parse(localStorage.getItem('groups') || 'null'), ok = Array.isArray(g) ? g.filter(x => x && x.id && Array.isArray(x.ids)) : []; return ok.length ? ok : null; } catch (e) { return null; }
}

function normalizeGroups() {
  const wl = getWatchlist();
  const wlIds = new Set(wl.map(s => s.stock_id));
  if (!Array.isArray(groups) || !groups.length) groups = [{ id: 'g1', name: '自選股清單1', ids: [] }];
  groups.forEach(g => {
    g.ids = [...new Set((g.ids || []).filter(id => wlIds.has(id)))];
    if (g.pin) { g.pin = g.pin.filter(id => g.ids.includes(id)); if (!g.pin.length) delete g.pin; }  // pin＝釘在最上面的（跟著分頁同步）
  });
  const assigned = new Set(groups.flatMap(g => g.ids));
  groups[0].ids.push(...wl.filter(s => !assigned.has(s.stock_id)).map(s => s.stock_id));
  if (!groups.some(g => g.id === activeGroupId)) activeGroupId = groups[0].id;
}

function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }

// ---- 分頁同步（2026-12-25，v145 重寫）----
// 後端存的是「整份分頁」，後寫的會整個蓋掉先寫的。所以：
//  ① 這次開 App 還沒跟後端對過之前，改了什麼先記在手機（groups_dirty），不送。
//     （原本：新手機剛填好密碼、後端還沒回來就加一檔 → 只有一檔的預設清單蓋掉「定錨」「我的持股」。）
//  ② groups_base＝上次跟後端一致時的樣子。送之前先看後端還是不是這份；別台改過就兩邊合併（mergeGroups），誰的修改都不會不見。
//  ③ 開 App 頭幾秒改的東西也走合併，不會被晚回來的舊資料還原。
let groupsSynced = false, groupsHadLocal = false, groupsSending = false, groupsAgain = false, pushGroupsTimer = null, pushTries = 0;
let syncing = null, syncEdits = null, syncFail = '', syncTries = 0;
const gKey = gs => JSON.stringify((gs || []).map(g => [g.id, g.name, g.ids, g.pin || []]));
function groupsBase() { try { return JSON.parse(lsGet('groups_base')) || []; } catch (e) { return []; } }

function saveGroups(push = true) {
  try {
    localStorage.setItem('groups', JSON.stringify(groups));
    localStorage.setItem('active_group', activeGroupId);
  } catch (e) {  // 空間滿了也不能讓切分頁、加股票整個壞掉
    try { Object.keys(localStorage).filter(k => /^(fmfb_|bk_)/.test(k)).forEach(k => localStorage.removeItem(k)); localStorage.setItem('groups', JSON.stringify(groups)); localStorage.setItem('active_group', activeGroupId); } catch (e2) { console.warn('groups save failed', e2); }
  }
  if (push && isOwner()) {
    lsSet('groups_dirty', '1');  // 還沒送到後端（斷線、送出前就關掉 App）→ 下次開啟會補送
    clearTimeout(pushGroupsTimer);
    pushGroupsTimer = setTimeout(pushGroups, 800);
  }
}
async function pushGroups() {
  if (!isOwner() || !groupsSynced) return;
  if (groupsSending) { groupsAgain = true; return; }
  groupsSending = true;
  try {
    BK.drop('groups');
    const r = await Backend.getGroups();
    if (r && r.groups && r.groups.length && gKey(r.groups) !== gKey(groupsBase())) {
      await syncAll();  // 別台裝置改過：重新對一次（會合併），有需要會自己再送
      if (homeActive()) renderWatchlist();
      return;
    }
    const sent = JSON.stringify(groups);
    await Backend.setGroups(groups);
    lsSet('groups_base', sent);
    pushTries = 0;
    if (JSON.stringify(groups) === sent) lsSet('groups_dirty', null); else groupsAgain = true;
  } catch (e) {
    console.warn('groups sync failed', e);
    if (!pushTries) toastWarn(/密碼/.test(e.message) ? e : '修改先存在這支手機，連上後自動補送');
    if (pushTries++ < 5) { clearTimeout(pushGroupsTimer); pushGroupsTimer = setTimeout(pushGroups, 30000); }
  } finally {
    groupsSending = false;
    if (groupsAgain) { groupsAgain = false; pushGroups(); }
  }
}
// 三方合併。base＝上次一致的、mine＝這台現在的、remote＝後端現在的。
function mergeGroups(base, mine, remote) {
  const J = x => JSON.stringify(x || []);
  const B = new Map(base.map(g => [g.id, g])), M = new Map(mine.map(g => [g.id, g]));
  const ids3 = (b = [], m = [], r = []) => {
    if (J(r) === J(b)) return m.slice();  // 對方沒動 → 用我的（含順序）
    if (J(m) === J(b)) return r.slice();  // 我沒動 → 用對方的
    const same = (p, q) => J(p.filter(x => q.includes(x))) === J(q.filter(x => p.includes(x)));
    if (!same(m, b) && same(r, b)) {  // 我拖過順序、對方只是加減 → 我的順序，扣掉對方刪的、加上對方加的
      const cut = new Set(b.filter(x => !r.includes(x)));
      return [...new Set(m.filter(x => !cut.has(x)).concat(r.filter(x => !b.includes(x))))];
    }
    const del = new Set(b.filter(x => !m.includes(x)));
    return [...new Set(r.filter(x => !del.has(x)).concat(m.filter(x => !b.includes(x))))];  // 都動了 → 對方的，扣掉我刪的、加上我加的
  };
  const out = [];
  remote.forEach(r => {
    const b = B.get(r.id), m = M.get(r.id);
    if (!m) { if (!b) out.push(r); return; }  // 我刪掉的清單不要；對方新增的要
    const g = { id: r.id, name: b && m.name !== b.name ? m.name : r.name, ids: ids3(b && b.ids, m.ids, r.ids) };
    const pin = ids3(b && b.pin, m.pin, r.pin);
    if (pin.length) g.pin = pin;
    out.push(g);
  });
  const R = new Set(remote.map(g => g.id));
  mine.forEach(m => { if (!R.has(m.id) && !B.has(m.id)) out.push(m); });  // 我新增的清單
  return out.length ? out : mine;
}
function applyRemoteGroups(remote) {
  const dirty = lsGet('groups_dirty') === '1';
  if (!remote || !remote.length) {
    // 後端沒有分頁資料：只有「這台本來就有自己的分頁」才往上送，避免後端一時出錯時用預設空清單蓋掉
    normalizeGroups();
    saveGroups(groupsHadLocal || dirty);
    return;
  }
  const old = new Map(groups.map(g => [g.id, g]));
  const next = dirty ? mergeGroups(groupsBase(), groups, remote) : JSON.parse(JSON.stringify(remote));
  // 沿用原本的物件：開著的選單、「復原」按鈕手上拿的還是同一份
  groups = next.map(g => { const o = old.get(g.id); if (!o || o === g) return g; delete o.pin; return Object.assign(o, g); });
  normalizeGroups();
  lsSet('groups_base', JSON.stringify(remote));
  if (!dirty || gKey(groups) === gKey(remote)) { lsSet('groups_dirty', null); saveGroups(false); } else saveGroups(true);
}
// 跟後端對一次：先清單（有哪些股票）、後分頁（怎麼分）。清單沒抓到就不套用分頁，不然股票會全部被當成「不在清單」剪掉。
function syncAll() {
  if (syncing) return syncing;
  syncing = (async () => {
    const edits = syncEdits = { add: new Set(), remove: new Set() };  // 等後端的這幾秒裡加的、刪的
    BK.drop('list'); BK.drop('groups');  // 一定要後端最新的一份
    try {
      const groupsP = Backend.getGroups();
      groupsP.catch(() => {});
      await syncWatchlistFromBackend(edits);
      const r = await groupsP;
      applyRemoteGroups(r && r.groups);
      groupsSynced = true;
    } finally { syncEdits = null; }
  })();
  return syncing.finally(() => { syncing = null; });
}
async function syncNow() {
  try { await syncAll(); syncFail = ''; } catch (e) {
    console.warn('sync failed', e);
    const pw = /密碼|invalid token/i.test(e.message);
    if (!syncFail) toastWarn(pw ? '擁有者密碼不正確，清單沒有同步。請到「更多 → 設定」重新填' : getWatchlist().length ? '清單還沒跟雲端同步，稍後自動再試' : e);
    syncFail = pw ? '擁有者密碼不正確' : errText(e);
    if (!pw && syncTries++ < 5) setTimeout(() => { if (!groupsSynced) syncNow(); }, 20000);
  }
  if (homeActive()) renderWatchlist();
}

function activeGroup() { return groups.find(g => g.id === activeGroupId) || groups[0]; }

// 同一檔的新增／刪除照順序送（同時送的話，慢的新增可能比刪除晚寫進後端 → 刪掉的又跑回來）
const wlQueue = new Map();
function wlSend(id, fn) {
  const p = (wlQueue.get(id) || Promise.resolve()).then(fn);
  wlQueue.set(id, p.catch(() => {}));
  return p;
}
const undoHold = new Map();  // 代號 → 計時器：移除後還在等「復原」的，時間到才通知後端；同步時不可以搶先刪
function markAdded(id) {  // 加進自選（含復原、匯入）：取消還沒送出去的刪除
  clearTimeout(undoHold.get(id)); undoHold.delete(id);
  pendSet('remove', id, false);
  pendSet('add', id, true);
}
function addToGroup(stock, groupId, at) {
  const list = getWatchlist();
  if (!list.some(s => s.stock_id === stock.stock_id)) {
    list.push({ stock_id: stock.stock_id, stock_name: stock.stock_name });
    setWatchlist(list);
    markAdded(stock.stock_id);
    wlSend(stock.stock_id, () => Backend.upsert(stock)).then(() => pendSet('add', stock.stock_id, false))
      .catch(e => { console.warn('backend upsert failed', e); toastWarn(e); });
  }
  const g = groups.find(x => x.id === groupId);
  if (g && !g.ids.includes(stock.stock_id)) g.ids.splice(at == null ? g.ids.length : at, 0, stock.stock_id);
  saveGroups();
}

// wait＝幾毫秒後才通知後端刪除（畫面上先移除）。這段時間按「復原」，後端那一列（含預估 EPS）就完全沒動過。
function removeFromGroup(stockId, groupId, wait = 0) {
  const g = groups.find(x => x.id === groupId);
  if (g) { g.ids = g.ids.filter(id => id !== stockId); if (g.pin) g.pin = g.pin.filter(id => id !== stockId); }
  if (!groups.some(x => x.ids.includes(stockId))) {
    setWatchlist(getWatchlist().filter(s => s.stock_id !== stockId));
    pendSet('add', stockId, false);
    pendSet('remove', stockId, true);  // 等待中就關掉 App：下次開啟會補刪
    const send = () => {
      undoHold.delete(stockId);
      if (isWatched(stockId)) return;  // 已經復原
      wlSend(stockId, () => Backend.remove(stockId)).then(() => pendSet('remove', stockId, false))
        .catch(e => { console.warn('backend remove failed', e); toastWarn(e); });
    };
    clearTimeout(undoHold.get(stockId)); undoHold.delete(stockId);
    if (wait) undoHold.set(stockId, setTimeout(send, wait)); else send();
  }
  saveGroups();
}

function refreshStar() {
  if (!currentStock) return;
  const watched = isWatched(currentStock.stock_id);
  $('#btn-star').textContent = watched ? '★' : '☆';
  $('#btn-star').classList.toggle('active', watched);
}

// 2026-10-14：非同步載入的「號碼牌」。快速換股票／換期間／換頁時，晚回來的舊請求不可以蓋掉新的畫面
// （原本法人頁沒防護，會出現上一檔的法人；K 線換週期時舊的日K 可能蓋掉 60 分）。
const tabSeq = {};
function tabTicket(k) { return (tabSeq[k] = (tabSeq[k] || 0) + 1); }
function tabLive(k, t, stock) { return tabSeq[k] === t && (stock === undefined || stock === currentStock); }
let modalBack = null;  // 彈窗第二層的「返回上一層」；開新彈窗或關掉就清掉
let modalAt = 0;     // 什麼時候打開的：剛打開 0.4 秒內點到背景不關（連點兩下時第二下會落在背景）
let modalSeq = 0;  // 每開一次彈窗 +1；彈窗內容晚回來時比對，避免蓋掉後來開的彈窗

function showModal(html) {
  modalSeq++;
  if (!$('#modal').classList.contains('active')) modalAt = Date.now();
  modalBack = null;
  $('#modal-card').innerHTML = html;
  $('#modal-card').scrollTop = 0;
  $('#modal').classList.add('active');
  if ($('#toast')) $('#toast').classList.remove('show');
}
function closeModal() {
  const f = document.activeElement;
  if (f && f.closest && f.closest('#modal')) f.blur();  // 收鍵盤
  $('#modal').classList.remove('active');
  modalBack = null;
}

// 錯誤訊息改成看得懂的話（原本直接顯示 Failed to fetch、HTTP 503）
function errText(e) {
  const m = String((e && e.message) || e || '');
  if (/failed to fetch|networkerror|load failed|network/i.test(m)) return '網路不穩';
  if (/timeout|逾時|abort/i.test(m)) return '等太久沒有回應';
  if (/HTTP 5|HTTP 429|Unexpected|JSON/i.test(m)) return '資料來源暫時忙不過來';
  if (/HTTP 4/i.test(m)) return '資料來源沒有回應';
  return m || '原因不明';
}
// 把橫向捲動列裡的某個按鈕捲到中間（只捲那一列，不會動到整頁）
function scrollTabIntoView(el) {
  const box = el && el.parentElement;
  if (!box) return;
  const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
  box.scrollTo({ left: box.scrollLeft + a.left - b.left - (b.width - a.width) / 2 });
}
document.body.classList.add(isOwner() ? 'owner' : 'guest');  // 擁有者才有的區塊用 .owner-only

// 把股票移出「最後一個」清單＝從自選刪除，擁有者的後端會整列刪掉（預估 EPS 也一起）。
// 2026-12-25（v145）：改成一次可以移除很多檔（編輯模式）。只有「填過預估 EPS、而且這是最後一個清單」才先問；
// 其他直接移除，下方 6 秒內可以「復原」（後端 6.5 秒後才真的刪）。done(true/false)＝有沒有移除。
function epsSaved(id) {
  if (!isOwner()) return false;
  const m = wlEpsMap(), s = m && m.get(id);
  return !m || !!(s && [s.epsA, s.epsB, s.eps2026, s.eps2027].some(v => v != null && v !== ''));  // 還沒讀到後端清單：當成有
}
function dropStocks(list, groupId, done = () => {}) {
  const isLast = s => !groups.some(x => x.id !== groupId && x.ids.includes(s.stock_id));
  const eps = list.filter(s => isLast(s) && epsSaved(s.stock_id));
  const nm = a => a.length > 1 ? `${a.length} 檔` : a[0].stock_name;
  const go = () => {
    const g = groups.find(x => x.id === groupId);
    if (!g) { toastWarn('這個清單已經在別的裝置刪掉了'); done(false); return; }
    const was = list.map(s => [s, g.ids.indexOf(s.stock_id), !!(g.pin && g.pin.includes(s.stock_id))]).filter(x => x[1] >= 0).sort((x, y) => x[1] - y[1]);
    list.forEach(s => removeFromGroup(s.stock_id, groupId, 6500));
    toastOk(`已從「${g.name}」移除 ${nm(list)}`, () => { putBack(was, groupId); wlRepaint(); });
    wlRepaint();
    done(true);
  };
  if (!eps.length) { go(); return; }
  askSheet({ title: `從自選移除 ${nm(list)}？`, ok: '移除', danger: true, onOk: go, onCancel: () => done(false),
    text: list.length > 1 ? `其中 ${eps.length} 檔沒有放在別的清單，填過的預估 EPS 會一起刪掉。` : '它沒有放在別的清單，填過的預估 EPS 會一起刪掉。' });
}
// 把移除的放回原來的位置（was：[股票, 第幾個, 有沒有釘選]）
function putBack(was, groupId) {
  was.forEach(([s, i, pin]) => {
    undoRemove(s, groupId, i);
    const g = groups.find(x => x.id === groupId);
    if (g && pin) g.pin = [...new Set((g.pin || []).concat(s.stock_id))];
  });
  saveGroups();
}
// 清單內容變了：正在看的畫面（清單、搜尋結果的 ☆、個股頁的星星和勾選）一起更新
function wlRepaint() {
  refreshStar();
  $$('#modal.active input[data-g]').forEach(cb => { const g = groups.find(x => x.id === cb.dataset.g); cb.checked = !!g && g.ids.includes(cb.dataset.s); });
  $$('#search-results.active .search-result-item').forEach(el => { const on = activeGroup().ids.includes(el.dataset.id), st = el.querySelector('.sr-star'); st.textContent = on ? '★' : '☆'; st.classList.toggle('on', on); });
  if (homeActive()) renderWatchlist();
}
// 復原移除：後端還沒刪 → 只把本機放回去；已經刪了（超過時間）→ 重新加一筆
function undoRemove(stock, groupId, at) {
  if (!isWatched(stock.stock_id) && pendRead('remove').has(stock.stock_id)) {
    setWatchlist(getWatchlist().concat({ stock_id: stock.stock_id, stock_name: stock.stock_name }));
    clearTimeout(undoHold.get(stock.stock_id)); undoHold.delete(stock.stock_id);
    pendSet('remove', stock.stock_id, false);
    if (syncEdits) { syncEdits.add.add(stock.stock_id); syncEdits.remove.delete(stock.stock_id); }
  }
  addToGroup(stock, groupId, at);
}

function openGroupPicker(stock) {
  const rows = groups.map(g => `
    <label class="pick-row"><input type="checkbox" data-g="${g.id}" data-s="${escHtml(stock.stock_id)}" ${g.ids.includes(stock.stock_id) ? 'checked' : ''}>${escHtml(g.name)}</label>
  `).join('');
  showModal(`<div class="sh-hd"><b>${escHtml(stock.stock_name)}</b><button type="button" id="pick-done">完成</button></div>
    <div class="sh-g">放在哪些清單</div><div class="sh-list">${rows}</div>
    ${groups.length < 10 ? `<div class="sh-list"><button type="button" class="sh-row" id="pick-new">${icon('plus')}新增清單</button></div>` : '<span id="pick-new"></span>'}`);
  $$('#modal-card input[data-g]').forEach(cb => {
    cb.addEventListener('change', () => {
      if (cb.checked) addToGroup(stock, cb.dataset.g);
      else dropStocks([stock], cb.dataset.g, ok => { if (!ok) openGroupPicker(stock); });
      refreshStar();
      if (homeActive()) renderWatchlist();
    });
  });
  $('#pick-done').addEventListener('click', closeModal);
  $('#pick-new').addEventListener('click', () => newGroup(g => { addToGroup(stock, g.id); refreshStar(); renderWatchlist(); toastOk(`已加入「${g.name}」：${stock.stock_name}`); }));
}

function onStarClick() {
  if (!currentStock) return;
  if (groups.length === 1) {
    if (isWatched(currentStock.stock_id)) dropStocks([currentStock], groups[0].id);
    else { addToGroup(currentStock, groups[0].id); toastOk(`已把 ${currentStock.stock_name} 加入自選`); }
    refreshStar();
    return;
  }
  if (!isWatched(currentStock.stock_id)) addToGroup(currentStock, activeGroup().id);
  refreshStar();
  openGroupPicker(currentStock);
}

function openGroupMenu() {
  const g = activeGroup(), n = g.ids.length;
  const rest = groups.find(x => x !== g);
  showModal(`<div class="sh-hd"><b>${escHtml(g.name)}</b><span>${n} 檔</span></div>
    <div class="sh-list">
      <button type="button" class="sh-row" data-gm="edit" ${n ? '' : 'disabled'}>${icon('edit')}編輯股票<small>排順序、移除、放到別的清單</small></button>
      <button type="button" class="sh-row" data-gm="name">${icon('pen')}改清單名稱</button>
      ${rest ? `<button type="button" class="sh-row red" data-gm="del">${icon('trash')}刪除這個清單</button>` : ''}
    </div>
    ${groups.length < 10 ? `<div class="sh-list"><button type="button" class="sh-row" data-gm="new">${icon('plus')}新增清單</button></div>` : '<p class="sh-note">最多 10 個清單。</p>'}`);
  $$('#modal-card [data-gm]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.gm;
    if (k === 'edit') { closeModal(); wlEditOpen(); }
    if (k === 'new') newGroup();
    if (k === 'name') askName({ title: '改清單名稱', value: g.name, ok: '儲存', skip: g, onOk: v => { g.name = v; saveGroups(); renderWatchlist(); } });
    if (k === 'del') askSheet({ title: `刪除「${g.name}」？`, ok: '刪除', danger: true,
      text: n ? `股票不會不見：沒有放在別處的，會移到「${rest.name}」。` : '這個清單是空的。',
      onOk: () => {
        const others = groups.filter(x => x !== g), stay = new Set(others.flatMap(x => x.ids));
        others[0].ids.push(...g.ids.filter(id => !stay.has(id)));
        groups = others;
        activeGroupId = others[0].id;
        saveGroups();
        renderWatchlist();
      } });
  }));
}
function newGroup(then) {
  askName({ title: '新增清單', value: '', ok: '建立', onOk: v => {
    const ng = { id: `g${Date.now().toString(36)}`, name: v, ids: [] };
    groups.push(ng);
    if (!then) wlLeaveTab();
    if (!then) activeGroupId = ng.id;
    saveGroups();
    if (then) then(ng); else renderWatchlist();
  } });
}

// 每個清單各自記：排序（s）、代號旁邊顯示什麼（x）。沒選過的用以前的設定當預設
let wlOpts = (() => { try { return JSON.parse(localStorage.getItem('wl_opts') || '{}') || {}; } catch (e) { return {}; } })();
function wlOpt(k, v, gid = activeGroupId) {
  const o = wlOpts[gid] || {};
  if (v === undefined) return o[k];
  if (v === null) delete o[k]; else o[k] = v;  // null＝回到沒選過
  wlOpts[gid] = o;
  lsSet('wl_opts', JSON.stringify(wlOpts));
}
const wlScroll = {};  // 每個清單捲到哪裡（切回來時還在原本的位置）
function wlLeaveTab() { wlScroll[activeGroupId] = $('#wl-scroll').scrollTop; if (typeof wlFilterClear === 'function') wlFilterClear(); }
function wlOpenTab(id) {
  const sc = $('#wl-scroll');
  if (id === activeGroupId) { sc.scrollTo({ top: 0, behavior: 'smooth' }); return; }  // 點目前這個分頁＝回到最上面
  wlLeaveTab();
  activeGroupId = id;
  saveGroups(false);
  renderWatchlist();
}

function renderGroupTabs() {
  const box = $('#group-tabs'), sig = JSON.stringify(groups.map(g => [g.id, g.name]));
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = groups.map(g => `<button type="button" class="group-tab" data-g="${g.id}"><span>${escHtml(g.name)}</span></button>`).join('');
    $$('#group-tabs .group-tab').forEach(b => b.addEventListener('click', () => wlOpenTab(b.dataset.g)));
    box.dataset.on = '';
  }
  if (box.dataset.on === activeGroupId) return;
  box.dataset.on = activeGroupId;
  $$('#group-tabs .group-tab').forEach(b => { b.classList.toggle('active', b.dataset.g === activeGroupId); if (b.dataset.g === activeGroupId) scrollTabIntoView(b); });
}

// 畫面下方短暫提示，幾秒後消失。toastWarn＝出錯（寫入失敗、沒設密碼…）；toastOk＝完成了，可帶「復原」
function toastShow(text, kind, undo) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.className = `toast ${kind}`;
  t.textContent = text;
  if (undo) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-undo'; b.textContent = '復原';
    b.addEventListener('click', () => { t.classList.remove('show'); undo(); });
    t.appendChild(b);
  }
  void t.offsetWidth;  // 讓淡入動畫每次都會跑
  t.classList.add('show');
  clearTimeout(toastWarn.timer);
  toastWarn.timer = setTimeout(() => t.classList.remove('show'), undo ? 6000 : kind === 'warn' ? 4000 : 2200);
}
function toastWarn(e) { toastShow(e instanceof Error ? errText(e) : String(e), 'warn'); }
function toastOk(msg, undo) { toastShow(msg, 'ok', undo); }

// ---- 還沒成功送到後端的新增/刪除（離線或後端出錯時暫存，下次同步重送）----
// 2026-10-03：原本同步會把「本機有、後端沒有」的股票一律推回後端，結果在 A 裝置刪掉的股票會被 B 裝置加回來。
// 改成「後端為準」：只有這台自己新增、還沒送成功的（pending add）才會推上去；這台刪除還沒送成功的（pending remove）會重送刪除。
// 清掉本機的擁有者資料（清單、分頁、待同步、後端快取）
function wipeOwnerLocal() {
  // 2026-10-14：持股暫存（portfolio_cache／portfolio_quotes）也要清，不然切回訪客打開 💼 還看得到上次的持股
  ['watchlist', 'groups', 'groups_dirty', 'groups_base', 'wl_opts', 'active_group', 'wl_pending_add', 'wl_pending_remove', 'portfolio_cache', 'portfolio_quotes'].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
  ['list', 'groups', 'scores', 'portfolio'].forEach(k => BK.drop(k));
}
function pendRead(kind) {
  try { return new Set(JSON.parse(localStorage.getItem('wl_pending_' + kind) || '[]')); } catch (e) { return new Set(); }
}
function pendSet(kind, id, on) {
  if (!isOwner()) return;  // 訪客不累積「待同步」（之後填了密碼也不會把訪客清單推上後端）
  if (on && syncEdits) { syncEdits[kind].add(id); syncEdits[kind === 'add' ? 'remove' : 'add'].delete(id); }
  const s = pendRead(kind);
  if (on) s.add(id); else s.delete(id);
  try { localStorage.setItem('wl_pending_' + kind, JSON.stringify([...s])); } catch (e) {}
}

// 後端清單為準同步到本機（新裝置/新網址也會拿到同一份）。
async function syncWatchlistFromBackend(edits) {
  const add0 = pendRead('add'), rem0 = pendRead('remove');  // 等的時候剛好送完的，也還不在這份後端清單裡
  const remote = await Backend.list();  // Apps Script，2～14 秒
  const local = getWatchlist();
  if (!Array.isArray(remote) || (!remote.length && local.some(s => !add0.has(s.stock_id) && !edits.add.has(s.stock_id)))) throw new Error('JSON empty list');  // 後端一時出錯回空的：不能當成全部被刪掉
  const remoteIds = new Set(remote.map(s => s.stock_id));
  const localIds = new Set(local.map(s => s.stock_id));
  const pRem = pendRead('remove'), pAdd = new Set([...pendRead('add'), ...[...add0].filter(id => localIds.has(id))]), gone = new Set([...rem0, ...pRem]);

  // edits：這份後端清單送出之後才加的／刪的（可能已經寫進後端，但不在這份裡），不能被它還原
  const merged = [
    ...local.filter(s => remoteIds.has(s.stock_id) || pAdd.has(s.stock_id) || edits.add.has(s.stock_id)),
    ...remote.filter(s => !localIds.has(s.stock_id) && !gone.has(s.stock_id) && !edits.remove.has(s.stock_id))
      .map(s => ({ stock_id: s.stock_id, stock_name: s.stock_name })),
  ];
  // 重送還沒成功的新增 / 刪除
  const toAdd = local.filter(s => pAdd.has(s.stock_id) && !remoteIds.has(s.stock_id) && !edits.add.has(s.stock_id));
  if (toAdd.length) {
    await ensureStockIndex();  // 要知道上市還是上櫃
    Backend.bulkUpsert(toAdd.map(s => ({ stock_id: s.stock_id, stock_name: s.stock_name, market: marketFor(s.stock_id) })))
      .then(() => toAdd.forEach(s => pendSet('add', s.stock_id, false)))
      .catch(e => console.warn('backend bulkUpsert failed', e));
  }
  pAdd.forEach(id => { if (remoteIds.has(id)) pendSet('add', id, false); });
  pRem.forEach(id => {
    if (edits.remove.has(id) || undoHold.has(id)) return;  // 剛刪的，還在等「復原」那幾秒，時間到會自己送
    if (!remoteIds.has(id)) { pendSet('remove', id, false); return; }
    wlSend(id, () => Backend.remove(id)).then(() => pendSet('remove', id, false)).catch(e => console.warn('backend remove failed', e));
  });
  const changed = merged.map(s => s.stock_id).join() !== local.map(s => s.stock_id).join();
  if (changed) setWatchlist(merged);
  return changed;
}

// ---- Navigation ----
function showScreen(id) {
  $$('.screen').forEach(s => s.classList.remove('active'));
  $(`#${id}`).classList.add('active');
}

let rtTimer = null;
let rtHandle = null;
let navStocks = []; // the list the user opened this stock from (◀ ▶ walk through it)
let wantTab = '';   // 使用者想看的頁籤：遇到 ETF 沒有「營收」先退回即時，下一檔有就切回來

// 2026-12-25（v146）：從個股頁裡再點進別檔（同業、ETF 成分股、分點買賣的股票）→ 按 ‹ 回到原本那檔、原本的頁籤和位置
// （原本直接跳回首頁或排行）。navNow＝目前這檔打開時的上一檔／下一檔清單（同業那邊會先換掉 navStocks）
let stockStack = [], navNow = [];
$('#btn-back').addEventListener('click', e => {  // 要第一個掛上（排行、雷達、報告等各檔也會攔）
  const p = stockStack.pop();
  if (!p) return;
  e.stopImmediatePropagation();
  navStocks = p.nav;
  if (p.jump) document.querySelector(`.tab-btn[data-tab="${p.tab}"]`).click();
  else openStock(p.stock, { keepTab: p.tab, klTmp: p.klTmp, step: true });
  restoreTop(p.top);
  if (p.co) openCompany(p.stock, p.co);  // 從公司介紹點出去的 → 面板重開、停在原本看到的位置
}, true);
// 同一檔裡從連結跳到別的頁籤（獲利 →「跟同業一檔一檔比」）：按 ‹ 回原本那頁；之後自己換頁籤或換股就不算
function jumpTab(tab) {
  const b = document.querySelector(`.tab-btn[data-tab="${tab}"]`), cur = $('.tab-btn.active');
  if (!b || b.hidden || !cur) return false;
  stockStack.push({ stock: currentStock, nav: navNow, tab: cur.dataset.tab, top: $('.tab-content').scrollTop, jump: true });
  b.click();
  return true;
}
const dropJump = () => { stockStack = stockStack.filter(p => !p.jump); };
// 換了內容之後停在同一個捲動位置；新資料還沒到時頁面會變短，先把高度撐住
function restoreTop(top, h) {
  const tc = $('.tab-content'), p = document.querySelector('.tab-pane.active');
  if (!(top > 0) || !p) return;
  p.style.minHeight = `${Math.max(h || 0, top + tc.clientHeight)}px`;
  tc.scrollTop = top;
  clearTimeout(p._hold);
  p._hold = setTimeout(() => { p.style.minHeight = ''; }, 5000);
}

function updateNavButtons() {
  const idx = currentStock ? navStocks.findIndex(s => s.stock_id === currentStock.stock_id) : -1;
  const ok = idx >= 0 && navStocks.length > 1;
  $('#dh-nav').hidden = !ok;  // 沒有上一檔／下一檔可以翻（例如從搜尋進來）就不佔位置
}

function stepStock(delta) {
  const idx = navStocks.findIndex(s => s.stock_id === currentStock.stock_id);
  if (idx < 0 || navStocks.length < 2) return;
  const next = navStocks[(idx + delta + navStocks.length) % navStocks.length];
  dropJump();
  // 2026-11-22：上一檔／下一檔停在原本的頁籤（例如在「獲利」看完換下一檔還是「獲利」）
  const cur = ($('.tab-btn.active') || {}).dataset, tc = $('.tab-content'), top = tc.scrollTop;
  const stay = $('#pane-' + (cur && cur.tab));
  const holdH = stay ? stay.scrollHeight : 0;
  openStock({ stock_id: next.stock_id, stock_name: next.stock_name }, { keepTab: wantTab || (cur && cur.tab), klTmp: klTmp != null && klineInterval, step: true });
  // 捲到一半換下一檔（例如一檔一檔看「籌碼總覽」）→ 停在同一個位置
  if (stay && stay.classList.contains('active')) restoreTop(top, holdH);
}

function stopRtTimer() {
  clearInterval(rtTimer);
  rtTimer = null;
}

function goHome() {
  stopRtTimer();
  if ($('#screen-home').classList.contains('search-open')) $('#search-cancel').click();
  showScreen('screen-home');
  renderWatchlist();
}

async function openStock(stock, opts = {}) {
  if (!opts.step) {
    if (!$('#screen-detail').classList.contains('active')) stockStack = [];
    else if (currentStock && currentStock.stock_id !== stock.stock_id) {
      stockStack.push({ stock: currentStock, nav: navNow, tab: ($('.tab-btn.active') || { dataset: {} }).dataset.tab, top: $('.tab-content').scrollTop, klTmp: klTmp != null && klineInterval });
      if (stockStack.length > 20) stockStack.shift();
    }
  }
  currentStock = stock;
  klTmpSet(opts.klTmp);
  if (!navStocks.some(s => s.stock_id === stock.stock_id)) navStocks = homeActive() && wlRendered.some(s => s.stock_id === stock.stock_id) ? wlShown() : [];
  navNow = navStocks;
  updateNavButtons();
  showScreen('screen-detail');
  $('.tab-content').scrollTop = 0;
  $$('.tab-pane').forEach(p => { p.style.minHeight = ''; });
  if (!opts.keepTab) wantTab = '';
  klineData = { price: [], inst: [], holding: [], margin: [] };
  // 上一檔的數字先清掉（原本停在別的頁籤換股，切回「即時」「K 線」會先看到上一檔的開高低、圖例）
  ['#rt-stats', '#rt-note', '#rt-book', '#kl-info', '#kl-vp', '#kl-legend'].forEach(s => { $(s).innerHTML = ''; });
  rtDone = '';
  if (window.dtCardReset) setTimeout(dtCardReset, 0);
  $('#dt-name').textContent = stock.stock_name;
  $('#dt-name').classList.toggle('long', String(stock.stock_name).length > (navStocks.length > 1 ? 6 : 10));
  const at = navStocks.findIndex(s => s.stock_id === stock.stock_id);
  $('#dt-code').innerHTML = `<b>${mkEsc(stock.stock_id)}</b>${isEmergingStock(stock.stock_id) ? '<b>興櫃</b>' : ''}${navStocks.length > 1 ? `<i>${at + 1}/${navStocks.length}</i>` : ''}`;
  $('#dq-price').textContent = '—';
  $('#dq-price').className = 'dq-price';
  $('#dq-change').textContent = '載入中…';
  hdrPx = { id: '', v: null };
  $('#dq-change').className = 'dq-change';
  refreshStar();

  loadedTabs = { ov: false, forum: false, gift: false, rt: false, kline: false, inst: false, margin: false, branch: false, revenue: false, profit: false, div: false, holders: false, etf: false, news: false };
  // ETF：顯示「ETF」頁籤（折溢價、規模、申購贖回），藏起營收／獲利（ETF 沒有）
  const etfStock = /^00/.test(stock.stock_id);
  $$('.tab-btn[data-tab="etf"]').forEach(b => { b.hidden = !etfStock; });
  // 股利頁籤：ETF 也顯示（12/04 許願池：下次除息、填息、歷年配息），ETF 頁籤底部只留入口
  $$('.tab-btn[data-tab="revenue"], .tab-btn[data-tab="profit"]').forEach(b => { b.hidden = etfStock; });
  $$('.tab-btn[data-tab="div"]').forEach(b => { b.hidden = false; });
  // 2027-01-01（v156）：第一頁＝「總覽」；ETF 沒有總覽和紀念品，第一頁是「即時」
  $$('.tab-btn[data-tab="ov"], .tab-btn[data-tab="gift"]').forEach(b => { b.hidden = etfStock; });
  // 換股票時要停在原本的頁籤（這一檔有這個頁籤才行，例如 ETF 沒有「獲利」）
  if (opts.keepTab) wantTab = opts.keepTab;
  const kb = opts.keepTab && document.querySelector(`.tab-btn[data-tab="${opts.keepTab}"]`);
  const tab0 = kb && !kb.hidden ? opts.keepTab : etfStock ? 'rt' : 'ov';
  $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab0));
  $$('.tab-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${tab0}`));
  rtHandle = null;

  stopRtTimer();
  let klineTick = 0;
  rtTimer = setInterval(() => {
    if (document.hidden) return;
    const open = twMarketOpen();
    if ($('#pane-rt').classList.contains('active')) {
      if (!open && Date.now() - rtLastLoad < 120e3) return;
      loadRealtime(true);
      return;
    }
    // 2026-10-13：不管停在哪個頁籤（法人、資券、分點…），盤中右上角股價都每 15 秒更新
    if (open) refreshHeaderQuote();
    // K 線頁：盤中每 60 秒自動更新（日K 最後一根、5分/60分）
    // 2026-12-11：手指按著／剛拖完十字線（30 秒內）先不重畫，免得拖到一半整張圖重建
    const klBox = $('#chart-kline');
    if ($('#pane-kline').classList.contains('active') && open && !(klBox && klBox._qcHold && klBox._qcHold()) && ++klineTick % 4 === 0) loadKline(true);
  }, 15000);

  paintDetailScore(stock);
  scrollTabIntoView($('.tab-btn.active'));
  if (tab0 !== 'rt') {
    loadedTabs[tab0] = true;
    // 右上角股價（即時頁沒開，所以單獨抓）；抓不到就用全市場收盤檔
    refreshHeaderQuote().then(async () => {
      if ($('#dq-price').textContent !== '—' || typeof Mk === 'undefined') return;
      try {
        const d = (await Mk.dayMap()).get(stock.stock_id);
        if (d && d.close != null && currentStock === stock && $('#dq-price').textContent === '—') {
          const prev = d.pct != null ? d.close / (1 + d.pct / 100) : d.close;
          applyHeaderQuote(d.close, d.close - prev, d.pct || 0);
        }
      } catch (e) {}
    });
    TAB_LOADERS[tab0]();
    prefetchStock(stock);
    return;
  }
  await loadRealtime();
  loadedTabs.rt = true;
  prefetchStock(stock);
}

// 抓本站的靜態 JSON（wb/、mk/）：失敗（網路瞬斷、部署更新中、拿到的不是 JSON）就等 1.5 秒換個網址參數再試一次。找不到檔案回 null。
async function fetchJsonRetry(path) {
  let err;
  for (let k = 0; k < 2; k++) {
    try {
      const res = await fetchT(`${path}?t=${Math.floor(Date.now() / 6e5)}${k ? '_' + Date.now() : ''}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) { err = e; await new Promise(r => setTimeout(r, 1500)); }
  }
  throw new Error(/JSON|token/i.test(err.message) ? '資料檔更新中，請稍後再試' : err.message === 'Failed to fetch' ? '網路連線不穩' : err.message);
}

// 個股頁右上角股價：只抓這一檔的即時報價（不重畫走勢圖）
async function refreshHeaderQuote() {
  const stock = currentStock;
  if (!stock) return;
  try {
    const q = (await Backend.quoteFresh([stock], true))[stock.stock_id];
    if (stock === currentStock && q && q.price != null) applyHeaderQuote(q.price, q.change, q.changePercent);
  } catch (e) {}
}

// 個股頁標題下方：評分＋訊號（自選股用後端評分；其他股票用全市場評分 mk/scores.json；點一下看細項）
async function paintDetailScore(stock) {
  const box = $('#dt-score');
  box.hidden = true;
  if (typeof paintDetailTemp === 'function') paintDetailTemp(stock);
  if (typeof paintDetailFlags === 'function') paintDetailFlags(stock);
  if (typeof paintChipSummary === 'function') paintChipSummary(stock);
  if (typeof paintInsight === 'function') paintInsight(stock);
  if (typeof paintPeers === 'function') paintPeers(stock);
  if (typeof paintPeNow === 'function') paintPeNow(stock);
  let it = scoreMap.get(stock.stock_id);
  if (!it) {
    try { const d = await Backend.scores(); scoreMap = new Map((d && d.items || []).map(x => [x.id, scoreModeItem(x)])); } catch (e) {}
    it = scoreMap.get(stock.stock_id);
  }
  if (!it) { if (currentStock === stock && typeof mkPaintDetailScore === 'function') mkPaintDetailScore(stock); return; }
  if (currentStock !== stock) return;
  const sigs = (it.signals || []).slice().sort((a, b) => (b.level === 'warn') - (a.level === 'warn'));
  box.innerHTML = `<span class="sc-badge has ${scoreClass(it.score)}">${it.score ?? '—'}</span><span class="dt-score-lbl">評分</span>` +
    sigs.map(s => `<span class="sc-sig ${s.level}">${sigShort(s)}</span>`).join('') + '<span class="dt-score-more">細項 ›</span>';
  box.onclick = () => openScoreDetail(stock.stock_id);
  box.hidden = false;
}

// 看「即時」的同時，背景先把其他頁籤的資料抓好存進快取，切頁籤時幾乎不用等。
// FinMind 很快、先平行抓；Apps Script 同時太多請求會互相拖慢，所以日K→分點依序抓。
function prefetchStock(stock) {
  setTimeout(() => {
    if (currentStock !== stock) return;
    const quiet = p => p && p.catch && p.catch(() => {});
    quiet(Api.institutional(stock.stock_id, klineRange));
    quiet(Api.institutional(stock.stock_id, instRange));
    quiet(Api.monthRevenue(stock.stock_id, 36));
    quiet(Api.financials(stock.stock_id, 3));
    quiet(Api.daily(stock, klineRange).catch(() => {})
      .then(() => currentStock === stock && Backend.branch(stock.stock_id, branchPeriod)).catch(() => {})
      // 大戶（集保）走 Apps Script 很慢（25～60 秒），一次只能處理幾個 → 停在這一檔 6 秒以上才先抓，連續翻股票時不要塞爆後端
      .then(() => new Promise(r => setTimeout(r, 6000)))
      .then(() => currentStock === stock && !isEmergingStock(stock.stock_id) && Backend.holders(stock.stock_id, 26)));
  }, 800);
}

// 用箭頭函式包起來：各頁籤的 load 函式在 tab-*.js（比 app.js 晚載入），要到點擊時才去找。
const TAB_LOADERS = {
  rt: () => loadRealtime(true), kline: () => loadKline(), inst: () => loadInstitutional(), margin: () => loadMargin(),
  branch: () => loadBranch(), revenue: () => loadRevenue(), profit: () => loadProfit(), div: () => loadDivTab(), holders: () => loadHolders(),
  etf: () => loadEtf(), news: () => loadNews(), ov: () => loadOverview(), forum: () => loadForum(), gift: () => loadGift(),
};

// ---- Search ----
let stockIndexP = null;
function ensureStockIndex() {
  if (stockIndexReady) return Promise.resolve();
  if (!stockIndexP) stockIndexP = loadStockIndex().finally(() => { stockIndexP = null; if ($('#search-results').classList.contains('active')) renderSearchResults($('#search-input').value); });
  return stockIndexP;
}
async function loadStockIndex() {
  try {
    stockIndex = (await Api.stockList()).filter(s => !/^(0[3-8]|7\d)\d{3}[0-9A-Z]$/.test(s.stock_id));  // 權證（六碼，大多已過期）不列進搜尋
    stockIndexReady = true;
  } catch (e) {
    console.error(e);
  }
}

// 搜尋比對：臺＝台、全形＝半形、不管空白和大小寫（2027-01-01：原本打「台企銀」「２３３０」找不到）
const txtMemo = new WeakMap(), TXT_ALIAS = { 台灣企銀: '台企銀', 中國信託: '中信金', 台灣積體電路: '台積電' };
const txtKey = s => String(s || '').normalize('NFKC').replace(/臺/g, '台').replace(/\s+/g, '').toLowerCase();
const stockKey = s => { let k = txtMemo.get(s); if (!k) txtMemo.set(s, k = [txtKey(s.stock_id), txtKey(s.stock_name)]); return k; };
const txtQuery = s => { const k = txtKey(s); return TXT_ALIAS[k] || k; };

function renderSearchResults(query) {
  const box = $('#search-results');
  const q = txtQuery(query);
  if (!q) {
    box.classList.remove('active');
    box.innerHTML = '';
    return;
  }
  box.classList.add('active');
  // 2026-12-24：代號／名稱完全符合的排最前面，再來是開頭符合（原本照代號排，打「台積」會先看到一串不相干的）
  const rank = s => { const [id, nm] = stockKey(s); return id === q || nm === q || id.replace(/^0+/, '') === q ? 0 : id.startsWith(q) || nm.startsWith(q) ? 1 : 2; };
  // 2026-12-25：同一級裡成交值大的排前面（原本打「台」，台積電不在第一頁）
  const day = typeof Mk !== 'undefined' && Mk.cache.day && Mk.cache.day.data._map;
  const big = s => { const d = day && day.get(s.stock_id); return (d && (d.money20 || d.money)) || 0; };
  const results = stockIndex.filter(s =>
    stockKey(s).some(k => k.includes(q))
  ).map((s, i) => [rank(s), big(s), i, s]).sort((x, y) => x[0] - y[0] || y[1] - x[1] || x[2] - y[2]).slice(0, 40).map(x => x[3]);
  const here = activeGroup(), inHere = id => here.ids.includes(id);
  const where = id => groups.filter(g => g !== here && g.ids.includes(id)).map(g => g.name).join('、');

  if (!results.length) {
    box.innerHTML = `<div class="empty-hint">${stockIndexReady ? '找不到，換個名稱或代號試試' : '股票清單載入中…'}</div>`;
    return;
  }
  box.innerHTML = results.map(s => {
    const on = inHere(s.stock_id), at = where(s.stock_id);
    return `<div class="search-result-item" role="button" tabindex="0" data-id="${escHtml(s.stock_id)}" data-name="${escHtml(s.stock_name)}">
      <span class="sr-name">${escHtml(s.stock_name)}</span>
      <span class="sr-code">${escHtml(s.stock_id)}</span>${at ? `<span class="sr-in">在 ${escHtml(at)}</span>` : ''}
      <button type="button" class="sr-star${on ? ' on' : ''}" aria-label="${on ? `從「${escHtml(here.name)}」移除` : `加入「${escHtml(here.name)}」`}">${on ? '★' : '☆'}</button>
    </div>`;
  }).join('');
  box.querySelectorAll('.search-result-item').forEach(el => {
    const s = { stock_id: el.dataset.id, stock_name: el.dataset.name }, star = el.querySelector('.sr-star');
    const paint = () => { const on = activeGroup().ids.includes(s.stock_id); star.textContent = on ? '★' : '☆'; star.classList.toggle('on', on); };
    star.addEventListener('click', ev => {
      ev.stopPropagation();
      const gid = activeGroup().id;
      if (activeGroup().ids.includes(s.stock_id)) { dropStocks([s], gid, paint); paint(); return; }
      addToGroup(s, gid);
      paint(); renderWatchlist();
      toastOk(`已加入「${activeGroup().name}」：${s.stock_name}`, () => { removeFromGroup(s.stock_id, gid); wlRepaint(); });
    });
    el.addEventListener('click', () => {
      $('#search-input').value = '';
      renderSearchResults('');
      openStock(s);
    });
  });
}

// 清單現在看得到的股票，照畫面上的順序（上一檔／下一檔用）
const wlShown = () => $$('#watchlist .wl-item:not(.wl-off)').map(el => ({ stock_id: el.dataset.id, stock_name: el.dataset.name }));
// ---- Watchlist rendering with live quotes ----
async function renderWatchlist() {
  renderGroupTabs();
  const byId = new Map(getWatchlist().map(s => [s.stock_id, s]));
  const list = activeGroup().ids.map(id => byId.get(id)).filter(Boolean);
  const box = $('#watchlist');
  $('#screen-home').classList.toggle('wl-empty', !list.length);  // 空的時候排序、欄位那排和表頭都先收起來
  $('#guest-note').hidden = isOwner() || !byId.size;
  wlSortMode = wlOpt('s') || lsGet('wl_sort2') || 'score';
  if (!WL_SORTS.some(x => x[0] === wlSortMode)) wlSortMode = 'score';
  if (typeof wlEditSync === 'function') wlEditSync();
  if (!list.length) {
    const wait = isOwner() && !groupsSynced && !byId.size;
    $('#screen-home').classList.toggle('wl-wait', wait);
    box.innerHTML = !wait ? guideEmpty() : syncFail ? `<div class="wl-sync"><b>還拿不到你的清單</b><p>${escHtml(syncFail)}。你的股票都還在，${/密碼/.test(syncFail) ? '重新填好就會出現' : '連上就會出現'}。</p><button type="button" class="modal-btn sh-main" id="wl-resync">${/密碼/.test(syncFail) ? '到設定填密碼' : '再試一次'}</button></div>`
      : '<div class="wl-sync"><i class="wl-spin"></i><b>正在拿你的清單</b><p>第一次大約要 5～15 秒</p></div>';
    if ($('#wl-resync')) $('#wl-resync').addEventListener('click', () => { if (/密碼/.test(syncFail)) { $('#btn-settings').click(); return; } syncFail = ''; syncTries = 0; renderWatchlist(); syncNow(); });
    box.dataset.sig = '';
    if ($('#wl-head')) $('#wl-head').hidden = true;
    wlList = wlRendered = list;
    if (typeof wlTopPaint === 'function') wlTopPaint();
    return;
  }
  $('#screen-home').classList.remove('wl-wait');
  // 2026-12-03：清單沒變（例如開 App 後後端同步完又呼叫一次）就不整個重建，避免滑動時整片閃成「載入中」
  const sig = list.map(s => s.stock_id + ':' + s.stock_name).join(',');
  const same = box.dataset.sig === sig && box.querySelectorAll('.wl-item').length === list.length;
  if (!same) {
  box.dataset.sig = sig;
  box.innerHTML = list.map(s => `
    <div class="wl-item" role="button" tabindex="0" data-id="${s.stock_id}" data-name="${escHtml(s.stock_name)}">
      <div class="wl-left">
        <div class="wl-name"><span class="wl-nm">${escHtml(s.stock_name)}</span><span class="sc-badge" id="wl-sc-${s.stock_id}"></span></div>
        <div class="wl-code">${s.stock_id}<span class="sc-sig" id="wl-sig-${s.stock_id}"></span></div>
      </div>
      <div class="wl-right" id="wl-quote-${s.stock_id}">
        <div class="wl-price">—</div>
        <div class="wl-change flat">&nbsp;</div>
      </div>
    </div>
  `).join('');
  box.querySelectorAll('.wl-item').forEach(el => {
    el.addEventListener('click', (ev) => {
      if (ev.target.closest('.sc-badge.has')) { ev.stopPropagation(); openScoreDetail(el.dataset.id); return; }
      navStocks = wlShown();
      openStock({ stock_id: el.dataset.id, stock_name: el.dataset.name });
    });
  });
  }
  wlRendered = list;
  const pin = new Set(activeGroup().pin || []);
  box.querySelectorAll('.wl-item').forEach(el => el.classList.toggle('pinned', pin.has(el.dataset.id)));
  applyWatchlistSort(list);  // 手上已有的分數先排好，不要等後端回來整片換位置
  paintScores(list);
  if (typeof etfPaintWatchTags === 'function') etfPaintWatchTags();
  if (typeof noticePaintWatchTags === 'function') noticePaintWatchTags();
  if (typeof wlPaintExtra === 'function') wlPaintExtra();
  if (typeof wlPaintTrend === 'function') wlPaintTrend();
  if (typeof wlTopPaint === 'function') wlTopPaint();
  if (box.dataset.g !== activeGroupId) { box.dataset.g = activeGroupId; $('#wl-scroll').scrollTop = wlScroll[activeGroupId] || 0; }

  // 先用手機裡上次的報價立刻顯示，再去抓最新的覆蓋（後端約需數秒）。
  const cached = Backend.quotePeek(list);
  if (cached) paintWatchlistQuotes(list, cached, true);
  // 手機裡沒有暫存，報價 1 秒內又沒回來 → 先放最近一次收盤價，不要整排空白
  else setTimeout(async () => {
    const map = typeof Mk !== 'undefined' ? await Mk.dayMap().catch(() => null) : null;
    if (!map || wlRendered !== list) return;
    const date = Mk.cache.day.data.date.replace(/-/g, ''), blank = list.filter(s => { const el = $(`#wl-quote-${s.stock_id}`), r = map.get(s.stock_id); return el && el._k === undefined && r && r.close != null; });
    blank.forEach(s => { const r = map.get(s.stock_id); wlPaintQuote(s.stock_id, r.close, r.pct != null ? r.close - r.close / (1 + r.pct / 100) : 0, r.pct || 0, false, date); });
    if (blank.length && $('#wl-updated').dataset.state === 'load') setQuoteState('load', `更新中，先看 ${date.slice(4, 6)}/${date.slice(6)} 收盤`);
  }, 1000);
  await refreshWatchlistQuotes(list);
}

// ---- 自選股評分（Apps Script action=scores）----
// 分數徽章：≥70 綠、50～69 黃、<50 灰；名稱下方顯示最重要的一個訊號；可切換「依評分排序」。點分數看細項。
let scoreMap = new Map();
// 評分版本（2026-10-09）：積極（預設，4 項）／穩健（再加低波動，崩跌率約減半但上漲也少）。每台裝置各自記住。
let scoreMode = localStorage.getItem('score_mode') || 'aggr';
function scoreModeItem(it) {
  // 「營收大增」改嚴（2026-10-13）：後端只看單月年增 ≥30%；Agent 另外算 revBig（再加近 3 月合計年增 ≥20%、當月是近 12 個月前三高），
  // 不符合就把這個標籤拿掉（基期低造成的單月年增不算）。
  if (it && it.signals && it.v2 && it.v2.raw && it.v2.raw.revBig === false) it = Object.assign({}, it, { signals: it.signals.filter(x => !/^rev/.test(x.key)) });
  const s = it && it.v2 && it.v2.raw && it.v2.raw.scoreSafe;
  if (scoreMode !== 'safe' || s == null) return it;
  return Object.assign({}, it, { score: s, scoreAggr: it.score, safeMode: true });
}
let wlRendered = [];  // 目前清單分頁的股票（原始順序）
// 預設依分數高→低（2026-10-03 改；鍵名換 wl_sort2，讓之前存成「自訂」的裝置也切到分數）
let wlSortMode = localStorage.getItem('wl_sort2') || 'score';
const SIG_SHORT = { instUp: '法人連買', trustUp: '投信連買', instDn: '法人連賣', maUp: '站上月線', maDn: '跌破月線', pe15: '本益比低於15', rev: '營收大增', bigUp: '大漲', bigDn: '大跌', mgUp: '融資大增', mgDn: '融資大減' };
// 訊號代號去掉尾巴的天數／月份（instUp3 → instUp、rev11511 → rev）；pe15 的 15 是名字的一部分，不能去掉
const sigKey = k => (k === 'pe15' ? k : k.replace(/\d+$/, ''));
function sigShort(sig) {
  const base = sigKey(sig.key);
  const n = (sig.key.match(/(\d+)$/) || [])[1];
  if (base === 'rev') return '營收大增';
  return (SIG_SHORT[base] || sig.text) + (n && /Up|Dn/.test(base) ? n + '日' : '');
}
function scoreClass(s) { return s == null ? 'sc-na' : s >= 70 ? 'sc-hi' : s >= 50 ? 'sc-mid' : 'sc-lo'; }

async function paintScores(list) {
  const apply = data => {
    scoreMap = new Map((data && data.items || []).map(it => [it.id, scoreModeItem(it)]));
    for (const s of list) {
      const it = scoreMap.get(s.stock_id);
      const b = $(`#wl-sc-${s.stock_id}`), g = $(`#wl-sig-${s.stock_id}`);
      if (b) {
        b.textContent = it && it.score != null ? it.score : '';
        b.className = `sc-badge ${it && it.score != null ? 'has ' + scoreClass(it.score) : ''}`;
      }
      if (g) {
        const sig = it && it.signals && (it.signals.find(x => x.level === 'warn') || it.signals[0]);
        g.textContent = sig ? sigShort(sig) : '';
        g.className = `sc-sig ${sig ? sig.level : ''}`;
      }
    }
    applyWatchlistSort(list);
  };
  try { apply(await Backend.scores()); } catch (e) { console.warn('scores failed', e); }
  // 後端沒有分數的（訪客、ETF 以外的非自選評分對象）用全市場評分補上（market.js）
  if (typeof mkFillScores === 'function') mkFillScores(list);
}

// 2026-11-26：多種排序；2026-12-25（v145）改在「排序與顯示」一次選好（homelist.js），每個清單各自記。
// 價格類（漲跌、成交值、本益比）盤中跟著報價重排；手指在螢幕上、剛捲動完 3 秒內、開著彈窗時先不動，免得點錯檔。
const WL_SORTS = [['score', '分數 高→低', '分數'], ['up', '漲最多', '漲最多'], ['down', '跌最多', '跌最多'], ['money', '成交值 大→小', '成交值'],
  ['pe', '本益比 低→高', '本益比低'], ['inst', '法人買最多', '法人買最多'], ['code', '代號', '代號'], ['custom', '自己排', '自己排']];
const wlLiveSort = () => ['up', 'down', 'money', 'pe'].includes(wlSortMode);
const wlTouch = { on: false, at: 0 };
const wlHold = () => wlTouch.on || (typeof wlSwipeOpen === 'function' && wlSwipeOpen()) || Date.now() - wlTouch.at < 3000 || $('#modal').classList.contains('active');
function applyWatchlistSort(list, auto) {
  const box = $('#watchlist');
  if (typeof wlPaintSortBtn === 'function') wlPaintSortBtn();
  const items = [...box.querySelectorAll('.wl-item')];
  if (!items.length || list !== wlRendered || (auto && wlHold())) return;
  if (typeof wlSwipeClose === 'function') wlSwipeClose(true);  // 列要換位置了，滑開的那列先收起來
  const order = new Map(list.map((s, i) => [s.stock_id, i]));
  const q = Backend.quotePeek(list) || {};
  const day = typeof Mk !== 'undefined' && Mk.cache.day && Mk.cache.day.data._map;  // 沒即時報價就用收盤檔
  const pctOf = id => { const x = q[id]; if (x && wlOldQ(x.date)) return null; if (x && x.ex) return null; if (x && x.changePercent != null) return x.changePercent; const d = day && day.get(id); return d && d.pct != null ? d.pct : null; };
  const moneyOf = id => { const x = q[id]; if (x && x.turnover) return x.turnover; const d = day && day.get(id); return d && d.money ? d.money * 1e6 : null; };
  const last = 1e18;  // 沒資料的排最後
  const val = id => {
    if (wlSortMode === 'custom') return order.get(id);
    if (wlSortMode === 'code') return Number(id.replace(/\D/g, '')) || 0;
    if (wlSortMode === 'up') { const p = pctOf(id); return p == null ? last : -p; }
    if (wlSortMode === 'down') { const p = pctOf(id); return p == null ? last : p; }
    if (wlSortMode === 'money') { const m = moneyOf(id); return m == null ? last : -m; }
    if (wlSortMode === 'pe') { const p = typeof wlPe === 'function' ? wlPe(id) : null; return p == null ? last : p.v > 0 ? p.v : 1e17; }
    if (wlSortMode === 'inst') { const m = typeof wlInstMoney === 'function' ? wlInstMoney(id) : null; return m == null ? last : -m; }
    const it = scoreMap.get(id);
    return it && it.score != null ? -it.score : last;
  };
  const pin = new Set(activeGroup().pin || []);
  const key = new Map(items.map(el => [el, val(el.dataset.id)]));
  const next = items.slice().sort((a, b) => pin.has(b.dataset.id) - pin.has(a.dataset.id) || key.get(a) - key.get(b) || order.get(a.dataset.id) - order.get(b.dataset.id));
  if (next.every((el, i) => el === items[i])) return;  // 順序沒變就不動畫面
  next.forEach(el => box.appendChild(el));
}

function openScoreDetail(id) {
  const it = scoreMap.get(id);
  if (!it || it.mk) { if (typeof mkOpenScore === 'function') mkOpenScore(id, (getWatchlist().find(s => s.stock_id === id) || {}).stock_name); return; }
  if (it.v2) return openScoreDetailV2(id, it);
  const P = it.parts || {};
  const row = (label, v, note) => `
    <div class="sd-row"><span class="sd-label">${label}</span>
      <span class="sd-bar"><span style="width:${v == null ? 0 : v / 25 * 100}%"></span></span>
      <span class="sd-val">${v == null ? '—' : v + '/25'}</span></div>
    <div class="sd-note">${note}</div>`;
  const inst = it.instDays ? `近 ${it.instDays} 日外資＋投信買超 ${it.instBuyDays} 天（共 ${it.instNet > 0 ? '+' : ''}${numFmt(it.instNet)} 張），投信買超 ${it.trustDays} 天` : '沒有法人資料';
  const rev = it.yoy != null ? `最新月營收 YoY ${it.yoy > 0 ? '+' : ''}${it.yoy}%（${Number(String(it.revYm).slice(0, 3)) + 1911}/${String(it.revYm).slice(3)}）` : '沒有營收資料';
  const val = it.pe != null ? `${it.peYear} 預估本益比 ${it.pe} 倍（定錨 EPS）` : '沒有預估 EPS';
  const mg = it.mgPct != null ? `融資餘額 ${numFmt(it.mgBal)} 張，5 日 ${it.mgChg > 0 ? '+' : ''}${numFmt(it.mgChg)} 張（${it.mgPct > 0 ? '+' : ''}${it.mgPct}%）；減少＝籌碼沉澱加分，大增＝散戶追價扣分` : '沒有融資資料（或餘額太小）';
  const trend = it.ma20 != null ? `收盤 ${numFmt(it.close, 2)}，月線 ${numFmt(it.ma20, 2)}（${it.close > it.ma20 ? '在月線上' : '在月線下'}）` : '價格資料不足';
  showModal(`
    <div class="modal-title">${it.name}（${id}）評分 <span class="sc-badge has ${scoreClass(it.score)}">${it.score ?? '—'}</span></div>
    ${row('估值', P.val, val)}${row('法人', P.inst, inst)}${row('融資', P.margin, mg)}${row('營收', P.rev, rev)}${row('趨勢', P.trend, trend)}
    <div class="sd-sigs">${(it.signals || []).map(s => `<div class="sd-sig ${s.level}">${s.level === 'warn' ? '⚠︎' : '✓'} ${s.text}</div>`).join('') || '<div class="dim">目前沒有特別訊號</div>'}</div>
    <div class="dim" style="margin-top:8px">規則計算，僅供參考。5 項各 25 分，換算成 100 分；缺資料的項目不計，少於 3 項不給總分。</div>
    ${$('#screen-detail').classList.contains('active') ? '' : '<button class="modal-btn" id="sd-open" style="text-align:center;margin-top:12px">打開個股頁 ›</button>'}
    <button class="modal-btn" id="sd-close" style="text-align:center">關閉</button>`);
  $('#sd-close').addEventListener('click', closeModal);
  if ($('#sd-open')) $('#sd-open').addEventListener('click', () => { closeModal(); openStock({ stock_id: id, stock_name: it.name }); });
}

// 評分 v2（2026-10-08）：4 項都是「在你的自選清單裡排第幾（百分位，100＝最好）」，分數＝4 項平均
function openScoreDetailV2(id, it) {
  const P = it.v2.parts || {}, X = it.v2.raw || {};
  const pct = v => (v == null ? '—' : `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`);
  const row = (label, v, note) => `
    <div class="sd-row"><span class="sd-label">${label}</span>
      <span class="sd-bar"><span style="width:${v == null ? 0 : v}%"></span></span>
      <span class="sd-val">${v == null ? '—' : v}</span></div>
    <div class="sd-note">${note}</div>`;
  const ym = it.v2.ym ? `（到 ${it.v2.ym.replace('-', '/')}）` : '';
  const high = X.revHigh != null ? `近 3 個月營收是近 2 年最高的 ${Math.round(X.revHigh * 100)}%${ym}` : '沒有足夠的月營收資料';
  const turn = X.turn != null ? `近 3 月營收年增 ${pct(X.yoyPrev)} → ${pct(X.yoy3)}（${X.turn >= 0 ? '加速' : '放緩'} ${Math.abs(Math.round(X.turn * 100))} 個百分點）` : '沒有足夠的月營收資料';
  const revNote = X.yoy1 == null ? '' : `<div class="sd-note">最新單月營收年增 ${pct(X.yoy1)}，是近 12 個月第 ${X.revRank12} 高。${X.revBig ? '符合「營收大增」。'
    : X.yoy1 >= 0.3 ? '單月年增雖高，但沒同時符合「近 3 月合計年增 ≥20%、當月是近 12 個月前三高」（多半是去年基期低），不標「營收大增」。' : ''}</div>`;
  const near = X.nearHigh != null ? `股價是近一年最高收盤的 ${Math.round(X.nearHigh * 100)}%` : '股價資料不足';
  const vol = X.vol60 != null ? `近 60 日每天平均波動 ${(X.vol60 * 100).toFixed(1)}%（越小越穩）` : '股價資料不足';
  const fwd = X.peFwd != null ? `；定錨預估 ${X.peFwd} 倍（參考）` : '';
  const val = X.basis === 'fullmarket'
    ? (X.pe != null ? `本益比 ${X.pe} 倍（近四季實際 EPS）${fwd}` : (P.peRank != null ? `近四季虧損${fwd}` : `沒有本益比資料${fwd}`))
    : (X.pe != null ? `預估本益比 ${X.pe} 倍（定錨 EPS）` : (P.peRank != null ? '預估 EPS ≤ 0（虧損）' : '沒有預估 EPS'));
  showModal(`
    <div class="modal-title">${it.name}（${id}）評分 <span class="sc-badge has ${scoreClass(it.score)}">${it.score ?? '—'}</span></div>
    <div class="sd-v2">${row('營收創新高', P.revHigh, high)}${row('營收轉折', P.turn, turn)}${revNote}${row('接近一年高點', P.nearHigh, near)}${row('估值', P.peRank, val)}${it.safeMode ? row('低波動', P.lowVol, vol) : ''}</div>
    <div class="dim" style="margin-top:6px">${it.safeMode ? `穩健版（5 項，含低波動）；積極版分數 ${it.scoreAggr ?? '—'}。` : `積極版（4 項）${X.scoreSafe != null ? `；穩健版分數 ${X.scoreSafe}` : ''}。`}積極、穩健在清單左上角的「排序與顯示」切換。</div>
    <div class="sd-sigs">${(it.signals || []).map(s => `<div class="sd-sig ${s.level}">${s.level === 'warn' ? '⚠︎' : '✓'} ${s.text}</div>`).join('') || '<div class="dim">目前沒有特別訊號</div>'}</div>
    ${typeof mkScoreHistSlot === 'function' ? mkScoreHistSlot() : ''}
    <div class="dim" style="margin-top:8px">新版評分（全市場 2020～2026 驗證）：每項是${X.basis === 'fullmarket' ? `在全市場（成交金額前 ${X.popN || 350} 大普通股）的排名百分位` : '在你的自選清單裡排名百分位'}（100＝最好），分數＝平均；缺資料的項目不算。規則計算，僅供參考。${it.scoreOld != null ? `舊版分數 ${it.scoreOld}。` : ''}</div>
    ${$('#screen-detail').classList.contains('active') ? '' : '<button class="modal-btn" id="sd-open" style="text-align:center;margin-top:12px">打開個股頁 ›</button>'}
    <button class="modal-btn" id="sd-close" style="text-align:center">關閉</button>`);
  $('#sd-close').addEventListener('click', closeModal);
  if ($('#sd-open')) $('#sd-open').addEventListener('click', () => { closeModal(); openStock({ stock_id: id, stock_name: it.name }); });
  if (typeof mkFillScoreHist === 'function') mkFillScoreHist(it.score, !!it.safeMode);
}

// 首頁報價更新：盤中每 20 秒一次、從背景切回 App 時立刻一次（只更新數字，不重畫清單）。
let wlList = [];
let wlBusy = false;
// 2026-10-06 修：上一次更新還在等（例如興櫃股要等 Google 補收盤價 10～20 秒）時清單被重畫（同步完成、切分頁），
// 原本新的更新會被跳過、舊的那次又因為清單換了而放棄 → 整頁停在「載入中」（盤後不會自動重試）。
// 現在：忙的時候記下「要再跑一次」，舊的那次抓到的報價也先畫到目前畫面上。
let wlAgain = false;
// 2026-10-22：看門狗。iPhone 會把主畫面 App 留在記憶體好幾天；某次更新在背景卡住（請求一直沒回）時，
// wlBusy 永遠是 true，之後每次更新都被跳過 → 清單停在好幾天前（定錨停 10/16、我的持股停 10/19）。
// 現在：更新超過 40 秒還沒結束就視為卡住、直接開新的一輪；卡住的那輪就算之後回來也不准再畫。
let wlBusyAt = 0, wlRun = 0;
async function refreshWatchlistQuotes(list = wlList) {
  wlList = list;
  if (!list.length) return;
  if (wlBusy && Date.now() - wlBusyAt < 40000) { wlAgain = true; return; }
  if (wlBusy) console.warn('上一輪報價更新卡住超過 40 秒，強制重來');
  wlBusy = true;
  wlBusyAt = Date.now();
  const run = ++wlRun;
  try {
    let quotes = {};
    let failed = false;
    const lbl = $('#wl-updated');
    // 2026-12-03：原本在文字後面接「⟳ 更新中」，字變長會換行、整個清單往下跳；改成字變淡，高度不變
    if (lbl) lbl.classList.add('busy');
    try {
      quotes = await Backend.quoteFresh(list, true);  // 一律抓最新（不用手機裡的暫存）
    } catch (e) {
      failed = true;
      console.warn('live quote fetch failed', e);
    }
    if (run !== wlRun) return;  // 這輪被看門狗判定卡住、已經有新的一輪了
    qlogPush(quotes, failed);
    if (wlList !== list) { if (!failed) await paintWatchlistQuotes(wlList, quotes, true); return; }
    // 即時報價這次失敗、但手機裡已有「今天」的報價 → 保留它（別用昨天收盤價蓋掉），標示更新失敗，20 秒後會再試。
    const cached = failed ? Backend.quotePeek(list) : null;
    if (failed && cached && quotesAreToday(cached)) {
      await paintWatchlistQuotes(list, cached, false);  // false：暫存裡沒有的（興櫃）照樣補收盤價，不要停在「載入中」
      paintQuoteTime(cached, true);
      return;
    }
    await paintWatchlistQuotes(list, quotes, false);  // 失敗時會改顯示收盤價，標籤上附失敗原因
    if (wlLiveSort()) applyWatchlistSort(list, true);  // 價格類排序跟著報價重排
    if (failed && !qNote.day) paintQuoteTime({}, true);
  } finally {
    if (run === wlRun) {
      wlBusy = false;
      const lb = $('#wl-updated'); if (lb) lb.classList.remove('busy');
      if (wlAgain) { wlAgain = false; refreshWatchlistQuotes(); }
    }
  }
}

function twToday() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
}
function quotesAreToday(quotes) {
  return Object.values(quotes || {}).some(q => q && q.date === twToday());
}

function homeActive() {
  return $('#screen-home').classList.contains('active');
}

// 標題下面那行：現在看到的報價是幾點的。2026-12-25（v145）改成五種狀態，用 data-state 判斷，不再比對文字：
//   open 盤中｜shut 收盤或休市｜old 停在前幾天（點了整頁重抓）｜bad 這次沒抓到（點了立刻再試）｜load 還沒有任何報價
const qNote = { n: 0, day: '', src: '' };  // n＝這次有幾檔有報價；day＝改用收盤檔時，那是哪一天
const qDay = ymd => `${ymd.slice(4, 6)}/${ymd.slice(6, 8)}（${'日一二三四五六'[new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay()]}）`;
function setQuoteState(state, text) {
  const el = $('#wl-updated');
  if (!el) return;
  el.dataset.state = state;
  const t = el.querySelector('span');
  if (t.textContent !== text) t.textContent = text;
}
function paintQuoteTime(quotes, failed = false, soon = false) {  // soon：只是先拿暫存來畫，馬上會去抓新的
  const vals = Object.values(quotes || {}).filter(q => q && q.time);
  qNote.n = vals.length;
  if (!vals.length) {
    if (failed) setQuoteState('bad', '抓不到報價　重試');
    else if (!qNote.day && ($('#wl-updated') || { dataset: {} }).dataset.state !== 'bad') setQuoteState('load', '更新中');
    return;
  }
  qNote.day = '';
  const q = vals.reduce((a, b) => ((a.date + a.time) >= (b.date + b.time) ? a : b));
  qNote.src = q.src === 'yahoo' ? 'Yahoo' : vals.some(v => v.src === 'cnyes') ? '鉅亨網' : '證交所';  // 看最新那筆的來源（一檔興櫃走備援，不代表整張都是）
  const today = !q.date || q.date === twToday(), d = q.date ? qDay(q.date) : '';
  // 2026-10-22：報價比「最近一個交易日」還舊 → 提醒＋點了可以重新整理（原本停在 10/16 也看不出異常）
  if (q.date && q.date < expectedQuoteDay()) return soon ? setQuoteState('load', '更新中') : setQuoteState('old', `停在 ${String(d).replace(/（.*?）/, '')}　重新整理`);
  if (failed) return setQuoteState('bad', `沒更新，停在 ${today ? q.time.slice(0, 5) : d}　重試`);
  if (twMarketOpen()) {
    if (!today) return setQuoteState('open', '開盤了，等第一筆成交');
    const lag = quoteLagMin(quotes);
    return setQuoteState('open', `盤中 ${q.time}${lag != null && lag > 3 ? `，慢 ${lag} 分` : ''}`);
  }
  let closed = false;
  try { closed = localStorage.getItem('tw_closed_day') === twToday(); } catch (e) {}
  setQuoteState('shut', closed && !today ? `休市・${d}收盤` : today && q.time < '13:24' && vals.length > 5 ? `更新到 ${q.time.slice(0, 5)}` : `${d || '今天'}收盤`);
}
// 現在應該看到哪一天的報價（YYYYMMDD）：平日 09:05 後（不是休市日）＝今天；否則＝全市場行情檔的最新交易日
function expectedQuoteDay() {
  const n = new Date(Date.now() + 8 * 3600e3), today = twToday();
  const d = n.getUTCDay(), m = n.getUTCHours() * 60 + n.getUTCMinutes();
  let closed = false;
  try { closed = localStorage.getItem('tw_closed_day') === today; } catch (e) {}
  if (d >= 1 && d <= 5 && m >= 560 && !closed) return today;  // 09:20 後（休市日 09:15 就會被記下來）
  const mk = typeof Mk !== 'undefined' && Mk.cache.day && Mk.cache.day.data.date;
  return mk ? mk.replace(/-/g, '') : '00000000';
}

// 報價更新紀錄（最近 30 次）：點清單上方的「報價時間」可以看，出問題時截圖就知道是哪一段壞
function qlogPush(quotes, failed) {
  try {
    const d = Backend.quoteDiag || {};
    const vals = Object.values(quotes || {}).filter(q => q && q.time);
    const newest = vals.length ? vals.reduce((a, b) => ((a.date + a.time) >= (b.date + b.time) ? a : b)) : null;
    const log = JSON.parse(localStorage.getItem('qlog') || '[]');
    log.unshift({ at: new Date(Date.now() + 8 * 3600e3).toISOString().slice(5, 19).replace('T', ' '), ok: !failed,
      src: `鉅亨 ${d.cnyes || '—'}／Google ${d.gas || '—'}／快速 ${d.fast || '—'}`, newest: newest ? newest.time : '—', n: vals.length,
      g: (() => { try { return `${activeGroup().name} ${wlList.length} 檔`; } catch (e) { return ''; } })() });  // 2026-10-16：記是哪個清單
    localStorage.setItem('qlog', JSON.stringify(log.slice(0, 30)));
  } catch (e) {}
}
function openQuoteLog() {
  let log = [];
  try { log = JSON.parse(localStorage.getItem('qlog') || '[]'); } catch (e) {}
  const st = ($('#wl-updated') || { dataset: {} }).dataset.state;
  const say = { open: '現在是盤中，股價每 20 秒自動更新一次。', shut: '現在沒有開盤，看到的是最近一次收盤的股價。', load: '正在抓報價。' }[st] || '報價暫時抓不到，會自動再試。';
  const it = typeof Mk !== 'undefined' && Mk.cache.inst && Mk.cache.inst.data, last = it && it.days[it.days.length - 1];
  showModal(`<div class="sh-hd"><b>${escHtml($('#wl-updated span').textContent)}</b></div>
    <p class="md-p">${say}</p>
    <div class="sh-kv"><span>股價來源</span><b>${qNote.src || '—'}</b>${last ? `<span>法人買賣（1日、5日、20日）</span><b>到 ${last.slice(5).replace('-', '/')}</b>` : ''}</div>
    <button class="modal-btn sh-main" id="ql-now">立刻更新</button>
    <details class="md-more"><summary>更新紀錄（遇到問題時截圖這裡）</summary>
      <div class="sh-log">${log.map(r => `<div>${r.at}｜${escHtml(r.g || '—')}｜${r.ok ? '成功' : '失敗'}｜${r.newest}｜${r.n} 檔｜${r.src}</div>`).join('') || '<div>還沒有紀錄</div>'}</div>
      <button class="modal-btn" id="ql-reload" style="text-align:center;margin-top:10px">清掉暫存、重新開啟 App</button></details>`);
  $('#ql-now').addEventListener('click', () => { closeModal(); refreshWatchlistQuotes(); });
  $('#ql-reload').addEventListener('click', reloadFresh);
}
function reloadFresh() {
  try { Object.keys(localStorage).filter(k => k.startsWith('bk_q_')).forEach(k => localStorage.removeItem(k)); } catch (e) {}
  location.reload();
}

// 右邊的股價、漲跌。只有數字真的變了才動那兩行字；盤中變動 ≥0.15% 且看得到的（一次最多 5 檔）字色閃一下再淡回。
// 500 元以上最小跳動是 1 元，不寫 .00；漲跌幅 ≥10% 只寫一位小數 → 最長也放得進右邊那一欄，不會壓到小格子。
function wlFmt(v, big) { const x = Number(v.toFixed(2)); return numFmt(x, big ? (Number.isInteger(x) ? 0 : 1) : 2); }
// 這檔的價格比清單裡最新的還舊（停牌、今天還沒成交、興櫃的舊收盤）→ 字變灰、漲跌改寫日期，不要當成今天的漲跌
let wlNewest = '';
const wlOldQ = date => !!date && !!wlNewest && String(date) < wlNewest;
function wlPaintQuote(id, price, change, pct, live, date, ex) {
  const el = $(`#wl-quote-${id}`);
  if (!el) return false;
  const old = price != null && wlOldQ(date);
  const key = price == null ? 'x' : `${price}|${change}|${pct}|${old}|${ex || ''}`;
  if (el._k === key) return false;
  const was = el._p, p = el.firstElementChild, c = el.lastElementChild;
  el._k = key; el._p = price;
  el.classList.toggle('old', old);
  if (price == null) { p.textContent = '—'; c.className = 'wl-change flat'; c.textContent = '沒有報價'; return false; }
  const big = price >= 500, d = Number((change || 0).toFixed(2)), r = Number((pct || 0).toFixed(2)), s = d > 0 ? '+' : '';
  p.textContent = wlFmt(price, big);
  if (old) { c.className = 'wl-change flat'; c.textContent = `${String(date).slice(-4, -2)}/${String(date).slice(-2)} 收盤`; return false; }
  if (ex) { c.className = 'wl-change flat'; c.textContent = '今天除權'; return false; }  // 配股比率還沒公布，漲跌算不準就不寫
  c.className = `wl-change ${signClass(d)}`;
  c.innerHTML = `<b>${s}${r.toFixed(Math.abs(r) >= 10 ? 1 : 2)}%</b>`;
  return live && was != null && Math.abs(price / was - 1) >= 0.0015 ? [el, price > was] : false;
}
function wlFlash(hits) {
  const box = $('#wl-scroll').getBoundingClientRect();
  hits.filter(([el]) => { const r = el.getBoundingClientRect(); return r.height && r.bottom > box.top && r.top < box.bottom; }).slice(0, 5).forEach(([el, up]) => {
    const p = el.firstElementChild;
    p.classList.remove('fl-up', 'fl-dn');
    void p.offsetWidth;
    p.classList.add(up ? 'fl-up' : 'fl-dn');
  });
}

async function paintWatchlistQuotes(list, quotes, cachedOnly) {
  paintQuoteTime(quotes, false, cachedOnly);
  const missing = [], hits = [], live = !cachedOnly && homeActive() && twMarketOpen();
  wlNewest = Object.values(quotes).reduce((m, q) => (q && q.date > m ? q.date : m), '');
  for (const s of list) {
    const q = quotes[s.stock_id];
    if (q && q.price != null) {
      const h = wlPaintQuote(s.stock_id, q.price, q.change, q.changePercent, live, q.date, q.ex);
      if (h) hits.push(h);
      continue;
    }
    missing.push(s.stock_id);
  }
  if (hits.length) wlFlash(hits);
  if (!missing.length || cachedOnly) return;
  // 2026-10-14：補收盤價（Apps Script，曾慢到 46 秒）改成背景做，不再卡住清單的「更新中」→ 其他股票照常每 20 秒更新。
  // 興櫃股問了也沒有收盤價：今天問過沒資料的代號記下來，今天不再問。
  const noKey = 'noclose2_' + twToday();  // v57 改用 mk 檔＋FinMind 補收盤價，換鍵名讓 v56 記下的「沒資料」重新試一次
  let noClose = [];
  try { noClose = JSON.parse(localStorage.getItem(noKey) || '[]'); } catch (e) {}
  const ask = missing.filter(id => !noClose.includes(id));
  for (const id of missing.filter(id => noClose.includes(id))) wlPaintQuote(id, null);
  if (ask.length) fillCloses(ask, noKey, noClose);
}

async function fillCloses(missing, noKey, noClose) {
  // 即時報價沒有的股票補「最近收盤價」（2026-10-14 改）：
  //  ①上市櫃：mk/day.json（每天官方全市場收盤，本站靜態檔、很快）；②興櫃（day.json 沒有）：FinMind 日K 最後兩天；
  //  ③mk 檔抓不到時才問 Apps Script closeAll（曾慢到 46 秒）。
  let closes = {}, ok = false;
  const paint = (id, c) => {  // 查到一檔就畫一檔（原本要等興櫃也查完才一起畫）
    const chg = c.change || 0, prev = c.close - chg;
    wlPaintQuote(id, c.close, chg, prev ? (chg / prev) * 100 : 0, false, c.date);
  };
  const map = typeof Mk !== 'undefined' ? await Mk.dayMap().catch(() => null) : null;
  if (map) {
    const date = (Mk.cache.day && Mk.cache.day.data.date || '').replace(/-/g, '');
    for (const id of missing) {
      const r = map.get(id);
      if (r && r.close != null) paint(id, closes[id] = { close: r.close, change: r.pct != null ? r.close - r.close / (1 + r.pct / 100) : 0, date });
    }
    ok = true;
  }
  // 興櫃（兩邊都沒有）：FinMind 日K 最後兩天，最多 5 檔（省額度）。先做這個，興櫃不用等慢的 Apps Script。
  // 2026-10-16：查到的結果記在手機裡 30 分鐘（原本盤中每 20 秒都重查，興櫃每次都要繞 Google 後端一圈）
  for (const id of missing.filter(id => !closes[id]).slice(0, 5)) {
    const ck = 'eclose_' + id;
    try { const c = JSON.parse(localStorage.getItem(ck) || 'null'); if (c && Date.now() - c.t < 30 * 60e3) { paint(id, closes[id] = c.v); continue; } } catch (e) {}
    const s = wlList.find(x => x.stock_id === id) || { stock_id: id };
    const rows = await Api.daily(s, 14).catch(() => []);
    const last = rows[rows.length - 1], prev = rows[rows.length - 2];
    if (last && last.close != null) {
      paint(id, closes[id] = { close: last.close, change: prev ? last.close - prev.close : 0, date: String(last.date).replace(/-/g, '') });
      try { localStorage.setItem(ck, JSON.stringify({ t: Date.now(), v: closes[id] })); } catch (e) {}
    }
  }
  const rest = missing.filter(id => !closes[id]);
  if (!map && rest.length) {
    try { Object.assign(closes, await Backend.closeAll(rest)); ok = true; } catch (e) { console.warn('closeAll failed', e); }
  }
  if (ok) {
    try {
      Object.keys(localStorage).filter(k => k.startsWith('noclose') && k !== noKey).forEach(k => localStorage.removeItem(k));
      localStorage.setItem(noKey, JSON.stringify([...new Set(noClose.concat(missing.filter(id => !closes[id] || closes[id].close == null)))]));
    } catch (e) {}
  }
  // 全部都走收盤價備援時，標示收盤資料的日期（民國 1150929 / 西元 20260929 都處理）
  const dates = Object.values(closes).map(c => String(c.date || '')).filter(Boolean).sort();
  if (!qNote.n && dates.length) {
    const d = dates[dates.length - 1];
    qNote.day = d;
    setQuoteState('bad', `先看 ${d.slice(-4, -2)}/${d.slice(-2)} 收盤　重試`);
  }
  for (const id of missing) { const c = closes[id]; if (c && c.close != null) paint(id, c); else wlPaintQuote(id, null); }
}

// ---- 即時 ----
let hdrPx = { id: '', v: null };  // 右上角目前的股價（股利、殖利率要用）
function applyHeaderQuote(price, change, pct) {
  hdrPx = { id: currentStock && currentStock.stock_id, v: Number(price) };
  $('#dq-price').textContent = pxFmt(price);
  $('#dq-change').textContent = change == null ? '今天除權，漲跌待公告' : `${change > 0 ? '+' : ''}${pxFmt(change, price)}　${pctFmt(pct)}`;
  $('#dq-change').className = `dq-change ${signClass(change)}`;
  $('#dq-price').className = `dq-price ${signClass(change)}`;
}
// 等右上角的股價（最多 6 秒）：原本直接讀畫面上的字，股價晚一點到就整段少了殖利率
async function headerPrice(stock, ms = 6000) {
  const t = Date.now();
  while (currentStock === stock && hdrPx.id !== stock.stock_id && Date.now() - t < ms) await new Promise(r => setTimeout(r, 120));
  return hdrPx.id === stock.stock_id && hdrPx.v > 0 ? hdrPx.v : NaN;
}

let rtLastLoad = 0, rtDone = '';  // rtDone＝即時頁已經畫過的那檔
// 五檔報價（2026-11-26）：快速後端 action=book（證交所 MIS，最佳 5 檔買賣價與張數）。跟著即時頁 15 秒更新；抓不到就收起來。
const rtCells = c => c.map(([k, v, x]) => `<div><span class="k">${k}</span><span class="v ${x || 'flat'}">${v || '—'}</span></div>`).join('');
// 收盤後五檔只剩最後一刻的掛單，收成一行；想看再點開
function bkFold(foot, body) { return `<details class="bk-fold"><summary>五檔掛單 <span class="dim">${foot}</span></summary>${body}</details>`; }
async function paintBook(stock) {
  const box = $('#rt-book');
  if (!box) return;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    let j;
    try { j = await (await fetch(`${FAST_URL}?action=book&id=${encodeURIComponent(stock.stock_id)}`, { signal: ctl.signal, cache: 'no-store' })).json(); }
    finally { clearTimeout(t); }
    if (currentStock !== stock) return;
    if (j.status !== 200 || !j.data || (!j.data.a.length && !j.data.b.length)) { box.innerHTML = ''; return; }
    const d = j.data, ref = d.y;
    const px = p => p === 0 ? '市價' : pxFmt(p);
    const cls = p => !p || !ref ? '' : p > ref ? 'up' : p < ref ? 'down' : '';
    const maxV = Math.max(1, ...d.a.map(x => x[1]), ...d.b.map(x => x[1]));
    const sumA = d.a.reduce((s, x) => s + x[1], 0), sumB = d.b.reduce((s, x) => s + x[1], 0);
    const rows = [];
    for (let i = 0; i < 5; i++) {
      const b = d.b[i], a = d.a[i];
      rows.push(`<div class="bk-row">
        <span class="bk-v">${b ? numFmt(b[1]) : ''}</span>
        <span class="bk-bar b"><i style="width:${b ? (b[1] / maxV * 100).toFixed(0) : 0}%"></i></span>
        <span class="bk-p ${b ? cls(b[0]) : ''}">${b ? px(b[0]) : '—'}</span>
        <span class="bk-p ${a ? cls(a[0]) : ''}">${a ? px(a[0]) : '—'}</span>
        <span class="bk-bar a"><i style="width:${a ? (a[1] / maxV * 100).toFixed(0) : 0}%"></i></span>
        <span class="bk-v">${a ? numFmt(a[1]) : ''}</span></div>`);
    }
    const ratio = sumA + sumB ? sumB / (sumA + sumB) * 100 : 50;
    const open = twMarketOpen(), was = box.querySelector('.bk-fold[open]');
    const html = `<div class="bk-wrap">
      <div class="bk-head"><span>買量</span><span>買價</span><span>賣價</span><span>賣量</span></div>${rows.join('')}
      <div class="bk-ratio"><i style="width:${ratio.toFixed(0)}%"></i></div>
      <div class="bk-foot"><span class="up">委買 ${numFmt(sumB)} 張</span><span class="dim">${d.t ? '五檔 ' + d.t.slice(0, 5) : ''}</span><span class="down">委賣 ${numFmt(sumA)} 張</span></div></div>`;
    box.innerHTML = open ? html : bkFold('收盤時', html);
    if (!open && was) box.firstChild.open = true;
  } catch (e) { box.innerHTML = ''; }
}

async function loadRealtime(silent = false) {
  const container = $('#chart-rt');
  const stock = currentStock;
  rtLastLoad = Date.now();
  if (!silent || rtDone !== stock.stock_id) {
    container.innerHTML = '<div class="loading">載入中…</div>';
    $('#rt-stats').innerHTML = '<div class="rt-rg"></div>' + rtCells([['開盤'], ['昨收'], ['成交量'], ['漲停'], ['跌停'], ['成交額']]);
    $('#rt-book').innerHTML = isEmergingStock(stock.stock_id) ? '' : twMarketOpen() ? '<div class="bk-wrap" style="height:178px"></div>' : bkFold('', '');
    $('#rt-note').textContent = '';
  }
  if (!isEmergingStock(stock.stock_id)) paintBook(stock);
  try {
    const [intra, quotes] = await Promise.all([
      Backend.intraday(stock),
      Backend.quote([stock]).catch(() => ({})),
    ]);
    if (stock !== currentStock) return;
    let q = quotes[stock.stock_id];
    // 盤中拿到的報價卻不是今天的（手機裡的舊快取）→ 不用，改用今天的走勢資料
    if (q && q.date && q.date !== twToday() && twMarketOpen()) q = null;
    const prev = (q && q.prevClose) || intra.prevClose;
    rtDone = stock.stock_id;

    const lastBar = intra.bars.length ? intra.bars[intra.bars.length - 1] : null;
    if (q && q.price != null) {
      applyHeaderQuote(q.price, q.change, q.changePercent);
    } else if (lastBar && intra.prevClose) {
      const chg = lastBar.close - intra.prevClose;
      applyHeaderQuote(lastBar.close, chg, (chg / intra.prevClose) * 100);
    } else {
      const rows = await Api.daily(stock, 10).catch(() => []);
      if (rows.length) {
        const last = rows[rows.length - 1];
        const p = rows.length > 1 ? rows[rows.length - 2] : last;
        applyHeaderQuote(last.close, last.close - p.close, p.close ? ((last.close - p.close) / p.close) * 100 : 0);
      }
    }

    if (!intra.bars.length || !prev) {
      rtHandle = null;
      container.innerHTML = `<div class="error-msg plain">${isEmergingStock(stock.stock_id) ? '興櫃股票沒有盤中走勢，右上角是最近一天的收盤價' : '目前沒有走勢資料'}</div>`;
      $('#rt-stats').innerHTML = '';
      $('#rt-note').textContent = '';  // 別留著上一檔的「資料時間」
      return;
    }
    // 走勢和報價不是同一天（剛開盤、走勢還是昨天的）→ 虛線要用走勢那天的昨收；昨收變了就重畫（原本第一次畫錯就一直錯）
    const barDay = new Date((lastBar.t + (intra.gmtoffset || 28800)) * 1000).toISOString().slice(0, 10).replace(/-/g, '');
    const same = !q || !q.date || q.date === barDay, base = same ? prev : intra.prevClose || prev;
    if (rtHandle && rtHandle.prev !== base) rtHandle = null;
    if (!rtHandle) { rtHandle = renderRealtime(container, base); rtHandle.prev = base; }
    setRealtimeData(rtHandle, intra);

    const bars = intra.bars;
    const hi = Math.max(...bars.map(b => b.high));
    const lo = Math.min(...bars.map(b => b.low));
    // 成交量：有證交所累計量（鉅亨 200013，張）就用它；分 K 加總只有實際的一半左右
    const totalLots = q && q.vol ? q.vol : bars.reduce((s, b) => s + b.vol, 0) / 1000;
    const cls = (v) => signClass(v - prev);
    const hiQ = q && q.high != null ? q.high : hi, loQ = q && q.low != null ? q.low : lo, openQ = q && q.open != null ? q.open : bars[0].open;
    // 2026-12-31（v154）：最高、最低改成一條「今天的區間」（白點＝現價、金色刻度＝昨收）
    const nowPx = q && q.price != null ? q.price : lastBar.close, sp = hiQ - loQ;
    const rg = `<div class="rt-rg"><span>低 <b class="${cls(loQ)}">${pxFmt(loQ)}</b></span>${sp > 0 ? vzTrack((nowPx - loQ) / sp, { tick: prev >= loQ && prev <= hiQ ? (prev - loQ) / sp : null, label: '現價在今天高低之間的位置' }) : '<span></span>'}<span>高 <b class="${cls(hiQ)}">${pxFmt(hiQ)}</b></span></div>`;
    // 2026-11-22：漲停／跌停價（鉅亨 75／76）；碰到時標示
    const lockU = q && q.limitUp && q.price >= q.limitUp, lockD = q && q.limitDown && q.price <= q.limitDown;
    $('#rt-stats').innerHTML = rg + rtCells([
      ['開盤', pxFmt(openQ), cls(openQ)], ['昨收', pxFmt(prev), 'flat'], ['成交量', `${numFmt(Math.round(totalLots))} 張`, 'flat'],
      [lockU ? '漲停鎖住' : '漲停', q && q.limitUp ? pxFmt(q.limitUp) : '—', q && q.limitUp ? 'up' : 'flat'],
      [lockD ? '跌停鎖住' : '跌停', q && q.limitDown ? pxFmt(q.limitDown) : '—', q && q.limitDown ? 'down' : 'flat'],
      ['成交額', q && q.turnover ? fmtMoney(q.turnover) : '—', 'flat']]);

    const lastT = new Date((bars[bars.length - 1].t + intra.gmtoffset) * 1000);
    const hh = String(lastT.getUTCHours()).padStart(2, '0');
    const mm = String(lastT.getUTCMinutes()).padStart(2, '0');
    $('#rt-note').textContent = twMarketOpen() && barDay === twToday() ? `走勢到 ${hh}:${mm}，可能慢 1～2 分鐘` : barDay === twToday() ? '' : `${lastT.getUTCMonth() + 1}/${lastT.getUTCDate()} 的走勢`;
  } catch (e) {
    if (stock !== currentStock) return;
    rtDone = stock.stock_id;
    if (!rtHandle) { container.innerHTML = isEmergingStock(stock.stock_id) ? '<div class="error-msg plain">興櫃股票沒有盤中走勢，右上角是最近一天的收盤價</div>' : `<div class="error-msg can-retry">走勢暫時抓不到（${errText(e)}）</div>`; $('#rt-stats').innerHTML = ''; $('#rt-note').textContent = ''; }
    // 走勢抓不到（例：興櫃股）時，右上角至少顯示最近收盤價，不要一直停在「載入中…」
    if (/載入中/.test($('#dq-change').textContent)) {
      const rows = await Api.daily(stock, 14).catch(() => []);
      if (stock !== currentStock) return;
      const last = rows[rows.length - 1], p = rows[rows.length - 2];
      if (last) applyHeaderQuote(last.close, p ? last.close - p.close : 0, p && p.close ? ((last.close - p.close) / p.close) * 100 : 0);
      else { $('#dq-change').textContent = '無報價'; }
    }
  }
}

// ---- K線 ----
function klineContainerHeight() {
  const intraday = klineInterval !== '1d';
  const extraPanes = (klineOpts.showInst && !intraday ? 1 : 0) + (klineOpts.indicator ? 1 : 0)
    + (klineOpts.showMargin && !intraday && klineData.margin.length ? 1 : 0) + (klineOpts.showHolding && !intraday && klineData.holding.length ? 1 : 0)
    + (klineOpts.showMain && !intraday && (klineData.main || []).length ? 1 : 0);
  if (klPeriod()) return 320 + (klInd() ? 85 : 0);
  // 2026-11-26：K 棒主區拉高（原本 260，開兩個副圖後主區只剩一半）
  return 320 + extraPanes * 85;
}

// 日 K 暖身天數（日曆天）：至少 130 天，最長的均線要再多（MA240 ≈ 360 天）
function warmDays() { return Math.max(130, Math.ceil(Math.max(0, ...maActive().map(m => m.n)) * 1.5)); }

// 籌碼分布（2026-11-22，仿籌碼K線）：區間內每根日 K 的成交量平均分到「最低～最高」之間的價位，
// 加總成 24 個價格區段的橫條圖 → 看哪個價位成交最密集（常被當成套牢區或支撐區），標出目前價格。
// 說明一律收在「怎麼看」裡，頁面先給數字
const howTo = (t, label = '怎麼看') => `<details class="how"><summary>${label}</summary><p class="hint">${t}</p></details>`;
// 每頁最上面的「答案」：標題｜日期、大數字、一兩行補充。資料還沒到時用同樣的行數先占位置，下面才不會跳
const ansHtml = (t, when, big, ...sub) => `<div class="ans"><div class="ans-t">${t}<span>${when || ''}</span></div><div class="ans-n">${big}</div>${sub.map(s => `<div class="ans-s">${s}</div>`).join('')}</div>`;
const ansWait = (t, lines = 1) => ansHtml(t, '', '<span class="dim">—</span>', ...Array(lines).fill('&nbsp;'));
const mdTxt = d => d ? `${+String(d).slice(5, 7)}/${+String(d).slice(8, 10)}` : '';
// 某一塊沒抓到：留一行「點這裡重試」（原本整塊不見，也不會自己回來）
function failLine(box, what, again) { box.innerHTML = `<button type="button" class="fail-line">${what}這次沒抓到　點這裡重試</button>`; box.firstChild.onclick = () => { box.innerHTML = '<div class="fail-line dim">載入中…</div>'; again(); }; }
// 長表格先露 10 列，其餘按了才出現
function foldTable(tb, unit) {
  const wrap = tb.closest('.table-wrap'), n = tb.tBodies[0] ? tb.tBodies[0].rows.length : 0, old = wrap.nextElementSibling;
  if (old && old.classList.contains('tb-more')) old.remove();
  tb.classList.toggle('fold', n > 12);
  if (n <= 12) return;
  wrap.insertAdjacentHTML('afterend', `<button type="button" class="tb-more">看全部 ${n} ${unit}</button>`);
  wrap.nextElementSibling.onclick = e => { tb.classList.remove('fold'); e.currentTarget.remove(); };
}
function klCapRows(rows) {
  const ev = klineData.adj && klineData.adj.ok ? [] : klineData.capEv || [];
  return !ev.length ? rows : rows.map(r => { let f = 1, v = 1; for (const e of ev) if (r.date < e[0]) { f *= e[2] / e[1]; v *= e[3]; } return f === 1 ? r : { ...r, min: r.min * f, max: r.max * f, vpv: (r.Trading_Volume || 0) * v }; });
}
function paintVolumeProfile() {
  const box = $('#kl-vp');
  if (!box) return;
  const rows = klineInterval === '1d' ? klCapRows(klineData.win ? klineData.price.slice(-klineData.win) : klineData.price) : [];  // 只算畫面上選的區間
  if (rows.length < 10) { box.innerHTML = ''; return; }
  const lo = Math.min(...rows.map(r => r.min)), hi = Math.max(...rows.map(r => r.max));
  if (!(hi > lo)) { box.innerHTML = ''; return; }
  const N = 24, step = (hi - lo) / N, bins = new Array(N).fill(0);
  for (const r of rows) {
    const v = ((r.vpv != null ? r.vpv : r.Trading_Volume) || 0) / 1000, a = r.min, b = r.max;
    if (!v) continue;
    if (b <= a) { bins[Math.min(N - 1, Math.floor((a - lo) / step))] += v; continue; }
    for (let k = Math.max(0, Math.floor((a - lo) / step)); k <= Math.min(N - 1, Math.floor((b - lo) / step)); k++) {
      const s = Math.max(a, lo + k * step), e = Math.min(b, lo + (k + 1) * step);
      if (e > s) bins[k] += v * (e - s) / (b - a);
    }
  }
  const max = Math.max(...bins), total = bins.reduce((x, y) => x + y, 0);
  const last = rows[rows.length - 1].close, curK = Math.min(N - 1, Math.max(0, Math.floor((last - lo) / step)));
  const peakK = bins.indexOf(max);
  const above = bins.slice(curK + 1).reduce((x, y) => x + y, 0) / total * 100;  // 目前價以上的成交占比（上方套牢量）
  const months = Math.round(rows.length / 21);
  const pk = lo + (peakK + 0.5) * step;
  box.innerHTML = `<div class="section-label">籌碼分布 <small>近 ${months} 個月成交量落在哪些價位${klineData.adj && klineData.adj.ok && klineData.adj.n ? `（還原價）` : ``}</small></div>
    <div class="ans-s pad">成交最多的價位約 <b>${pxFmt(pk)}</b>。有 <b>${above.toFixed(0)}%</b> 的量買在比現在（${pxFmt(last)}）高的價位。</div>
    <div class="vp-wrap">${bins.map((v, k) => k).reverse().map(k => {
      const p0 = lo + k * step, p1 = p0 + step;
      return `<div class="vp-row${k === curK ? ' cur' : ''}${k === peakK ? ' peak' : ''}"><span class="vp-px">${numFmt((p0 + p1) / 2, (p1 > 100 ? 0 : 2))}</span><span class="vp-bar"><i style="width:${(bins[k] / max * 100).toFixed(1)}%;background:${k === peakK ? 'var(--accent)' : p0 > last ? 'rgba(201,209,217,0.28)' : 'rgba(122,162,247,0.6)'}"></i></span><span class="vp-pct">${(bins[k] / total * 100).toFixed(1)}%</span></div>`;
    }).join('')}</div>
    ${howTo('藍色＝買在現價以下的量，灰色＝買在現價以上的量（那時候買的人現在還沒賺錢），金色＝成交最多的價位，白框＝現在的價位。用每天的高低價和成交量估算，不是每個人真正的成本。')}`;
}

// 2026-12-17（許願池「可以改成這樣」，仿籌碼K線）：個股 K 線的副圖標籤、畫面內最高／最低價、指標下拉
// 關掉（回舊樣子）：localStorage.kl_look='0'
function klLook() {
  let off = false; try { off = localStorage.getItem('kl_look') === '0'; } catch (e) {}
  if (off) return {};
  return { paneLabels: true, hiLo: true, onIndicator: v => { const b = document.querySelector(`#kline-layers [data-indicator="${v}"]`); if (b) b.click(); } };
}

function redrawKline(keepRange = false) {
  const container = $('#chart-kline');
  // 剛切週期、新資料還沒到：手上還是舊週期的 K 棒，先不要畫（原本會用 60 分的設定畫日 K）
  if (!klineData.price.length || klineData.interval !== klineInterval) return;
  // 自動更新時保留使用者目前縮放／捲動的範圍（不然每分鐘都跳回預設）
  let range = null;
  if (keepRange && charts.kline) { try { range = charts.kline.timeScale().getVisibleLogicalRange(); } catch (e) {} }
  container.style.height = `${klineContainerHeight()}px`;
  // K 線型態（js/kpattern.js）：只有日 K、非 ETF；除權息日還沒載入前先不畫（避免假缺口閃一下）；盤中最後一根不判斷
  const adj = klineData.adj && klineData.adj.ok ? klineData.adj : null;  // 還原權息（js/kladj.js）；型態一律用原始價（回測也是用原始價）
  const patOn = klineOpts.showPat && klineInterval === '1d' && typeof kpDetect === 'function' && !(currentStock && /^00/.test(currentStock.stock_id));
  const pats = patOn && klineData.exd !== undefined ? kpDetect(klineData.base || klineData.price, { skipLast: twMarketOpen(), exd: adj ? klineData.exd.concat(adj.ev.map(e => e.date)) : klineData.exd }) : null;
  if (pats && adj && adj.n) pats.forEach(p => { p.desc = `（以當時原價判斷）${p.desc}`; });
  // 主力買進均價（2026-12-03，路線圖第 7 步；tab-chips.js mainAvgCost）：跟著「主力」開關
  const mainOn = klineOpts.showMain && klineInterval === '1d';
  const mcost = mainOn && typeof mainAvgCost === 'function' && (klineData.main || []).length ? mainAvgCost(adj ? klineData.main.map(r => { const a = klAdjAt(adj, r.date); return { ...r, buy: r.buy * a.vf, buyCost: r.buyCost * a.f }; }) : klineData.main, currentStock && currentStock.stock_id) : null;
  const per = klPeriod();
  const dec = Math.min(...klineData.price.map(r => r.min || r.close)) >= 500 ? 0 : 2;
  const axDec = klineData.price[klineData.price.length - 1].close >= 500 ? 0 : 2;  // 右邊刻度
  const adjBadge = adj ? i => klAdjBadge(i, per) : null;
  if (per) {
    charts.kline = renderKLine(container, klineData.price, { showInst: false, indicator: klInd(), maList: per.ma, visibleBars: per.show,
      infoEl: $('#kl-info'), liveLast: twMarketOpen(), dec, auto: true, axDec, refBy: adj ? null : klineData.refBy, refNm: klineData.refNm, ...klLook(), adjBadge });
    paintVolumeProfile();
    const lg = $('#kl-legend');
    if (lg) {
      const last = klineData.price[klineData.price.length - 1], md = d => d.slice(5).replace('-', '/');
      const open = per.kind === 'w' ? (typeof ixWeekClosed === 'function' && !ixWeekClosed(last)) : last.end.slice(0, 7).replace('-', '') === twToday().slice(0, 6);
      lg.innerHTML = (klLook().paneLabels ? '' : per.ma.map(m => `<span><span class="dot" style="background:${m.color}"></span>${m.label}</span>`).join('')) +
        `<span class="dim">一根＝一${per.name}；最右邊＝${md(last.date)}～${md(last.end)}${open ? `（本${per.name}還沒收完，數字會變）` : ''}；週月K 不疊法人、主力等每日資料${per.kind === 'm' && klInd() === 'macd' ? '；圖只有近 5 年資料，柱子很接近 0 時，會和選股的月K條件差一點點' : ''}${klAdjOn ? `` : `；價格未還原除權息`}</span>${klAdjLegend()}`;
    }
    if (range && charts.kline) { try { charts.kline.timeScale().setVisibleLogicalRange(range); } catch (e) {} }
    return;
  }
  charts.kline = renderKLine(container, klineData.price, {
    mainCost: mcost,
    patterns: pats || [],
    instRows: klineData.inst,
    holdingRows: klineData.holding,
    marginRows: klineData.margin,
    showInst: klineOpts.showInst && klineInterval === '1d',
    showHolding: klineOpts.showHolding && klineInterval === '1d',
    showMargin: klineOpts.showMargin && klineInterval === '1d',
    maList: maActive(),
    mainRows: klineData.main || [],
    showMain: klineOpts.showMain && klineInterval === '1d',
    showBBand: klineOpts.showBBand,
    indicator: klineOpts.indicator,
    intraday: klineInterval !== '1d',
    // 2026-11-26：預設放大＝日 K 先顯示最近 KL_ZOOM_BARS 根（資料仍載入整個區間，手指縮放／左滑看更多）；
    // 按了區間按鈕（3月／半年／1年／2年）＝要看那整段 → klineFull，同一次開 App 內維持
    refBy: adj ? null : klineData.refBy, refNm: klineData.refNm, auto: true, axDec,
    visibleBars: klineInterval === '1d' ? (klineFull ? klineData.win : Math.min(klineData.win || KL_ZOOM_BARS, KL_ZOOM_BARS)) : { '60m': 40, '5m': 66 }[klineInterval],
    infoEl: $('#kl-info'),
    liveLast: klineInterval === '1d' && twMarketOpen(),
    dec,
    ...klLook(),
    adjBadge,
  });
  paintVolumeProfile();
  // 預設放大時區間按鈕都不亮（畫面不是那整段）；按了才亮
  $$('#kline-range .range-btn').forEach(b => b.classList.toggle('active', klineFull && Number(b.dataset.range) === klineRange));
  // 圖例：只列畫面上真的有的線
  const lg = $('#kl-legend');
  if (lg) {
    // 2026-12-17：新樣子的均線數值（有顏色）已在圖上方資訊列，圖例只留說明
    const it = klLook().paneLabels ? [] : maActive().map(m => [m.color, `MA${m.n}`]);
    if (klineOpts.showBBand) it.push(['rgba(242,199,68,0.6)', '布林']);
    if (klineOpts.showMain && klineInterval === '1d') it.push([MC_COLOR, !(klineData.main || []).length ? (klineData.mainBad ? `主力：${currentStock && isEmergingStock(currentStock.stock_id) ? '興櫃股票沒有這項資料' : '這次沒抓到'}` : '主力載入中…')
      : `主力＝買超最多的 15 個分點減賣超最多的 15 個，只有近 20 日${mcost ? `；虛線＝這些買超分點近 ${mcost.n} 日的平均買價，不是支撐壓力` : ''}`]);
    if (klineOpts.showPat && klineInterval === '1d') it.push(['#ffd166', !patOn ? '型態：ETF 不標' : !pats ? '型態載入中…'
      : pats.reason ? `型態：${pats.reason}` : `型態${pats.length ? '' : '（近 60 根沒有）'}：缺＝跳空 突＝突破 破＝跌破 吞＝吞噬 背＝價漲量縮・長按看說明・${typeof kpLegendNote === 'function' ? kpLegendNote() : '不是買賣訊號'}`]);
    lg.innerHTML = it.map(([c, t]) => `<span><span class="dot" style="background:${c}"></span>${t}</span>`).join('') + '<span class="dim">長按 K 線滑動看當天</span>' + (klineInterval === '1d' ? klAdjLegend() : '<span class="dim">分鐘線的成交量會比實際少（來源是 Yahoo），看大小就好</span>');
  }
  if (range && charts.kline) {
    try {
      const ch = charts.kline;
      ch._keepRange = range;
      ch.timeScale().setVisibleLogicalRange(range);
      // 使用者之後自己捲動/縮放，就改記新的範圍
      ch.timeScale().subscribeVisibleLogicalRangeChange(r => { if (r) ch._keepRange = r; });
    } catch (e) {}
  }
}

// K 線疊融資、大戶（2026-11-21）：開著才抓，抓到後重畫（不擋 K 線先出來）
// 融資：Api.margin（近 40 日 mk、更早 FinMind）→ 每日餘額與增減（張）
// 大戶：集保每週（Backend.holders）→ 400 張以上持股比例；週資料的日期對到「那天或之前最後一個交易日」
async function klineLoadLayers(stock, tk) {
  const kd = klineData;  // 2026-12-24 修：晚回來的資料只能寫進當初那一檔的資料（原本換股後會把 A 的主力／融資疊到 B 的圖）
  if (kd.stock && kd.stock !== stock.stock_id) return;
  const dates = kd.price.map(r => r.date);
  if (!dates.length) return;
  const snap = d => { let v = null; for (const x of dates) { if (x <= d) v = x; else break; } return v; };
  const jobs = [];
  if (klineOpts.showMargin && !kd.margin.length) jobs.push(Api.margin(stock.stock_id, klineRange).then(rows => {
    const set = new Set(dates);
    kd.margin = (rows || []).filter(r => set.has(r.date)).map(r => ({
      date: r.date, bal: r.MarginPurchaseTodayBalance,
      chg: r.MarginPurchaseYesterdayBalance != null && r.MarginPurchaseTodayBalance != null ? r.MarginPurchaseTodayBalance - Math.round(r.MarginPurchaseYesterdayBalance * Mk.capDay(stock.stock_id, r.date)) : null,
    }));
  }).catch(() => {}));
  if (klineOpts.showHolding && !kd.holding.length) jobs.push(Backend.holders(stock.stock_id, 26).then(weeks => {
    const seen = new Set();
    kd.holding = (weeks || []).map(w => {
      const d = snap(`${w.d.slice(0, 4)}-${w.d.slice(4, 6)}-${w.d.slice(6, 8)}`);
      const pct = (w.pct || []).slice(11, 15).reduce((a, b) => a + (b || 0), 0);  // 第 11～14 級＝400 張以上
      return d && !seen.has(d) && (seen.add(d), true) ? { date: d, percent: Math.round(pct * 100) / 100 } : null;
    }).filter(Boolean);
  }).catch(() => {}));
  // 主力買賣超（近 20 個交易日，分點頁同一份資料；第一次約 6 秒）
  if (klineOpts.showMain && !(kd.main || []).length && typeof getMainHist === 'function') jobs.push((isEmergingStock(stock.stock_id) ? Promise.reject(new Error('興櫃')) : getMainHist(stock.stock_id)).then(rows => {
    const set = new Set(dates);
    kd.main = (rows || []).filter(r => set.has(r.date)).map(r => ({ date: r.date, net: r.net, buy: r.buy, buyCost: r.buyCost }));
    kd.mainBad = !kd.main.length;
  }).catch(() => { kd.mainBad = true; }));
  // K 線型態（2026-12-03）：要知道除權息日（那天的缺口是假的）→ mk/f 分檔的 d
  if (klineOpts.showPat && kd.exd === undefined) {
    if (typeof mkShard === 'function') jobs.push(mkShard(stock.stock_id).then(f => { kd.exd = ((f && f.d) || []).concat((f && f.x) || []).map(x => x[0]); }).catch(() => { kd.exd = []; }));
    else kd.exd = [];
  }
  if (!jobs.length) return;
  await Promise.all(jobs);
  if ((tk == null ? currentStock === stock : tabLive('kline', tk, stock)) && klineData.stock === stock.stock_id) klLateDraw();
}

// 週K／月K 時：藏起每日資料的疊圖（法人、主力、型態、融資、大戶）和自訂均線；指標按鈕亮週月自己的設定
function klPaintPeriodBar() {
  const per = klineInterval !== '1d';
  $$('#kline-layers [data-layer="inst"],#kline-layers [data-layer="main"],#kline-layers [data-layer="pat"],#kline-layers [data-layer="margin"],#kline-layers [data-layer="hold"]')
    .forEach(b => { b.style.display = per ? 'none' : ''; });
  $('#kl-ma-btn').style.display = klPeriod() ? 'none' : '';
  klAdjPaintBtn();
  const ind = klInd() || '';
  $$('#kline-layers [data-indicator]').forEach(b => b.classList.toggle('active', (b.dataset.indicator || '') === ind));
}

// ---- 還原權息開關（2026-12-22；計算在 js/kladj.js）----
// klineData.base＝原始日K；klineData.price＝畫面用（還原時是另一份新陣列）；klineData.adj＝{ok, ev, n, big, why}
function klAdjSet(adj) {
  const per = klPeriod(), src = adj && adj.ok ? klAdjRows(klineData.base, adj) : klineData.base;
  klineData.adj = adj || null;
  klineData.price = per ? ixAggregate(src, per.kind) : src;
  klineData.rawBy = adj && adj.ok ? new Map(klineData.base.map(r => [r.date, r.close])) : null;
}
function klAdjLate(p, base) {
  p.then(a => { if (klAdjOn && klineData.base === base && klineData.interval === klineInterval && (klineInterval === '1d' || klPeriod())) { klAdjSet(a); klLateDraw(); } });
}
function klAdjToggle() {
  klAdjOn = !klAdjOn;
  try { localStorage.setItem('kl_adj', klAdjOn ? '1' : '0'); } catch (e) {}
  klAdjPaintBtn();
  if (!currentStock || !klineData.base || klineData.stock !== currentStock.stock_id || klineData.interval !== klineInterval || !(klineInterval === '1d' || klPeriod())) return;
  klAdjSet(null);
  if (klAdjOn) { klAdjForget(currentStock.stock_id); klAdjLate(klAdjFor(currentStock, klineData.base), klineData.base); }
  redrawKline(true);  // 根數不變 → 保留縮放位置
}
function klAdjPaintBtn() {
  const b = $('#kl-adj-btn');
  if (!b) return;
  b.style.display = klineInterval === '1d' || klPeriod() ? '' : 'none';
  b.classList.toggle('active', klAdjOn);
}
function klAdjLegend() {
  if (!klAdjOn) {
    const c = (klineData.capEv || []).slice(-1)[0];
    return c ? `<span class="kl-adj-bad">${c[0].slice(0, 4) === twToday().slice(0, 4) ? '' : c[0].slice(0, 4) + '/'}${mdTxt(c[0])} ${c[4]}，之前的股價和張數不能直接跟現在比；按「還原權息」就接得起來</span>` : '';
  }
  const a = klineData.adj;
  const t = !a ? '還原權息：資料載入中，先顯示原價…'
    : !a.ok ? `⚠︎ 沒有還原，目前是原價：${a.why}`
    : !a.n ? '還原權息：這段期間沒有除權息，跟原價一樣'
    : `還原權息：過去價格已照 ${a.n} 次除權息${a.big ? '（含分割或減資，前後成交張數不能直接比）' : ''}調整，不是當時成交價；均線、指標也用還原價算`;
  return `<span class="${a && !a.ok ? 'kl-adj-bad' : 'dim'}">${t}</span>`;
}
// 圖左上角小標：平常「還原價」，長按較早的 K 棒時多顯示當天實際收盤
function klAdjBadge(i, per) {
  const r = klineData.price[i];
  const raw = r && klineData.rawBy ? klineData.rawBy.get(per ? r.end : r.date) : null;
  return raw != null && Math.abs(raw / r.close - 1) > 0.0005 ? `<span class="dim">實際收 </span><b>${numFmt(raw, 2)}</b>` : '';
}

// 除權息、減資、分割那天的漲跌要跟「參考價」比（例：除息 5 元、股價跌 5 元＝平盤）。原價顯示時用。
// 回傳 {d: [[除權息日, 權息金額]], x: [[恢復買賣日, 前收, 參考價, 股數倍率, 減資／分割]]}；股票用 mk/f，ETF 用 kladj 的 FinMind 資料
async function klExDays(stock) {
  const id = stock.stock_id;
  if (!/^00/.test(id)) { const f = await mkShard(id); return { d: (f && f.d) || [], x: (f && f.x) || [] }; }
  const ev = (await klAdjEvents(id)).ev;
  return { d: ev.filter(e => e.k === 'div').map(e => [e.date, e.before - e.after]), x: ev.filter(e => e.k !== 'div').map(e => [e.date, e.before, e.after, e.vf, e.k === 'red' ? '減資' : '分割']) };
}
function klRefFill(kd, ex) {
  if (!ex) return;
  const per = !!(kd.price[0] && kd.price[0].end), rows = per ? kd.price : kd.base, at = new Map(rows.map((r, i) => [r.date, i]));
  if (!per) for (const [d, v] of ex.d) { const i = at.get(d), p = i > 0 ? rows[i - 1].close - v : 0; if (v > 0 && p > 0) kd.refBy.set(d, p); }
  const from = rows[per || !kd.win ? 0 : Math.max(0, rows.length - kd.win)].date;
  kd.capEv = ex.x.filter(e => e[0] > from && e[0] <= kd.base[kd.base.length - 1].date);
  for (const e of ex.x) {  // 週K、月K：算在那一根裡
    const i = rows.findIndex(r => (r.end || r.date) >= e[0]);
    if (i > 0 && rows[i - 1].date < e[0]) { kd.refBy.set(rows[i].date, rows[i - 1].close * e[2] / e[1]); kd.refNm.set(rows[i].date, e[4]); }
  }
}
// 新的 K 棒到了：手指正按著圖就等放開再換
const klHeld = () => { const b = $('#chart-kline'); return !!(b._qcHold && b._qcHold()); };
let klFreshT = null, klLateT = null;
function klFresh() {
  clearTimeout(klFreshT);  // 同一次會有好幾份資料先後到（不同天數）→ 合成一次
  klFreshT = setTimeout(() => {
    if (!$('#screen-detail').classList.contains('active') || !$('#pane-kline').classList.contains('active')) { loadedTabs.kline = false; return; }
    if (klHeld()) klFresh(); else loadKline(true);
  }, 400);
}
// 晚到的疊圖（主力、融資、除權息…）：資料已經放進 klineData，等手指離開再畫
function klLateDraw() {
  clearTimeout(klLateT);
  const kd = klineData;
  if (!klHeld()) return redrawKline(true);
  klLateT = setTimeout(() => { if (kd === klineData) klLateDraw(); }, 400);
}

async function loadKline(silent = false) {
  const container = $('#chart-kline');
  const stock = currentStock;
  const tk = tabTicket('kline');
  if (!silent || !klineData.price.length) container.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const per = klPeriod();
    const intraday = klineInterval !== '1d' && !per;
    const exP = intraday ? null : klExDays(stock).catch(() => null);
    // Daily rows always drive the header (prev-close fallback); intraday bars only draw the chart.
    const [priceRows, instRows, chartRows] = await Promise.all([
      // 2026-11-26：日 K 多抓 130 天，讓 MA60、KD、MACD、RSI、布林在畫面最左邊就已經算好（畫面只顯示選的區間）
      // 週K／月K：約 5 年日K（指標用全部算，畫面先顯示最近 52 週／36 個月）
      per ? klLongDaily(currentStock) : Api.daily(currentStock, intraday ? 10 : klineRange + warmDays()),
      intraday || per ? Promise.resolve([]) : Api.institutional(currentStock.stock_id, klineRange).catch(() => []),
      intraday ? Backend.kbar(currentStock, klineInterval) : Promise.resolve(null),
    ]);
    if (!tabLive('kline', tk, stock)) return;
    if (!priceRows.length) { container.innerHTML = `<div class="error-msg plain">${noDataText(stock, ' K 線')}</div>`; return; }
    // 還原權息：最多等 2.5 秒（有快取就是立刻），還沒好先畫原價，回來再換上
    let adj = null, adjP = null;
    if (klAdjOn && !intraday) {
      adjP = klAdjFor(stock, priceRows);
      adj = await Promise.race([adjP, new Promise(r => setTimeout(() => r(null), silent ? 8000 : 2500))]);
      if (!tabLive('kline', tk, stock)) return;
      if (!klAdjOn) adj = null;
    }
    const drawRows = per ? ixAggregate(priceRows, per.kind) : (chartRows || priceRows);
    if (!drawRows.length) { container.innerHTML = '<div class="error-msg plain">這檔沒有分鐘線，可以看日K、週K、月K</div>'; return; }
    const keep = klineData.stock === stock.stock_id ? klineData : {};
    const cutoff = daysAgo(klineRange);
    const win = intraday || per ? null : drawRows.filter(r => r.date >= cutoff).length;  // 畫面上要顯示幾根（其餘是暖身用）
    klineData = { price: drawRows, inst: instRows, holding: keep.holding || [], margin: keep.range === klineRange ? (keep.margin || []) : [], main: keep.main || [], mainBad: keep.mainBad, exd: keep.exd, base: priceRows, adj: null, stock: stock.stock_id, interval: klineInterval, refBy: new Map(), refNm: new Map(), capEv: [], range: klineRange, win, warm: warmDays() };
    if (adj) klAdjSet(adj);
    const kd = klineData, end = priceRows[priceRows.length - 1].date;
    if (exP) {
      const ex = await Promise.race([exP, new Promise(r => setTimeout(() => r(null), 500))]);
      if (kd !== klineData || !tabLive('kline', tk, stock)) return;
      if (ex) klRefFill(kd, ex);
      else exP.then(d => { if (kd !== klineData) return; klRefFill(kd, d); if (kd.refBy.has(end) || kd.capEv.length) klLateDraw(); });
    }
    redrawKline(silent);
    if (adjP && !adj) klAdjLate(adjP, priceRows);
    if (!intraday && !per) klineLoadLayers(stock, tk);

    const last = priceRows[priceRows.length - 1];
    const prev = priceRows.length > 1 ? priceRows[priceRows.length - 2] : last;
    let price = last.close;
    const pv = (kd.interval === '1d' && kd.refBy.get(end)) || prev.close;
    let change = last.close - pv;
    let pct = pv ? (change / pv) * 100 : 0;

    // Prefer a live quote (盤中即時) over FinMind's end-of-day close when available.
    try {
      const quotes = await Backend.quote([currentStock]);
      const q = quotes[currentStock.stock_id];
      if (q && q.price != null && !(q.date && q.date !== twToday() && twMarketOpen())) {
        price = q.price;
        change = q.change;
        pct = q.changePercent;
        // 今天剛除權息：報價的漲跌是跟參考價比的，K 線上面那行要一致
        const ref = q.price - q.change;
        if (kd === klineData && q.change != null && kd.interval === '1d' && q.date === end.replace(/-/g, '') && Math.abs(last.close - q.price) < 0.011 && Math.abs(ref - prev.close) > Math.max(0.011, prev.close * 0.0005) && Math.abs((kd.refBy.get(end) || 0) - ref) > 0.011) { kd.refBy.set(end, ref); redrawKline(true); }
      }
    } catch (e) {
      console.warn('live quote fetch failed', e);
    }
    if (stock !== currentStock) return;  // 等報價期間換了股票：別把上一檔的價格寫到新股票的標題

    applyHeaderQuote(price, change, pct);
  } catch (e) {
    if (silent && klineData.stock === stock.stock_id && klineData.price.length) return;  // 盤中自動更新失敗：保留原本的圖，下一輪再試
    if (tabLive('kline', tk, stock)) container.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

// 2026-10-22：手機儲存空間（localStorage，iPhone 約 5MB）整理。FinMind 快取每看一檔就多一份（法人 180 天一份就上百 KB），
// 用久了會塞滿，之後清單、分頁、報價紀錄都寫不進去。開 App 時：FinMind 快取只留最近用到的 40 份、刪掉 2 天前的興櫃收盤價暫存。
function pruneStorage() {
  try {
    const fm = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith('fmfb_')) { let t = 0; try { t = JSON.parse(localStorage.getItem(k)).t || 0; } catch (e) {} fm.push([k, t]); }
      else if (k.startsWith('eclose_')) { try { if (Date.now() - JSON.parse(localStorage.getItem(k)).t > 2 * 86400e3) fm.push([k, -1]); } catch (e) {} }
    }
    fm.filter(x => x[1] === -1).forEach(([k]) => localStorage.removeItem(k));
    const keep = fm.filter(x => x[1] !== -1).sort((a, b) => b[1] - a[1]);
    // 還原權息用的除權息／減資小檔（每份約 0～5KB）另外算，留 80 份，不擠掉法人、財報的 40 份
    const adjK = x => /DividendResult|CapitalReduction|SplitPrice/.test(x[0]);
    // 後端暫存 bk_：留最近用的，加起來最多約 150 萬字（2027-01-01：原本從不清，看過約 100 檔就把手機給的空間塞滿）；3 天前的也清
    const bk = Object.keys(localStorage).filter(k => k.startsWith('bk_')).map(k => { const v = localStorage.getItem(k) || ''; let t = 0; const m = /^\{"t":(\d+)/.exec(v); if (m) t = +m[1]; return [k, t, v.length]; }).sort((a, b) => b[1] - a[1]);
    let size = 0;
    bk.forEach(([k, t, n]) => { size += n; if (size > 15e5 || Date.now() - t > 3 * 86400e3) localStorage.removeItem(k); });
    const fix = 'mkfix_' + twToday();
    Object.keys(localStorage).filter(k => k.startsWith('mkfix_') && k !== fix).forEach(k => localStorage.removeItem(k));
    keep.filter(x => !adjK(x)).slice(40).concat(keep.filter(adjK).slice(80)).forEach(([k]) => localStorage.removeItem(k));
  } catch (e) { console.warn('pruneStorage', e); }
}

// ---- Event wiring ----
document.addEventListener('DOMContentLoaded', () => {
  pruneStorage();
  ensureStockIndex();
  // 訪客第一次用新版：清掉這台以前存的擁有者清單（之前清單是公開讀的）。擁有者填密碼後會從後端重新同步。
  if (!isOwner() && !localStorage.getItem('guest_v1')) { wipeOwnerLocal(); lsSet('guest_v1', '1'); }
  groups = loadGroupsLocal();
  groupsHadLocal = !!groups;
  normalizeGroups();
  if (isOwner() && (lsGet('groups_dirty') !== '1' || !lsGet('groups_base'))) lsSet('groups_base', JSON.stringify(groups));
  renderWatchlist();
  if (isOwner()) syncNow();

  // 報價即時性：盤中首頁每 20 秒更新；手機從背景切回來（或過了一段時間再打開）立刻更新。
  let wasOpen = twMarketOpen();
  setInterval(() => {
    const o = twMarketOpen();
    if (!document.hidden && homeActive() && (o || wasOpen)) refreshWatchlistQuotes();   // 剛收盤那一次也要更新，不然一直寫「盤中」
    wasOpen = o;
  }, 20000);
  // 2026-10-08：每次回到 App（切回前景、從主畫面重開、視窗取得焦點）都立刻抓最新報價（不看離開多久）；
  // 幾個事件常會連續觸發，1.5 秒內只做一次。
  let lastResume = 0;
  // 2026-10-22：在背景放超過 10 分鐘才回來 → 整頁重新載入（等於重開 App）。
  // iPhone 主畫面 App 常常幾天都不真正重開，記憶體裡卡住的狀態會一直留著；重新載入也會順便換上新版。
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); }, true);
  window.addEventListener('pagehide', () => { hiddenAt = hiddenAt || Date.now(); });
  const onResume = () => {
    if (document.hidden) return;
    if (hiddenAt && Date.now() - hiddenAt > 10 * 60e3 && !$('#modal').classList.contains('active')) {
      hiddenAt = 0;
      try { sessionStorage.qc_back = JSON.stringify([(document.querySelector('.screen.active') || {}).id, Date.now()]); } catch (e) {}
      location.reload();
      return;
    }
    hiddenAt = 0;
    if (Date.now() - lastResume < 1500) return;
    lastResume = Date.now();
    if (isOwner() && !syncing) { if (!groupsSynced) syncNow(); else if (lsGet('groups_dirty') === '1') { pushTries = 0; pushGroups(); } }
    if (homeActive()) refreshWatchlistQuotes();
    else if (currentStock && $('#screen-detail').classList.contains('active') && $('#pane-rt').classList.contains('active')) loadRealtime(true);
    else if (currentStock && $('#screen-detail').classList.contains('active') && $('#pane-kline').classList.contains('active')) { refreshHeaderQuote(); loadKline(true); }
    else if (currentStock && $('#screen-detail').classList.contains('active')) refreshHeaderQuote();
  };
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('pageshow', onResume);
  window.addEventListener('focus', onResume);
  // 快取先顯示了舊資料、新資料回來了 → 馬上換上去
  window.addEventListener('bk-fresh', e => {
    const key = e.detail;
    if (key === 'scores') { if (wlRendered.length) paintScores(wlRendered); return; }
    if (homeActive() && wlList.length && key === Backend.quoteKey(wlList)) { paintWatchlistQuotes(wlList, Backend.quotePeek(wlList) || {}, true); return; }
    if (!currentStock || !$('#screen-detail').classList.contains('active')) return;
    // 2026-12-25（v146）：原本只有「即時」會換，K 線、分點、大戶就停在舊的那份
    const id = currentStock.stock_id, on = t => $(`#pane-${t}`).classList.contains('active');
    if (key === `i_${id}` || key === Backend.quoteKey([currentStock])) { if (on('rt')) loadRealtime(true); }
    else if (key.startsWith(`d_${id}_`) || key === `k_${id}_${klineInterval}`) { Api.dailyForget(id); klFresh(); }
    else if (key === `b2_${id}_${branchPeriod}`) { if (on('branch') && branchMode !== 'warrant') loadBranch(true); else loadedTabs.branch = false; }
    else if (key === `h_${id}_26`) { if (on('holders') && holdData.weeks.length) holdLoadFull(currentStock); else loadedTabs.holders = false; }
  });

  $('#btn-group-menu').addEventListener('click', openGroupMenu);
  $('#wl-updated').addEventListener('click', () => {
    const st = $('#wl-updated').dataset.state;
    if (st === 'old') reloadFresh();                    // 停在前幾天：清掉暫存報價、整頁重新載入
    else if (st === 'bad') refreshWatchlistQuotes();    // 這次沒抓到：立刻再試
    else openQuoteLog();
  });
  $('#modal').addEventListener('click', (e) => { if ((e.target.id === 'modal' && Date.now() - modalAt > 400) || (e.target.closest && e.target.closest('[data-close]'))) closeModal(); });

  $('#search-input').addEventListener('input', (e) => {
    renderSearchResults(e.target.value);
  });
  $('#search-input').addEventListener('focus', () => ensureStockIndex());

  $('#btn-back').addEventListener('click', goHome);

  $('#btn-star').addEventListener('click', onStarClick);
  $('#btn-prev').addEventListener('click', () => stepStock(-1));
  $('#kl-ma-btn').addEventListener('click', openMaSettings);
  $('#btn-next').addEventListener('click', () => stepStock(1));

  $$('.tab-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      if (e.isTrusted) dropJump();
      wantTab = btn.dataset.tab;
      $$('.tab-btn').forEach(b => b.classList.remove('active'));
      $$('.tab-pane').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      $(`#pane-${btn.dataset.tab}`).classList.add('active');
      $('.tab-content').scrollTop = 0;  // 換頁籤從頭看（原本停在上一頁捲到的位置）
      scrollTabIntoView(btn);
      const tab = btn.dataset.tab;
      if (tab === 'rt') {
        loadRealtime(true);
      } else if (!loadedTabs[tab] || document.querySelector(`#pane-${tab} .can-retry`)) {
        loadedTabs[tab] = true;
        TAB_LOADERS[tab]();
        return;
      }
      // 上次有哪一段沒抓到 → 切回來就自己再抓一次
      document.querySelectorAll(`#pane-${tab} button.fail-line`).forEach(b => b.click());
    });
  });

  $$('#kline-range .range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('#kline-range .range-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      klineRange = Number(btn.dataset.range);
      klineFull = true;
      loadKline();
    });
  });

  $$('#kline-interval .range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      klTmpSet(false);  // 自己選了週期 → 結束暫時切換，指標與還原權息回到存的設定
      klSetInterval(btn.dataset.interval);
      loadKline();
    });
  });

  $$('#kline-layers [data-layer]').forEach(btn => {
    const k0 = { inst: 'showInst', bband: 'showBBand', margin: 'showMargin', hold: 'showHolding', ma: 'showMaExtra', main: 'showMain', pat: 'showPat' }[btn.dataset.layer];
    btn.classList.toggle('active', !!klineOpts[k0]);
    btn.addEventListener('click', () => {
      const key = { inst: 'showInst', bband: 'showBBand', margin: 'showMargin', hold: 'showHolding', ma: 'showMaExtra', main: 'showMain', pat: 'showPat' }[btn.dataset.layer];
      klineOpts[key] = !klineOpts[key];
      btn.classList.toggle('active', klineOpts[key]);
      if (key === 'showMain') lsSet('kl_main', klineOpts[key] ? '1' : '0');
      if (key === 'showPat') lsSet('kl_pat', klineOpts[key] ? '1' : '0');
      if (key === 'showMargin') lsSet('kl_margin', klineOpts[key] ? '1' : '0');
      if (key === 'showHolding') lsSet('kl_hold', klineOpts[key] ? '1' : '0');
      redrawKline(true);  // 保留縮放和位置（原本按一下就跳回最右邊）
      if ((key === 'showMargin' || key === 'showHolding' || key === 'showMain' || key === 'showPat') && klineOpts[key] && currentStock && klineInterval === '1d') klineLoadLayers(currentStock, null);
    });
  });

  klAdjPaintBtn();
  $('#kl-adj-btn').addEventListener('click', klAdjToggle);

  $$('#kline-layers [data-indicator]').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('#kline-layers [data-indicator]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (klPeriod()) { klineOpts.indW = btn.dataset.indicator || ''; try { localStorage.setItem('kl_ind_w', klineOpts.indW); } catch (e) {} }
      else klineOpts.indicator = btn.dataset.indicator || null;
      redrawKline(true);
    });
  });

  $$('#margin-range .range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('#margin-range .range-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      marginRange = Number(btn.dataset.range);
      loadMargin();
    });
  });

  $$('#branch-range .range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('#branch-range .range-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      branchPeriod = Number(btn.dataset.period);
      loadBranch();
    });
  });

  $$('#inst-range .range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('#inst-range .range-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      instRange = Number(btn.dataset.range);
      loadInstitutional();
    });
  });

  $('#hold-big').addEventListener('change', e => holdSet('b', Number(e.target.value)));
  $('#hold-retail').addEventListener('change', e => holdSet('r', Number(e.target.value)));
  $$('#hold-mode .range-btn').forEach(btn => btn.addEventListener('click', () => holdSet('m', btn.dataset.mode)));
  $('#hold-note').addEventListener('click', e => { if (e.currentTarget.classList.contains('can-retry') && currentStock) { e.stopPropagation(); holdLoadFull(currentStock); } });

  $$('#inst-who [data-who]').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('#inst-who [data-who]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      instWho = btn.dataset.who;
      drawInst();
    });
  });

  $('#btn-save-eps').addEventListener('click', async () => {
    if (!currentStock) return;
    // 「1.2.3」這類不是數字的內容，瀏覽器會回空字串 → 不能當成「清空」
    if ($('#eps-2026-input').validity.badInput || $('#eps-2027-input').validity.badInput) { $('#eps-status').textContent = '數字格式不對，沒有儲存'; return; }
    const a = $('#eps-2026-input').value.trim();
    const b = $('#eps-2027-input').value.trim();
    // 存檔要幾秒，這段時間可能已經翻到下一檔 → 結果只寫在原本那檔（原本會把「已儲存」寫到別檔、還把別檔打到一半的數字洗掉）
    const stock = currentStock, save = $('#btn-save-eps');
    $('#eps-status').textContent = '儲存中…';
    save.disabled = true;
    try {
      // 空白 = 清除（原本空白會被後端略過、舊數字留著卻顯示「已儲存」）
      await Backend.upsert(stock, {
        epsYear: epsYearShown,
        epsA: a === '' ? null : Number(a),
        epsB: b === '' ? null : Number(b),
      });
      // 2026-10-14 修：原本先寫「已儲存」再重新讀取，重新讀取一開始就清空狀態 → 使用者看不到「已儲存」
      const same = () => currentStock && currentStock.stock_id === stock.stock_id;  // 翻走再翻回來會是另一個物件，要比代號
      if (!same()) { toastOk(`${stock.stock_name} 的預估 EPS 已儲存`); return; }
      await loadEpsEstimate();
      if (same() && !$('#eps-status').textContent) $('#eps-status').textContent = '已儲存';
    } catch (e) {
      if (currentStock !== stock) { toastOk(`${stock.stock_name} 的預估 EPS 沒有存成功：${errText(e)}`); return; }
      $('#eps-status').textContent = `沒有存成功：${errText(e)}。數字還在，再按一次「儲存」`;
      save.disabled = false;
    }
  });

  $('#btn-settings').addEventListener('click', () => {
    $('#token-input').value = localStorage.getItem('finmind_token') || '';
    $('#backend-token-input').value = localStorage.getItem('backend_token') || '';
    $('#token-status').textContent = '';
    $('#import-status').textContent = ''; $('#settings-panel').classList.add('active');
  });
  $('#btn-settings-close').addEventListener('click', () => {
    $('#settings-panel').classList.remove('active');
  });
  $('#btn-save-token').addEventListener('click', async () => {
    localStorage.setItem('finmind_token', $('#token-input').value.trim());
    const bt = $('#backend-token-input').value.trim();
    const prevBt = localStorage.getItem('backend_token') || '';
    if (bt !== prevBt) {
      if (bt) {  // 先確認密碼對不對（錯的話後端回 401）。2026-12-24 修：原本網址少了後端主機，錯的密碼照樣存進去
        const btn = $('#btn-save-token'), st = $('#token-status');
        if (btn.disabled) return;
        btn.disabled = true;
        st.textContent = '確認密碼中…（約 2～15 秒）';
        let r = null;
        try { r = await gasGet(`action=groups&token=${encodeURIComponent(bt)}`); } catch (e) { console.warn('token check failed', e); }
        btn.disabled = false;
        if (!r) { st.textContent = '連不上後端，密碼沒有儲存。請稍後再試。'; return; }
        if (r.status === 401) { st.textContent = '密碼不正確，沒有儲存。'; return; }
        st.textContent = '';
      }
      // 訪客 ⇄ 擁有者：本機清單換掉（擁有者從後端重新同步；登出的裝置不留擁有者資料）
      wipeOwnerLocal();
      if (bt) localStorage.setItem('backend_token', bt); else { localStorage.removeItem('backend_token'); localStorage.setItem('guest_v1', '1'); }
      location.reload();
      return;
    }
    $('#settings-panel').classList.remove('active');
    toastOk('已儲存');
  });

  $('#btn-anchors-parse').addEventListener('click', async () => {
    const items = parseAnchorsReport($('#anchors-input').value);
    anchorsPending = items;
    $('#anchors-status').textContent = '';
    if (!items.length) {
      $('#anchors-preview').textContent = '沒有找到「名稱(代號)…YYYY/YYYY年EPS約A/B元」格式的標的，請確認貼的是完整週報內容。';
      $('#btn-anchors-apply').style.display = 'none';
      return;
    }
    await ensureStockIndex();
    const have = new Set(getWatchlist().map(s => s.stock_id));
    let Y = 2026;
    try { Y = await backendEpsYear(); } catch (e) {}
    anchorsYear = Y;
    const newest = Math.max(...items.map(i => i.year));
    const rows = items.map(i => {
      const late = i.year === Y - 1 && i.epsB != null;  // 12/18：舊一組年度 → 只取第二年寫進第一格
      const tag = i.year < Y && !late ? '<span class="down">略過（舊年度）</span>' : (have.has(i.stock_id) ? '更新' : '<b>新增</b>') + (late ? `（只取 ${Y} 年）` : '');
      return `${tag}　${i.stock_name}（${i.stock_id}）　${i.year}/${i.year + 1} EPS ${i.epsA} / ${i.epsB}`;
    });
    let head = '';
    if (newest > Y) {
      // 定錨已改用下一組年度 → 先問要不要切換（E 欄搬到 D 欄、年份 +1；後端會先備份工作表）
      head = `<b class="up">定錨週報已改用 ${newest}/${newest + 1} 年，App 目前是 ${Y}/${Y + 1} 年。</b><br>` +
        `按「切換年度並匯入」會：${Y + 1} 年 EPS 搬到第一欄、第二欄改放 ${Y + 2} 年（試算表會先自動備份）。<br><br>`;
      $('#btn-anchors-apply').textContent = `切換到 ${Y + 1}/${Y + 2} 年並匯入`;
    } else {
      $('#btn-anchors-apply').textContent = '確認匯入';
    }
    anchorsRollTo = newest > Y ? Y + 1 : null;
    $('#anchors-preview').innerHTML = head + rows.join('<br>');
    $('#btn-anchors-apply').style.display = '';
  });

  $('#btn-anchors-apply').addEventListener('click', async () => {
    if (!anchorsPending.length) return;
    $('#anchors-status').textContent = '寫入中…';
    try {
      let Y = anchorsYear;
      if (anchorsRollTo) {
        if (!confirm(`確定把 EPS 年度從 ${Y}/${Y + 1} 切換到 ${anchorsRollTo}/${anchorsRollTo + 1}？\n（試算表會先備份；一年只需做一次）`)) { $('#anchors-status').textContent = ''; return; }
        const r = await Backend.epsRollover(anchorsRollTo);
        Y = r.result.epsYear;
        BK.drop('list');
      }
      const res = await applyAnchorsItems(anchorsPending, Y);
      const ok = (res.results || []).filter(r => r.ok).length;
      $('#anchors-status').textContent = `已處理 ${ok} 檔（新增或更新 ${Y}/${Y + 1} EPS）`;
      $('#anchors-input').value = '';
      $('#anchors-preview').textContent = '';
      $('#btn-anchors-apply').style.display = 'none';
      anchorsPending = [];
      renderWatchlist();
    } catch (e) {
      $('#anchors-status').textContent = `寫入失敗：${e.message}`;
    }
  });

  $('#btn-import').addEventListener('click', async () => {
    const raw = $('#import-input').value;
    if (!raw.trim()) { $('#import-status').textContent = '先貼上股票代號'; return; }
    $('#import-status').textContent = '匯入中…';
    try {
      const result = await importWatchlist(raw);
      let msg = `已加入 ${result.added} 檔到「${activeGroup().name}」` + (result.same ? `，${result.same} 檔本來就有` : '');
      if (result.notFound.length) msg += `，找不到：${result.notFound.join('、')}`;
      $('#import-status').textContent = msg;
      $('#import-input').value = '';
      renderWatchlist();
    } catch (e) {
      $('#import-status').textContent = `匯入失敗：${e.message}`;
    }
  });
});
