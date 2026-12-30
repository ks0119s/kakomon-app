// 共通テスト：科目の決まり・ファイル名の読み方・間違いの記録・集計。画面は作らない
// 過去問PDF：共通テスト/<科目>/共通テスト<年度>_<科目>_<本試|追試>_<問題|正解>.pdf
// 記録：kakomon-data/kyotsu.json  { exams: { "科目|年度|区分": {score,total,parts,first,tries} }, items: { "科目|年度|区分|番号": {...} } }
// 正解表：kakomon-data/kyotsu-keys.json（これがある回は、解答を入れると自動で採点する）

import { newer } from './ui.js';

export const KT_DIR = '共通テスト';
export const KINDS = ['本試', '追試'];
export const ROLES = ['問題', '正解'];
export const KEY_PATH = 'kakomon-data/kyotsu-keys.json';
export const KT_FULL = { 世界史: 100, 日本史: 100, 生物基礎: 50, 化学基礎: 50 }; // 満点
const FIRST_YEAR = 2015, LAST_YEAR = 2026; // ファイルがなくても表に出す年度

const SCIENCE_CAUSES = ['知識の取り違え', '条件の読み落とし', '計算ミス', '資料の読み違い'];
// 化学基礎は、式が立たなかった（立式の誤り）と、数値の間違い（計算ミス）を分ける
const CHEM_CAUSES = ['知識の取り違え', '条件の読み落とし', '立式の誤り', '計算ミス', '資料の読み違い'];

