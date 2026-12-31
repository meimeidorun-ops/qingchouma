// 共用小圖形（2026-12-31，v154；使用者「不要有太多文字，有美麗的圖形」）。全部回傳 HTML／SVG 字串，沒有外部套件。
// 規矩：紅綠只給漲跌與買賣超；其他數量一律灰→金；沒資料回空字串或「—」，不可以畫成 0。樣式在 style.css 最後「圖形」段。
const VZ_TRACK = '#232A38', VZ_GOLD = ['#FFD166', '#D9AE52', '#A98A48', '#7C6A44', '#565347', '#343D50'];
const vzN = v => v == null || !isFinite(v) ? null : Number(v);
const vzClip = v => Math.max(0, Math.min(1, v));

// 半圓儀表：v＝0～100；tick＝要標出的門檻（0～100）；big＝中間大字；sub＝下面小字
function vzGauge(v, { big, sub = '', tick = null, label = '' } = {}) {
  const r = 62, cx = 75, cy = 72, len = Math.PI * r, p = vzN(v), at = q => { const a = Math.PI * (1 - q); return [(cx + r * Math.cos(a)).toFixed(1), (cy - r * Math.sin(a)).toFixed(1)]; };
  const arc = `M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}`, f = p == null ? 0 : vzClip(p / 100), [dx, dy] = at(f), gid = 'vg' + Math.random().toString(36).slice(2, 8);
  let t = '';
  if (tick != null) { const a = Math.PI * (1 - tick / 100), c = Math.cos(a), s = Math.sin(a); t = `<line x1="${(cx + 53 * c).toFixed(1)}" y1="${(cy - 53 * s).toFixed(1)}" x2="${(cx + 71 * c).toFixed(1)}" y2="${(cy - 71 * s).toFixed(1)}" stroke="#F2F5FA" stroke-width="2" stroke-linecap="round"/>`; }
  return `<svg class="vz-g" viewBox="0 0 150 ${sub ? 96 : 82}" role="img" aria-label="${label} ${big ?? (p == null ? '沒有資料' : Math.round(p))} ${sub}">
    <defs><linearGradient id="${gid}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#4A5670"/><stop offset=".55" stop-color="#B0924F"/><stop offset="1" stop-color="#FFD166"/></linearGradient></defs>
    <path d="${arc}" fill="none" stroke="${VZ_TRACK}" stroke-width="10" stroke-linecap="round"/>
    ${p == null ? '' : `<path d="${arc}" fill="none" stroke="url(#${gid})" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(len * f).toFixed(1)} ${(len + 20).toFixed(1)}"/>`}${t}
    ${p == null ? '' : `<circle cx="${dx}" cy="${dy}" r="7" fill="#fff" stroke="#0A0D14" stroke-width="3"/>`}
    <text x="75" y="68" text-anchor="middle" class="vz-gn">${big ?? (p == null ? '—' : Math.round(p))}</text>${sub ? `<text x="75" y="91" text-anchor="middle" class="vz-gs">${sub}</text>` : ''}</svg>`;
}

// 小走勢線：pts＝[[x 0～1, 值]…]；ref＝參考線（昨收）。照漲跌上色
function vzSpark(pts, { ref = null, w = 72, h = 26, cls = '' } = {}) {
  const P = (pts || []).filter(p => vzN(p[1]) != null);
  if (P.length < 2) return '';
  const vs = P.map(p => p[1]).concat(ref == null ? [] : [ref]), lo = Math.min(...vs), hi = Math.max(...vs), k = hi - lo || 1;
  const x = q => (1 + q * (w - 2)).toFixed(1), y = v => (h - 2 - (v - lo) / k * (h - 4)).toFixed(1), last = P[P.length - 1];
  const c = cls || (ref == null ? 'flat' : last[1] > ref ? 'up' : last[1] < ref ? 'down' : 'flat');
  return `<svg class="vz-sp ${c}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${ref == null ? '' : `<line x1="0" x2="${w}" y1="${y(ref)}" y2="${y(ref)}" class="r"/>`}<polyline points="${P.map(p => x(p[0]) + ',' + y(p[1])).join(' ')}"/></svg>`;
}

