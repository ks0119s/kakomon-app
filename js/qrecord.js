// 大問ごとの記録：記録ダイアログ・過去問の画面の大問一覧と、記録の表示に使う小さな部品
import { S, qnFor, fieldOf } from './core.js';
import { splitKey, subjectColor, MATH_FIELDS, fieldVar } from './catalog.js';
import { RESULT } from './store.js';
import { esc, toast, dialog, confirmBox, today, md, uid } from './ui.js';
import { briefOf } from './analysis.js';
import { analysisBlock, nandoDots, essChip } from './problem-parts.js';
import { href } from './routes.js';
import { qLimit, lastQMax } from './stats.js';
import { claudeJobDialog } from './views-claude.js';

// ---------- 小さな部品 ----------
// 結果の印（○△×）。empty：結果のない記録（メモだけなど）に出す文字
export const resultMark = (result, { big = false, title = '', empty = '・' } = {}) =>
  `<span class="rm${big ? ' big' : ''} r-${esc(result)}"${title ? ` title="${esc(title)}"` : ''}>${RESULT[result]?.mark || empty}</span>`;

// 記録1件の行。del：削除ボタンを付ける
export const tryLine = (t, del = false) => `<li>${resultMark(t.result)}<span>${esc(t.date || '日付なし')}${t.score !== '' && t.score != null ? `　${esc(t.score)}/${esc(t.max)}` : ''}${t.minutes ? `　${esc(t.minutes)}分` : ''}${t.memo ? `<small>${esc(t.memo)}</small>` : ''}</span>${del ? `<button type="button" class="x" data-del="${esc(t.id)}" aria-label="この記録を削除">×</button>` : ''}</li>`;

// 分野を1つ選ぶチップ
export const fieldChips = (name, cur, fields = MATH_FIELDS) => `<fieldset class="chips"><legend>分野</legend>${fields.map(f => `<label class="chip"><input type="radio" name="${name}" value="${esc(f.name)}"${f.name === cur ? ' checked' : ''}><span style="--fc:${fieldVar(f.name)}">${esc(f.name)}</span></label>`).join('')}</fieldset>`;

// 大問を選ぶ欄の選択肢（「全体」と第1問〜）
export const qOptions = qn => `<option value="">全体</option>${Array.from({ length: qn }, (_, i) => `<option value="${i + 1}">第${i + 1}問</option>`).join('')}`;

