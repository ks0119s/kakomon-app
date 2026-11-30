// グラフ（得点率の推移・分野別の結果）。実寸で描き、幅が変われば描き直す
import { esc } from './ui.js';

const observers = [];
export function disposeCharts() { while (observers.length) observers.pop().disconnect(); hideTip(); }

function tipEl() {
  let t = document.getElementById('tip');
  if (!t) { t = document.createElement('div'); t.id = 'tip'; t.setAttribute('role', 'tooltip'); document.body.appendChild(t); }
  return t;
}
export function showTip(html, x, y) {
  const t = tipEl();
  t.innerHTML = html;
  t.style.display = 'block';
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)) + 'px';
  t.style.top = Math.max(8, y - h - 14) + 'px';
}
export function hideTip() { const t = document.getElementById('tip'); if (t) t.style.display = 'none'; }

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

// 分野別の結果（○△× の積み上げ横棒）。rows: [{ label, swatch, o, t, x, extra }]
export function stackBars(box, rows) {
  const max = Math.max(1, ...rows.map(r => r.o + r.t + r.x));
  box.innerHTML = `<div class="legend-row">
      <span><i class="lg good"></i>○ 完答</span><span><i class="lg warn"></i>△ 部分点</span><span><i class="lg bad"></i>× 解けず</span>
    </div>` + rows.map((r, i) => {
    const n = r.o + r.t + r.x;
    const seg = (k, v) => (v ? `<span class="seg ${k}" style="width:${(v / max) * 100}%"></span>` : '');
    return `<div class="sbar" data-i="${i}">
      <span class="sbar-l"><i class="chip-dot" style="background:${r.swatch}"></i>${esc(r.label)}</span>
      <span class="sbar-track">${n ? seg('good', r.o) + seg('warn', r.t) + seg('bad', r.x) : '<span class="sbar-empty">未演習</span>'}</span>
      <span class="sbar-v">${n ? `${Math.round(((r.o + r.t * 0.5) / n) * 100)}%` : '—'}</span>
    </div>`;
  }).join('');
  const show = e => {
    const row = e.target.closest('.sbar');
    if (!row) return hideTip();
    const r = rows[+row.dataset.i];
    const b = row.querySelector('.sbar-track').getBoundingClientRect();
    showTip(`<b>${esc(r.label)}</b><br>○ ${r.o}　△ ${r.t}　× ${r.x}${r.extra ? `<br>${esc(r.extra)}` : ''}`, b.left + b.width / 2, b.top);
  };
  box.onpointermove = show;
  box.onpointerdown = show;
  box.onpointerleave = hideTip;
}
