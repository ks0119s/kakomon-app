// Claude 連携：依頼ファイル（GitHub経由）と API による即時作成
import { REQ_DIR, MOCK_DIR, answerDir, examTitle, MATH_FIELDS } from './catalog.js';
import { stamp, nowText } from './ui.js';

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
const rulesFor = subject => [...(RULES[subject] || DEFAULT_RULE), '出力は Markdown（見出しと箇条書き）。装飾はしない。'];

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

// 1つの大問について、詳しい解説を作ってもらう
export function buildExplainJob({ key, n, inputs, wish }) {
  const subject = key.split('|')[1];
  const title = `${examTitle(key)} 第${n}問`;
  const out = `${answerDir(key)}/Claude解説_第${n}問_${stamp().slice(0, 13)}.md`;
  return {
    type: '詳しい解説', key, title, inputs, outputs: [out],
    task: `「${title}」だけを対象に、詳しい解説を作成してください（他の大問は扱わない）。`,
    rules: [
      ...rulesFor(subject),
      '解説は詳しく書く：方針が浮かぶ理由、各変形の意図、つまずきやすい点、別解、この問題から持ち帰る考え方まで触れる。',
      '必要であれば図やグラフを積極的に用いる（Markdown の中に SVG か、文字で描いた図で示し、図の説明も添える）。',
      '入力にある分析データ・問題文がある場合は、問題文は正確に読み取って使い、分析と矛盾しないようにする。',
    ],
    wish,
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

// 他大学の類題を探す（数学解説プロジェクト「類題検索方法_改訂版」の手順をこの依頼だけで完結する形にしたもの）
export function buildSimilarJob({ key, n, sub = '', inputs, card }) {
  const title = `${examTitle(key)} 第${n}問${sub ? `［${sub}］` : ''} の類題`;
  const out = `${answerDir(key)}/類題_第${n}問${sub ? `_${sub}` : ''}_${stamp().slice(0, 13)}.md`;
  const c = card || {};
  const feat = c.特徴 || {};
  const task = [
    `「${title.replace(' の類題', '')}」を基準問題として、大学入試の過去問から類題を10問程度選ぶ。`,
    '   - 目的は「基準問題を解いた経験が、その類題を解くときに直接役立つか」。同じ単元・同じ公式というだけの問題は類題にしない。基準問題と同レベル〜やや難しい問題を中心にする。',
    c.構造 ? `   - 基準問題の分析（入力の類題カードと同じもの）：構造＝${c.構造.join(' → ')}／A 必須構造＝${feat.A || ''}／B 重要構造＝${feat.B || ''}／C 発展構造＝${feat.C || ''}／D 表面的特徴＝${feat.D || ''}` : '   - まず基準問題を分析する（分野・主題・問題設定・数学的構造・解法の流れ・難易度、特徴を A 必須構造／B 重要構造／C 発展構造／D 表面的特徴に分ける）。',
    c.検索語?.length ? `   - 検索語の例：${c.検索語.map(w => `「${w}」`).join('')}。完全に近い構造・一部が共通する構造・発展した構造をそれぞれ探す。` : '   - 検索語を複数作り、完全に近い構造・一部が共通する構造・発展した構造をそれぞれ探す。',
    '   - 探す範囲：東大・京大・一橋・東京科学大・阪大・名大・北大・東北大・九大・神戸大などの難関国公立と、早慶・上智・MARCH・関関同立など。大学の格ではなく数学的な近さを優先する。このリポジトリにある他大学の問題文・分析データも候補にする。',
    '   - 候補を20〜30問集め、実際の問題文と照らして比べる。検索結果の題名やスニペットだけで判断しない。',
    '   - 大学名・年度・問題内容・出典は推測しない。確かめられない問題は採用しない。大問番号・学部が確かめられないときは「不明」と書いて採用してよい。10問に満たないときは、表の末尾に「確認できたのは◯問」と1行だけ書く。',
    '   - 類似度は100点満点（数学的構造30・解法と発想25・条件20・求めるもの15・公式と定理10）。49点以下は原則として除く。表には合計点だけを書く。',
    '   - 難易度は基準問題を★★★☆☆として5段階（★1 かなり易しい〜★5 明確に難しい）。発想・計算量・条件処理・誘導の有無・典型からの離れ具合を総合して決め、大学の偏差値だけで決めない。',
  ].join('\n');
  return {
    type: '類題検索', key, title, inputs, outputs: [out], task,
    rules: [
      '出力は類題の比較表だけ（前置き・まとめ・分析過程は書かない）。',
      '表の列：| 順位 | 年度 | 大学・学部 | 大問 | 類似度 | 難易度 | 基準問題との類似点 | 主な解法・発想 | 出典 |',
      '類似点は具体的に書く（悪い例「放物線の問題だから」、良い例「放物線上の2点を接点として2本の接線を設定し、その交点と直交条件で面積を求める点が共通」）。',
      '同じ問題を重ねて載せない。数式は $...$ で書く。',
    ],
    wish: '',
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

