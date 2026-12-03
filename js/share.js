// 類題検索モード（ほかの人に配る用）
// 公開用の分析データ ruidai/data.json だけを読む。GitHub・記録・PDF・設定には一切触らない
import { S, buildAnalysis, qnFor } from './core.js';
import { esc } from './ui.js';
import { splitKey, subjectColor, fieldShort, normalizeField, MATH_FIELDS, fieldVar } from './catalog.js';
import { qHref, levelOf, nandoDots, essChip, essName, fieldOfItem, warmIndex } from './analysis.js';
import { headMeta, tabBar, bindTabs, tabFromArg, analysisPane, similarPane, simCount, bindSims, hydrate, topicOf, qTitle, fieldColorOf, fetchProblemText, problemText, TEXT_BRANCH } from './problem-parts.js';
import { renderMarkdown } from './md.js';

const view = document.getElementById('view');
const DATA_URL = new URL('../ruidai/data.json', import.meta.url);
let built = '';
let univs = [];
const Q = { q: '', f: '', e: '' }; // 検索の条件（画面を移っても残す）

const fieldName = it => normalizeField(fieldOfItem(it));

// この端末で過去問管理アプリにログインしていれば、その人の非公開リポジトリから問題文を読む（ほかの人には出ない）
function ownerCfg() {
  try {
    const c = JSON.parse(localStorage.getItem('kk-cfg'));
    return c?.token ? { repo: c.repo || 'ks0119s/b4-kakomon', branch: c.branch || 'main', token: c.token, mainUniv: c.mainUniv || '一橋大' } : null;
  } catch { return null; }
}
const OWNER = ownerCfg();
const itemsOf = univ => S.analysis.all.filter(it => it.univ === univ);

async function load() {
  view.innerHTML = '<section><p class="muted">読み込んでいます…</p></section>';
  const res = await fetch(DATA_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`データを読み込めません（${res.status}）`);
  const data = await res.json();
  built = data.built || '';
  S.analysis = buildAnalysis(data.sources || [], data.names || {});
  univs = [...new Set(S.analysis.all.map(it => it.univ))];
  warmIndex();
}

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const i = h.indexOf('/');
  const name = i < 0 ? h : h.slice(0, i);
  let arg = i < 0 ? '' : h.slice(i + 1);
  try { arg = decodeURIComponent(arg); } catch { /* そのまま */ }
  if (name === 'q') return problemPage(view, arg);
  return homePage(view, name === 'u' ? arg : '');
}

