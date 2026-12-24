// グラフ（得点率の推移・分野別の結果・間違いの内訳）。実寸で描き、幅が変われば描き直す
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

// 間違いの内訳のレーダーチャート（黒一色。数は各軸の名前に添える）。rows: [[名前, 問数, 補足?], …]（3項目以上）
// 8項目を超えるときは、名前と数を1行にして重ならないようにする
// 0問は内側の小さな多角形の上。中心の一点に集めると形が線につぶれるため
// 寸法が決まっているので、閉じた details の中でも描ける（描き直さない）
export function radarSvg(rows) {
  const W = 360, R = 72, R0 = 14, PAD = 6;
  const n = rows.length;
  const one = n > 8, noted = rows.some(r => r[2]);
  const H = (one ? 16 : 38) + (noted ? 13 : 0); // 名前・数・補足の高さ
  const max = Math.max(1, ...rows.map(r => r[1]));
  const ang = i => (i / n) * 2 * Math.PI - Math.PI / 2;
  const sins = rows.map((r, i) => Math.sin(ang(i)));
  const cx = W / 2, cy = 0;
  const at = (i, d) => [cx + Math.cos(ang(i)) * d, cy + Math.sin(ang(i)) * d];
  const f = v => v.toFixed(1);
  const rad = v => R0 + ((R - R0) * v) / max;
  const poly = d => rows.map((r, i) => at(i, d(r, i)).map(f).join(',')).join(' ');
  // 目盛りは外枠と0の枠の2つだけ
  const frame = (d, o) => `<polygon points="${poly(() => d)}" fill="none" stroke="var(--ink)" stroke-opacity="${o}" stroke-linejoin="round"/>`;
  let g = frame(R, .24) + frame(R0, .14);
  rows.forEach((r, i) => {
    const [x1, y1] = at(i, R0), [x2, y2] = at(i, R);
    g += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="var(--ink)" stroke-opacity=".14"/>`;
  });
  g += `<polygon points="${poly(r => rad(r[1]))}" fill="var(--ink)" fill-opacity=".07" stroke="var(--ink)" stroke-width="1.5" stroke-linejoin="round"/>`;
  // 上の軸は枠の上、下の軸は枠の下、横の軸は高さの中ほどにそろえる
  let lo = -R, hi = R;
  rows.forEach(([name, v, note], i) => {
    if (v) {
      const [px, py] = at(i, rad(v));
      g += `<circle cx="${f(px)}" cy="${f(py)}" r="3" fill="var(--ink)"/>`;
    }
    const c = Math.cos(ang(i)), s = sins[i];
    const [lx, ly] = at(i, R + (one ? 10 : 12));
    const anchor = c > 0.3 ? 'start' : c < -0.3 ? 'end' : 'middle';
    const top = s < -0.9 ? ly - H + 2 : s > 0.9 ? ly : ly - H / 2;
    lo = Math.min(lo, top); hi = Math.max(hi, top + H);
    const sm = y => (note ? `<text x="${f(lx)}" y="${f(top + y)}" class="sm">${esc(note)}</text>` : '');
    g += `<g${v ? '' : ' opacity=".4"'} text-anchor="${anchor}">` + (one
      ? `<text x="${f(lx)}" y="${f(top + 12)}" class="nm">${esc(name)}<tspan class="num" dx="4">${v}</tspan></text>${sm(25)}</g>`
      : `<text x="${f(lx)}" y="${f(top + 11)}" class="nm">${esc(name)}</text>
      <text x="${f(lx)}" y="${f(top + 35)}" class="val">${v}<tspan class="unit" dx="1.5">問</tspan></text>${sm(48)}</g>`);
  });
  const label = rows.map(([name, v, note]) => `${name} ${v}問${note ? `（${note}）` : ''}`).join('、');
  return `<svg class="kt-radar" viewBox="0 ${f(lo - PAD)} ${W} ${f(hi - lo + PAD * 2)}" role="img" aria-label="${esc(label)}">${g}</svg>`;
}