// ---------- 大問の記録ダイアログ ----------
export async function qDialog(key, n) {
  const { univ, subject, year } = splitKey(key);
  const isMath = subject === '数学';
  const exam = S.cat.byKey.get(key);
  const field = fieldOf(key, n);
  const tries = S.store.qTries(key, n);
  const limit = qLimit(univ, subject);
  const v = await dialog(`<div class="qd" style="--sc:${subjectColor(subject)}">
    <div class="qd-head"><span>${esc(univ)} ${esc(subject)} ${year ?? ''}年</span><h2>第${n}問</h2></div>
    ${exam ? `<div class="row"><a class="btn" href="${href('file', exam.files[0].path)}">問題PDFを開く</a><span class="muted">目標 ${limit}分</span></div>` : ''}
    ${isMath ? analysisBlock(key, n) : ''}
    <form id="qf" class="form">
      ${isMath ? fieldChips('field', field) : ''}
      <fieldset class="seg"><legend>結果</legend>${Object.entries(RESULT).map(([k, r]) => `<label class="seg-i r-${k}"><input type="radio" name="result" value="${k}"><span><b>${r.mark}</b>${r.label}</span></label>`).join('')}</fieldset>
      <div class="row">
        <label>得点<input type="number" step="any" name="score" inputmode="decimal"></label>
        <label>配点<input type="number" step="any" name="max" inputmode="decimal" value="${esc(lastQMax(univ, subject))}"></label>
        <label>時間（分）<input type="number" name="minutes" inputmode="numeric"></label>
      </div>
      <label>日付<input type="date" name="date" value="${today()}"></label>
      <label>メモ<textarea name="memo" rows="2" placeholder="つまずいた所、使った解法"></textarea></label>
      <div class="row end"><button type="button" class="btn" data-close="">閉じる</button><button class="btn primary">保存</button></div>
    </form>
    ${tries.length ? `<div class="qd-hist"><h3>これまでの記録</h3><ul>${[...tries].reverse().map(t => tryLine(t, true)).join('')}</ul></div>` : ''}
    ${exam ? '<button type="button" class="btn ghost" data-claude>Claudeにこの大問の解説を頼む</button>' : ''}</div>`, (d, close) => {
    d.querySelector('#qf').onsubmit = ev => {
      ev.preventDefault();
      close({ fd: new FormData(ev.target) });
    };
    d.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => close({ del: b.dataset.del }); });
    d.querySelectorAll('[data-goq]').forEach(a => { a.onclick = () => close(null); });
    const cl = d.querySelector('[data-claude]');
    if (cl) cl.onclick = () => close({ claude: true });
  });
  if (!v) return;
  if (v.claude) return claudeJobDialog({ kind: 'answer', key, scope: `第${n}問` });
  if (v.del) {
    if (!(await confirmBox('この記録を削除しますか？', '削除'))) return;
    S.store.update(key, r => { const q = r.qs?.[n]; if (q) q.tries = q.tries.filter(t => t.id !== v.del); });
    S.rerender(true);
    return;
  }
  const fd = v.fd;
  const num = k => (fd.get(k) === '' || fd.get(k) == null ? '' : +fd.get(k));
  const result = fd.get('result') || '';
  const hasTry = result || fd.get('score') !== '' || fd.get('minutes') !== '' || fd.get('memo').trim();
  const newField = isMath ? fd.get('field') || field || '' : undefined;
  S.store.addQTry(key, n, isMath && newField !== field ? newField : undefined, hasTry ? {
    id: uid(), date: fd.get('date') || today(), result, score: num('score'), max: num('max'), minutes: num('minutes'), memo: fd.get('memo').trim(),
  } : null);
  toast(hasTry ? '記録しました' : '保存しました');
  S.rerender(true);
}

// ---------- 大問の一覧（過去問の画面で使う） ----------
export function qSection(key) {
  const { univ, subject } = splitKey(key);
  const qn = qnFor(univ, subject);
  if (!qn) return '';
  const isMath = subject === '数学';
  return `<section>
    <div class="sec-head"><h2>大問ごと</h2><p>押すと結果・時間${isMath ? '・分野' : ''}を記録できます。</p></div>
    <div class="qlist">${Array.from({ length: qn }, (_, i) => {
      const n = i + 1, f = isMath ? fieldOf(key, n) : '', last = S.store.qLast(key, n), cnt = S.store.qTries(key, n).length;
      const b = isMath ? briefOf(key, n) : null;
      return `<button type="button" class="qrow${last ? ' r-' + last.result : ''}${b ? ' has-ana' : ''}" data-q="${n}" style="${f ? `--fc:${fieldVar(f)}` : ''}">
        <b>第${n}問</b>${b ? `<span class="qr-ana">${nandoDots(b.level.v, b.level.max)}${essChip(b.ess, true)}<small>${esc(b.topic)}</small></span>` : ''}${f ? `<span class="qf-chip"><i class="chip-dot" style="background:${fieldVar(f)}"></i>${esc(f)}</span>` : isMath ? '<span class="qf-chip none">分野未設定</span>' : ''}
        <span class="qr-mark">${last ? `${RESULT[last.result]?.mark || '・'} ${RESULT[last.result]?.label || ''}` : '未演習'}</span>
        <span class="qr-meta">${last ? `${md(last.date)}${last.minutes ? `・${esc(last.minutes)}分` : ''}${cnt > 1 ? `・${cnt}回目` : ''}` : ''}</span></button>`;
    }).join('')}</div>
  </section>`;
}