// ---------- 最初の画面：ことばで探す・大学から選ぶ ----------
function homePage(el, univArg) {
  const univ = univs.includes(univArg) ? univArg : univs[0];
  const years = S.analysis.all.map(it => splitKey(it.key).year);
  const present = new Set(S.analysis.all.map(fieldName).filter(Boolean));
  const essUsed = [...new Set(S.analysis.all.map(it => it.本質主).filter(Boolean))].sort();
  el.innerHTML = `
  <section class="share-hero">
    <h1>類題検索</h1>
    <p>${univs.map(esc).join('・')}の数学（文系）、${Math.min(...years)}〜${Math.max(...years)}年の${S.analysis.all.length}問を、解き方の本質で分類しています。問題を選ぶと、分析と、大学をまたいだ似ている問題が出ます。</p>
  </section>
  <section>
    <div class="sec-head"><h2>ことばで探す</h2></div>
    <div class="share-search">
      <input type="search" id="sq" value="${esc(Q.q)}" placeholder="例：漸化式、正四面体、整数解、軌跡" enterkeyhint="search">
      <select id="sf"><option value="">すべての分野</option>${MATH_FIELDS.filter(f => present.has(f.name)).map(f => `<option${f.name === Q.f ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
      <select id="se"><option value="">すべての本質</option>${essUsed.map(c => `<option value="${esc(c)}"${c === Q.e ? ' selected' : ''}>${esc(essName(c))}</option>`).join('')}</select>
    </div>
    <div id="res"></div>
  </section>
  <section>
    <div class="sec-head"><h2>大学から選ぶ</h2><p>マスを押すと、その問題の分析と類題へ。色は分野、点は難易度（5段階）。</p></div>
    <div class="sim-filter" role="group" aria-label="大学">${univs.map(u => `<a class="fchip${u === univ ? ' on' : ''}" href="#/u/${encodeURIComponent(u)}">${esc(u)}<small>${itemsOf(u).length}</small></a>`).join('')}</div>
    ${grid(univ)}
  </section>
  <p class="others">データ：${esc(built)}。各問題の分析（本質・解き方の流れ・設定など）だけを載せています。${OWNER
    ? 'この端末は過去問管理アプリにログインしているので、問題文も出ます（ほかの人には出ません）。'
    : '問題文と答えは入っていないので、各大学の過去問で確かめてください。'}</p>`;

  const draw = () => {
    const box = el.querySelector('#res');
    const terms = Q.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length && !Q.f && !Q.e) { box.innerHTML = ''; return; }
    const hits = S.analysis.all.filter(it => {
      if (Q.f && fieldName(it) !== Q.f) return false;
      if (Q.e && it.本質主 !== Q.e && !(it.本質副 || []).includes(Q.e)) return false;
      if (!terms.length) return true;
      const c = it.card || {};
      const hay = [it.univ, splitKey(it.key).year, topicOf(it), it.題材, it.本質文, it.典型名, it.隠れ構造, essName(it.本質主), ...(it.本質副 || []).map(essName),
        ...(it.題材タグ || []), ...(it.決め手タグ || []), ...(c.検索語 || []), c.要点, fieldOfItem(it), ...(c.構造 || [])].join(' ').toLowerCase();
      return terms.every(t => hay.includes(t));
    });
    hits.sort((a, b) => (Q.e ? (b.本質主 === Q.e) - (a.本質主 === Q.e) : 0) || splitKey(b.key).year - splitKey(a.key).year || a.n - b.n);
    box.innerHTML = `<p class="muted">${hits.length}問${hits.length > 60 ? '（新しい順に60問）' : ''}</p>
      <ul class="hits">${hits.slice(0, 60).map(hitRow).join('')}</ul>`;
  };
  el.querySelector('#sq').oninput = e => { Q.q = e.target.value.trim(); draw(); };
  el.querySelector('#sf').onchange = e => { Q.f = e.target.value; draw(); };
  el.querySelector('#se').onchange = e => { Q.e = e.target.value; draw(); };
  draw();
}

function hitRow(it) {
  const lv = levelOf(it);
  return `<li><a class="hit" href="${qHref(it.key, it.n)}" style="--fc:${fieldColorOf(it)}">
    <span class="hit-t"><b>${esc(it.univ)} ${esc(qTitle(it))}</b>${nandoDots(lv.v, lv.max)}</span>
    <span class="hit-topic">${esc(fieldOfItem(it))}・${esc(topicOf(it))}</span>
    <span class="ess-row">${essChip(it.本質主, true)}</span>
  </a></li>`;
}

// 大学ごとの「年度×大問」のマス
function grid(univ) {
  const list = itemsOf(univ);
  const qn = Math.max(...list.map(it => it.n));
  const years = [...new Set(list.map(it => splitKey(it.key).year))].sort((a, b) => b - a);
  const subject = list[0]?.subject || '数学';
  return `<div class="qm share-qm" style="--qn:${qn}">
    <div class="qm-h" aria-hidden="true"><span>年度</span>${Array.from({ length: qn }, (_, i) => `<span>第${i + 1}問</span>`).join('')}</div>
    ${years.map(y => `<div class="qm-r"><span class="qm-y">${y}</span>${Array.from({ length: qn }, (_, i) => {
      const key = `${univ}|${subject}|${y}`;
      const its = S.analysis.byQ.get(`${key}#${i + 1}`) || [];
      if (!its.length) return '<span class="qc none"></span>';
      const f = fieldName(its[0]);
      const lv = its.map(levelOf).reduce((p, c) => (c.v > p.v ? c : p));
      return `<a class="qc${f ? ' has-f' : ''}" href="${qHref(key, i + 1)}" style="${f ? `--fc:${fieldVar(f)}` : ''}" aria-label="${y}年 第${i + 1}問 ${esc(f)} ${esc(lv.label)} ${esc(topicOf(its[0]))}">
        ${f ? `<span class="qf">${esc(fieldShort(f))}</span>` : ''}<span class="qn" aria-hidden="true">${nandoDots(lv.v, lv.max)}</span></a>`;
    }).join('')}</div>`).join('')}
  </div>`;
}

