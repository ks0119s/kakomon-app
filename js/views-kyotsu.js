// 共通テストのページ（#/kt）：科目の選択 → 年度 × 本試・追試 と間違いの分析 → 1回分のページ
import { S, uploadBytes, fileAt, getBytes } from './core.js';
import { esc, toast, dialog, confirmBox, baseName, kb, saveBytes } from './ui.js';
import { href } from './routes.js';
import {
  KT_SUBJECTS, KINDS, ROLES, ktKey, ktPath, parseKtName, ktFiles, itemsOf, ktYears, countBy, partRows, circled,
} from './kyotsu.js';

const ktHref = (...a) => href('kt', a.join('|'));
const files = () => ktFiles(S.files);
const data = () => S.kt.data;
const hasQ = list => (list || []).some(f => f.role === '問題');

export function ktView(el, arg) {
  const [subject, year, kind] = String(arg || '').split('|');
  if (!KT_SUBJECTS[subject]) return homeView(el);
  if (+year) return examView(el, subject, +year, kind === '追試' ? '追試' : '本試');
  return subjectView(el, subject);
}

// ---------- 科目の選択 ----------
export function ktCard(subject, fs = files()) {
  const color = KT_SUBJECTS[subject].color;
  const keys = ktYears(subject, fs, data()).slice().reverse().flatMap(y => KINDS.map(k => ktKey(subject, y, k)));
  const items = itemsOf(data(), subject);
  const recorded = new Set(items.map(x => x.exam));
  const n = keys.filter(k => hasQ(fs.get(k))).length;
  return `<a class="scard" href="${ktHref(subject)}" style="--sc:${color}">
    <span class="scard-name">${subject}</span>
    <span class="scard-main"><b>${n}</b><small> 回分の過去問</small></span>
    <span class="strip" aria-hidden="true">${keys.map(k => `<i class="${recorded.has(k) || data().exams[k]?.score != null ? 'st-done' : hasQ(fs.get(k)) ? 'st-plan' : ''}"></i>`).join('')}</span>
    <span class="scard-kpis"><span>間違いの記録 <b>${items.length}</b>問</span></span>
  </a>`;
}

function homeView(el) {
  const fs = files();
  el.innerHTML = `
  <section class="hub-head"><h1>共通テスト</h1><p class="home-sub">科目を選んでください</p></section>
  <section class="shelf">${Object.keys(KT_SUBJECTS).map(s => ktCard(s, fs)).join('')}</section>`;
}

