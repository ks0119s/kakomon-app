// 共通テスト：科目の決まり・ファイル名の読み方・間違いの記録・集計。画面は作らない
// 過去問PDF：共通テスト/<科目>/共通テスト<年度>_<科目>_<本試|追試>_<問題|正解>.pdf
// 記録：kakomon-data/kyotsu.json  { exams: { "科目|年度|区分": {score,total,parts} }, items: { "科目|年度|区分|番号": {...} } }

export const KT_DIR = '共通テスト';
export const KINDS = ['本試', '追試'];
export const ROLES = ['問題', '正解'];
const FIRST_YEAR = 2015, LAST_YEAR = 2026; // ファイルがなくても表に出す年度

const SCIENCE_CAUSES = ['知識の取り違え', '条件の読み落とし', '計算ミス', '資料の読み違い'];

export const KT_SUBJECTS = {
  世界史: {
    color: 'var(--kt)', qLabel: '問', topic: false, wrongField: true,
    causes: ['知識の取り違え', '時期のずれ', '条件の読み落とし'],
    dims: [
      { k: 'era', label: '時代', opts: ['古代', '中世', '近世', '近現代', '現代', '複数時代'] },
      { k: 'region', label: '地域', opts: ['ヨーロッパ', 'ロシア・東欧', '中国・朝鮮', '東南アジア', 'インド', '西アジア・アラブ', 'アフリカ', '北米', 'ラテンアメリカ', '日本', 'オセアニア', '複数地域'] },
      { k: 'field', label: '分野', opts: ['政治', '社会経済', '文化史'] },
    ],
  },
  生物基礎: {
    color: 'var(--kt)', qLabel: '解答番号', topic: true, wrongField: false, causes: SCIENCE_CAUSES,
    dims: [{ k: 'field', label: '分野', opts: ['細胞と代謝', '遺伝子', '体内環境', '免疫', '植生とバイオーム', '生態系と保全'] }],
  },
  化学基礎: {
    color: 'var(--kt)', qLabel: '解答番号', topic: true, wrongField: false, causes: SCIENCE_CAUSES,
    dims: [{ k: 'field', label: '分野', opts: ['物質の構成', '化学結合', '物質量と化学反応式', '酸と塩基', '酸化還元', '実験・化学と生活'] }],
  },
};

const subjectOfFolder = s => (/世界史|歴史総合/.test(s) ? '世界史' : /生物/.test(s) ? '生物基礎' : /化学/.test(s) ? '化学基礎' : '');

export const ktKey = (subject, year, kind) => `${subject}|${year}|${kind}`;
export const ktPath = (subject, year, kind, role) => `${KT_DIR}/${subject}/共通テスト${year}_${subject}_${kind}_${role}.pdf`;

// ファイル名から年度・本試/追試・問題/正解を読む（英語の名前でもよい。読めないものは空）
export function parseKtName(name) {
  const s = String(name).replace(/\.[^.]+$/, '').normalize('NFKC');
  const y = s.match(/(?<!\d)20[12]\d(?!\d)/);
  return {
    year: y ? +y[0] : null,
    kind: /追試|追・再|再試|第2日程|supp/i.test(s) ? '追試' : /本試|第1日程|main/i.test(s) ? '本試' : '',
    role: /正解|解答|answer/i.test(s) ? '正解' : /問題|question/i.test(s) ? '問題' : '',
  };
}

// リポジトリのファイル一覧 → Map("科目|年度|区分" → [{path, sha, size, role}])
export function ktFiles(files) {
  const map = new Map();
  for (const f of files) {
    const segs = f.path.split('/');
    if (segs[0] !== KT_DIR || segs.length < 3 || !/\.pdf$/i.test(f.path)) continue;
    const subject = subjectOfFolder(segs[1]);
    const p = parseKtName(segs.slice(2).join(' '));
    if (!subject || !p.year) continue;
    const key = ktKey(subject, p.year, p.kind || '本試');
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ ...f, role: p.role || '問題' });
  }
  for (const list of map.values()) list.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.path.localeCompare(b.path, 'ja'));
  return map;
}

// ---------- 記録 ----------
const empty = () => ({ version: 1, exams: {}, items: {} });

function merge(a, b) {
  const out = empty();
  for (const part of ['exams', 'items']) {
    for (const k of new Set([...Object.keys(a[part]), ...Object.keys(b[part])])) {
      const x = a[part][k], y = b[part][k];
      out[part][k] = !x ? y : !y ? x : (y.updatedAt || 0) >= (x.updatedAt || 0) ? y : x;
    }
  }
  return out;
}

// store.js の Store に渡す設定。壊れたファイルは読み込みを失敗させる（空の記録で上書きしないため）
export const KT_SPEC = {
  path: 'kakomon-data/kyotsu.json',
  ls: { data: 'kk-kt', sha: 'kk-kt-sha', dirty: 'kk-kt-dirty' },
  message: 'アプリ: 共通テストの記録を更新',
  createIfMissing: false,
  empty,
  parse(text) {
    const d = JSON.parse(text);
    return { ...empty(), ...d, exams: d.exams || {}, items: d.items || {} };
  },
  merge,
};

export const itemsOf = (data, prefix) => Object.values(data.items)
  .filter(x => !x.deleted && x.exam && x.exam.startsWith(prefix + '|'))
  .sort((a, b) => a.exam.localeCompare(b.exam, 'ja') || a.q - b.q);

// 表に出す年度（新しい順）
export function ktYears(subject, files, data) {
  const ys = new Set();
  for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) ys.add(y);
  for (const key of [...files.keys(), ...Object.values(data.items).filter(x => !x.deleted).map(x => x.exam), ...Object.keys(data.exams)]) {
    const [s, y] = String(key).split('|');
    if (s === subject && +y) ys.add(+y);
  }
  return [...ys].sort((a, b) => b - a);
}

// 項目ごとの件数。選択肢は0件でも出し、選択肢にない値は後ろに足す
export function countBy(items, k, opts = []) {
  const n = new Map(opts.map(o => [o, 0]));
  for (const it of items) {
    const v = it[k] || '未分類';
    n.set(v, (n.get(v) || 0) + 1);
  }
  return [...n];
}

// 大問ごとの「間違い/問題数」。parts は各大問の問題数（番号は通し）
export function partRows(parts, items) {
  let start = 0;
  return (parts || []).map((size, i) => {
    const from = start + 1, to = (start += size);
    return { name: `第${i + 1}問`, miss: items.filter(x => x.q >= from && x.q <= to).length, size };
  });
}

// 選択肢の番号は ①②… でそろえる
export function circled(v) {
  const s = String(v ?? '').normalize('NFKC').trim();
  return s.replace(/\d+/g, d => (+d >= 1 && +d <= 20 ? String.fromCharCode(0x245f + +d) : d));
}