export const KT_SUBJECTS = {
  日本史: {
    color: 'var(--kt)', qLabel: '問', topic: true, wrongField: true, firstYear: 2021,
    topicNote: '正解の選択肢と選んだ誤答の両方を見て、何を取り違えたかが分かる具体的な用語で書く（例：荘園整理令の時期、寄生地主制の成立）。「中世の文化」のような広い書き方はしない。', topicEx: '荘園整理令の時期',
    themes: ['政権・政争・事件', '法令・官制', '土地・税・農村', '商業・貨幣・都市', '近代産業・財政', '条約・戦争', '宗教・思想', '美術・文学・学問', '民衆運動・教育・暮らし'],
    themeMax: 1,
    themeNote: '正解の選択肢の事柄で選ぶ。',
    causes: ['知識の取り違え', '時期のずれ', '条件の読み落とし', '資料の読み違い'],
    dims: [
      { k: 'era', label: '時代', opts: ['原始・古代', '中世', '近世', '幕末・明治', '大正・昭和戦前', '戦後', '複数時代', '歴史総合'] },
      { k: 'field', label: '分野', opts: ['政治', '外交', '社会経済', '文化史'] },
      { k: 'type', label: '型', opts: ['知識', '年代の順番', '資料の読み取り'] },
    ],
    // Claude への依頼の文に入れる、分け方の決まり（全問の分類にも使う）
    classNotes: [
      'era の目安：原始・古代は平安時代まで（院政期から中世）、近世は織田信長の上洛からペリー来航の前まで、幕末・明治はペリー来航から1912年まで、大正・昭和戦前は1945年の敗戦まで、戦後はそれより後。',
      '2025年度からの第1問（歴史総合）は、日本の出来事を問う問題も含めて、era をすべて「歴史総合」にする（field と type はほかの問題と同じように決める）。2024年度までの日本史Bには「歴史総合」を使わない。',
      'type：資料（史料・図版・地図・グラフ・表）を読まないと決まらない選択肢が1つでもあれば資料の読み取り。並べ替えや、時期・前後関係だけで決まる問題は年代の順番。それ以外は知識。会話文や資料が付いていても、読まずに知識だけで解ける問題は知識。',
    ],
  },
  世界史: {
    color: 'var(--kt)', qLabel: '問', topic: true, wrongField: true,
    topicNote: '正解の選択肢と選んだ誤答の両方を見て、何を取り違えたかが分かる具体的な用語で書く（例：シトー修道会の開墾、ポーランドの戦間期と冷戦期）。「中世の文化」のような広い書き方はしない。', topicEx: 'シトー修道会の開墾',
    themes: ['宗教・思想', '美術・学問・文学', '制度・税・土地', '交易・産業・技術', '条約・戦争・外交', '王朝・君主の業績', '革命・独立・民族運動', '地図・位置', '年代の順番'],
    themeNote: '1つ目は「宗教・思想」（宗派・修道会・儒学・哲学）「美術・学問・文学」（建築・科学・学校・文字）「制度・税・土地」「交易・産業・技術」（貨幣・農業・人の移動も）「条約・戦争・外交」「王朝・君主の業績」（都・版図も）「革命・独立・民族運動」から、正解の選択肢の事柄で選ぶ。2つ目は、場所が分かるかで決まる問題なら「地図・位置」、時期や前後関係で決まる問題（cause が時期のずれのもの）なら「年代の順番」。どちらでもなければ1つだけ。',
    causes: ['知識の取り違え', '時期のずれ', '条件の読み落とし'],
    dims: [
      { k: 'era', label: '時代', opts: ['古代', '中世', '近世', '近現代', '現代', '複数時代'] },
      { k: 'region', label: '地域', opts: ['ヨーロッパ', 'ロシア・東欧', '中国・朝鮮', '内陸アジア', '東南アジア', 'インド', '西アジア・アラブ', 'アフリカ', '北米', 'ラテンアメリカ', '日本', 'オセアニア', '複数地域'] },
      { k: 'field', label: '分野', opts: ['政治', '社会経済', '文化史'] },
    ],
    classNotes: [
      'region：中国・朝鮮は中国の王朝（元・清を含む）・朝鮮・台湾。内陸アジアは草原の遊牧国家・オアシス都市・チベット・中央アジアの王朝とハン国（ロシアによる併合も対象が中央アジアならここ）。西アジア・アラブはエジプト・セルジューク・オスマン・イル=ハン国を含む。インドは南アジア全体。バルカンはロシア・東欧、ビザンツはヨーロッパ。',
    ],
  },
  生物基礎: {
    color: 'var(--kt)', qLabel: '解答番号', topic: true, wrongField: false, causes: SCIENCE_CAUSES,
    themes: ['用語・特徴', 'しくみ・流れ', '具体例', '数値・計算', 'グラフ・実験'],
    dims: [{ k: 'field', label: '分野', opts: ['細胞と代謝', '遺伝子', '体内環境', '免疫', '植生とバイオーム', '生態系と保全'] }],
  },
  化学基礎: {
    color: 'var(--kt)', qLabel: '解答番号', topic: true, wrongField: false, causes: CHEM_CAUSES,
    themes: ['用語・性質', '結合・化学式', '量の計算', 'グラフ・実験', '身近な物質'],
    dims: [
      { k: 'field', label: '分野', opts: ['物質の構成', '化学結合', '物質量と化学反応式', '酸と塩基', '酸化還元', '実験・化学と生活'] },
      { k: 'type', label: '型', opts: ['知識', '計算'] },
    ],
    // Claude への依頼の文に入れる、分け方の決まり
    classNotes: [
      'field の目安：物質の構成（原子・周期表・分離）／化学結合（結合・結晶・極性）／物質量と化学反応式（mol・濃度・係数）／酸と塩基（pH・中和滴定）／酸化還元（酸化数・金属の反応性・電池）／実験・化学と生活（器具・安全・身近な物質）。中和や酸化還元の計算は、その反応の分野に入れる。',
      'type：知識は計算せずに選ぶ問題、計算は数値を出して答える問題。実験やグラフの問題も、このどちらかに入れる。',
      'cause：立式の誤りは式が立たなかった場合、計算ミスは式は合っていて数値を間違えた場合。グラフや表の読み間違いは資料の読み違い。',
    ],
  },
};

