// 盤中自選異動提示（2026-12-02，前端 v100；許願池最終目標路線圖第 4 步）
// 自選清單報價每 20 秒更新後，在右邊漲跌那一行後面加一個小標籤（.wl-live），每檔最多 1 個、整張清單最多 5 檔：
//   開板＝今天碰過漲停、現在在漲停價以下（連續 2 次報價都這樣才算）；鎖漲＝現價等於漲停價；跌開＝碰過跌停、現在在跌停價以上；
//   急拉／急殺＝跟約 5 分鐘前（3～10 分鐘）手機自己記的價格比，漲跌 ≥2%（以昨收為準），且今天漲跌同方向 ≥1%；
//   量增＝今天累計成交值 ÷（前 20 日平均成交值 × 這個時間點通常已成交的比例）≥2.5 倍。
// 專家小組定的保護：只用鉅亨報價（自帶昨收、漲跌停價，除權息、無漲跌幅限制都不會算錯）、報價日期要是今天、時間倒退的快照丟掉；
//   09:15 前不判斷量增、09:05 前／13:25 後不判斷急拉急殺；20 日均成交值 <3,000 萬不判斷量增；處置股（分盤撮合）不判斷量增。
// 第一次觸發的時間記在手機（當天），點標籤看「10:12 量增」這種紀錄。只描述盤中發生的事，沒有經過歷史回測，不是買賣訊號。
// 不想看：localStorage.im_off='1'。
const IM_RULE = { volRatio: 2.5, minMoney20: 30, jump: 2, dayMin: 1, holdMin: 5, maxShow: 5 };
// 台股一天累計成交值的大致比例（開盤、收盤量大的 U 型），中間線性內插；13:30 收盤集合競價後＝100%
const IM_CURVE = [[0, 0], [5, 0.08], [15, 0.15], [30, 0.25], [60, 0.38], [120, 0.55], [180, 0.70], [240, 0.85], [265, 0.92], [270, 1]];
const IM_KIND = {
  open: { txt: '開板', cls: 'warn', pri: 1, desc: '今天碰過漲停，現在打開（在漲停價以下）' },
  lock: { txt: '鎖漲', cls: 'up', pri: 2, desc: '現價等於漲停價' },
  dnop: { txt: '跌開', cls: 'warn', pri: 3, desc: '今天碰過跌停，現在打開（在跌停價以上）' },
  jup: { txt: '急拉', cls: 'up', pri: 4, desc: '約 5 分鐘內上漲 2% 以上' },
  jdn: { txt: '急殺', cls: 'down', pri: 4, desc: '約 5 分鐘內下跌 2% 以上' },
  vol: { txt: '量增', cls: 'warn', pri: 5, desc: '成交值是同時段平常的 2.5 倍以上' },
};
const imHist = {};   // id -> [{m, price}]（記憶體，最多 15 分鐘）
const imOpenCnt = {}; // id -> 連續幾次「碰過漲停、現在在下面」
let imNow = [];      // 目前亮著的 [{id, kind, ...}]
let imNotice = null;

