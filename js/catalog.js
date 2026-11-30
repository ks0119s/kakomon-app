// リポジトリのファイル一覧から「大学×科目×年度」の過去問カタログを作る
export const SUBJECTS = ['英語', '数学', '国語', '現代文', '古文', '漢文', '日本史', '世界史', '地理', '政治経済', '倫理',
  '物理', '化学', '生物', '地学', '小論文', '総合問題', 'リスニング'];

export const ANSWER_DIR = '解答';
export const MOCK_DIR = '模試';
export const DATA_DIR = 'kakomon-data';
export const REQ_DIR = 'kakomon-data/requests';

const SKIP = [ANSWER_DIR + '/', MOCK_DIR + '/', DATA_DIR + '/'];
const YEAR = /(?:19|20)\d{2}/;

export const examKey = (univ, subject, year) => `${univ}|${subject}|${year ?? '-'}`;
export const splitKey = key => { const [univ, subject, y] = key.split('|'); return { univ, subject, year: y === '-' ? null : +y }; };
export const examTitle = key => { const k = splitKey(key); return `${k.univ} ${k.subject} ${k.year ?? '年度不明'}`; };
export const answerDir = key => { const k = splitKey(key); return `${ANSWER_DIR}/${k.univ}/${k.subject}/${k.year ?? '年度不明'}`; };

const findSubject = s => SUBJECTS.find(x => s.includes(x));

function variantLabel(name, subject) {
  const t = name.split(/[_\s]+/).filter(x => x && !YEAR.test(x) && x !== subject).map(x => (x === 'B4' ? 'B4版' : x));
  return t.length ? t.join(' ') : '原本';
}

export function buildCatalog(files, mainUniv) {
  const byKey = new Map();
  const answers = new Map();
  const mockFiles = [];
  const requests = [];
  const folders = new Set();
  const paths = new Set();

  for (const f of files) {
    paths.add(f.path);
    const segs = f.path.split('/');
    for (let i = 1; i < segs.length; i++) folders.add(segs.slice(0, i).join('/'));

    if (f.path.startsWith(ANSWER_DIR + '/')) {
      if (segs.length >= 5) {
        const key = examKey(segs[1], segs[2], YEAR.test(segs[3]) ? +segs[3] : null);
        if (!answers.has(key)) answers.set(key, []);
        answers.get(key).push(f);
      }
      continue;
    }
    if (f.path.startsWith(MOCK_DIR + '/')) { mockFiles.push(f); continue; }
    if (f.path.startsWith(REQ_DIR + '/') && f.path.endsWith('.md')) { requests.push(f); continue; }
    if (SKIP.some(p => f.path.startsWith(p))) continue;
    if (!/\.pdf$/i.test(f.path)) continue;

    const name = segs[segs.length - 1].replace(/\.pdf$/i, '');
    const univ = segs.length > 1 ? segs[0] : 'その他';
    const subject = findSubject(name) || findSubject(segs.slice(1, -1).join('/')) || 'その他';
    const ym = name.match(YEAR) || segs.slice(1, -1).join('/').match(YEAR);
    const year = ym ? +ym[0] : null;
    const key = examKey(univ, subject, year);
    if (!byKey.has(key)) byKey.set(key, { key, univ, subject, year, files: [] });
    byKey.get(key).files.push({ ...f, label: variantLabel(name, subject) });
  }

  const univOrder = u => (u === mainUniv ? '0' : u === 'その他' ? '2' : '1') + u;
  const subjOrder = s => { const i = SUBJECTS.indexOf(s); return i < 0 ? 99 : i; };
  const exams = [...byKey.values()].sort((a, b) =>
    univOrder(a.univ).localeCompare(univOrder(b.univ), 'ja') ||
    subjOrder(a.subject) - subjOrder(b.subject) ||
    (b.year ?? 0) - (a.year ?? 0));
  for (const e of exams) e.files.sort((a, b) => (a.label === '原本') - (b.label === '原本') || a.label.localeCompare(b.label, 'ja'));

  const univs = [...new Set(exams.map(e => e.univ))];
  if (mainUniv && !univs.includes(mainUniv)) univs.unshift(mainUniv);
  const subjectsByUniv = new Map();
  const yearsByUniv = new Map();
  for (const u of univs) {
    const es = exams.filter(e => e.univ === u);
    subjectsByUniv.set(u, [...new Set(es.map(e => e.subject))]);
    yearsByUniv.set(u, [...new Set(es.map(e => e.year))].sort((a, b) => (b ?? 0) - (a ?? 0)));
  }
  for (const list of answers.values()) list.sort((a, b) => b.path.localeCompare(a.path));
  mockFiles.sort((a, b) => b.path.localeCompare(a.path));
  requests.sort((a, b) => b.path.localeCompare(a.path));

  return { exams, byKey, answers, mockFiles, requests, univs, subjectsByUniv, yearsByUniv, folders, paths };
}

// 答案ファイル名の先頭から種類を判定
export const ANSWER_TYPES = ['自分の答案', '模範解答', '解説', 'Claude解答', '採点', 'その他'];
export function answerType(path) {
  const n = path.split('/').pop();
  return ANSWER_TYPES.find(t => n.startsWith(t)) || 'その他';
}
