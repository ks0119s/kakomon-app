// グラフ（得点率の推移・分野別の結果・間違いの原因）。実寸で描き、幅が変われば描き直す
import { esc } from './ui.js';

const observers = [];
export function disposeCharts() { while (observers.length) observers.pop().disconnect(); hideTip(); }

function tipEl() {
  let t = document.getElementById('tip');
  if (!t) { t = document.createElement('div'); t.id = 'tip'; t.setAttribute('role', 'tooltip'); document.body.appendChild(t); }
  return t;
}
function showTip(html, x, y) {
  const t = tipEl();
  t.innerHTML = html;
  t.style.display = 'block';
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)) + 'px';
  t.style.top = Math.max(8, y - h - 14) + 'px';
}
function hideTip() { const t = document.getElementById('tip'); if (t) t.style.display = 'none'; }

// 得点率の推移（1系列＋目標の点線）。pts: [{ label, y(0-100), tip }]
export function lineChart(box, pts, { target, color = 'var(--sc)' } = {}) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    const narrow = W < 520;
    const m = { l: 40, r: 14, t: 14, b: 28 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const x = i => m.l + (pts.length === 1 ? iw / 2 : (i * iw) / (pts.length - 1));
    const y = v => m.t + ((100 - v) * ih) / 100;
    let g = '';
    for (const v of [0, 25, 50, 75, 100]) {
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)" stroke-width="1"/>`;
      if (!narrow || v % 50 === 0) g += `<text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end" class="ax">${v}%</text>`;
    }
    if (target) {
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(target)}" y2="${y(target)}" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="5 5"/>
        <text x="${W - m.r}" y="${y(target) - 6}" text-anchor="end" class="ax">目標 ${target}%</text>`;
    }
    const step = Math.max(1, Math.ceil(pts.length / (narrow ? 3 : 7)));
    pts.forEach((p, i) => {
      if (i % step === 0 || i === pts.length - 1) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="ax">${esc(p.label)}</text>`;
    });
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    g += pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="4" fill="${color}" stroke="var(--surface)" stroke-width="2"/>`).join('');
    const last = pts[pts.length - 1];
    g += `<text x="${Math.min(x(pts.length - 1), W - m.r - 4)}" y="${y(last.y) - 10}" text-anchor="end" class="val">${last.y}%</text>`;
    g += `<line class="xh" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink-2)" stroke-width="1" visibility="hidden"/>`;
    g += `<rect x="${m.l - 10}" y="0" width="${iw + 20}" height="${H}" fill="transparent" class="hit"/>`;
    let svg = box.querySelector('svg');
    if (!svg) { svg = document.createElementNS(svgNS, 'svg'); box.appendChild(svg); }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = g;
    const xh = svg.querySelector('.xh');
    const hit = svg.querySelector('.hit');
    const move = e => {
      const r = svg.getBoundingClientRect();
      const px = e.clientX - r.left;
      let best = 0;
      pts.forEach((p, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
      xh.setAttribute('x1', x(best)); xh.setAttribute('x2', x(best)); xh.setAttribute('visibility', 'visible');
      showTip(pts[best].tip, r.left + x(best), r.top + y(pts[best].y));
    };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', () => { xh.setAttribute('visibility', 'hidden'); hideTip(); });
  };
  const ro = new ResizeObserver(draw);
  ro.observe(box);
  observers.push(ro);
}

// 分野別の結果（○△× の積み上げ横棒）。rows: [{ label, swatch, o, t, x, count }]
// 押しても何も出さない（数は棒の右に書いておく）
export function stackBars(box, rows) {
  const max = Math.max(1, ...rows.map(r => r.o + r.t + r.x));
  box.innerHTML = `<div class="legend-row">
      <span><i class="lg good"></i>○ 完答</span><span><i class="lg warn"></i>△ 部分点</span><span><i class="lg bad"></i>× 解けず</span>
    </div>` + rows.map(r => {
    const n = r.o + r.t + r.x;
    const seg = (k, v) => (v ? `<span class="seg ${k}" style="width:${(v / max) * 100}%"></span>` : '');
    return `<div class="sbar">
      <span class="sbar-l"><i class="chip-dot" style="background:${r.swatch}"></i>${esc(r.label)}</span>
      <span class="sbar-track">${n ? seg('good', r.o) + seg('warn', r.t) + seg('bad', r.x) : '<span class="sbar-empty">未演習</span>'}</span>
      <span class="sbar-v">${n ? `${Math.round(((r.o + r.t * 0.5) / n) * 100)}%` : '—'}<small>${n}/${r.count}題</small></span>
    </div>`;
  }).join('');
}

