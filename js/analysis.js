// 問題分析（分野・難度・本質タグ）の表示部品
import { S, analysisOf } from './core.js';
import { esc } from './ui.js';
import { splitKey } from './catalog.js';

const nm = code => S.analysis.names[code]?.name || '';
const label = it => `${splitKey(it.key).year ?? ''}年 第${it.n}${it.sub || ''}問`.replace('第' + it.n + (it.sub || '') + '問', `第${it.n}問${it.sub ? `(${it.sub})` : ''}`);

// 難度 1〜4（4が最も難しい）
export const nandoDots = n => {
  const v = Math.max(0, Math.min(4, +n || 0));
  return `<span class="nando" role="img" aria-label="難度 ${v}／4">${'●'.repeat(v)}<i>${'●'.repeat(4 - v)}</i></span>`;
};

export const essChip = (code, main) => `<span class="ess${main ? ' main' : ''}" title="${esc(S.analysis.names[code]?.desc || '')}">${esc(nm(code) || code)}</span>`;

// その大問に分析データがあるか
export const hasAnalysis = (key, n) => analysisOf(key, n).length > 0;

// 1行の要約（大問の一覧・マップ用）
export function briefOf(key, n) {
  const a = analysisOf(key, n);
  if (!a.length) return null;
  return { nando: Math.max(...a.map(x => +x.難 || 0)), ess: a[0].本質主, topic: a.map(x => x.題材).join(' ／ ') };
}

// 同じ本質をもつほかの問題（主・副の重なりが大きい順）
export function similarOf(key, n, k = 6) {
  const base = analysisOf(key, n)[0];
  if (!base) return [];
  const mine = new Set([base.本質主, ...base.本質副]);
  const out = [];
  for (const it of S.analysis.all) {
    if (it.key === key && it.n === n) continue;
    let sc = 0;
    if (it.本質主 === base.本質主) sc += 4;
    else if (mine.has(it.本質主)) sc += 2;
    for (const x of it.本質副) if (x === base.本質主) sc += 2; else if (mine.has(x)) sc += 1;
    if (it.分野 === base.分野) sc += 0.5;
    if (sc >= 4) out.push({ it, sc });
  }
  out.sort((a, b) => b.sc - a.sc || (splitKey(b.it.key).year ?? 0) - (splitKey(a.it.key).year ?? 0));
  return out.slice(0, k).map(x => x.it);
}

// 大問ダイアログの上に出す分析ブロック
export function analysisBlock(key, n) {
  const list = analysisOf(key, n);
  if (!list.length) return '';
  const sim = similarOf(key, n);
  return `<section class="ana">${list.map(it => `<div class="ana-q">
    ${list.length > 1 ? `<p class="ana-sub">(${esc(it.sub || '')})</p>` : ''}
    <div class="ana-top"><span class="ana-field">${esc(it.分野)}</span>${nandoDots(it.難)}<span class="ana-nando">難度 ${esc(it.難)}／4</span></div>
    <p class="ana-topic">${esc(it.題材)}</p>
    <div class="ess-row">${essChip(it.本質主, true)}${it.本質副.map(c => essChip(c, false)).join('')}</div>
    ${it.本質文 ? `<p class="ana-line">${esc(it.本質文)}</p>` : ''}
    <dl class="ana-dl">
      ${it.最初の一手 ? `<dt>最初の一手</dt><dd>${esc(it.最初の一手)}</dd>` : ''}
      ${it.典型名 ? `<dt>典型</dt><dd>${esc(it.典型名)}</dd>` : ''}
      ${it.罠 && it.罠 !== '-' ? `<dt>罠</dt><dd>${esc(it.罠)}</dd>` : ''}
      ${it.出題意図 ? `<dt>出題意図</dt><dd>${esc(it.出題意図)}</dd>` : ''}
    </dl></div>`).join('')}
    ${sim.length ? `<details class="ana-sim"><summary>同じ本質の問題（${sim.length}）</summary><ul>${sim.map(x => `<li><a href="#/exam/${encodeURIComponent(x.key)}">${esc(label(x))}</a>${nandoDots(x.難)}<span>${esc(x.題材)}</span></li>`).join('')}</ul></details>` : ''}
  </section>`;
}
