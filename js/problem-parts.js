// 問題分析の表示部品（難易度の点・本質・分析ページのタブと中身・類題の一覧・問題文）。
// 自分用のアプリと、ほかの人に配る類題検索モードの両方で使う（記録・PDF には触らない）
import { esc } from './ui.js';
import { GitHub } from './gh.js';
import { splitKey, normalizeField, fieldVar } from './catalog.js';
import { analysisOf } from './core.js';
import { levelOf, similarList, bandOf, fieldOfItem, subLabel, essName, essDesc, nz } from './analysis.js';
import { qHref } from './routes.js';
import { loadLib } from './libs.js';
import { renderMarkdown } from './md.js';

const STOP = ['', '①すぐ着手できる（最初の一手が定型）', '②数分で着手（途中で方針を1回選ぶ）', '③発想が要る（決め手に気づかないと進めない）', '④多くの受験生が手を付けられない'];
const LEAD = { 単問: '小問なし', 直列: '前の小問の結果を使う', 並列: '小問どうしは独立', 実験: '前の小問が足がかり', 逆: '後の小問の特別な場合が前の小問' };
const LOGIC = { 値: '値・式を求める', 存在: '存在・個数が条件', 恒等: '恒等式・すべてで一致', 全称: '「すべての〜で成り立つ」', 証明: '証明が主' };
const TYPE = { 実: '実行型（典型の手順が中心）', 混: '小さな気づき＋実行', ひ: 'ひらめき型（非定型の気づきが壁）' };
const TYPICAL = { 高: '有名な典型', 中: '典型手法の組合せ', 低: '類題が少ない' };
const CASE = { 絶: '絶対値', パ: '文字定数の値・位置', 端: '区間の端・等号', 偶: '偶奇', mod: '剰余', 存: '解・点の存在や個数', 接: '接する・重解', 漸: 'n の値', 図: '図形の配置', 符: '符号・大小', 積0: '積が0', 対応: '要素の対応' };
const TECH = { 上下界: '上下から評価して絞る', 相加: '相加相乗', 単調: '単調性', mod評価: '剰余で評価', 三角: '三角不等式', 平方和: '平方の和≧0', 微分: '微分', 平方: '平方完成', 図形: '図形で判断', 端点: '端点の比較', 固定: '1文字固定（予選決勝）', 合成: '三角関数の合成', 判別: '判別式', 比: '隣の項の比', 対称: '対称性', mod: '剰余で分類', 偶奇: '偶奇', 回転: '回転', 周期: '周期', 保存: '変わらない量', 置換: '巡回・入れ替え' };
const tags = (list, dict) => [...new Set((list || []).map(t => dict[t] || t))].map(t => `<span class="tg">${esc(t)}</span>`).join('');

// ---------- 小さな部品 ----------
export const nandoDots = (v, max = 5) => {
  const n = Math.max(0, Math.min(max, +v || 0));
  return `<span class="nando" role="img" aria-label="難易度 ${n}／${max}">${'●'.repeat(n)}<i>${'●'.repeat(max - n)}</i></span>`;
};
export const essChip = (code, main) => `<span class="ess${main ? ' main' : ''}" title="${esc(essDesc(code))}">${esc(essName(code))}</span>`;
const stars = v => `<span class="stars" role="img" aria-label="難易度 ${v}／5（この問題を3とする）">${'★'.repeat(v)}<i>${'★'.repeat(5 - v)}</i></span>`;

// $...$ を含む文字列は、あとで KaTeX にかける
const rich = s => `<span class="rich">${esc(s)}</span>`;

export const fieldColorOf = it => { const f = normalizeField(fieldOfItem(it)); return f ? fieldVar(f) : 'var(--f0)'; };
export const topicOf = it => it.card?.題材 || it.題材 || '';
export const qTitle = it => `${splitKey(it.key).year}年 第${it.n}問${it.sub ? `［${subLabel(it.sub)}］` : ''}`;

// 見出しの下の「分野・難易度・型」と題材
export function headMeta(items, fieldName) {
  const head = items[0];
  if (!head) return '';
  const lv = items.map(levelOf).reduce((p, c) => (c.v > p.v ? c : p));
  const color = fieldName ? fieldVar(fieldName) : fieldColorOf(head);
  return `<div class="pv-meta">
      <span class="qf-chip"><i class="chip-dot" style="background:${color}"></i>${esc(fieldOfItem(head))}</span>
      <span class="pv-level">${nandoDots(lv.v, lv.max)}${esc(lv.label)}</span>
      ${head.型 ? `<span class="pv-type">${esc(TYPE[head.型] || head.型)}</span>` : ''}
    </div>
    <p class="pv-topic">${items.map(it => esc(topicOf(it))).join(' ／ ')}</p>`;
}