const imOff = () => { try { return localStorage.getItem('im_off') === '1'; } catch (e) { return false; } };
const imMin = t => { const [h, mi, s] = (t || '0:0:0').split(':').map(Number); return h * 60 + mi + (s || 0) / 60 - 540; };
const imHM = m => { const x = Math.floor(m + 540); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
function imFrac(m) {
  if (m >= 270) return 1;
  for (let i = 1; i < IM_CURVE.length; i++) {
    const [a, fa] = IM_CURVE[i - 1], [b, fb] = IM_CURVE[i];
    if (m <= b) return fa + (fb - fa) * (m - a) / (b - a);
  }
  return 1;
}
// 當天觸發紀錄：{date, h:{id:{kind:{first, last}}}}
function imStore() {
  const today = twToday();
  let s = null;
  try { s = JSON.parse(localStorage.getItem('im_hits') || 'null'); } catch (e) {}
  if (!s || s.date !== today) s = { date: today, h: {} };
  return s;
}
function imSave(s) { try { localStorage.setItem('im_hits', JSON.stringify(s)); } catch (e) {} }

function imCheck(list, quotes, day, S) {
  const today = twToday();
  const out = [];
  for (const st of list) {
    const id = st.stock_id, q = quotes[id];
    if (!q || q.src !== 'cnyes' || q.date !== today || q.price == null || !q.prevClose) continue;
    const m = Math.min(imMin(q.time), 270);
    if (m < 0) continue;
    const H = S.h[id] || (S.h[id] = {});
    const hit = (k, extra) => { const x = H[k] || (H[k] = { first: imHM(m) }); x.last = m; Object.assign(x, extra || {}); };
    // 價格紀錄：時間倒退的丟掉；中間斷超過 10 分鐘（切到背景）就重來
    const h = imHist[id] || (imHist[id] = []);
    const last = h[h.length - 1];
    if (last && m - last.m > 10) h.length = 0;
    if (!last || m > last.m) h.push({ m, price: q.price });
    while (h.length && m - h[0].m > 15) h.shift();
    const lu = q.limitUp > 0 ? q.limitUp : null, ld = q.limitDown > 0 ? q.limitDown : null;
    // 漲跌停
    if (lu && q.price >= lu) { hit('lock'); imOpenCnt[id] = 0; }
    if (lu && q.high >= lu && q.price < lu) {
      imOpenCnt[id] = (imOpenCnt[id] || 0) + 1;
      if (imOpenCnt[id] >= 2) hit('open');
    } else if (!(lu && q.price >= lu)) imOpenCnt[id] = 0;
    if (ld && q.low <= ld && q.price > ld) hit('dnop');
    // 急拉／急殺：找 3～10 分鐘前、最接近 5 分鐘前的那筆
    if (m >= 5 && m <= 265) {
      let ref = null;
      for (const p of h) { const dm = m - p.m; if (dm >= 3 && dm <= 10 && (!ref || Math.abs(dm - 5) < Math.abs(m - ref.m - 5))) ref = p; }
      if (ref) {
        const jp = (q.price - ref.price) / q.prevClose * 100;
        const dayPct = (q.price / q.prevClose - 1) * 100;
        if (jp >= IM_RULE.jump && dayPct >= IM_RULE.dayMin) hit('jup', { from: imHM(ref.m), jp });
        if (jp <= -IM_RULE.jump && dayPct <= -IM_RULE.dayMin) hit('jdn', { from: imHM(ref.m), jp });
      }
    }
    // 量增
    const d = day && day.get(id);
    const punished = imNotice && imNotice.punish && imNotice.punish[id];
    if (m >= 15 && d && d.money20 >= IM_RULE.minMoney20 && q.turnover > 0 && !punished) {
      const ratio = q.turnover / (d.money20 * 1e6 * imFrac(m));
      if (ratio >= IM_RULE.volRatio) hit('vol', { ratio: Math.max(ratio, (H.vol && H.vol.ratio) || 0) });
    }
    // 現在要亮哪一個（每檔 1 個）
    const live = [];
    if (H.open && lu && q.high >= lu && q.price < lu && imOpenCnt[id] >= 2) live.push('open');
    if (H.lock && lu && q.price >= lu) live.push('lock');
    if (H.dnop && ld && q.low <= ld && q.price > ld) live.push('dnop');
    if (H.jup && m - H.jup.last <= IM_RULE.holdMin) live.push('jup');
    if (H.jdn && m - H.jdn.last <= IM_RULE.holdMin) live.push('jdn');
    if (H.vol) live.push('vol');
    if (!live.length) continue;
    live.sort((a, b) => IM_KIND[a].pri - IM_KIND[b].pri);
    out.push({ id, name: st.stock_name, kind: live[0], all: live, ratio: H.vol && H.vol.ratio || 0 });
  }
  out.sort((a, b) => IM_KIND[a.kind].pri - IM_KIND[b.kind].pri || b.ratio - a.ratio);
  return out;
}

function imPaintTags() {
  $$('#watchlist .wl-live').forEach(x => x.remove());
  imNow.slice(0, IM_RULE.maxShow).forEach(x => {
    const ch = document.querySelector(`#wl-quote-${x.id} .wl-change`);
    if (!ch) return;
    const tag = document.createElement('span');
    tag.className = `wl-live ${IM_KIND[x.kind].cls}`;
    tag.textContent = IM_KIND[x.kind].txt;
    tag.addEventListener('click', ev => { ev.stopPropagation(); imExplain(x.id); });
    ch.appendChild(tag);
  });
  imPaintSum();
}

function imPaintSum() {
  const lbl = $('#wl-updated');
  if (!lbl) return;
  const old = lbl.querySelector('.im-sum');
  if (old) old.remove();
  if (!imNow.length) return;
  const sp = document.createElement('span');
  sp.className = 'im-sum';
  sp.textContent = `盤中異動 ${imNow.length} 檔 ›`;
  sp.addEventListener('click', ev => { ev.stopPropagation(); imExplain(); });
  lbl.appendChild(sp);
}

function imExplain(onlyId) {
  const S = imStore();
  const rows = (onlyId ? imNow.filter(x => x.id === onlyId) : imNow).map(x => {
    const H = S.h[x.id] || {};
    const ev = Object.keys(IM_KIND).filter(k => H[k]).map(k => {
      const v = H[k];
      const more = k === 'vol' && v.ratio ? `（約 ${v.ratio.toFixed(1)} 倍）` : (k === 'jup' || k === 'jdn') && v.jp != null ? `（${v.from} 起 ${v.jp > 0 ? '+' : ''}${v.jp.toFixed(1)}%）` : '';
      return `<div class="im-ev"><span class="dim">${v.first}</span> <span class="wl-live ${IM_KIND[k].cls}">${IM_KIND[k].txt}</span> ${IM_KIND[k].desc}${more}</div>`;
    }).join('');
    return `<div class="im-row" data-id="${x.id}"><div class="im-name">${x.name || x.id} <span class="dim">${x.id}</span> ›</div>${ev}</div>`;
  }).join('');
  showModal(`<div class="modal-title">盤中異動${onlyId ? '' : `（${imNow.length} 檔）`}</div>
    ${rows || '<div class="dim">目前沒有</div>'}
    <div class="dim" style="margin-top:8px;line-height:1.6">
      ・時間＝今天第一次出現的時間（以報價時間為準）<br>
      ・量增：今天累計成交值 ÷（前 20 日平均 × 這個時間點平常已成交的比例）≥ 2.5 倍；09:15 前、冷門股（日均 <3,000 萬）、處置股不判斷<br>
      ・急拉／急殺：跟約 5 分鐘前比漲跌 ≥2%（以昨收為準）<br>
      ・開板要連續 2 次報價都在漲停價以下才算；漲跌停價用鉅亨報價自帶的（除權息、無漲跌幅限制都不會算錯）<br>
      ・清單上最多亮 ${IM_RULE.maxShow} 檔（開板＞鎖漲＞跌開＞急拉急殺＞量增）</div>
    <div class="dim" style="margin-top:8px">只描述盤中發生的事，還沒經過歷史回測，不是買賣訊號。</div>
    <button class="modal-btn" id="im-close" style="text-align:center;margin-top:10px">關閉</button>`);
  $('#im-close').addEventListener('click', closeModal);
  $$('.im-row').forEach(el => el.addEventListener('click', () => {
    const x = imNow.find(y => y.id === el.dataset.id);
    closeModal();
    openStock({ stock_id: el.dataset.id, stock_name: x && x.name || el.dataset.id });
  }));
}

async function imRun(list, quotes) {
  if (imOff() || !list || !list.length || !quotes) { imNow = []; imPaintTags(); return; }
  let day = null;
  try { day = await Mk.dayMap(); } catch (e) {}
  if (!imNotice) { try { imNotice = await Mk.load('notice'); } catch (e) { imNotice = {}; } }
  const S = imStore();
  imNow = imCheck(list, quotes, day, S);
  imSave(S);
  imPaintTags();
}

// 包住清單報價重畫（右邊那塊每 20 秒整個換掉，所以每次畫完都補標籤）；只在真的拿到新報價時算
if (typeof paintWatchlistQuotes === 'function') {
  const _pq = paintWatchlistQuotes;
  paintWatchlistQuotes = async function (list, quotes, cachedOnly) {
    const r = await _pq.apply(this, arguments);
    try {
      if (!cachedOnly) await imRun(list, quotes);
      else imPaintTags();
    } catch (e) { console.warn('intramove', e); }
    return r;
  };
}
if (typeof paintQuoteTime === 'function') {
  const _pt = paintQuoteTime;
  paintQuoteTime = function () { const r = _pt.apply(this, arguments); try { imPaintSum(); } catch (e) {} return r; };
}