// 共通テストの得点の推移（黒一色）。labels: 横軸、series: [{ dash, pts: [null | { y, hollow, tip, href }] }]
export function scoreChart(box, { labels, series, max, links = true }) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    const m = { l: 30, r: 10, t: 16, b: 26 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const step = iw / Math.max(1, labels.length);
    const x = i => m.l + step * (i + 0.5);
    const y = v => m.t + ((max - v) * ih) / max;
    let g = '';
    for (const v of max === 50 ? [0, 10, 20, 30, 40, 50] : [0, 25, 50, 75, 100]) {
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/>`;
      if (H > 160 || v === 0 || v === max) g += `<text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${v}</text>`;
    }
    const every = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor(iw / 36))));
    labels.forEach((l, i) => {
      const short = step < 36 && /^20\d\d$/.test(l) ? "'" + l.slice(2) : l;
      if (i % every === 0) g += `<text x="${x(i)}" y="${H - 7}" text-anchor="middle" class="ax">${esc(short)}</text>`;
    });
    for (const s of series) {
      const on = s.pts.map((p, i) => (p ? `${x(i).toFixed(1)},${y(p.y).toFixed(1)}` : '')).filter(Boolean);
      if (on.length > 1) g += `<polyline points="${on.join(' ')}" fill="none" stroke="var(--ink)" stroke-width="1.6"${s.dash ? ' stroke-dasharray="4 4"' : ''}/>`;
    }
    const showVal = step >= 17;
    series.forEach((s, k) => s.pts.forEach((p, i) => {
      if (!p) return;
      const cx = x(i), cy = y(p.y);
      const other = series.find((o, j) => j !== k && o.pts[i])?.pts[i];
      // 2本が重なる年は、高い方の数字を上、低い方を下に出す
      const below = other && (p.y < other.y || (p.y === other.y && k > 0));
      if (other && p.y === other.y && k > 0 && p.hollow) g += `<circle cx="${cx}" cy="${cy}" r="6.5" fill="none" stroke="var(--ink)" stroke-width="1.4"/>`;
      else g += `<circle cx="${cx}" cy="${cy}" r="4" fill="${p.hollow ? 'var(--surface)' : 'var(--ink)'}" stroke="var(--ink)" stroke-width="1.6"/>`;
      if (showVal) g += `<text x="${cx}" y="${below ? cy + 15 : cy - 8}" text-anchor="middle" class="val">${p.y}</text>`;
      const hit = `<circle cx="${cx}" cy="${cy}" r="12" fill="transparent"><title>${esc(p.tip)}</title></circle>`;
      g += links && p.href ? `<a href="${esc(p.href)}" aria-label="${esc(p.tip)}">${hit}</a>` : hit;
    }));
    let svg = box.querySelector('svg');
    if (!svg) { svg = document.createElementNS(svgNS, 'svg'); box.appendChild(svg); }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.innerHTML = g;
  };
  const ro = new ResizeObserver(draw);
  ro.observe(box);
  observers.push(ro);
}

// 間違いの原因のレーダーチャート（黒一色。数は各軸の名前の下に書く）。rows: [[名前, 問数], …]（3項目以上）
// 寸法が決まっているので、閉じた details の中でも描ける（描き直さない）
export function radarSvg(rows) {
  const W = 360, H = 260, R = 72, cx = W / 2;
  const n = rows.length;
  const max = Math.max(1, ...rows.map(r => r[1]));
  const ang = i => (i / n) * 2 * Math.PI - Math.PI / 2;
  // 上下の端がそろうように中心を決める
  const sins = rows.map((r, i) => Math.sin(ang(i)));
  const cy = H / 2 - ((Math.min(...sins) + Math.max(...sins)) / 2) * (R + 14);
  const at = (i, d) => [cx + Math.cos(ang(i)) * d, cy + Math.sin(ang(i)) * d];
  const poly = d => rows.map((r, i) => at(i, d(r, i)).map(v => v.toFixed(1)).join(',')).join(' ');
  let g = '';
  for (const k of [0.25, 0.5, 0.75, 1]) g += `<polygon points="${poly(() => R * k)}" fill="none" stroke="var(--line-2)"/>`;
  rows.forEach((r, i) => {
    const [x, y] = at(i, R);
    g += `<line x1="${cx}" y1="${cy.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line-2)"/>`;
  });
  g += `<polygon points="${poly(r => (R * r[1]) / max)}" fill="var(--ink)" fill-opacity=".1" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/>`;
  rows.forEach(([name, v], i) => {
    const [px, py] = at(i, (R * v) / max);
    if (v) g += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5" fill="var(--ink)"/>`;
    const c = Math.cos(ang(i)), s = Math.sin(ang(i));
    const [lx, ly] = at(i, R + 10);
    const anchor = c > 0.3 ? 'start' : c < -0.3 ? 'end' : 'middle';
    // 上の軸は上へ、下の軸は下へ、横の軸は高さの中ほどにそろえる
    const top = ly - (s < -0.9 ? 24 : s > 0.9 ? -4 : 10);
    g += `<text x="${lx.toFixed(1)}" y="${(top + 8).toFixed(1)}" text-anchor="${anchor}" class="ax">${esc(name)}</text>
      <text x="${lx.toFixed(1)}" y="${(top + 25).toFixed(1)}" text-anchor="${anchor}" class="val">${v}問</text>`;
  });
  const label = rows.map(([name, v]) => `${name} ${v}問`).join('、');
  return `<svg class="kt-radar" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${g}</svg>`;
}