// ---------- タブ ----------
// tabs: [{ id, label, count? }]。選んだタブは URL の末尾（/sim など）に残し、戻ったときに同じタブを開く
export function tabBar(tabs, cur) {
  return `<nav class="pv-tabs" role="tablist" aria-label="表示の切り替え">${tabs.map(t => `<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === cur}">${esc(t.label)}${t.count != null ? `<small>${t.count}</small>` : ''}</button>`).join('')}</nav>`;
}
export function bindTabs(el, baseHash, tabs, first) {
  const show = id => {
    for (const b of el.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === id));
    for (const p of el.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== id;
  };
  const bar = el.querySelector('.pv-tabs');
  if (!bar) return;
  bar.addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    const id = b.dataset.tab;
    const stuck = window.scrollY > 0 && bar.getBoundingClientRect().top <= parseFloat(getComputedStyle(bar).top) + 1;
    show(id);
    history.replaceState(null, '', id === tabs[0].id ? baseHash : `${baseHash}/${id}`);
    // 下まで読み進めてからタブを替えたら、新しいタブの頭から見せる
    const pane = el.querySelector(`[data-pane="${id}"]`);
    if (stuck && pane) window.scrollBy(0, pane.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 10);
  });
  show(first);
}
export const tabFromArg = (arg, ids) => { const t = String(arg || '').split('/')[1]; return ids.includes(t) ? t : ids[0]; };

// ---------- 分析タブ ----------
export function analysisPane(items) {
  const multi = items.length > 1;
  return items.map(it => {
    const c = it.card || {};
    const s = c.設定 || {}, f = c.特徴 || {}, l = c.指標 || null;
    const sub = multi ? `<span class="pv-sub">［${esc(subLabel(it.sub))}］</span>` : '';
    const caseTags = l?.場合分け?.length ? tags(l.場合分け, CASE) : '';
    const techTags = l ? tags([...(l.評価 || []), ...(l.最大最小 || []), ...(l['対称・不変'] || [])], TECH) : '';
    const first = nz(it.最初の一手);
    const hint = nz(it.きっかけ);
    return `
    <section class="pv-key">
      <h2>${sub}要点</h2>
      <div class="ess-row">${essChip(it.本質主, true)}${(it.本質副 || []).map(x => essChip(x, false)).join('')}</div>
      ${it.本質文 ? `<p class="pv-lead">${rich(it.本質文)}</p>` : ''}
      <dl class="pv-dl">
        ${first || hint ? `<dt>最初の一手</dt><dd>${hint ? `${rich(hint)} を見て、` : ''}${rich(first)}</dd>` : ''}
        ${nz(it.罠) ? `<dt>罠</dt><dd>${rich(it.罠)}</dd>` : ''}
        ${nz(it.典型名) ? `<dt>典型</dt><dd>${esc(it.典型名)}</dd>` : ''}
        ${it.出題意図 ? `<dt>出題意図</dt><dd>${esc(it.出題意図)}</dd>` : ''}
      </dl>
    </section>

    ${c.構造?.length ? `<section>
      <h2>${sub}解き方の流れ</h2>
      <ol class="pv-flow">${c.構造.map(x => `<li>${rich(x)}</li>`).join('')}</ol>
    </section>` : ''}

    ${c.設定 ? `<section>
      <h2>${sub}問題の設定</h2>
      <dl class="pv-dl">
        <dt>与えられるもの</dt><dd>${rich(s.与える || '')}</dd>
        <dt>自分で置くもの</dt><dd>${rich(s.置く || '')}</dd>
        <dt>使う条件</dt><dd>${rich(s.条件 || '')}</dd>
        <dt>求めるもの</dt><dd>${rich(s.求める || '')}</dd>
      </dl>
    </section>` : ''}

    ${l ? `<section>
      <h2>${sub}手ごたえの目安</h2>
      <dl class="pv-stats">
        <div><dt>手の止まりやすさ</dt><dd>${esc(STOP[l.手止まり] || '')}</dd></div>
        <div><dt>計算量</dt><dd>${nandoDots(l.計算量, 5)} ${esc(l.計算量)}／5</dd></div>
        <div><dt>小問のつながり</dt><dd>${esc(LEAD[l.誘導] || l.誘導 || '')}</dd></div>
        <div><dt>問われ方</dt><dd>${esc(LOGIC[l.論理] || l.論理 || '')}</dd></div>
        ${it.典型度 ? `<div><dt>典型度</dt><dd>${esc(TYPICAL[it.典型度] || it.典型度)}</dd></div>` : ''}
        ${l.問題文 ? `<div><dt>問題文</dt><dd>${esc({ 短: '短い（2行前後）', 中: 'ふつう（3〜5行）', 長: '長い（6行以上）' }[String(l.問題文).slice(0, 1)] || l.問題文)}${/図/.test(l.問題文) ? '・図あり' : /表/.test(l.問題文) ? '・表あり' : ''}</dd></div>` : ''}
      </dl>
      ${caseTags ? `<p class="pv-tags"><span>場合分けのきっかけ</span>${caseTags}</p>` : ''}
      ${techTags ? `<p class="pv-tags"><span>使う技法</span>${techTags}</p>` : ''}
    </section>` : ''}

    ${c.特徴 || c.一般化 ? `<section class="pv-extra">
      ${c.特徴 ? `<h2>${sub}特徴</h2>
      <dl class="pv-dl">
        <dt>必須構造</dt><dd>${rich(f.A || '')}</dd>
        <dt>重要構造</dt><dd>${rich(f.B || '')}</dd>
        <dt>発展した形</dt><dd>${rich(f.C || '')}</dd>
        <dt>表面の特徴</dt><dd>${rich(f.D || '')}</dd>
      </dl>` : ''}
      ${c.一般化 ? `<h2>${sub}数値や条件を変えたら</h2><p class="pv-line">${rich(c.一般化)}</p>` : ''}
    </section>` : ''}`;
  }).join('');
}