// ---------- 分析の表（黒一色） ----------
const table = (head, rows, numCols = []) => `<table class="kt-tbl">
  <thead><tr>${head.map((h, i) => `<th${numCols.includes(i) ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${numCols.includes(i) ? ' class="n"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

function analysis(subject) {
  const spec = KT_SUBJECTS[subject];
  const items = itemsOf(data(), subject);
  if (!items.length) return '<p class="muted">まだ記録がありません。年度の表から回を選んで、間違えた問題を追加すると、ここに集計が出ます。</p>';
  const exams = [...new Set(items.map(x => x.exam))].sort((a, b) => b.localeCompare(a, 'ja'));
  const byExam = exams.map(key => {
    const [, y, kind] = key.split('|');
    const m = data().exams[key] || {};
    const n = items.filter(x => x.exam === key).length;
    return [`${y} ${kind}`, m.total ? `${n}/${m.total}` : String(n), m.score != null ? `${m.score}点` : ''];
  });
  const blocks = [['回ごと', table(['回', '間違い', '得点'], byExam, [1, 2])]];
  for (const d of spec.dims) blocks.push([`${d.label}別`, table([d.label, '問'], countBy(items, d.k, d.opts), [1])]);
  if (items.some(x => x.cause)) blocks.push(['原因別', table(['原因', '問'], countBy(items, 'cause', spec.causes), [1])]);
  if (spec.wrongField) {
    const wrong = items.filter(x => x.wrongField);
    if (wrong.length) blocks.push(['誤答の分野が正解と違った', table(['選んだ誤答の分野', '問'], countBy(wrong, 'wrongField'), [1])]);
  }
  const topics = spec.topic ? items.filter(x => x.topic) : [];
  return `<p class="kt-total">間違い ${items.length}問（${exams.length}回分）</p>
    <div class="kt-grid">${blocks.map(([t, h]) => `<div><h3>${t}</h3>${h}</div>`).join('')}</div>
    ${topics.length ? `<h3>間違えた内容</h3>${table(['分野', '内容', '回・番号'],
      [...topics].sort((a, b) => (a.field || '').localeCompare(b.field || '', 'ja')).map(x => {
        const [, y, kind] = x.exam.split('|');
        return [x.field || '未分類', x.topic, `${y} ${kind} ${x.q}`];
      }))}` : ''}`;
}

// ---------- 科目のページ ----------
function subjectView(el, subject) {
  const fs = files();
  const items = itemsOf(data(), subject);
  const years = ktYears(subject, fs, data());
  const color = KT_SUBJECTS[subject].color;
  const count = years.flatMap(y => KINDS.map(k => ktKey(subject, y, k))).filter(k => hasQ(fs.get(k))).length;
  const kpi = (v, label, unit) => `<div class="kpi"><b>${v}<small>${unit}</small></b><span>${label}</span></div>`;
  const cell = (y, kind) => {
    const key = ktKey(subject, y, kind);
    const m = data().exams[key] || {};
    const n = items.filter(x => x.exam === key).length;
    const state = [hasQ(fs.get(key)) ? '問題あり' : '', m.score != null ? `${m.score}点` : '', n ? `間違い${n}` : ''].filter(Boolean).join('　');
    return `<td><a href="${ktHref(subject, y, kind)}">${state || '—'}</a></td>`;
  };
  el.innerHTML = `
  <div class="subj" style="--sc:${color}">
    <header class="subj-head">
      <p class="sh-back"><a href="#/kt">← 共通テスト</a></p>
      <h1>${subject}</h1>
      <div class="kpis">${kpi(count, '入っている過去問', '回')}${kpi(new Set(items.map(x => x.exam)).size, '間違いを記録した回', '回')}${kpi(items.length, '間違えた問題', '問')}</div>
    </header>
    <section>
      <div class="sec-head"><h2>年度</h2><p>押すとその回のページへ。2020年度までは大学入試センター試験です。</p></div>
      <table class="kt-tbl kt-years">
        <thead><tr><th>年度</th><th>本試</th><th>追試</th></tr></thead>
        <tbody>${years.map(y => `<tr><th scope="row">${y}</th>${KINDS.map(k => cell(y, k)).join('')}</tr>`).join('')}</tbody>
      </table>
    </section>
    <section>
      <div class="sec-head"><h2>間違いの分析</h2></div>
      ${analysis(subject)}
    </section>
    <section class="fold"><details><summary>過去問PDFを追加する</summary>
      <form id="ktu" class="form">
        <label>PDF（複数可）<input type="file" name="file" multiple accept=".pdf" required></label>
        <p class="muted">ファイル名から年度（西暦）・本試/追試・問題/正解を読み取り、名前をそろえて保存します。本試/追試が書かれていなければ本試、問題/正解がなければ問題にします。</p>
        <button class="btn primary">GitHubにアップロード</button>
      </form>
    </details></section>
  </div>`;
  const f = el.querySelector('#ktu');
  f.onsubmit = e => { e.preventDefault(); upload(f, subject, {}); };
}

// fixed：年度・区分・種類が画面で決まっているときの指定
async function upload(form, subject, fixed) {
  const picked = [...form.file.files];
  if (!picked.length) return toast('ファイルを選んでください');
  const role = fixed.role || form.role?.value;
  const plan = [], bad = [];
  for (const file of picked) {
    const p = parseKtName(file.name);
    const year = fixed.year || p.year;
    if (!year || !/\.pdf$/i.test(file.name)) { bad.push(file.name); continue; }
    plan.push({ file, path: ktPath(subject, year, fixed.kind || p.kind || '本試', role || p.role || '問題') });
  }
  if (bad.length) return toast(`年度を読み取れないか、PDFではありません：${bad.join('、')}`, 6000);
  if (new Set(plan.map(x => x.path)).size !== plan.length) return toast('同じ保存先になるファイルがあります。名前を分けてください', 6000);
  const lines = plan.map(x => `${x.file.name}\n　→ ${baseName(x.path)}${fileAt(x.path) ? '（上書き）' : ''}`).join('\n');
  if (!(await confirmBox(`この名前で保存します。\n${lines}`, 'アップロード'))) return;
  const btn = form.querySelector('button');
  btn.disabled = true;
  try {
    for (let i = 0; i < plan.length; i++) {
      btn.textContent = `アップロード中… ${i + 1}/${plan.length}`;
      await uploadBytes(plan[i].path, new Uint8Array(await plan[i].file.arrayBuffer()), `アプリ: ${baseName(plan[i].path)} を追加`);
    }
    toast(`${plan.length}件アップロードしました`);
    S.rerender(true);
  } catch (err) {
    toast('アップロードできません：' + err.message);
    btn.disabled = false; btn.textContent = 'GitHubにアップロード';
  }
}

// ---------- 1回分のページ ----------
function examView(el, subject, year, kind) {
  const spec = KT_SUBJECTS[subject];
  const key = ktKey(subject, year, kind);
  const fs = files();
  const list = fs.get(key) || [];
  const meta = data().exams[key] || {};
  const items = itemsOf(data(), subject).filter(x => x.exam === key);
  const years = ktYears(subject, fs, data());
  const i = years.indexOf(year);
  const newer = years[i - 1], older = years[i + 1];
  const parts = partRows(meta.parts, items);
  const tags = x => spec.dims.map(d => x[d.k]).filter(Boolean).join('／') + (x.topic ? `　${x.topic}` : '') + (x.wrongField ? `（選んだ誤答は${x.wrongField}）` : '');

  el.innerHTML = `<div class="exam-wrap" style="--sc:${spec.color}">
  <header class="exam-head">
    <p class="crumb"><a href="${ktHref(subject)}">共通テスト ${subject}</a></p>
    <h1>${year}<small>年 ${kind}</small></h1>
    <p class="pager">${newer ? `<a href="${ktHref(subject, newer, kind)}">← ${newer}年</a>` : '<span></span>'}
      ${older ? `<a href="${ktHref(subject, older, kind)}">${older}年 →</a>` : ''}</p>
  </header>

  <section>
    <h2>問題と正解</h2>
    ${list.length ? `<ul class="files">${list.map(f => `<li><span class="t">${f.role}<small>${esc(baseName(f.path))}・${kb(f.size)}</small></span>
      <span class="acts"><a class="btn" href="${href('file', f.path)}">開く</a><button class="btn" data-dl="${esc(f.path)}">保存</button></span></li>`).join('')}</ul>`
      : '<p class="muted">この回のPDFはまだありません。</p>'}
    ${ROLES.every(r => list.some(f => f.role === r)) ? '' : `<form id="ktu" class="form upload">
      <div class="row">
        <label>種類<select name="role">${ROLES.map(r => `<option${list.some(f => f.role === r) ? '' : ' data-miss'}>${r}</option>`).join('')}</select></label>
        <label>PDF<input type="file" name="file" accept=".pdf" required></label>
      </div>
      <button class="btn">GitHubにアップロード</button>
    </form>`}
  </section>

  <section>
    <h2>得点</h2>
    <form id="sc" class="form"><div class="row">
      <label>得点<input type="number" inputmode="numeric" name="score" min="0" max="100" value="${esc(meta.score ?? '')}"></label>
      <label>解答数（問題の数）<input type="number" inputmode="numeric" name="total" min="0" max="60" value="${esc(meta.total ?? '')}"></label>
    </div></form>
  </section>

  <section>
    <div class="toolbar"><h2>間違えた問題（${items.length}）</h2><button type="button" class="btn primary" data-act="add">追加</button></div>
    ${items.length ? `<table class="kt-tbl">
      <thead><tr><th>${spec.qLabel}</th><th>自分→正解</th><th>分類・原因</th><th></th></tr></thead>
      <tbody>${items.map(x => `<tr>
        <td>${x.q}</td>
        <td class="nw">${esc(x.mine || '—')}→${esc(x.correct || '—')}</td>
        <td>${esc(tags(x))}${x.cause ? `<br>${esc(x.cause)}` : ''}${x.note ? `<br>${esc(x.note)}` : ''}</td>
        <td class="n"><button type="button" class="btn sm" data-edit="${x.q}">編集</button></td>
      </tr>`).join('')}</tbody></table>` : '<p class="muted">まだ記録がありません。</p>'}
    ${parts.length && items.length ? `<p class="kt-parts">大問別（間違い/問題数）：${parts.map(p => `${p.name} ${p.miss}/${p.size}`).join('、')}</p>` : ''}
  </section></div>`;

  const miss = el.querySelector('#ktu option[data-miss]');
  if (miss) miss.selected = true;
  const up = el.querySelector('#ktu');
  if (up) up.onsubmit = e => { e.preventDefault(); upload(up, subject, { year, kind }); };

  el.querySelector('#sc').onsubmit = e => e.preventDefault();
  el.querySelector('#sc').onchange = e => {
    const fd = new FormData(e.currentTarget);
    const num = n => (fd.get(n) === '' ? null : +fd.get(n));
    S.kt.mutate(d => { d.exams[key] = { ...d.exams[key], score: num('score'), total: num('total'), updatedAt: Date.now() }; });
    toast('保存しました');
  };

  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.dl) {
      try { toast('ダウンロード中…'); saveBytes(await getBytes(t.dataset.dl), baseName(t.dataset.dl), 'application/pdf'); }
      catch (err) { toast('取得できません：' + err.message); }
    }
    if (t.dataset.act === 'add') return itemDialog(subject, key, null);
    if (t.dataset.edit) return itemDialog(subject, key, items.find(x => x.q === +t.dataset.edit));
  };
}

