// Claude 連携：依頼ファイル（GitHub経由）と API による即時作成
import { REQ_DIR, MOCK_DIR, answerDir, examTitle, MATH_FIELDS } from './catalog.js';
import { stamp, nowText, ymd } from './ui.js';

// 科目ごとの解答の書き方
const RULES = {
  数学: [
    '各大問を「プロセス → 解答例 → 解説 → 答え」の順に書く。',
    'プロセス：方針の立て方と着眼点。解答例：受験生が実際に答案に書く形の答案。解説：つまずきやすい点・別解。答え：最終結果のみ。',
    '証明問題は「答え」を省略してよい。',
    '数式は $...$（文中）と $$...$$（別行）で書く。',
  ],
  英語: [
    '大問・設問ごとに「解答例」と「解説（根拠となる本文の箇所、構文・語彙のポイント）」を書く。',
    '和訳は構造がわかる訳にする。内容説明・要約は指定字数を守る。',
    '自由英作文は指定語数を守った模範解答と、答案に使える表現を示す。',
  ],
  国語: [
    '各設問に「解答例（指定字数を守る）」「根拠となる本文の箇所」「解説」を書く。',
    '古文・漢文は必要に応じて現代語訳・書き下し文を付ける。',
  ],
  論述: [
    '各設問に、指定字数を守った論述の解答例を書く。',
    'あわせて「問いの要求」「使うべきキーワード（加点要素）」「答案の構成」「解説」を付ける。',
  ],
};
for (const s of ['日本史', '世界史', '地理', '政治経済', '倫理']) RULES[s] = RULES.論述;
for (const s of ['現代文', '古文', '漢文']) RULES[s] = RULES.国語;
const DEFAULT_RULE = ['各設問に「解答例」と「解説」を書く。'];
export const rulesFor = subject => [...(RULES[subject] || DEFAULT_RULE), '出力は Markdown（見出しと箇条書き）。装飾はしない。'];

const GRADING = [
  '問題PDFと答案を照らし合わせ、設問ごとに「得点の目安／配点」「よい点」「減点箇所と理由」「書き直し例」を書く。',
  '最後に合計点の目安と、次に意識することを3つ以内で書く。',
  '英語の自由英作文は東京外国語大学型の30点満点で採点する：A 語数 → B・C 構成 → D 表現 の順に減点。語数は「N語程度」の80〜120%なら満点の持ち点、範囲外は1語につき1点減点。',
];

const B4_RULE = '印刷用に問題のB4 PDFも作る。白黒2値化した圧縮版だけを出力し、大問ごとに作ってから1つのファイルに統合する。';