// ---------- 類題タブ ----------
// opts.mark(it)：その問題に付ける印（自分用では最新の結果）。opts.after(it)：一覧の下に足す HTML
const SIM_FIRST = 10;
export function simCount(items) { return items.reduce((n, it) => n + similarList(it, { limit: 200 }).length, 0); }

export function similarPane(items, opts = {}) {
  const multi = items.length > 1;
  return items.map(it => {
    const list = similarList(it, { limit: 200 });
    const sub = multi ? `<span class="pv-sub">［${esc(subLabel(it.sub))}］</span>` : '';
    const univs = [...new Set(list.map(x => x.it.univ))];
    return `<section class="pv-simsec">
      <h2>${sub}類題<small>${list.length}問</small></h2>
      <p class="sim-legend">大きな数字は<b>似ている度</b>（100点満点、50点以上を表示）。★は<b>難しさ</b>（この問題を★3として比べたもの）。</p>
      ${univs.length > 1 ? `<div class="sim-filter" role="group" aria-label="大学で絞り込み">
        <button type="button" class="fchip on" data-su="">すべて<small>${list.length}</small></button>
        ${univs.map(u => `<button type="button" class="fchip" data-su="${esc(u)}">${esc(u)}<small>${list.filter(x => x.it.univ === u).length}</small></button>`).join('')}
      </div>` : ''}
      ${list.length ? `<ol class="sims">${list.map(x => simRow(x, opts)).join('')}</ol>
        <button type="button" class="btn sm sim-more" data-more hidden></button>`
        : '<p class="muted">分析済みの問題の中に、似ている度50点以上の問題はありません。</p>'}
      ${opts.after ? opts.after(it) : ''}
    </section>`;
  }).join('');
}

function simRow(x, opts) {
  const it = x.it;
  return `<li class="sim" data-u="${esc(it.univ)}">
    <a class="sim-a" href="${(opts.href || qHref)(it.key, it.n)}" style="--fc:${fieldColorOf(it)}">
      <span class="sim-score"><b>${x.score}</b><small>点</small></span>
      <span class="sim-body">
        <span class="sim-title"><b>${esc(it.univ)} ${esc(qTitle(it))}</b>${opts.mark ? opts.mark(it) : ''}</span>
        <span class="sim-topic"><i class="chip-dot" style="background:${fieldColorOf(it)}"></i>${esc(fieldOfItem(it))}・${esc(topicOf(it))}</span>
        ${x.curated ? `<span class="sim-cur"><b>${esc(x.curated.関係)}</b>${x.curated.共通 ? rich(x.curated.共通) : ''}</span>` : ''}
        ${x.reasons.length ? `<span class="sim-why">${x.reasons.map(([k, v]) => `<span class="tg"><i>${esc(k)}</i>${esc(v)}</span>`).join('')}</span>` : ''}
        ${it.本質文 ? `<span class="sim-how">${rich(it.本質文)}</span>` : ''}
      </span>
      <span class="sim-foot"><span class="sim-band">${esc(bandOf(x.score))}</span>${stars(x.star)}</span>
    </a>
  </li>`;
}