const subjectOfFolder = s => (/日本史/.test(s) ? '日本史' : /世界史|歴史総合/.test(s) ? '世界史' : /生物/.test(s) ? '生物基礎' : /化学/.test(s) ? '化学基礎' : '');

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

// 科目の並び順（data.order。変えた時刻は data.orderAt）。一覧にない科目は元の順で後ろに足す
export const subjectsOf = data => [...new Set([...(data.order || []), ...Object.keys(KT_SUBJECTS)])].filter(s => KT_SUBJECTS[s]);
export function moveSubject(data, subject, step) {
  const list = subjectsOf(data);
  const i = list.indexOf(subject), j = i + step;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  data.order = list;
  data.orderAt = Date.now();
}

// 生きている採点（古い順。id は作った時刻の順に並ぶ）
export const liveTries = e => (e?.tries || []).filter(t => !t.deleted).sort((a, b) => a.id.localeCompare(b.id));
// その回の得点：採点があれば最後の採点、なければ手で入れた点
export function scoreOf(e) {
  const t = liveTries(e);
  if (t.length) return t[t.length - 1].score;
  return (e?.tries ? e.manual : e?.score) ?? null;
}

function mergeExam(x, y) {
  if (!x || !y) return x || y;
  const last = newer(x, y);
  const out = { ...(last === x ? y : x), ...last };
  if (x.tries || y.tries) {
    const byId = new Map();
    for (const t of [...(x.tries || []), ...(y.tries || [])]) byId.set(t.id, newer(byId.get(t.id), t));
    out.tries = [...byId.values()];
    out.score = scoreOf(out);
  }
  return out;
}