const list = a => a.map(x => `- ${x}`).join('\n');
const safe = s => s.replace(/[\\/:*?"<>|\s]+/g, '');

// ---- 依頼の組み立て（API でも依頼ファイルでも同じ中身を使う） ----
export function buildAnswerJob({ key, problem, scope, wish }) {
  const out = `${answerDir(key)}/Claude解答_${stamp().slice(0, 13)}.md`;
  const title = examTitle(key);
  const subject = key.split('|')[1];
  const task = `「${title}」の問題PDFを読み、${scope ? `${scope} の` : '全大問の'}解答を作成してください。`;
  return {
    type: '解答作成', key, title, inputs: [problem], outputs: [out],
    task, rules: rulesFor(subject), wish,
  };
}

export function buildGradeJob({ key, problem, answer, wish }) {
  const name = answer.split('/').pop().replace(/\.[^.]+$/, '');
  const out = `${answerDir(key)}/採点_${name}.md`;
  return {
    type: '採点', key, title: examTitle(key), inputs: [problem, answer], outputs: [out],
    task: `「${examTitle(key)}」の答案（${answer}）を、問題PDF（${problem}）に照らして採点・添削してください。`,
    rules: GRADING, wish,
  };
}

export function buildMockJob({ univ, subject, form, minutes, level, refs, b4, wish }) {
  const base = `${MOCK_DIR}/${stamp().slice(0, 13)}_${safe(univ)}_${safe(subject)}_予想問題`;
  const outputs = [`${base}.md`, `${base}_解答.md`];
  if (b4) outputs.push(`${base}_B4.pdf`);
  const rules = [
    `${univ} ${subject}の過去問（${refs.length ? refs.join('、') : `このリポジトリの ${univ}/ にあるPDF`}）を読み、出題形式・分量・難易度・頻出テーマを分析する。`,
    '分析をふまえてオリジナルの予想問題を作る。過去問の転載・言い換えはしない。',
    `形式：${form}／制限時間：${minutes}分／難易度：${level}`,
    '問題と解答は別ファイルにする（問題ファイルには解答を書かない）。問題ファイルの先頭に制限時間と配点を書く。',
    `解答ファイルの書き方：${rulesFor(subject).join(' ')}`,
  ];
  if (b4) rules.push(B4_RULE);
  return {
    type: '模試作成', key: '', title: `${univ} ${subject} 予想問題`, inputs: refs, outputs,
    task: `${univ} ${subject}の予想問題（模試）を作ってください。`, rules, wish,
  };
}

// 数学の出題分野を分類して kakomon-data/fields.json に書いてもらう
export function buildFieldJob({ univ, subject, qn, exams }) {
  const names = MATH_FIELDS.map(f => f.name).join('／');
  return {
    type: '分野分類', key: '', title: `${univ} ${subject} 出題分野の分類`,
    inputs: exams.map(e => e.files[0].path), outputs: ['kakomon-data/fields.json'],
    task: `${univ} ${subject}の各年度の問題PDFを読み、大問ごとに主な出題分野を分類してください（各年度 第1問〜第${qn}問）。`,
    rules: [
      `分野は次の中から1つだけ選ぶ（表記もこのとおり）：${names}`,
      '複数の分野にまたがる大問は、解答の中心になる分野を選ぶ。',
      `kakomon-data/fields.json は {"${univ}|${subject}|2019": ["整数", "確率・場合の数", …], …} の形。キーは「大学|科目|年度」、配列は第1問から順。`,
      'すでに fields.json があれば読み込んで、今回の年度のキーだけ追加・上書きする（ほかのキーは消さない）。JSON として正しい形で保存する。',
    ],
    wish: '',
  };
}

// 苦手分野の演習プリント（オリジナル問題）
export function buildPracticeJob({ univ, subject, field, count, refs, wish }) {
  const base = `${MOCK_DIR}/${stamp().slice(0, 13)}_${safe(univ)}_${safe(subject)}_${safe(field)}_演習`;
  return {
    type: '演習プリント', key: '', title: `${univ} ${subject} ${field} 演習プリント`, inputs: refs,
    outputs: [`${base}.md`, `${base}_解答.md`],
    task: `${univ} ${subject}の「${field}」の対策として、本番レベルのオリジナル問題を${count}題作ってください。`,
    rules: [
      `参考：入力の過去問（${field}の大問）の難易度・誘導の付け方・答案の書かせ方に合わせる。過去問の転載・言い換えはしない。`,
      '易しい順に並べ、各問に目標時間を書く。問題と解答は別ファイルにする。',
      `解答ファイルの書き方：${rulesFor(subject).join(' ')}`,
    ],
    wish,
  };
}

export function buildFreeJob({ text, inputs }) {
  return { type: 'その他', key: '', title: text.split('\n')[0].slice(0, 30), inputs, outputs: [], task: text, rules: [], wish: '' };
}

// 依頼ファイル（kakomon-data/requests/*.md）の本文
export function requestFile(job) {
  const head = [
    '---',
    `種類: ${job.type}`,
    '状態: 未処理',
    `依頼日: ${nowText()}`,
    `件名: ${job.title}`,
    job.key ? `対象: ${job.key}` : null,
    job.inputs.length ? `入力: ${job.inputs.join(' ; ')}` : null,
    job.outputs.length ? `出力: ${job.outputs.join(' ; ')}` : null,
    '---',
  ].filter(Boolean).join('\n');
  const steps = [
    job.inputs.length ? `入力ファイルを読む：\n${job.inputs.map(p => `   - ${p}`).join('\n')}` : null,
    job.task,
    job.outputs.length ? `結果を次のファイルに保存する（Markdown は UTF-8）：\n${job.outputs.map(p => `   - ${p}`).join('\n')}` : '結果をこのリポジトリの適切な場所に保存する。',
    'このファイルの「状態: 未処理」を「状態: 完了」に書き換える。',
    'main ブランチに直接コミットしてプッシュする（アプリは main を読むため）。',
  ].filter(Boolean);
  return `${head}

# Claudeへの依頼：${job.title}（${job.type}）

## やること
${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}
${job.rules.length ? `\n## 書き方\n${list(job.rules)}\n` : ''}${job.wish ? `\n## 追加の要望\n${job.wish}\n` : ''}`;
}

export const requestPath = job =>
  `${REQ_DIR}/${stamp()}_${safe(job.type)}_${safe(job.title).slice(0, 40)}.md`;

export function parseRequest(text) {
  const t = text.replace(/\r\n/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---/);
  const meta = {};
  if (m) for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const split = v => (v ? v.split(/\s*;\s*/).filter(Boolean) : []);
  return { ...meta, inputs: split(meta['入力']), outputs: split(meta['出力']) };
}

export const claudePrompt = repo =>
  `GitHubリポジトリ ${repo} の kakomon-data/requests/ にある「状態: 未処理」の依頼ファイルを古い順にすべて処理してください。各ファイルの「やること」「書き方」に従って出力ファイルを作り、依頼ファイルの状態を「完了」に書き換えて、main に直接コミット・プッシュしてください。`;

// ---- API（Anthropic）で即時作成 ----
export function apiSystem(job) {
  return [
    'あなたは大学入試の指導に長けた講師です。日本語で答えます。',
    `依頼：${job.task}`,
    job.rules.length ? `書き方：\n${list(job.rules.filter(r => r !== B4_RULE))}` : '',
    job.wish ? `追加の要望：${job.wish}` : '',
    job.outputs[1]?.endsWith('_解答.md') ? '出力の形：まず問題、次に「===解答===」だけの行、その後に解答を書く。前置きは書かない。' : '前置きや結びのあいさつは書かず、内容だけを Markdown で出力する。',
  ].filter(Boolean).join('\n\n');
}

export async function callClaude({ apiKey, model, system, docs, text, onText, signal }) {
  // docs: [{ name, type: MIME, data: base64 } または { name, text }]
  const content = [
    ...docs.map(d => (d.text != null
      ? { type: 'document', source: { type: 'text', media_type: 'text/plain', data: d.text }, title: d.name }
      : d.type.startsWith('image/')
        ? { type: 'image', source: { type: 'base64', media_type: d.type, data: d.data } }
        : { type: 'document', source: { type: 'base64', media_type: d.type, data: d.data }, title: d.name })),
    { type: 'text', text },
  ];
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model, max_tokens: 20000, stream: true, system, messages: [{ role: 'user', content }] }),
  });
  if (!res.ok) {
    let msg = `${res.status}`;
    try { const j = await res.json(); msg = j.error?.message || msg; } catch { /* ignore */ }
    throw new Error(res.status === 401 ? 'APIキーが無効です' : msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', full = '', stop = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = chunk.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
      if (!data) continue;
      let ev;
      try { ev = JSON.parse(data); } catch { continue; }
      if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { full += ev.delta.text; onText?.(full); }
      else if (ev.type === 'message_delta' && ev.delta?.stop_reason) stop = ev.delta.stop_reason;
      else if (ev.type === 'error') throw new Error(ev.error?.message || 'APIエラー');
    }
  }
  if (stop === 'max_tokens') full += '\n\n（※長さの上限で途中で終わっています）';
  return full;
}

export const MODELS = [
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5（標準）'],
  ['claude-opus-5-5', 'Claude Opus 5.5（高性能・高価）'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5（速い・安い）'],
];

export const todayStr = () => ymd();