// 間違えた問題の追加・編集。「保存して次へ」で続けて入力できる
async function itemDialog(subject, key, item) {
  const spec = KT_SUBJECTS[subject];
  const x = item || {};
  const select = (name, label, opts, cur) => `<label>${label}<select name="${name}"><option value="">—</option>${
    [...new Set([...opts, ...(cur ? [cur] : [])])].map(o => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  const res = await dialog(`<h2>${item ? '記録を編集' : '間違えた問題を追加'}</h2>
    <form id="itf" class="form">
      <div class="row">
        <label>${spec.qLabel}<input type="number" inputmode="numeric" name="q" min="1" max="200" required value="${esc(x.q ?? '')}"></label>
        <label>自分の解答<input name="mine" value="${esc(x.mine || '')}" placeholder="例：3"></label>
        <label>正解<input name="correct" value="${esc(x.correct || '')}" placeholder="例：1"></label>
      </div>
      <div class="row">${spec.dims.map(d => select(d.k, d.label, d.opts, x[d.k])).join('')}${select('cause', '原因', spec.causes, x.cause)}</div>
      ${spec.wrongField ? select('wrongField', '選んだ誤答の分野（正解と違うときだけ）', spec.dims.find(d => d.k === 'field').opts, x.wrongField) : ''}
      ${spec.topic ? `<label>内容<input name="topic" value="${esc(x.topic || '')}" placeholder="例：抗体を産生する細胞"></label>` : ''}
      <label>メモ（任意）<textarea name="note" rows="2">${esc(x.note || '')}</textarea></label>
      <div class="row end">
        ${item ? '<button type="button" class="btn" data-close="del">削除</button>' : ''}
        <button type="button" class="btn" data-close="">キャンセル</button>
        ${item ? '' : '<button class="btn" name="go" value="next">保存して次へ</button>'}
        <button class="btn primary" name="go" value="save">保存</button>
      </div>
    </form>`, (d, close) => {
    d.querySelector('#itf').onsubmit = e => { e.preventDefault(); close({ fd: new FormData(e.target), go: e.submitter?.value || 'save' }); };
  });
  if (!res) return;
  const oldId = item ? `${key}|${item.q}` : '';
  const remove = d => { d.items[oldId] = { exam: key, q: item.q, deleted: true, updatedAt: Date.now() }; };
  if (res === 'del') {
    if (!(await confirmBox(`${spec.qLabel}${item.q} の記録を削除しますか？`, '削除'))) return;
    S.kt.mutate(remove);
    return S.rerender(true);
  }
  const v = Object.fromEntries(res.fd);
  delete v.go;
  const q = +v.q;
  const id = `${key}|${q}`;
  const cur = data().items[id];
  if (id !== oldId && cur && !cur.deleted && !(await confirmBox(`${spec.qLabel}${q} はもう記録があります。上書きしますか？`, '上書き'))) return;
  S.kt.mutate(d => {
    if (item && oldId !== id) remove(d);
    d.items[id] = { ...v, exam: key, q, mine: circled(v.mine), correct: circled(v.correct), updatedAt: Date.now() };
  });
  S.rerender(true);
  if (res.go === 'next') return itemDialog(subject, key, null);
}