function merge(a, b) {
  const out = empty();
  for (const k of new Set([...Object.keys(a.exams), ...Object.keys(b.exams)])) out.exams[k] = mergeExam(a.exams[k], b.exams[k]);
  for (const k of new Set([...Object.keys(a.items), ...Object.keys(b.items)])) out.items[k] = newer(a.items[k], b.items[k]);
  const o = (a.orderAt || 0) > (b.orderAt || 0) ? a : b.order ? b : a; // 並び順は後に変えた方
  if (o.order) { out.order = o.order; out.orderAt = o.orderAt; }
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
  for (let y = KT_SUBJECTS[subject].firstYear || FIRST_YEAR; y <= LAST_YEAR; y++) ys.add(y);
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

// 大問ごとの「間違い/問題数」。parts は各大問の問題数（番号は通し。first は最初の番号）
export function partRows(parts, items, first = 1) {
  let start = first - 1;
  return (parts || []).map((size, i) => {
    const from = start + 1, to = (start += size);
    return { name: `第${i + 1}問`, miss: items.filter(x => x.q >= from && x.q <= to).length, size };
  });
}

// 選択肢の番号は ①②… でそろえる
export function circled(v) {
  const s = String(v ?? '').normalize('NFKC').trim();
  return s.replace(/\d+/g, d => (d === '0' ? '⓪' : +d >= 1 && +d <= 20 ? String.fromCharCode(0x245f + +d) : d));
}

// ---------- 自動採点 ----------
export const numbersOf = key => key.parts.flatMap(p => p.units.flatMap(u => u.q));

// 正解表の1回分と、解答 {番号: '3'} から採点する。
// unit：q(解答番号) a(正解) p(配点) any(順不同) each(1つずつ点) partial{正解の数: 点} alt{誤答: 点}
//       or(a のどれでも正解) dep{q: 前の番号, map: {前の解答: この番号の正解}}
function gradeUnit(u, answers) {
  const mine = u.q.map(n => String(answers[n] ?? ''));
  let ok, correct;
  if (u.any) {
    const rest = [...u.a];
    ok = mine.map(m => { const i = rest.indexOf(m); if (i < 0) return false; rest.splice(i, 1); return true; });
    correct = mine.map((m, i) => (ok[i] ? m : rest.join('・')));
  } else if (u.or) {
    ok = mine.map(m => u.a.includes(m));
    correct = mine.map((m, i) => (ok[i] ? m : u.a.join('又は')));
  } else if (u.dep) {
    // 前の番号で何を選んだかで正解が決まる。前が正解でなければ、この番号は点にならない
    const want = u.dep.map[String(answers[u.dep.q] ?? '')];
    ok = mine.map(m => !!want && m === want);
    correct = [want || Object.entries(u.dep.map).map(([before, c]) => `前が${before}なら${c}`).join('、')];
  } else {
    ok = mine.map((m, i) => m === u.a[i]);
    correct = u.a;
  }
  const hit = ok.filter(Boolean).length;
  let got = 0;
  if (hit === u.q.length) got = u.p;
  else if (u.each) got = (u.p / u.q.length) * hit;
  else if (u.partial) got = u.partial[hit] || 0;
  else if (u.alt) got = u.alt[mine[0]] || 0;
  return { got, p: u.p, any: !!u.any, rows: u.q.map((q, i) => ({ q, mine: mine[i], correct: correct[i], ok: ok[i] })) };
}

export function grade(key, answers) {
  const parts = key.parts.map(part => {
    const units = part.units.map(u => gradeUnit(u, answers));
    return { points: part.points, got: units.reduce((s, u) => s + u.got, 0), units };
  });
  return { score: parts.reduce((s, p) => s + p.got, 0), full: key.full, parts, rows: parts.flatMap(p => p.units.flatMap(u => u.rows)) };
}

// 採点を記録する（同じ id なら入力の直し）。間違えた番号は「間違えた問題」にも入れる
export function applyTry(data, examKey, key, t, now = Date.now()) {
  const old = data.exams[examKey] || {};
  const tries = [...(old.tries || [])];
  const i = tries.findIndex(x => x.id === t.id);
  const prev = i >= 0 ? tries[i].answers : null;
  const g = grade(key, t.answers);
  const rec = { ...t, score: g.score, full: g.full, updatedAt: now };
  if (i >= 0) tries[i] = rec; else tries.push(rec);
  const nums = numbersOf(key);
  const e = { ...old, tries, total: nums.length, first: nums[0], parts: key.parts.map(p => p.units.reduce((s, u) => s + u.q.length, 0)), updatedAt: now };
  if (!old.tries && old.score != null) e.manual = old.score;
  e.score = scoreOf(e);
  data.exams[examKey] = e;

  for (const r of g.rows.filter(x => !x.ok)) {
    const id = `${examKey}|${r.q}`;
    const cur = data.items[id];
    const mine = circled(r.mine), correct = circled(r.correct);
    if (cur?.deleted && prev && String(prev[r.q] ?? '') === r.mine) continue; // 直す前に消した記録は戻さない
    if (!cur || cur.deleted) data.items[id] = { exam: examKey, q: r.q, mine, correct, cause: '', note: '', tryId: t.id, updatedAt: now };
    else if (cur.tryId === t.id) {
      const next = { ...cur, mine, correct, updatedAt: now };
      // 選んだ番号を直したら、前の番号から推定した原因は捨てる
      if (next.causeGuess && cur.mine !== mine) { next.cause = ''; delete next.causeGuess; }
      data.items[id] = next;
    }
    else if (!cur.mine && mine) data.items[id] = { ...cur, mine, correct: cur.correct || correct, updatedAt: now };
  }
  settle(data, examKey, key, now);
  return g;
}

export function removeTry(data, examKey, key, id, now = Date.now()) {
  const e = data.exams[examKey];
  if (!e?.tries) return;
  const tries = e.tries.map(t => (t.id === id ? { ...t, deleted: true, updatedAt: now } : t));
  const next = { ...e, tries, updatedAt: now };
  next.score = scoreOf(next);
  data.exams[examKey] = next;
  settle(data, examKey, key, now);
}

// 採点から自動で入れた記録は、その番号を間違えた採点がなくなったら消す
function settle(data, examKey, key, now) {
  const tries = liveTries(data.exams[examKey]);
  const wrong = new Map(tries.map(t => [t.id, new Set(grade(key, t.answers).rows.filter(r => !r.ok).map(r => r.q))]));
  for (const [id, it] of Object.entries(data.items)) {
    if (it.deleted || it.exam !== examKey || !it.tryId || wrong.get(it.tryId)?.has(it.q)) continue;
    const other = tries.find(t => wrong.get(t.id).has(it.q));
    data.items[id] = other ? { ...it, tryId: other.id, updatedAt: now } : { exam: examKey, q: it.q, deleted: true, updatedAt: now };
  }
}

// ---------- Claude に作ってもらった分類 ----------
// 全問の分類：exams[回].tags = {番号: "中世/ヨーロッパ/文化史"}（値は dims の順）。出題数と落とす率のもと
const tagOf = (spec, c) => {
  const v = spec.dims.map(d => (d.opts.includes(c?.[d.k]) ? c[d.k] : ''));
  return v.every(Boolean) ? v.join('/') : '';
};
export const isTagged = e => !!e?.tags && !!e.total && Object.keys(e.tags).length >= e.total;

// 分類がそろった回だけで、項目ごとの出題数と間違いを数える。間違えた問題は「間違えた問題」の分類を優先する
export function rateStats(data, subject) {
  const spec = KT_SUBJECTS[subject];
  const by = Object.fromEntries(spec.dims.map(d => [d.k, new Map()]));
  let exams = 0, n = 0, miss = 0;
  for (const [key, e] of Object.entries(data.exams)) {
    if (!key.startsWith(subject + '|') || !isTagged(e)) continue;
    exams++;
    for (const [q, tag] of Object.entries(e.tags)) {
      const vals = String(tag).split('/');
      const it = data.items[`${key}|${q}`];
      const bad = !!it && !it.deleted;
      n++; if (bad) miss++;
      spec.dims.forEach((d, i) => {
        const v = (bad && it[d.k]) || vals[i];
        const c = by[d.k].get(v) || { n: 0, miss: 0, at: new Set() };
        c.n++; if (bad) { c.miss++; c.at.add(key); }
        by[d.k].set(v, c);
      });
    }
  }
  return { exams, n, miss, by };
}

export const themesOf = x => String(x?.theme || '').split('/').filter(Boolean);

// 今の弱点。率（出題のうち間違えた割合）が全体より5ポイント以上高い項目を、確かさで弱点と様子見に分ける。
// 弱点：出題10問以上で、別々の3回以上で間違えた。「複数時代」などは何を直すか決まらないので外す。
// まとまりは出題数を数えていないので、10問以上あって間違い全体の4分の1以上を占めるものだけを弱点に入れる。
export const WEAK = { exams: 3, over: 0.05, n: 10, at: 3, share: 0.25 };
export function weakPoints(data, subject) {
  const spec = KT_SUBJECTS[subject];
  const rate = rateStats(data, subject);
  const weak = [], watch = [];
  const base = rate.n ? rate.miss / rate.n : 0;
  for (const d of spec.dims) for (const [name, c] of rate.by[d.k]) {
    if (/^複数/.test(name) || c.miss < 2 || c.miss / c.n < base + WEAK.over) continue;
    const row = { kind: d.label, name, rate: c.miss / c.n, miss: c.miss, n: c.n, at: c.at.size, gain: c.miss - c.n * base };
    (c.n >= WEAK.n && c.at.size >= WEAK.at ? weak : watch).push(row);
  }
  for (const l of [weak, watch]) l.sort((a, b) => b.gain - a.gain); // 平均並みに直したとき多く取り返せる順
  const items = itemsOf(data, subject).filter(x => x.theme);
  const themes = (spec.themes || []).map(name => {
    const hit = items.filter(x => themesOf(x).includes(name));
    return { kind: 'まとまり', name, miss: hit.length, at: new Set(hit.map(x => x.exam)).size, share: items.length ? hit.length / items.length : 0 };
  }).sort((a, b) => b.miss - a.miss || b.at - a.at);
  weak.push(...themes.filter(t => t.miss >= WEAK.n && t.at >= WEAK.at && t.share >= WEAK.share));
  return { ready: rate.exams >= WEAK.exams, exams: rate.exams, base, weak, watch, themes, themeExams: new Set(items.map(x => x.exam)).size };
}

// API の返事を「解説」と「分類（===分類=== の後の JSON 配列）」に分ける。分類が読めなければ list は null
export function splitClassReply(text) {
  const [body, ...rest] = String(text).split(/^[ \t]*===分類===[ \t]*$/m);
  const tail = rest.join('\n');
  let list = null;
  try {
    const v = JSON.parse(tail.slice(tail.indexOf('['), tail.lastIndexOf(']') + 1));
    if (Array.isArray(v)) list = v;
  } catch { /* 読めないときは解説だけ使う */ }
  return { md: body.trim(), list };
}

// 分類を「間違えた問題」に入れる。空の項目だけを埋め（本人が入れた値は変えない）、原因には内部の印（causeGuess）を付ける
export function applyClass(data, examKey, list, now = Date.now()) {
  const spec = KT_SUBJECTS[examKey.split('|')[0]];
  const fields = spec.dims.find(d => d.k === 'field').opts;
  let n = 0;
  const e = data.exams[examKey];
  if (e && !isTagged(e)) {
    const from = e.first || 1, to = from + (e.total || 0) - 1;
    const tags = {};
    for (const c of list) {
      const q = +c?.q, t = tagOf(spec, c);
      if (t && Number.isInteger(q) && q >= from && q <= to) tags[q] = t;
    }
    if (Object.keys(tags).length) data.exams[examKey] = { ...e, tags: { ...tags, ...e.tags }, updatedAt: now };
  }
  for (const c of list) {
    const id = `${examKey}|${+c?.q}`;
    const it = data.items[id];
    if (!it || it.deleted) continue;
    const next = { ...it };
    let changed = false;
    const fill = (k, v) => { if (!next[k] && v) { next[k] = v; changed = true; return true; } return false; };
    for (const d of spec.dims) fill(d.k, d.opts.includes(c[d.k]) ? c[d.k] : '');
    if (spec.topic) fill('topic', typeof c.topic === 'string' ? c.topic.trim().slice(0, 40) : '');
    if (spec.themes) fill('theme', [...new Set([].concat(c.theme || []).flatMap(t => String(t).split('/')).map(t => t.trim()))].filter(t => spec.themes.includes(t)).slice(0, spec.themeMax || 2).join('/'));
    if (spec.wrongField && fields.includes(c.wrongField) && c.wrongField !== next.field) fill('wrongField', c.wrongField);
    if (it.mine && fill('cause', spec.causes.includes(c.cause) ? c.cause : '')) next.causeGuess = true;
    if (changed) { data.items[id] = { ...next, updatedAt: now }; n++; }
  }
  return n;
}

// 得点のある回（年度順の一覧・グラフ・平均のもと）
export const scoredExams = (data, subject) => Object.entries(data.exams)
  .filter(([k]) => k.startsWith(subject + '|'))
  .map(([key, e]) => { const [, year, kind] = key.split('|'); return { key, year: +year, kind, score: scoreOf(e), e }; })
  .filter(x => x.score != null);

export function statsOf(data, subject) {
  const s = scoredExams(data, subject).map(x => x.score);
  return { n: s.length, avg: s.length ? Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10 : null, best: s.length ? Math.max(...s) : null };
}
