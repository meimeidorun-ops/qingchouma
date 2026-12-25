// 公司介紹（2026-12-26，許願池「像財報狗一樣給個股的產業介紹和分析」）。
// 個股「即時」頁最上面一行 #co-entry，點開底部彈窗：公司做什麼、相關題材介紹、數字重點、產業鏈位置。
// 資料：公司主要業務＝鉅亨公司資料（瀏覽器直接抓，非公開 API）；題材文字＝mk/theme.json（AI 整理、只寫一般性說明，
// 不寫個別公司的判斷、數字、預測）；題材成分股＝資金流向雷達 data-sub.js 的「自訂」族群＋mk/concept.json；
// 產業鏈＝同一份 data-sub.js（櫃買產業價值鏈）；數字＝mk/f、mk/val、mk/pe。不抓財報狗任何內容。
const CO_SUB_URL = 'https://meimeidorun-ops.github.io/zijin-radar/data-sub.js';
const CoCache = { info: {} };

// 抓一次就留著；失敗的不留（下次打開再試）
function coOnce(key, fn) {
  if (!CoCache[key]) CoCache[key] = fn().catch(e => { CoCache[key] = null; throw e; });
  return CoCache[key];
}
const coJson = (url) => fetchT(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
const coSub = () => coOnce('sub', () => fetchT(`${CO_SUB_URL}?t=${Math.floor(Date.now() / 864e5)}`)
  .then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
  .then(t => JSON.parse(t.slice(t.indexOf('=') + 1).trim().replace(/;$/, '')).cats));
const coTheme = () => coOnce('theme', () => coJson(`mk/theme.json?v=${window.APP_V || ''}`));
const coConcept = () => coOnce('concept', () => coJson(`mk/concept.json?t=${Math.floor(Date.now() / 864e5)}`));
function coInfo(id) {
  if (!CoCache.info[id]) {
    CoCache.info[id] = coJson(`https://marketinfo.api.cnyes.com/mi/api/v1/TWS:${encodeURIComponent(id)}:STOCK/info`)
      .then(j => (j && j.data) || null).catch(e => { delete CoCache.info[id]; throw e; });
  }
  return CoCache.info[id];
}

// 這檔屬於哪些題材、哪些產業鏈細項
async function coPlace(id) {
  const [cats, T, C] = await Promise.all([coSub().catch(() => null), coTheme().catch(() => null), coConcept().catch(() => null)]);
  const themes = [];
  for (const t of (T && T.themes) || []) {
    const ids = new Set();
    for (const k of t.k) {
      if (/^c_/.test(k)) ((C && C.mem[k]) || []).forEach(x => ids.add(x));
      else (cats || []).filter(c => c[1] === '自訂' && c[0] === k).forEach(c => c[2].forEach(x => ids.add(x)));
    }
    if (ids.has(id)) themes.push({ ...t, ids: [...ids] });
  }
  const chain = (cats || []).filter(c => c[1] !== '自訂' && c[2].includes(id));
  return { themes, chain, date: T && T.date, failed: !cats };
}

async function coEntry(stock) {
  const box = $('#co-entry');
  if (!box) return;
  const sid = stock.stock_id;
  if (/^00/.test(sid)) { box.innerHTML = ''; return; }
  const paint = (txt) => {
    box.innerHTML = `<button type="button" class="co-entry"><b>公司介紹</b><span>${txt}</span><i>›</i></button>`;
    box.firstChild.addEventListener('click', () => openCompany(stock));
  };
  paint('');  // 先占好高度，圖才不會跳
  try {
    const p = await coPlace(sid);
    if (currentStock !== stock) return;
    const parts = p.themes.slice(0, 2).map(t => t.n);
    if (!parts.length && p.chain.length) parts.push(`${p.chain[0][1]}・${p.chain[0][0]}`);
    paint(mkEsc(parts.join('、')));
  } catch (e) { console.warn('company entry failed', e); }
}

// ── 數字重點：只講算得出來的事實，不下買賣結論 ──
const coPct = (v) => `<b class="${signClass(v)}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</b>`;
const coYearAgo = (d) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;

function coFacts(f, val, peer, series) {
  const out = [];
  const r = (f && f.r) || [];
  if (r.length) {
    const map = new Map(r.map(([y, m, v]) => [y * 12 + m, v]));
    const [y, m, v] = r[r.length - 1], k = y * 12 + m;
    const yoyAt = (i) => map.get(i) != null && map.get(i - 12) > 0 ? (map.get(i) / map.get(i - 12) - 1) * 100 : null;
    const yoy = yoyAt(k);
    if (yoy != null) {
      let n = 1;
      while (yoyAt(k - n) != null && (yoyAt(k - n) > 0) === (yoy > 0)) n++;
      const now = [0, 1, 2].map(i => map.get(k - i)), before = [0, 1, 2].map(i => map.get(k - 12 - i));
      const y3 = now.concat(before).every(x => x != null) ? (now.reduce((a, b) => a + b, 0) / before.reduce((a, b) => a + b, 0) - 1) * 100 : null;
      out.push(['營收', `${m} 月年增 ${coPct(yoy)}${y3 != null ? `，近 3 月合計 ${coPct(y3)}` : ''}${n > 1 ? `；連 ${n} 個月年${yoy > 0 ? '增' : '減'}` : ''}`]);
    }
  }
  const q = (f && f.q) || [];
  if (q.length) {
    const last = q[q.length - 1], [date, rev, gp, ni] = last;
    const prev = q.find(x => x[0] === coYearAgo(date));
    const label = `${date.slice(0, 4)} 年第 ${Math.ceil(Number(date.slice(5, 7)) / 3)} 季`;
    const margin = (name, a, pa) => {
      if (a == null || !(rev > 0)) return;
      const now = a / rev * 100, old = prev && pa != null && prev[1] > 0 ? pa / prev[1] * 100 : null;
      const d = old == null ? null : now - old;
      out.push([name, `<b>${now.toFixed(1)}%</b>（${label}）${d == null ? '' : `，去年同季 ${old.toFixed(1)}%，${Math.abs(d) < 0.5 ? '差不多' : d > 0 ? '<b class="up">提高</b>' : '<b class="down">下降</b>'}`}`]);
    };
    margin('毛利率', gp, prev && prev[2]);
    margin('淨利率', ni, prev && prev[3]);
    const sum = (arr) => arr.length === 4 && arr.every(x => x[4] != null) ? arr.reduce((a, x) => a + x[4], 0) : null;
    const e4 = sum(q.slice(-4)), p4 = sum(q.slice(-8, -4));
    if (e4 != null) out.push(['EPS', `近四季合計 <b class="${e4 < 0 ? 'down' : ''}">${e4.toFixed(2)}</b> 元${p4 != null ? `，前四季 ${p4.toFixed(2)} 元` : ''}`]);
  }
  if (val) {
    const pe = val[0], yld = val[1];
    const past = (series || []).filter(x => x != null);
    const p = pe != null && past.length >= 24 ? pePctile(past, pe) : null;
    out.push(['本益比', pe == null ? '近四季虧損，沒有本益比' : `<b>${pe}</b> 倍${p != null ? `，比自己過去 ${p}% 的月份高` : ''}${peer && peer.g != null ? `；同業（${mkEsc(peer.name)}）中間值 ${peer.g} 倍` : ''}`]);
    if (yld != null) out.push(['殖利率', `現金 <b>${yld}%</b>`]);
  }
  return out;
}

async function openCompany(stock) {
  const sid = stock.stock_id;
  const head = `<div class="modal-title">${mkEsc(stock.stock_name)} <span class="dim">${mkEsc(sid)}</span>　公司介紹</div>`;
  showModal(`${head}<div class="loading">載入中…</div>${M_CLOSE}`);
  const seq = modalSeq;
  const soft = (p) => p.catch(() => null);
  const [place, info, f, V, day, G, I, sh] = await Promise.all([
    soft(coPlace(sid)), soft(coInfo(sid)), soft(mkShard(sid)), soft(Mk.load('val')), soft(Mk.dayMap()),
    soft(Mk.load('pe_grp')), soft(Mk.load('ind')), soft(peShard(sid)),
  ]);
  if (seq !== modalSeq || !$('#modal').classList.contains('active')) return;

  // 同一群的股票：照今天成交值排，列前 8 檔
  const chips = (ids) => {
    const rows = ids.filter(id => id !== sid && day && day.has(id)).map(id => day.get(id))
      .sort((a, b) => (b.money || 0) - (a.money || 0)).slice(0, 8);
    return rows.length ? `<div class="co-chips">${rows.map(d => `<button type="button" data-co="${mkEsc(d.id)}">${mkEsc(d.name)} <span class="${signClass(d.pct)}">${d.pct == null ? '—' : pctFmt(d.pct)}</span></button>`).join('')}</div>` : '';
  };

  let html = '';
  // 1. 做什麼
  const desc = info && String(info.description || '').replace(/。\s*。/g, '。').trim();
  const indName = (info && info.industryType) || (I && I.s[sid] && I.names[I.s[sid]]) || '';
  const where = ((place && place.chain) || []).slice(0, 3).map(c => c[0]);   // 登記業務常只有幾個字，補上產業鏈的分類
  html += `<div class="co-h">這家公司做什麼</div>
    <p class="co-desc">${desc ? mkEsc(desc) : info ? '沒有登記主要業務資料。' : '公司資料暫時抓不到，稍後再開一次。'}</p>
    ${where.length ? `<p class="co-desc">產業鏈分類：${mkEsc(where.join('；'))}</p>` : ''}
    <p class="co-src">${indName ? `產業別：${mkEsc(indName)}・` : ''}公司登記的主要業務（鉅亨網），寫法可能很簡略或較舊</p>`;

  // 2. 題材
  const themes = (place && place.themes) || [];
  if (themes.length) {
    html += `<div class="co-h">相關題材</div>` + themes.map((t, i) => `<details class="co-d"${i === 0 ? ' open' : ''}><summary>${mkEsc(t.n)}</summary>
      <p><span>是什麼</span>${mkEsc(t.w)}</p>
      <p><span>供應鏈</span>${mkEsc(t.s)}</p>
      <p><span>看什麼</span>${mkEsc(t.m)}</p>
      <p><span>要留意</span>${mkEsc(t.r)}</p>
      ${chips(t.ids)}</details>`).join('')
      + `<p class="co-src">題材說明由 AI 整理（${mkEsc(place.date || '')}），是一般性介紹；列在題材裡不代表公司主要靠它賺錢。成分股是自訂名單。</p>`;
  }

  // 3. 數字重點
  const val = V && V.s[sid];
  const grp = G && G.mem ? Object.keys(G.mem).find(k => G.mem[k].includes(sid)) || (I && I.s[sid]) : null;
  const peer = grp && G.g[grp] ? { g: G.g[grp][G.g[grp].length - 1][0], name: G.names[grp] || (I && I.names[grp]) || '' } : null;
  const facts = coFacts(f, val, peer, sh && sh.s[sid]);
  if (facts.length) html += `<div class="co-h">數字重點</div>` + facts.map(([k, v]) => `<div class="co-r"><span>${k}</span><div>${v}</div></div>`).join('')
    + (/金融/.test(indName) ? '<p class="co-src">金融業的月營收含投資損益，單月起伏很大，看 EPS 比較準。</p>' : '');

  // 4. 產業鏈
  const chain = (place && place.chain) || [];
  if (chain.length) {
    html += `<div class="co-h">產業鏈位置</div>` + chain.slice(0, 8).map(c => `<details class="co-d"><summary>${mkEsc(c[1])} › ${mkEsc(c[0])} <small>${c[2].length} 檔</small></summary>${chips(c[2]) || '<p>沒有其他同環節的股票</p>'}</details>`).join('')
      + `<p class="co-src">櫃買中心產業價值鏈的分類，列今天成交值較大的幾檔</p>`;
  } else if (place && place.failed) {
    html += `<div class="co-h">產業鏈位置</div><p class="co-src">暫時抓不到</p>`;
  }

  // 5. 其他
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '/');
  if (info && info.conferenceDate && info.conferenceDate >= today) html += `<div class="co-r"><span>法說會</span><div>下次 <b>${mkEsc(info.conferenceDate)}</b></div></div>`;
  const site = info && /^https?:\/\//i.test(info.url || '') ? info.url : '';
  html += `<div class="co-links">${isEmergingStock(sid) ? '' : '<button type="button" class="co-peer">跟同業比較 ›</button>'}${sdogLink(stock)}${site ? `<a class="sdog-link" target="_blank" rel="noopener" href="${mkEsc(site)}">公司官網 ↗</a>` : ''}</div>
    <p class="co-src">只整理資料，不是買賣建議。</p>`;

  $('#modal-card').innerHTML = head + html + M_CLOSE;
  $$('#modal-card [data-co]').forEach(b => b.addEventListener('click', () => {
    const d = day.get(b.dataset.co);
    closeModal();
    openStock({ stock_id: d.id, stock_name: d.name });
  }));
  const pb = $('#modal-card .co-peer');
  if (pb) pb.addEventListener('click', () => {
    closeModal();
    if (!jumpTab('revenue')) return;
    // 同業表在營收頁最下面，上面的圖晚一點才畫好 → 對幾次位置，手指碰到就停（同 paintPeNow）
    let n = 0, hit = 0, stop = false;
    document.addEventListener('touchstart', () => { stop = true; }, { once: true, passive: true });
    const go = () => {
      if (stop || n++ > 30 || !$('#pane-revenue').classList.contains('active') || currentStock !== stock) return;
      const el = $('#peer-box .peer-sum') || $('#peer-box .table-wrap');
      if (el) { el.scrollIntoView({ block: 'start' }); if (++hit >= 3) return; }
      setTimeout(go, el ? 350 : 150);
    };
    setTimeout(go, 60);
  });
}

// 換股時更新入口那一行
(() => {
  const open = openStock;
  openStock = function (stock, opts) {
    const p = open.call(this, stock, opts);
    coEntry(stock);
    return p;
  };
})();
