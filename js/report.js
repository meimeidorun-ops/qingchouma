// 盤後報告（2026-11-26；2026-12-26 重寫，v150）← mk/report.json（Agent daily_report.py，跟著 market_export 17:30／19:30／21:40 更新）
// 由上到下：一句話 → 六格 → 盤勢重點 → 三大法人（今天買賣最多）→ 法人可能繼續買賣的族群 → 強勢族群＋新聞 → 我的自選 → 收合的名單。
// 「我的自選」用 report 的 stk／flags 對手機裡的清單（自選名單不在公開檔裡）。只整理資料，不是買賣建議。
const Rep = { r: null, scroll: 0, wait: 0, by: 'grp', open: new Set(['w-see']), fromStock: false, fromRank: false };
const REP_NEWS = 'https://news.cnyes.com/news/id/';
const repN = (v, d) => `${v > 0 ? '+' : ''}${Math.abs(v) >= 99.95 ? Math.round(v).toLocaleString('en-US') : v.toFixed(d == null ? 1 : d)}`;
const repMd = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;

async function paintRepBar() {   // 首頁右上角圖示：有還沒看過的新報告 → 金點（.rep-hit），長按看一句話
  const box = $('#rep-bar');
  if (!box) return;
  try {
    const r = await Mk.load('report');
    if (!r || !r.headline || !r.headline.length) return;
    let seen = ''; try { seen = localStorage.rep_seen || ''; } catch (e) {}
    box.innerHTML = `<span class="rep-txt"><b>盤後報告 ${repMd(r.date)}</b>　${mkEsc((r.head && r.head.big) || r.headline[0])}</span>${seen === repKey(r) ? '' : '<span class="rep-hit">新</span>'}`;
    box.hidden = false;
  } catch (e) { /* 沒有報告就不顯示 */ }
}
const repKey = r => r.date + (r.instOk ? 1 : 0);

// 右上角那行：今天的／今天還沒出／休市／沒更新
function repWhen(r, day) {
  const n = new Date(Date.now() + 288e5), iso = n.toISOString().slice(0, 10), hm = n.getUTCHours() * 60 + n.getUTCMinutes();
  const md = `${repMd(r.date)}（${'日一二三四五六'[new Date(r.date).getUTCDay()]}）`;
  if (r.date === iso) return { md: `今天 ${md}`, now: 1, hm, s: `${r.updated.slice(11, 16)} 更新` };
  let off = n.getUTCDay() % 6 === 0;
  try { off = off || localStorage.tw_closed_day === iso.replace(/-/g, ''); } catch (e) {}
  if ((day && day > r.date) || (!off && hm >= 1110)) return { md, bad: '沒更新到最新　點這裡重試' };
  return { md, s: off ? '今天休市' : '今天的 17:30 後出來' };
}

// keep＝true：從個股／族群返回，回到原本的位置。其他時候（切回 App、重試、定時）留在現在看的地方
async function openReport(keep) {
  const sc = $('#screen-report .pf-scroll');
  showScreen('screen-report');
  if (!Rep.r) $('#report-body').innerHTML = '<div class="loading">載入中…</div>'; else repDraw();
  if (keep === true) sc.scrollTop = Rep.scroll || 0; else if (!Rep.r) sc.scrollTop = 0;
  await repRefresh();
}
async function repRefresh() {
  const sc = $('#screen-report .pf-scroll');
  try {
    const [r, , D] = await Promise.all([Mk.load('report'), Mk.dayMap().catch(() => null), Mk.load('day').catch(() => null)]);
    const same = Rep.r === r && Rep.map === (D && D._map) && Rep.min === repWhen(r, D && D.date).s, fresh = !Rep.r || Rep.r.date !== r.date;
    Rep.r = r; Rep.day = D && D.date; Rep.map = D && D._map;
    if (!same) { const y = sc.scrollTop; if (!repDraw()) return; sc.scrollTop = fresh ? 0 : y; }   // 換一天的報告才回到最上面
    try { localStorage.rep_seen = repKey(r); } catch (e) {}
    paintRepBar();
  } catch (e) {
    if (!Rep.r) $('#report-body').innerHTML = `<div class="error-msg can-retry">盤後報告這次沒抓到（${errText(e)}）</div>`;
  }
}
function repDraw() {
  try { repPaint(); return true; } catch (e) {   // 檔案少了欄位：不要停在「載入中」
    $('#report-body').innerHTML = '<div class="error-msg can-retry">這份報告的內容不完整</div>';
    Rep.r = null; if (Mk.cache.report) Mk.cache.report.at = 0;
    return false;
  }
}
// 開著看的時候每分鐘看一次有沒有新的（Mk 自己會記 5 分鐘，沒變不下載）
setInterval(() => { if (!document.hidden && Rep.r && $('#screen-report').classList.contains('active')) repRefresh(); }, 60000);