// 大学の絞り込みと「さらに表示」
export function bindSims(el) {
  for (const sec of el.querySelectorAll('.pv-simsec')) {
    let univ = '', all = false;
    const more = sec.querySelector('[data-more]');
    const draw = () => {
      const rows = [...sec.querySelectorAll('.sim')];
      const hit = rows.filter(r => !univ || r.dataset.u === univ);
      rows.forEach(r => { r.hidden = true; });
      hit.forEach((r, i) => { r.hidden = !all && i >= SIM_FIRST; });
      if (more) {
        const rest = hit.length - SIM_FIRST;
        more.hidden = all || rest <= 0;
        more.textContent = `さらに表示（あと${rest}問）`;
      }
    };
    sec.addEventListener('click', e => {
      const f = e.target.closest('[data-su]');
      if (f) {
        univ = f.dataset.su;
        all = false;
        for (const b of sec.querySelectorAll('[data-su]')) b.classList.toggle('on', b === f);
        draw();
        return;
      }
      if (e.target.closest('[data-more]')) { all = true; draw(); }
    });
    draw();
  }
}

// ---------- 大問の記録ダイアログに出す短い要約 ----------
export function analysisBlock(key, n) {
  const list = analysisOf(key, n);
  if (!list.length) return '';
  return `<section class="ana">${list.map(it => {
    const lv = levelOf(it);
    return `<div class="ana-q">
      <div class="ana-top">${list.length > 1 ? `<b>［${esc(subLabel(it.sub))}］</b>` : ''}<span class="ana-field">${esc(fieldOfItem(it))}</span>${nandoDots(lv.v, lv.max)}<span class="ana-nando">${esc(lv.label)}</span></div>
      <p class="ana-topic">${esc(topicOf(it))}</p>
      <div class="ess-row">${essChip(it.本質主, true)}${(it.本質副 || []).map(c => essChip(c, false)).join('')}</div>
      ${it.本質文 ? `<p class="ana-line">${esc(it.本質文)}</p>` : ''}
      ${it.最初の一手 ? `<p class="ana-first"><span>最初の一手</span>${esc(it.最初の一手)}</p>` : ''}
    </div>`;
  }).join('')}
    <a class="btn ana-go" href="${qHref(key, n)}" data-goq>分析と類題を見る</a>
  </section>`;
}

// ---------- 数式つきの文字を表示 ----------
export async function hydrate(el, alive = () => true) {
  await loadLib('md');
  if (!alive()) return;
  for (const r of el.querySelectorAll('.rich')) r.innerHTML = renderMarkdown(r.textContent).replace(/^<p>([\s\S]*)<\/p>\s*$/, '$1');
}

// 問題文（非公開リポジトリから読む。公開データには入れない）
// 一橋大は main、ほかの大学の書き起こしはブランチ ikkyo-math-saibunseki にある
export const TEXT_BRANCH = 'ikkyo-math-saibunseki';
const textCache = new Map();
export function fetchProblemText(cfg, univ, subject, year, branches = [cfg.branch || 'main', TEXT_BRANCH]) {
  const path = `${univ}/${subject}/問題文/${year}.md`;
  const k = `${path}@${branches.join(',')}`;
  if (!textCache.has(k)) {
    const p = (async () => {
      for (const branch of branches) {
        const r = await new GitHub({ ...cfg, branch }).getText(path);
        if (r) return r.text;
      }
      return null;
    })();
    textCache.set(k, p);
    p.catch(() => textCache.delete(k));
  }
  return textCache.get(k);
}

// 問題文.md から「## n」の部分を取り出す
export function problemText(all, n) {
  const m = new RegExp(`^## ${n}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(all);
  return m ? m[1].trim() : '';
}
