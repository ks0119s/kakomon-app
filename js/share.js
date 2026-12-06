// 類題検索モード（ほかの人に配る用）
// 公開用の分析データ ruidai/data.json を読む。記録・PDF・設定には一切触らない。
// 問題文は、合言葉で暗号化した ruidai/texts.enc.json を、合言葉を入れた人だけが開ける
// （過去問管理アプリにログインしている端末なら、合言葉なしで非公開リポジトリから読む）
import { S, buildAnalysis, qnFor } from './core.js';
import { esc } from './ui.js';
import { splitKey, subjectColor, fieldShort, normalizeField, MATH_FIELDS, fieldVar } from './catalog.js';
import { levelOf, essName, fieldOfItem, warmIndex } from './analysis.js';
import { qHref } from './routes.js';
import { nandoDots, essChip, headMeta, tabBar, bindTabs, tabFromArg, analysisPane, similarPane, simCount, bindSims, hydrate, topicOf, qTitle, fieldColorOf, fetchProblemText, problemText, TEXT_BRANCH } from './problem-parts.js';
import { renderMarkdown } from './md.js';
import { loadLib } from './libs.js';

const view = document.getElementById('view');
const DATA_URL = new URL('../ruidai/data.json', import.meta.url);
let built = '';
let textsFile = ''; // 暗号化した問題文のファイル名（data.json の texts）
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

// ---------- 合言葉で問題文を開く ----------
const PASS_KEY = 'ruidai-pass';
let TEXTS = null; // { "大学|科目|年度": 問題文.md }
let unlocking = null;
const savedPass = () => { try { return localStorage.getItem(PASS_KEY) || ''; } catch { return ''; } };
const forgetPass = () => { try { localStorage.removeItem(PASS_KEY); } catch { /* 使えない環境 */ } TEXTS = null; unlocking = null; };

async function unlock(pass) {
  const res = await fetch(new URL(textsFile, DATA_URL), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`問題文を読み込めません（${res.status}）`);
  const enc = await res.json();
  const b = x => Uint8Array.from(atob(x), c => c.charCodeAt(0));
  // build_ruidai.py と同じ：全角・半角をそろえ、前後の空白を消し、小文字にする
  const raw = new TextEncoder().encode(String(pass).normalize('NFKC').trim().toLowerCase());
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b(enc.salt), iterations: enc.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b(enc.iv) }, key, b(enc.data)); } catch {
    const e = new Error('合言葉が違います');
    e.wrong = true;
    throw e;
  }
  TEXTS = JSON.parse(new TextDecoder().decode(plain));
  return TEXTS;
}
// この端末に入れてある合言葉で開く（合言葉が変わっていたら忘れる）
function ensureTexts() {
  if (TEXTS) return Promise.resolve(TEXTS);
  const p = savedPass();
  if (!p || !textsFile) return Promise.resolve(null);
  if (!unlocking) unlocking = unlock(p).catch(e => { if (e.wrong) forgetPass(); unlocking = null; return null; });
  return unlocking;
}
const itemsOf = univ => S.analysis.all.filter(it => it.univ === univ);