function repPaint() {
  const r = Rep.r, box = $('#report-body');
  if (!r.v) { box.innerHTML = `<div class="ans"><div class="ans-t">${repMd(r.date)}</div>${(r.headline || []).map(h => `<div class="ans-s">${mkEsc(h)}</div>`).join('')}</div>`; return; }
  const w = repWhen(r, Rep.day), D = r.date === twDateStr() ? '今天' : mdTxt(r.date); Rep.min = w.s;   // 休市日、隔天早上看的是前一個交易日 → 不能寫「今天」
  const day = Rep.map || new Map(), wl = getWatchlist(), star = new Set(wl.map(s => s.stock_id)), esc = mkEsc;
  const sect = (t, s) => `<h2 class="section-label">${t}${s ? `<small>${s}</small>` : ''}</h2>`;
  const fold = (k, t, s, html) => `<details class="rp-d" data-k="${k}"${Rep.open.has(k) ? ' open' : ''}><summary><b>${t}</b><small>${s || ''}</small></summary>${html}</details>`;
  const pctOf = id => { const d = Rep.day === r.date ? day.get(id) : null; return d && d.pct != null ? d.pct : null; };
  const pc = v => v == null ? '<b class="dim">—</b>' : Math.abs(v) < .005 ? '<b class="dim">0.00%</b>' : `<b class="${signClass(v)}">${pctFmt(v)}</b>`;
  const stock = (id, nm, sub, pct, mine) => `<div class="rp-s" role="button" tabindex="0" data-id="${id}" data-nm="${esc(nm)}"><div><span>${esc(nm)}<i>${id}${mine ? '' : star.has(id) ? ' ★' : ''}</i></span><small>${sub}</small></div>${pc(pct)}</div>`;
  const news = (t, title, id, who) => `<a class="rp-n" href="${REP_NEWS}${id}" target="_blank" rel="noopener noreferrer"><span>${esc(title)}</span><small>${who ? `${esc(who)}　` : ''}${(d => `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`)(new Date(t * 1e3 + 288e5))} ↗</small></a>`;
  let h = `<div class="ans rp-h"><div class="ans-t">${w.md}${w.bad ? `<button type="button" class="rp-bad" data-act="retry">${w.bad}</button>` : `<span>${w.s}</span>`}</div><div class="rp-big">${esc(r.head.big)}</div></div>`;
  // 漲跌家數那格的下面畫一條紅綠比例（2026-12-31，v154）
  const ud = t => { const m = t.k === 'ud' && /^(\d+)／(\d+)$/.exec(String(t.v).replace(/,/g, '')); return m && +m[1] + +m[2] ? `<i class="ud" aria-hidden="true"><i style="flex:${m[1]}"></i><i style="flex:${m[2]}"></i></i>` : `<small>${esc(t.s) || '&nbsp;'}</small>`; };
  h += `<div class="gt-grid">${r.tiles.map(t => `<div class="gt"><span>${t.t}</span><b class="${t.c > 0 ? 'up' : t.c < 0 ? 'down' : ''}">${esc(t.v)}</b>${ud(t)}</div>`).join('')}</div>`;
  if (r.notes.length) h += sect('盤勢重點') + `<ul class="rp-ul">${r.notes.slice(0, 1).map(n => `<li>${esc(n)}</li>`).join('')}</ul>${r.notes.length > 1 ? `<details class="ix-more rp-more" data-k="notes"${Rep.open.has('notes') ? ' open' : ''}><summary>還有 ${r.notes.length - 1} 點</summary><ul class="rp-ul">${r.notes.slice(1).map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}`;

  // 三大法人
  h += sect('三大法人', r.instOk ? '上市＋上櫃・億元' : '');
  if (!r.instOk) h += `<p class="rp-p">${w.now && w.hm < 1200 ? '今天的法人買賣約 19:30 公布，公布後這裡會自動補上' : w.now && w.hm < 1310 ? '今天的法人買賣還沒抓到，21:40 會再抓一次' : '這天的法人買賣沒有抓到'}</p>`;
  else {
    const mx = Math.max(...r.inst.map(x => Math.abs(x.v)), 1);
    h += `<div class="rp-i"><div class="hd"><span></span><span></span><span>${D}</span><span>近 5 天</span></div>${r.inst.map(x => `<div><span class="n"><b>${x.n}</b>${Math.abs(x.st) >= 2 ? `<small>連${x.st > 0 ? '買' : '賣'} ${Math.abs(x.st)} 天</small>` : ''}</span>`
      + `<span class="b"><i class="${x.v < 0 ? 'down' : 'up'}" style="width:${(Math.abs(x.v) / mx * 50).toFixed(1)}%"></i></span><b class="${signClass(x.v)}">${repN(x.v)}</b><em>${repN(x.v5)}</em></div>`).join('')}</div>`;
    const F = r.flow[Rep.by], col = (k, nm) => { const x = F[k], row = a => `<p class="br-go" role="button" tabindex="0" data-${Rep.by === 'grp' ? 'grp' : 'id'}="${a[0]}" data-nm="${esc(a[1])}"><span>${esc(a[1])}</span>${a[3] ? '<u>ETF</u>' : ''}<b class="${signClass(a[2])}">${repN(a[2])}</b></p>`;
      return `<div><h4>${nm}<small>${D}</small></h4>${x.buy.slice(0, Rep.by === 'grp' ? 3 : 5).map(row).join('') || '<p class="dim">沒有明顯買超</p>'}<hr>${x.sell.slice(0, Rep.by === 'grp' ? 3 : 5).map(row).join('') || '<p class="dim">沒有明顯賣超</p>'}</div>`; };
    h += `<div class="rp-bar"><span>買賣最多的</span><span class="kl-seg">${[['grp', '族群'], ['stk', '個股']].map(([k, t]) => `<button type="button" class="range-btn${Rep.by === k ? ' active' : ''}" data-by="${k}">${t}</button>`).join('')}</span></div><div class="br2 rp-f">${col('f', '外資')}${col('t', '投信')}</div>`;
    if (['f', 't'].some(k => [...F[k].buy, ...F[k].sell].some(a => a[3]))) h += '<p class="rp-p s">標 ETF＝大半是 0050、0056 這類 ETF 在換股或申購贖回，不是投信自己的看法</p>';
    h += repCont(r.cont, sect);
  }

  // 強勢族群＋新聞
  const grp = g => `<div class="rp-s rp-g" role="button" tabindex="0" data-grp="${g.k}"><div><span>${esc(g.n)}</span><small>${g.lead ? `主要是${esc(g.lead)}　` : ''}${g.up}／${g.cnt} 檔漲　5 日 ${g.p5 == null ? '—' : pctFmt(g.p5)}</small></div><div class="r">${pc(g.p)}<small>${g.a == null ? '' : `法人 ${repN(g.a)} 億`}</small></div></div>${g.news.slice(0, 1).map(n => news(n[0], n[1], n[2], n[3] ? '較早的新聞' : '')).join('')}`;
  const weak = !r.sec.up.length && r.sec.down.length > 0, U = weak ? r.sec.down : r.sec.up, none = U.length && !U.some(g => g.news.length);   // 全面下跌的日子沒有強勢族群 → 這裡改列弱勢
  h += sect(weak ? '弱勢族群和相關新聞' : '強勢族群和相關新聞', '點族群看成分股');
  h += U.length ? `<div class="rp-l">${U.slice(0, 4).map(grp).join('')}${U.length > 4 ? fold('up', '其他強勢族群', U.slice(4).map(g => esc(g.n)).join('、'), U.slice(4).map(grp).join('')) : ''}</div>` : `<p class="rp-p">${D}沒有族群明顯轉強（要六成以上成分股上漲才算）</p>`;
  if (weak) h += `<p class="rp-p s">${D}沒有族群明顯轉強，所以改列跌最多的</p>`;
  if (none) h += `<p class="rp-p s">${r.newsOk === false ? '這次沒抓到新聞，下次更新會再試' : '這幾個族群目前沒有直接相關的新聞'}</p>`;
  else if (U.length) h += `<p class="rp-p s">新聞來自鉅亨網，不一定是${weak ? '下跌' : '上漲'}的原因${weak ? '' : '；當天沒有的放兩週內最近一則'}</p>`;

  // 我的自選
  h += sect('我的自選', wl.length ? `${wl.length} 檔` : '');
  if (!wl.length && isOwner() && Rep.wait < 20) { h += '<p class="rp-p">自選清單同步中…</p>'; repWaitWl(); }
  else if (!wl.length) h += '<p class="rp-p">還沒有自選股。到「自選」搜尋股票，點 ☆ 加入，這裡就會列出法人今天有沒有買賣它們</p>';
  else {
    const nm = s => s.stock_name || (day.get(s.stock_id) || {}).name || s.stock_id, A = { see: [], buy: [], sell: [], mix: [] };
    for (const s of wl) {
      const id = s.stock_id, f = (r.flags[id] || []).filter(x => ['lu', 'ld', 'pun', 'ex'].includes(x[0])), a = r.stk[id];
      const ft = a ? `外資 ${repN(a[0])}　投信 ${repN(a[1])} 億` : '';
      if (f.length) A.see.push([id, nm(s), f.map(x => esc(x[1])).join('・'), 0]);
      if (a && Math.min(Math.abs(a[0]), Math.abs(a[1])) >= .5) A[a[0] * a[1] < 0 ? 'mix' : a[0] > 0 ? 'buy' : 'sell'].push([id, nm(s), ft, Math.abs(a[0]) + Math.abs(a[1])]);
    }
    const row = (k, t) => {
      const L = A[k].sort((a, b) => b[3] - a[3]), all = Rep.open.has('all-' + k);
      if (!L.length) return `<div class="rp-d z"><b>${t}</b><small>沒有</small></div>`;
      return fold('w-' + k, t, `${L.length} 檔`, (all ? L : L.slice(0, 6)).map(x => stock(x[0], x[1], x[2], pctOf(x[0]), 1)).join('') + (!all && L.length > 6 ? `<button type="button" class="rp-m" data-all="all-${k}">看全部 ${L.length} 檔</button>` : ''));
    };
    h += `<div class="rp-l">${row('see', '漲跌停・處置・除權息')}${r.instOk ? row('buy', '外資、投信都買') + row('sell', '外資、投信都賣') + row('mix', '外資、投信對做') : ''}</div>`;
  }

  // 收合的
  let m = '';
  if (r.sec.down.length && !weak) m += fold('down', '弱勢族群', r.sec.down.map(g => esc(g.n)).join('、'), r.sec.down.map(grp).join(''));
  if (r.sec.news.length) m += fold('news', '其他族群的新聞', `${r.sec.news.length} 則`, r.sec.news.map(n => news(n[2], n[3], n[4], n[1])).join(''));
  for (const L of r.lists) m += fold('l-' + L.k, L.t, `${L.it.length} 檔`, L.it.map(x => stock(x[0], x[1], esc(x[2]), x[3])).join(''));
  if (m) h += sect('更多') + `<div class="rp-l">${m}</div>`;
  h += howTo('每個交易日 17:30、19:30、21:40 更新：法人約 19:30 公布，融資約 21:40。<br>法人金額＝買賣超張數 × 當天收盤價，5 天的是張數合計 × 最新收盤價，都是約略數字；三大法人那三列是交易所公布的金額（含 ETF），所以跟族群加起來不會一樣。<br>族群＝官方產業＋概念股；漲跌用成交值加權。強勢要六成以上成分股上漲、成交 15 億以上；大半是同一批股票的族群只列一個。<br>「可能繼續買賣」：近 5 天買賣超占成交值 2% 以上、是自己近半年的前 30%、5 天有 3 天同方向、外資投信同方向，而且拿掉最大的一天或一檔後方向不變；縮到 1% 以內就移出。「10 次約幾次」用官方產業算；近兩年多和概念股也另外算過，都比平常高才寫出來。<br>標 ETF 是用 0050、0056、00713、00919、00940 每天公布的持股估的，占投信買賣一半以上才標。<br>外資期貨＝大台＋小台÷4＋微台÷20 的淨部位，含避險，不代表看多看空。<br>市場冷熱是 5 項大盤指標跟自己歷史比（0 最冷、100 最熱）。<br>只整理公開資料，不是投資建議。', '這些數字怎麼來');
  box.innerHTML = h;
}

// 剛換手機、清單還在同步就打開報告：等清單到了再畫一次（最多等 20 秒）
function repWaitWl() {
  clearTimeout(Rep.wt);
  Rep.wt = setTimeout(() => {
    Rep.wait++;
    if (!getWatchlist().length && Rep.wait < 20) { repWaitWl(); return; }
    if ($('#screen-report').classList.contains('active')) { const sc = $('#screen-report .pf-scroll'), y = sc.scrollTop; repPaint(); sc.scrollTop = y; }
  }, 1000);
}

// 法人可能繼續買賣的族群：族群資金的慣性（規則、回測在 Agent sector_flow.py；規則不准為了好看調整）
const REP_CAT = { keepBuy: ['前 15 天買，近 5 天還在買', '買'], newBuy: ['前 15 天賣，近 5 天改成買', '買'], newSell: ['前 15 天買，近 5 天改成賣', '賣'], keepSell: ['前 15 天賣，近 5 天還在賣', '賣'] };
function repCont(c, sect) {
  let h = sect('法人可能繼續買賣的族群', '外資＋投信');
  if (!c) return h + '<p class="rp-p">這次沒算出來，下次更新會再算</p>';
  if (!c.cats.length) return h + '<p class="rp-p">沒有族群符合：要外資、投信同方向，而且買賣夠大、夠連續才算</p>';
  const s = c.st || {}, ten = v => Math.round(v / 10), hab = c.cats.filter(x => s[x.k] && s[x.k].hab), no = c.cats.filter(x => s[x.k] && !s[x.k].hab), ok = c.cats.filter(x => s[x.k] && s[x.k].ok);
  // 慣性用 10 個點畫：亮的＝10 次裡大約幾次（回測結果，平常的放下面對照）
  const dots = v => `<i class="rp-10" role="img" aria-label="10 次約 ${ten(v)} 次">${Array.from({ length: 10 }, (_, i) => `<i${i < ten(v) ? ' class="on"' : ''}></i>`).join('')}</i>`;
  h += `<div class="rp-say">${hab.length ? `<p>之後 20 天還同方向的次數（${s.from} 年以來）</p>${hab.map(x => `<div class="rp-t"><span>${x.n}</span>${dots(s[x.k].c)}<b>10 次約 ${ten(s[x.k].c)} 次</b></div><div class="rp-t z"><span>平常</span>${dots(s[x.k].b)}<b>約 ${ten(s[x.k].b)} 次</b></div>`).join('')}` : ''}${no.length ? `<p>「${no.map(x => x.n).join('」「')}」近幾年跟平常差不多，列出來參考</p>` : ''}
    <p><b>${ok.length ? `股價只有「${ok.map(x => x.n).join('」「')}」的之後跟別的族群有明顯差別` : '但之後股價跟別的族群差不多，不是推薦名單'}</b></p></div>`;
  h += `<div class="rp-l rp-c"><div class="hd"><span>點族群看成分股</span><span>平均每天：前 15 天 → 近 5 天</span></div>${c.cats.map(x => `<h4>${x.n}<small>${REP_CAT[x.k][0]}</small></h4>${x.it.map(i => `<div class="rp-s" role="button" tabindex="0" data-grp="${i[0]}"><div><span>${mkEsc(i[1])}</span>${i[4] ? `<small>${i[4]}</small>` : ''}</div><b><i>${repN(i[2] / 15)}</i><s>→</s><span class="${signClass(i[3])}">${repN(i[3] / 5)} 億</span></b></div>`).join('')}`).join('')}</div>`;
  return h;
}

// 從報告點進個股／族群 → 返回鍵回到報告原本的位置（跟排行、雷達同一招：capture 階段先攔）
const repBack = () => openReport(true);
const repRemember = () => { Rep.scroll = $('#screen-report .pf-scroll').scrollTop; };
$('#report-body').addEventListener('click', e => {
  const t = e.target.closest('[data-id],[data-grp],[data-by],[data-all],[data-act]');
  if (!t) return;
  if (t.dataset.act) { for (const k of ['report', 'day']) if (Mk.cache[k]) Mk.cache[k].at = 0; const old = t.textContent; t.textContent = '重新抓…'; repRefresh().then(() => { if (t.isConnected) { t.textContent = old; toastShow('還是同一份，資料還沒更新', 'warn'); } }); return; }
  if (t.dataset.by || t.dataset.all) { const sc = $('#screen-report .pf-scroll'), y = sc.scrollTop; if (t.dataset.by) Rep.by = t.dataset.by; else Rep.open.add(t.dataset.all); repPaint(); sc.scrollTop = y; return; }
  repRemember();
  if (t.dataset.id) {
    const box = t.closest('details, .rp-f > div') || t.parentNode;
    navStocks = [...box.querySelectorAll('[data-id]')].map(el => ({ stock_id: el.dataset.id, stock_name: el.dataset.nm }));
    Rep.fromStock = true;
    if (typeof Rank !== 'undefined') Rank.fromRank = false;
    openStock({ stock_id: t.dataset.id, stock_name: t.dataset.nm });
    return;
  }
  const g = t.dataset.grp;
  Rep.fromRank = true;
  Rank.cat = 'sector'; Rank.sec = 'chg'; Rank.secKind = /^c_/.test(g) ? 'con' : 'ind'; Rank.secCode = g; Rank.mine = ''; Rank.onlyNew = false; Rank.secM = null;   // 不要沿用排行頁上次的篩選
  $('#rk-list').innerHTML = '';
  openRank();
});
$('#report-body').addEventListener('toggle', e => { const k = e.target.dataset && e.target.dataset.k; if (k) Rep.open[e.target.open ? 'add' : 'delete'](k); }, true);
$('#btn-back').addEventListener('click', e => {
  if (!Rep.fromStock || (typeof Rank !== 'undefined' && Rank.fromRank)) return;  // 報告→族群→個股：先回排行（排行那邊處理）
  e.stopImmediatePropagation();
  Rep.fromStock = false;
  stopRtTimer();
  repBack();
}, true);
$('#btn-rk-back').addEventListener('click', e => {
  if (!Rep.fromRank) return;
  e.stopImmediatePropagation();
  Rep.fromRank = false;
  if (typeof Rank !== 'undefined') Rank.fromRank = false;
  repBack();
}, true);
// 中途改去別的畫面（首頁、大盤、國際…）就忘掉「從報告來的」，之後的返回照舊
{
  const orig = showScreen;
  showScreen = id => { if (!['screen-detail', 'screen-report', 'screen-rank'].includes(id)) Rep.fromStock = Rep.fromRank = false; orig(id); };  // eslint-disable-line no-global-assign
}
$('#rep-bar').addEventListener('click', () => { Rep.fromStock = Rep.fromRank = false; openReport(); });
$('#btn-report-back').addEventListener('click', () => { Rep.fromStock = Rep.fromRank = false; goHome(); });
paintRepBar();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if ($('#screen-report').classList.contains('active')) { if (Rep.r) repRefresh(); else openReport(); } else paintRepBar();
});
