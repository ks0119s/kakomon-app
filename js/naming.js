// ファイル名の決まり：<大学>/[<科目>/][B4_]<略称><年度>_<科目>[_<補足>].pdf
// 元のファイル名から大学・科目・年度・補足を読み取り、決まりどおりの保存先を作る
import { SUBJECTS } from './catalog.js';

const clean = s => String(s ?? '').replace(/[\\/:*?"<>|\s]+/g, '');
const thisYear = new Date().getFullYear();

function findYear(s) {
  for (const m of String(s).matchAll(/(?<!\d)(?:19|20)\d{2}(?!\d)/g)) {
    const y = +m[0];
    if (y >= 1980 && y <= thisYear + 1) return { y, text: m[0] };
  }
  return null;
}

// 既存のファイル名から、大学ごとの略称（「一橋」「名大」など）を数える
function aliases(cat) {
  const map = new Map();
  for (const e of cat.exams) for (const f of e.files) {
    const name = f.path.split('/').pop().replace(/\.pdf$/i, '');
    for (const tok of name.split(/[_\s]+/)) {
      const m = tok.match(/^(.*?)(?:19|20)\d{2}/);
      if (!m) continue;
      let pre = m[1].replace(/^B4/i, '');
      for (const s of SUBJECTS) pre = pre.replace(s, '');
      if (!pre) continue;
      if (!map.has(e.univ)) map.set(e.univ, new Map());
      const c = map.get(e.univ);
      c.set(pre, (c.get(pre) || 0) + 1);
    }
  }
  return map;
}

export function shortName(cat, univ) {
  const c = aliases(cat).get(univ);
  if (c?.size) return [...c].sort((a, b) => b[1] - a[1])[0][0];
  return univ.replace(/大学?$/, '') || univ;
}

export function parseFileName(cat, fileName) {
  const base = fileName.replace(/\.[^.]+$/, '');
  const yr = findYear(base);
  const subject = SUBJECTS.find(s => base.includes(s)) || '';
  const al = aliases(cat);
  const names = [];
  for (const u of cat.univs) {
    names.push([u, u], [u, u.replace(/大$/, '大学')], [u, u.replace(/大学?$/, '')]);
    for (const a of al.get(u)?.keys() || []) names.push([u, a]);
  }
  names.sort((a, b) => b[1].length - a[1].length);
  const hit = names.find(([, a]) => a && base.includes(a));
  const univ = hit ? hit[0] : '';
  const b4 = /B4/i.test(base);
  let rest = base;
  const drop = [yr?.text, subject, ...(univ ? names.filter(n => n[0] === univ).map(n => n[1]) : [])].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const x of drop) rest = rest.split(x).join(' ');
  rest = rest.replace(/B4/gi, ' ');
  const note = rest.split(/[_\s、,，]+/).map(t => t.trim())
    .filter(t => t && !/^\d+$/.test(t) && !/^(IMG|DSC|scan|スキャン|年度?|過去問|入試|問題|大学|copy|コピー)$/i.test(t)).join('_');
  return { univ, subject, year: yr ? yr.y : null, b4, note };
}

export function examPath(cat, { univ, subject, year, note, b4 }) {
  const dir = cat.folders.has(`${univ}/${subject}`) ? `${univ}/${subject}` : univ;
  return `${clean(dir.split('/')[0])}${dir.includes('/') ? '/' + clean(subject) : ''}/${b4 ? 'B4_' : ''}${clean(shortName(cat, univ))}${year}_${clean(subject)}${note ? '_' + clean(note) : ''}.pdf`;
}

// 答案などの名前：<種類>[_第n問]_<日時>.<拡張子>
export function answerName(type, q, stampText, ext) {
  const e = (ext || 'bin').toLowerCase().replace(/^jpeg$/, 'jpg');
  return `${type}${q ? `_第${q}問` : ''}_${stampText}.${e}`;
}

// アプリが大学・科目・年度を読み取れない過去問PDF
export const badlyNamed = cat => cat.exams.filter(e => e.year == null || e.subject === 'その他' || e.univ === 'その他').flatMap(e => e.files);