async function load() {
  view.innerHTML = '<section><p class="muted">読み込んでいます…</p></section>';
  const res = await fetch(DATA_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`データを読み込めません（${res.status}）`);
  const data = await res.json();
  built = data.built || '';
  textsFile = data.texts || '';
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
  view.onclick = null;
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
  <p class="others">データ：${esc(built)}。各問題の分析（本質・解き方の流れ・設定など）と類題を載せています。${savedPass()
    ? 'この端末には合言葉が入っているので、問題文も出ます。<button type="button" class="linkbtn" data-forget>この端末から合言葉を消す</button>'
    : OWNER ? 'この端末は過去問管理アプリにログインしているので、問題文も出ます。'
      : textsFile ? '問題文は、合言葉を知っている人だけが問題のページで見られます。' : '問題文と答えは入っていないので、各大学の過去問で確かめてください。'}</p>`;
  el.onclick = e => { if (e.target.closest('[data-forget]')) { forgetPass(); render(); } };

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
  const tabs = [{ id: 'ana', label: '問題と分析' }, { id: 'sim', label: '類題', count: simCount(items) }];
  const cur = tabFromArg(arg, tabs.map(t => t.id));
  const canText = OWNER || textsFile;
  document.title = `${univ} ${year}年 第${n}問｜類題検索`;
  el.innerHTML = `<div class="exam-wrap pv" style="--sc:${subjectColor(subject)}">
  <header class="exam-head">
    <p class="crumb"><a href="#/u/${encodeURIComponent(univ)}">${esc(univ)} ${esc(subject)}</a> ／ ${year}年</p>
    <h1>第${n}問</h1>
    ${headMeta(items)}
    <p class="pager">${n > 1 && has(n - 1) ? `<a href="${qHref(key, n - 1)}">← 第${n - 1}問</a>` : '<span></span>'}${n < qn && has(n + 1) ? `<a href="${qHref(key, n + 1)}">第${n + 1}問 →</a>` : ''}</p>
  </header>
  ${tabBar(tabs, cur)}
  <div class="pv-pane" data-pane="ana">
    ${canText ? '<section class="pv-text"><h2>問題</h2><div id="ptext" class="md"><p class="muted">問題文を読み込んでいます…</p></div></section>' : ''}
    ${analysisPane(items)}
  </div>
  <div class="pv-pane" data-pane="sim">${similarPane(items)}</div>
  </div>`;
  bindTabs(el, qHref(key, n), tabs, cur);
  bindSims(el);
  hydrate(el).catch(() => {});
  const box = el.querySelector('#ptext');
  if (box) showText(box, { univ, subject, year, n });
}

// 問題文：合言葉で開いたもの → ログインしている端末なら非公開リポジトリ → どちらもなければ合言葉の入力欄
async function showText(box, q) {
  const put = all => {
    const t = all ? problemText(all, q.n) : '';
    box.innerHTML = t ? renderMarkdown(t) : '<p class="muted">この問題の問題文はまだ書き起こしていません。</p>';
  };
  try {
    await loadLib('md');
    const texts = await ensureTexts();
    if (!box.isConnected) return; // 読み込み中に別の問題へ移った
    if (texts) return put(texts[`${q.univ}|${q.subject}|${q.year}`]);
    if (OWNER) {
      try {
        // メインの大学は main、ほかの大学は書き起こし用のブランチを先に見る
        const all = await fetchProblemText(OWNER, q.univ, q.subject, q.year, q.univ === OWNER.mainUniv ? [OWNER.branch, TEXT_BRANCH] : [TEXT_BRANCH, OWNER.branch]);
        if (box.isConnected) put(all);
        return;
      } catch (e) {
        if (!textsFile) throw e; // トークンが切れていても、合言葉があればそちらで開ける
      }
    }
    if (box.isConnected) passForm(box, () => showText(box, q));
  } catch (e) {
    if (box.isConnected) box.innerHTML = `<p class="muted">問題文を読み込めません：${esc(e.status === 401 ? '過去問管理アプリでトークンを入れ直してください' : e.message || e)}</p>`;
  }
}

function passForm(box, done) {
  box.innerHTML = `<form class="passf">
    <p class="muted">問題文は、合言葉を知っている人だけが見られます。一度入れると、この端末では次から入れずに見られます。</p>
    <div class="pass-row">
      <input name="pass" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="合言葉" aria-label="合言葉" required>
      <button class="btn primary">見る</button>
    </div>
    <p class="msg" role="status"></p>
  </form>`;
  const f = box.querySelector('form');
  f.onsubmit = async e => {
    e.preventDefault();
    const pass = f.pass.value;
    const msg = f.querySelector('.msg');
    msg.textContent = '確かめています…';
    try {
      await unlock(pass);
      try { localStorage.setItem(PASS_KEY, pass); } catch { /* 保存できない環境では、このページを開いている間だけ */ }
      done();
    } catch (err) {
      msg.textContent = err.wrong ? '合言葉が違います。もう一度入れてください。' : err.message;
    }
  };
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
