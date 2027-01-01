// 個股「紀念品」「同學會」頁籤（2027-01-01，v156；使用者「把股市同學會的討論和股東紀念品的功能加進去個股的分頁」）
// 紀念品：日期、股代、電子投票＝mk/meet.json（證交所、櫃買開放資料，Agent meeting_export.py）。
//   最後買進日＝停止過戶第一天往前算（常會開會前 60 天、臨時會 30 天停止過戶；成交後兩個營業日才過戶）。
//   **紀念品是什麼，開放資料沒有**；公開資訊觀測站全文不讓程式抓、整理網站不准轉載 → 只給官方公告的連結（快速後端 action=meet 只列標題），讓使用者自己點開看。
// 同學會：CMoney 的 robots.txt 不讓 AI／程式抓留言 → 不抓、不存，直接把它的網頁放進框裡（點了頁籤才載入、離開就拿掉）。
//   iPhone 會擋框裡的登入 cookie → 要登入、發文請按右上角用瀏覽器開。

// meet.json 一檔的 [[開會日,'常'|'臨',最後買進日,停止過戶起日,股代,電話,改選董監,電子投票]…最新在前] → 最近一場還沒開的
function meetNext(a) {
  const t = twDateStr();
  return (a || []).filter(x => x[0] >= t).sort((x, y) => x[0] < y[0] ? -1 : 1)[0] || null;
}
const meetDay = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${'日一二三四五六'[new Date(d + 'T00:00:00+08:00').getDay()]}）`;
const meetGap = d => Math.round((Date.parse(d + 'T00:00:00+08:00') - Date.parse(twDateStr() + 'T00:00:00+08:00')) / 864e5);

async function loadGift() {
  const box = $('#gift-body'), stock = currentStock, id = stock.stock_id, tk = tabTicket('gift'), live = () => tabLive('gift', tk, stock);
  box.innerHTML = `${ansWait('最後買進日')}<div id="gf-doc"></div>`;
  const news = giftDocs(stock, live);
  let a;
  try { a = (await Mk.load('meet')).s[id] || []; } catch (e) {
    if (live()) { const d = document.createElement('div'); box.querySelector('.ans').replaceWith(d); failLine(d, '股東會日期', loadGift); }
    return;
  }
  if (!live()) return;
  const t = twDateStr(), n = meetNext(a), L = n || a.filter(x => x[1] === '常')[0] || a[0], yr = L && L[0].slice(0, 4), can = n && n[2] >= t;
  const info = infoBtn('股東會紀念品', '要領紀念品，<b>最後買進日</b>收盤前要持有股票。那天之後才買，這次就領不到。<br><br><b>不是每家公司都有送</b>；有些要先用「電子投票」投過票才能領；不到 1,000 股（零股）的人，很多公司不寄、不發，要看公告怎麼寫。<br><br>送什麼、去哪裡領，公司寫在官方公告裡，點下面的公告就看得到。這裡的最後買進日是照規定往前推算的，遇到臨時休市請以公告為準。');
  const ans = document.createElement('div');
  if (!L) {
    ans.innerHTML = `${ansHtml('股東會', '', '還沒有資料', '公司公布股東會日期後才會出現。')}`;
  } else {
    const g = meetGap(L[2]), ttl = n ? (can ? '最後買進日' : '最後買進日已經過了') : '下次還沒公布・上次的最後買進日';
    const ps = [[L[2], '最後買進'], [L[3], '停止過戶'], [L[0], L[1] === '常' ? '股東會' : '臨時會']];
    ans.innerHTML = `<div class="ans"><div class="ans-t"><span class="gf-t">${ttl}${info}</span><span>${yr !== t.slice(0, 4) ? yr + ' 年' : ''}</span></div>
        <div class="ans-n${n ? '' : ' old'}">${meetDay(L[2])}${can ? `<small class="gold">${g === 0 ? '就是今天' : `還有 ${g} 天`}</small>` : ''}</div>
        ${n ? '' : `<div class="ans-s">大多數公司每年 3、4 月是最後買進日，公布後這裡會自動換成新的。</div>`}</div>
      <div class="vz-card gf-l">${ps.map(([d, k]) => `<div class="${n && d < t ? 'past' : n && ps.find(p => p[0] >= t)[0] === d ? 'on' : ''}"><i></i><b>${meetDay(d).replace(/（.*/, '')}</b><small>${k}</small></div>`).join('')}</div>
      <div class="gf-r"><div><small>電子投票</small><b>${L[7] ? '有' : '沒有'}</b></div><div><small>改選董監</small><b>${L[6] ? '有' : '沒有'}</b></div>
        ${L[5] ? `<a href="tel:${mkEsc(L[5].replace(/[^\d+#,]/g, ''))}"><small>股務代理</small><b>${mkEsc(L[4] || '本公司')}</b></a>` : `<div><small>股務代理</small><b>${mkEsc(L[4] || '—')}</b></div>`}</div>`;
  }
  box.querySelector('.ans').replaceWith(ans);
  await news;
}

// 官方公告標題（連到公開資訊觀測站全文）
async function giftDocs(stock, live) {
  const box = $('#gf-doc'), more = `<a class="gf-a sub" target="_blank" rel="noopener noreferrer" href="https://www.google.com/search?q=${encodeURIComponent(`${stock.stock_id} ${stock.stock_name} 股東會紀念品`)}"><span>上網查送什麼</span><i>↗</i></a>`;
  box.innerHTML = '<div class="section-label">官方公告</div><div class="loading" style="padding:14px">載入中…</div>';
  try {
    const r = await fetchT(`${FAST_URL}?action=meet&id=${encodeURIComponent(stock.stock_id)}`, {}, 15000), j = await r.json();
    if (!live()) return;
    if (j.status !== 200) throw new Error(j.error || '抓不到');
    const clean = s => String(s || '').replace(/\s+/g, '').replace(/^.{2,30}?(股份有限公司|公司)/, '').replace(/^(董事會)?(決議)?(通過)?/, ''), list = (j.data || []).filter(x => /^https:\/\/mops/.test(x.u)), gift = list.filter(x => /紀念品/.test(x.t)), rest = list.filter(x => !gift.includes(x));
    const row = x => `<a class="gf-a${/紀念品/.test(x.t) ? ' hit' : ''}" href="${mkEsc(x.u)}" target="_blank" rel="noopener noreferrer"><span>${mkEsc(clean(x.t) || '召開股東會公告')}<small>${mkEsc(x.d.replace(/-/g, '/'))}${/紀念品/.test(x.t) ? '・標題有寫紀念品' : ''}</small></span><i>↗</i></a>`;
    box.innerHTML = `<div class="section-label">官方公告 <small>點開看有沒有紀念品</small></div><div class="gf-d">${gift.concat(rest).slice(0, 4).map(row).join('') || '<div class="gf-0">今年和去年都還沒有公告</div>'}${more}</div>`;
  } catch (e) {
    if (!live()) return;
    box.innerHTML = `<div class="section-label">官方公告</div><div></div><div class="gf-d">${more}</div>`;
    failLine(box.children[1], '官方公告', () => giftDocs(stock, live));
  }
}

// ---- 同學會 ----
const forumUrl = id => `https://www.cmoney.tw/forum/stock/${encodeURIComponent(id)}`;
function loadForum() {
  const box = $('#forum-body'), id = currentStock.stock_id, u = forumUrl(id);
  // src 先寫好再放進畫面，才不會多一格瀏覽紀錄（手機返回手勢會亂）
  box.innerHTML = `<div class="fo-h"><span>股市同學會${infoBtn('股市同學會', '這是 CMoney 股市同學會的網頁，留言是網友自己寫的，<b>沒有人查證過</b>，也不是這個 App 的意見。<br><br>要登入、留言或按讚，請按「用瀏覽器開」：手機會擋住框裡的登入。')}</span><a href="${u}" target="_blank" rel="noopener noreferrer">用瀏覽器開 ↗</a></div>
    <div class="fo-w"><div class="loading">載入中…</div><iframe title="股市同學會 ${mkEsc(id)}" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" src="${u}"></iframe></div>`;
  const f = box.querySelector('iframe'), ld = box.querySelector('.loading');
  f.addEventListener('load', () => ld.remove());
  setTimeout(() => { if (ld.isConnected) ld.textContent = '還在載入，也可以用瀏覽器開'; }, 12000);
}
function forumStop() { const b = $('#forum-body'); if (b && b.firstChild) b.innerHTML = ''; loadedTabs.forum = false; }
new MutationObserver(() => { if (!$('#pane-forum').classList.contains('active') || !$('#screen-detail').classList.contains('active')) forumStop(); })
  .observe($('#screen-detail'), { attributes: true, attributeFilter: ['class'], subtree: true });