// ---------- 1問の分析と類題 ----------
function problemPage(el, arg) {
  const [main] = String(arg || '').split('/');
  const parts = main.split('|');
  const n = +parts.pop();
  const key = parts.join('|');
  const { univ, subject, year } = splitKey(key);
  const items = S.analysis.byQ.get(`${key}#${n}`) || [];
  if (!items.length) {
    el.innerHTML = '<section><p>この問題は見つかりません。</p><a class="btn" href="#/">最初の画面へ</a></section>';
    return;
  }
  const qn = qnFor(univ, subject) || 5;
  const has = k => (S.analysis.byQ.get(`${key}#${k}`) || []).length;
  const tabs = [{ id: 'ana', label: '分析' }, { id: 'sim', label: '類題', count: simCount(items) }, ...(OWNER ? [{ id: 'text', label: '問題' }] : [])];
  const cur = tabFromArg(arg, tabs.map(t => t.id));
  document.title = `${univ} ${year}年 第${n}問｜類題検索`;
  el.innerHTML = `<div class="exam-wrap pv" style="--sc:${subjectColor(subject)}">
  <header class="exam-head">
    <p class="crumb"><a href="#/u/${encodeURIComponent(univ)}">${esc(univ)} ${esc(subject)}</a> ／ ${year}年</p>
    <h1>第${n}問</h1>
    ${headMeta(items)}
    <p class="pager">${n > 1 && has(n - 1) ? `<a href="${qHref(key, n - 1)}">← 第${n - 1}問</a>` : '<span></span>'}${n < qn && has(n + 1) ? `<a href="${qHref(key, n + 1)}">第${n + 1}問 →</a>` : ''}</p>
  </header>
  ${tabBar(tabs, cur)}
  <div class="pv-pane" data-pane="ana">${analysisPane(items)}</div>
  <div class="pv-pane" data-pane="sim">${similarPane(items)}</div>
  ${OWNER ? '<div class="pv-pane" data-pane="text"><section class="pv-text"><div id="ptext" class="md"><p class="muted">問題文を読み込んでいます…</p></div></section></div>' : ''}
  </div>`;
  bindTabs(el, `#/q/${encodeURIComponent(`${key}|${n}`)}`, tabs, cur);
  bindSims(el);
  hydrate(el).then(async () => {
    if (!OWNER) return;
    const box = el.querySelector('#ptext');
    try {
      // メインの大学は main、ほかの大学は書き起こし用のブランチを先に見る
      const all = await fetchProblemText(OWNER, univ, subject, year, univ === OWNER.mainUniv ? [OWNER.branch, TEXT_BRANCH] : [TEXT_BRANCH, OWNER.branch]);
      const t = all ? problemText(all, n) : '';
      if (!box.isConnected) return; // 読み込み中に別の問題へ移った
      box.innerHTML = t ? renderMarkdown(t) : '<p class="muted">この問題の問題文はまだ書き起こしていません。</p>';
    } catch (e) {
      if (box.isConnected) box.innerHTML = `<p class="muted">問題文を読み込めません：${esc(e.status === 401 ? '過去問管理アプリでトークンを入れ直してください' : e.message || e)}</p>`;
    }
  }).catch(() => {});
}

function render() {
  document.title = '類題検索｜数学（文系）';
  try { route(); } catch (e) {
    console.error(e);
    view.innerHTML = `<section><p>表示できません：${esc(e.message || e)}</p><a class="btn" href="#/">最初の画面へ</a></section>`;
  }
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
load().then(render).catch(e => {
  view.innerHTML = `<section><p>${esc(e.message || e)}</p><button class="btn" onclick="location.reload()">もう一度読み込む</button></section>`;
});