// 中線長條：正往右紅、負往左綠；max＝同一組的最大絕對值
function vzDiv(v, max) {
  v = vzN(v);
  const w = v == null || !max ? 0 : Math.max(v ? 1.5 : 0, Math.min(50, Math.abs(v) / max * 50));
  return `<span class="vz-d" aria-hidden="true">${w ? `<i class="${v > 0 ? 'up' : 'down'}" style="width:${w.toFixed(1)}%"></i>` : ''}</span>`;
}

// 位置條：p＝白點位置 0～1，tick＝金色刻度 0～1，fill＝從左填滿到白點
function vzTrack(p, { tick = null, fill = false, label = '' } = {}) {
  p = vzN(p);
  return `<span class="vz-t" role="img" aria-label="${label}">${fill && p != null ? `<u style="width:${(vzClip(p) * 100).toFixed(1)}%"></u>` : ''}${tick == null ? '' : `<b style="left:${(vzClip(tick) * 100).toFixed(1)}%"></b>`}${p == null ? '' : `<i style="left:${(vzClip(p) * 100).toFixed(1)}%"></i>`}</span>`;
}

// 點點：買幾天、賣幾天、共幾天（排在一起，不代表日期順序）
function vzDots(buy, sell, total) {
  const n = Math.min(20, Math.max(total, buy + sell));
  return `<span class="vz-o" role="img" aria-label="買 ${buy} 天、賣 ${sell} 天，共 ${total} 天">${Array.from({ length: n }, (_, i) => `<i${i < buy ? ' class="up"' : i < buy + sell ? ' class="down"' : ''}></i>`).join('')}</span>`;
}

// 圓環：parts＝[值…]（由大到小，第 6 個起合併成灰色）；中間放 html
function vzRing(parts, html, label = '') {
  const v = (parts || []).filter(x => x > 0).sort((a, b) => b - a), sum = v.reduce((a, b) => a + b, 0), top = v.slice(0, 5), rest = v.slice(5).reduce((a, b) => a + b, 0);
  if (rest) top.push(rest);
  const r = 49, len = 2 * Math.PI * r, gap = top.length > 1 ? 3 : 0;
  let off = 0;
  const arcs = sum ? top.map((x, i) => { const l = x / sum * len, s = `<circle cx="56" cy="56" r="${r}" fill="none" stroke="${VZ_GOLD[i]}" stroke-width="14" stroke-dasharray="${Math.max(0.6, l - gap).toFixed(2)} ${len.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`; off += l; return s; }).join('') : '';
  return `<div class="vz-r" role="img" aria-label="${label}"><svg viewBox="0 0 112 112"><circle cx="56" cy="56" r="${r}" fill="none" stroke="${VZ_TRACK}" stroke-width="14"/><g transform="rotate(-90 56 56)">${arcs}</g></svg><div>${html}</div></div>`;
}

// 直條：items＝[{v, k 下面的字, on 金色}]
function vzBars(items, { h = 88, fmt = v => v } = {}) {
  const mx = Math.max(...items.map(x => x.v || 0), 0) || 1;
  return `<div class="vz-b" style="--h:${h}px">${items.map(x => `<div${x.on ? ' class="on"' : ''}><em>${x.v ? fmt(x.v) : ''}</em><i style="height:${x.v ? Math.max(3, x.v / mx * h).toFixed(0) : 2}px"${x.v ? '' : ' class="z"'}></i><span>${x.k}</span></div>`).join('')}</div>`;
}

// ⓘ：把長說明收進彈窗。用法：infoBtn('標題', '內容 html')；事件在這裡統一接
const VZ_INFO = [];
function infoBtn(title, html) {
  let k = VZ_INFO.findIndex(x => x[0] === title);
  if (k < 0) k = VZ_INFO.push([title, html]) - 1; else VZ_INFO[k][1] = html;
  return `<button type="button" class="vz-i" data-vi="${k}" aria-label="${title}說明"><span class="rk-i">i</span></button>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.vz-i');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const x = VZ_INFO[Number(b.dataset.vi)];
  if (!x) return;
  showModal(`<div class="modal-title">${x[0]}</div><div class="vz-info">${x[1]}</div><button class="modal-btn" id="vz-ok" style="text-align:center">知道了</button>`);
  $('#vz-ok').onclick = closeModal;
}, true);
