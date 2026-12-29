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
const TEX_RULE = '温度は数式にせず「0 ℃」のように ℃ の文字で書く。数式はアプリの KaTeX で表示できる命令だけを使う（化学式の ce は使える。siunitx などの拡張は使わない）。';
const DEFAULT_RULE = ['各設問に「解答例」と「解説」を書く。'];
// 解説の図・表・グラフ・地図。FIG_DRAW は手元でファイルを作れる依頼用、API で作るときは地図の道具が使えない
const FIG_USE = '図・表・グラフは、文章だけより分かりやすくなり、解く決め手の理解に役立つとよく考えて判断したときだけ使う（飾りや文章の繰り返しには使わない。なくてよければ入れない）。比較や対応は表、流れや関係は図や矢印、関数や図形はグラフや図にする。色は黒だけ（共通テストの解説は黒と赤）。';
const FIG_SVG = '図とグラフは SVG で直接書く：<svg class="zu" width="360" height="240" viewBox="0 0 360 240"> の形で、前後に空行を入れ、SVG の中には空行を入れない。線と文字の色は currentColor（塗らない図形は fill="none"）、赤は <g class="c-red"> で囲む。style 属性と数式の $ は使わない。';
const FIG_DRAW = [FIG_USE, FIG_SVG,
  '地図も同じ基準で使う（特に世界史：位置関係・範囲・経路が正誤の決め手や取り違えの原因になる番号）。海岸線は手で描かず、出力ファイルに ```chizu のブロックを書いて python3 分析ツール/chizu.py <出力ファイル> を実行する（書き方は分析ツール/chizu.py の先頭）。「注意」が出たら、座標や side を直してブロックから作り直す。'];
const rulesFor = subject => [...(RULES[subject] || DEFAULT_RULE), '出力は Markdown（見出しと箇条書き）。装飾はしない。', TEX_RULE];

const GRADING = [
  '問題PDFと答案を照らし合わせ、設問ごとに「得点の目安／配点」「よい点」「減点箇所と理由」「書き直し例」を書く。',
  '最後に合計点の目安と、次に意識することを3つ以内で書く。',
  '英語の自由英作文は東京外国語大学型の30点満点で採点する：A 語数 → B・C 構成 → D 表現 の順に減点。語数は「N語程度」の80〜120%なら満点の持ち点、範囲外は1語につき1点減点。',
];

const B4_RULE = '印刷用に問題のB4 PDFも作る。白黒2値化した圧縮版だけを出力し、大問ごとに作ってから1つのファイルに統合する。';

const list = a => a.map(x => `- ${x}`).join('\n');
const shortStamp = () => stamp().slice(0, 13); // 出力ファイル名の日時（分まで）
const safe = s => s.replace(/[\\/:*?"<>|\s]+/g, '');

// ---- 依頼の組み立て（API でも依頼ファイルでも同じ中身を使う） ----
export function buildAnswerJob({ key, problem, scope, wish }) {
  const out = `${answerDir(key)}/Claude解答_${shortStamp()}.md`;
  const title = examTitle(key);
  const subject = key.split('|')[1];
  const task = `「${title}」の問題PDFを読み、${scope ? `${scope} の` : '全大問の'}解答を作成してください。`;
  return {
    type: '解答作成', key, title, inputs: [problem], outputs: [out],
    task, rules: [...rulesFor(subject), ...FIG_DRAW], wish,
  };
}

// 1つの大問について、詳しい解説を作ってもらう
export function buildExplainJob({ key, n, inputs, wish }) {
  const subject = key.split('|')[1];
  const title = `${examTitle(key)} 第${n}問`;
  const out = `${answerDir(key)}/Claude解説_第${n}問_${shortStamp()}.md`;
  return {
    type: '詳しい解説', key, title, inputs, outputs: [out],
    task: `「${title}」だけを対象に、詳しい解説を作成してください（他の大問は扱わない）。`,
    rules: [
      ...rulesFor(subject),
      ...FIG_DRAW,
      '解説は詳しく書く：方針が浮かぶ理由、各変形の意図、つまずきやすい点、別解、この問題から持ち帰る考え方まで触れる。',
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
  const base = `${MOCK_DIR}/${shortStamp()}_${safe(univ)}_${safe(subject)}_予想問題`;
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
  const base = `${MOCK_DIR}/${shortStamp()}_${safe(univ)}_${safe(subject)}_${safe(field)}_演習`;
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
  const out = `${answerDir(key)}/類題_第${n}問${sub ? `_${sub}` : ''}_${shortStamp()}.md`;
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

// ---- 共通テスト：採点結果をもとに、間違えた問題の解説と分類を頼む ----
const KT_JOB = '解説と分類';
const SONNET = 'claude-sonnet-5-5'; // 共通テストの解説と分類は、設定に関係なく Sonnet で作る
export const ktTitle = key => { const [subject, year, kind] = key.split('|'); return `共通テスト ${subject} ${year}年 ${kind}`; };

// Claude に送る文。正解した問題も頼めるように、番号を書き足す空欄の行を最後に付ける
const EXTRA = '追加で解説してほしい番号';
export const ktPrompt = (repo, key) => `${claudePrompt(repo)}\n${EXTRA}（${ktTitle(key).replace('共通テスト ', '')}）：`;

// 解説の型（科目ごと）。依頼の「書き方」と API への指示に入る
// 理科基礎の2科目は同じ型。言い回しだけ科目に合わせる
const ktScience = w => ({
  steps: [
    '1. 解き方',
    '   - 問題文のどの語句、図、数値に注目するか',
    '   - 解くのに必要な知識は何か',
    '   - 正解にたどり着くまでの考え方を順に示す',
    `   - 計算問題は、式と途中計算${w.calc}を省かない`,
    '2. 答え：正解の番号と、決め手を1〜2文で示す',
    '3. 他の選択肢：選択肢ごとに次を書く',
    '   - 正誤と、その理由',
    '   - 誤文は、どこが誤りで、正しくは何か',
    `   - 何と混同させようとしているか${w.trick}`,
    '   - そこから広げた関連知識',
    '4. 知識の体系化',
    `   - 仕組みの流れ：${w.flow}の順序を矢印でつなぐ`,
    `   - 比較：似た${w.compare}の違いを整理する`,
    '   - つながり：他の単元とどう関係するか',
    '   - 実験（実験に関係する問題の場合）：目的、手順、各操作の意味、結果の読み取り方',
    `   - 重要な数値：${w.numbers}`,
    '   - 入試のひっかけ：間違えやすい点と見分け方',
    '   - 次に問われそうなこと：一問一答を5問（答えは解説ファイルのいちばん最後に、番号ごとにまとめる）',
    '5. 範囲：教科書の単元と分野を示す',
  ],
  more: [
    '読むのは共通テストの対策をしている受験生。始める前に、問題文、図、表、グラフ、全選択肢、正解を原本のPDFで確認してから解説する。読み取れない箇所や解答がない場合は、推測せずに知らせる。',
    '正答だけでなく、誤答の内容からも知識を広げる。比較には表、流れには矢印を使う。',
  ],
});
const KT_EXPLAIN = {
  世界史: {
    steps: [
      '1. 範囲：どの時代・地域・テーマの問題か',
      '2. 答え：正答の番号と内容を示し、続けて関連知識を書く',
      '3. 他の選択肢：それぞれの正誤と理由（誤文は、どこが誤りで、正しくは何かを示す）を示し、続けて選択肢ごとに関連知識を書く',
      '4. 紛らわしいもの：正答や選んだ誤答と混同しやすい出来事・人物・王朝・条約・制度などがある番号だけ、3つほど並べて違いを1行ずつ書く。なければ、この小見出しごと省く',
      '5. 体系化：正答・誤答・関連知識の中に一連で覚えたほうがよい事項（王朝の交替、戦争と条約の流れ、制度の変遷、同じ系統の人物など）がある番号だけ、順番や対応が分かる形にまとめる。なければ、この小見出しごと省く',
    ],
    more: [
      '関連知識は、正答か誤答かを問わず多めに書く（それぞれ箇条書きで4点以上が目安）。年代、地理的な位置、背景と影響、前後の流れ、同じ時期の他地域、関係する人物・用語など。',
      '表は毎回作らなくてよい。比べる項目が多くて表のほうが見やすいときだけ使う。',
    ],
  },
  生物基礎: ktScience({
    calc: '', trick: '',
    flow: '反応や現象', compare: '用語、細胞、器官、物質',
    numbers: '大きさ、割合、個数など',
  }),
  化学基礎: ktScience({
    calc: '、単位', trick: '（数値の選択肢は、どんな取り違えでその値になるか）',
    flow: '反応、原理、操作', compare: '用語、物質、粒子、結合、反応',
    numbers: '原子量、定数、物質量の換算、単位など。覚える化学式・反応式も示す',
  }),
};
KT_EXPLAIN.日本史 = {
  steps: KT_EXPLAIN.世界史.steps.map(x => x.replace('王朝の交替', '政権の交替')),
  more: [
    '関連知識は、正答か誤答かを問わず多めに書く（それぞれ箇条書きで4点以上が目安）。年代、地理的な位置、背景と影響、前後の流れ、同じ時期の他の出来事、関係する人物・用語など。史料の問題は、決め手になる語句と読み取り方も書く。',
    '表は毎回作らなくてよい。比べる項目が多くて表のほうが見やすいときだけ使う。',
  ],
};
// 調べるときに参照する資料。Drive や Web を開ける依頼のときだけ入れる（API で作るときは開けない）
const KT_REFER = {
  世界史: [
    [
      '解説は、必要に応じて次の2つを参照して調べる。',
      '  - 大久保プリント：Googleドライブのフォルダ「大久保大先生の世界史プリント」にある穴埋まり版PDF。72期は①序章〜⑦明～（ファイル名は「①72期序章～世界史穴埋まりプリント.pdf」の形）と「⑧大航海時代・ルネサンス～穴埋まりプリント.pdf」。⑧は題名より広く、No.179〜242で宗教改革・主権国家・市民革命・産業革命・南北戦争まで入っている。それより後の19世紀〜現代は70期高３の第13〜19章。該当する範囲のファイルだけ読む。',
      '  - Webサイト「世界史の窓」（https://www.y-history.net/）：用語や出来事の名前でWeb検索して、該当するページを読む。開くアドレスは必ず www 付きにする（www なしの y-history.net は開けない）。開けなかったアドレスに www がなければ、付けて開き直す。',
      '  - 参照した番号には、最後に「参照：大久保プリント No.（右上の通しNo.。70期の章は「70期No.」）／世界史の窓「項目名」」を書く。内容は書き写さず自分の言葉でまとめる。開けなかったときは、参照できなかったと書く。',
    ].join('\n'),
  ],
};
// 正解PDFと同じ呼び方（世界史・日本史は2025年度から科目が変わった）
export const ktExamName = key => {
  const [subject, year, kind] = key.split('|');
  const name = !['世界史', '日本史'].includes(subject) ? subject : +year >= 2025 ? `歴史総合・${subject}探究` : `${subject}B`;
  return `${year}年度の${name}・${kind}験`;
};
export function ktExplainRules(subject) {
  const t = KT_EXPLAIN[subject];
  const { steps } = t;
  const count = steps.filter(x => /^\d/.test(x)).length;
  return [
    [
      `解説は番号ごとに見出し「解答番号3（③→①）」を立て（追加で頼まれた正解の番号は「解答番号5」）、次の1〜${count}をこの順の小見出しにする。`,
      ...steps.map(x => `  ${x}`),
    ].join('\n'),
    ...(t.more || []),
    'レイアウトは極力シンプルに（絵文字や飾りは使わない）。覚えるべき語句は **太字** にする。教科書の範囲を超える内容は「発展」と明記する。',
    '文字の色は黒と赤の2色だけにする（ほかに黒一色の決まりがあっても、この解説では赤と蛍光ペンを使ってよい）。ほかの文字色は使わない。',
    '赤 <span class="c-red">語句</span> は、正答の決め手になる語句、誤文を正しく直した語句、紛らわしいものを見分ける語句にだけ使う。ほかは黒のままにする。',
    '蛍光ペン <mark>語句</mark> は、赤を付けていない語句のうち、必ず覚える年代や用語に使う（番号ごとに3か所まで）。',
    '赤と蛍光ペンは短い語句に付けて文全体は塗らない。同じ語句に赤・蛍光ペン・下線を重ねない。style 属性は表示で消えるので使わない。下線（<u>語句</u>）と要点の囲み（行頭に >）は必要なときだけ使う。',
    '正解は正解PDFに従う。問題文や選択肢は丸ごと書き写さず、選択肢は番号と要点で示す。問題PDFで読めない箇所（「省略」など）は推測せず、読めないと書く。',
    '出力は Markdown（見出し・箇条書き・表）。数式と化学式は $...$ で書く。',
    TEX_RULE,
  ];
}

// wrong は [{q, mine, correct}]（丸数字）。spec は科目の決まり（kyotsu.js の KT_SUBJECTS）
export function buildKtJob({ key, spec, score, full, wrong, problem, correctPdf }) {
  const [subject, year, kind] = key.split('|');
  const title = ktTitle(key);
  const out = `解答/共通テスト/${subject}/${year}/Claude解説_${kind}_${shortStamp()}.md`;
  const result = wrong.length ? [
    `採点結果：${score}/${full}点。間違えた問題は次の${wrong.length}問：`,
    ...wrong.map(w => `   - 解答番号${w.q}：自分の解答 ${w.mine || '未入力'}／正解 ${w.correct}`),
  ].join('\n') : `採点結果：${score}/${full}点。間違えた問題はありません。`;
  const extra = `依頼と一緒に送られた文の「${EXTRA}」に番号があれば、その番号（正解した問題）の解説も同じ出力ファイルに足す。足した番号の分類や記録は変えない。`;
  const explain = ktExplainRules(subject);
  const refer = KT_REFER[subject] || [];
  const using = `${ktExamName(key)}の問題PDFと正解PDFを使います。`;
  const classes = [
    ...spec.dims.map(d => `${d.k}（${d.label}）：次から1つ → ${d.opts.join('／')}`),
    ...(spec.topic ? [`topic（内容）：何を問う問題かを20字以内で書く。${spec.topicNote || ''}`] : []),
    ...(spec.themes ? [`theme（まとまり）：間違いの種類。${spec.themeMax === 1 ? '次から1つだけ選ぶ' : '次から1つか2つを選び、2つのときは「/」でつなぐ'} → ${spec.themes.join('、')}。${spec.themeNote || '間違いの核心に近い順に書く。'}`] : []),
    ...(spec.wrongField ? ['wrongField：選んだ誤答の分野が正解の分野（field）と違うときだけ、field の選択肢から1つ。'] : []),
    `cause（原因）：問題と選んだ誤答から推定して、次から1つ → ${spec.causes.join('／')}。未入力の番号と、推定できないものは空にする。`,
    ...(spec.classNotes || []),
  ];
  const dims = spec.dims.map(d => d.k);
  const tagRule = [
    `全問の分類：正解した問題も含めて、この回のすべての解答番号に ${spec.dims.map(d => d.label).join('・')} を付け、kakomon-data/kyotsu.json の exams["${key}"].tags に入れる（出題のうち何問落としたかを数えるため）。`,
    `  - 形は {"解答番号": "${spec.dims.map(d => d.opts[0]).join('/')}"}。値は ${dims.join('/')} の順に「/」でつなぎ、名前はこの依頼にある分類の一覧から選ぶ。`,
    '  - 正解の選択肢が扱う事柄で決める（大問のテーマやリード文では決めない）。誤っているものを選ぶ問題は、正解の誤文が扱う事柄で決める。間違えた問題は items の分類と同じ値にする。この依頼に科目ごとの分け方の決まりがあれば、それを優先する。',
    '  - 解説のために問題PDFを読むときに一緒に決め、読み直さない。内容と原因は、正解した問題には付けない。tags が全番号分あれば何もしない。exams のほかの項目は変えない。',
  ].join('\n');
  const sonnet = 'この依頼は、解説も分類も Sonnet で行う。Sonnet 以外のモデルで動いているときは、Agent ツールで model: "sonnet" のサブエージェントにこの依頼ファイルのパスを渡し、問題PDFを読むところから記録の書き込みまで任せる（自分では問題PDFを読まない）。自分は、JSON として読めることと番号の抜けを確かめて、コミットとプッシュをする。';
  const job = {
    model: SONNET,
    type: KT_JOB, key: '', title,
    inputs: [problem, correctPdf].filter(Boolean), outputs: [out],
    task: `「${title}」の採点結果をもとに、(1) 間違えた問題の解説を出力ファイルに書き、(2) 間違えた問題の分類と、(3) 全問の分類（tags）を kakomon-data/kyotsu.json の記録に入れてください。\n${using}\n${result}`,
    rules: [
      sonnet,
      ...explain,
      ...FIG_DRAW,
      ...refer,
      '分類は kakomon-data/kyotsu.json に入れる。アプリも同じファイルを書き換えるので、直前に git pull する。',
      `items のキー「${key}|解答番号」の記録だけを直す。記録がない番号と deleted: true の番号は解説だけ書き、記録は足さない・戻さない。`,
      '空の項目だけを埋める。すでに入っている値は本人が直したものかもしれないので変えない。mine・correct・note・tryId などほかの項目は消さない。',
      ...classes,
      tagRule,
      'cause を入れた記録には "causeGuess": true も付ける（選んだ番号が直されたら原因を消すための内部の印。表示と統計では区別しない）。',
      '直した記録（items と exams）の updatedAt を今の時刻（ミリ秒）にし、保存後に JSON として読めることを確かめる。',
      extra,
    ],
    // API で作るときは記録ファイルを直接書けないので、返事の形を決めてアプリが記録に入れる
    apiTask: `「${title}」の採点結果をもとに、間違えた問題の解説と分類を作ってください。\n${using}\n${result}`,
    apiRules: [
      ...explain,
      FIG_USE, FIG_SVG,
      '解説をすべて書いたあとに「===分類===」だけの行を置き、その後に JSON の配列だけを書く（説明やコードの囲みは付けない）。',
      '配列は1つの番号ごとに1要素で、{"q": 解答番号の数値, …} の形。間違えた番号に入れる項目は次のとおり。',
      ...classes,
      `正解した番号も1つ残らず要素を足し、q と ${dims.join('・')} だけを入れる（出題数を数えるため）。どの番号も、正解の選択肢が扱う事柄で決める。`,
    ],
    wish: '',
    maxTokens: 32000, // 解説が長いので、ほかの依頼より上限を大きくする
  };
  if (wrong.length) return job;
  const only = `「${title}」の依頼の文の「${EXTRA}」にある番号の解説を書いてください。\n${using}\n${result}`;
  return {
    ...job,
    task: `${only}\n番号がどこにも書かれていなければ、解説は書かずに、次の「全問の分類」だけを行ってください。`,
    rules: [sonnet, ...explain, ...FIG_DRAW, ...refer, extra, tagRule, `分類の名前の一覧：\n${spec.dims.map(d => `  - ${d.k}（${d.label}）：${d.opts.join('／')}`).join('\n')}`,
      ...(spec.classNotes || []),
      'kakomon-data/kyotsu.json はアプリも書き換えるので、直前に git pull する。直した exams の updatedAt を今の時刻（ミリ秒）にし、保存後に JSON として読めることを確かめる。'],
    apiTask: only, apiRules: [...explain, FIG_USE, FIG_SVG],
  };
}

// その回の依頼と解説の状態。requests・explains は {path} の配列（新しい順）
export function ktAsked(key, requests, explains) {
  const kind = key.split('|')[2];
  const at = p => p.split('/').pop().match(/\d{8}-\d{4}/)?.[0] || '';
  const mine = explains.filter(f => f.path.split('/').pop().startsWith(`Claude解説_${kind}_`));
  const req = requests.find(f => f.path.endsWith(`_${safe(KT_JOB)}_${safe(ktTitle(key)).slice(0, 40)}.md`));
  return { explain: mine[0] || null, pending: !!req && !mine.some(f => at(f.path) >= at(req.path)) };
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

const requestSuffix = job => `_${safe(job.type)}_${safe(job.title).slice(0, 40)}.md`;
export const requestPath = job => `${REQ_DIR}/${stamp()}${requestSuffix(job)}`;

// ---- 同じ依頼を2回送らないための照合 ----
// 作り直すのがふつうの依頼は、未処理のときだけ止める
const REPEATABLE = ['模試作成', '演習プリント', '分野分類'];

// 共通テストは、得点と間違いの行だけを比べる（依頼文の言い回しを変えても前の依頼に気づけるように）
const gradeLines = t => (t.match(/^採点結果：\d+(\.\d+)?\/\d+点|解答番号\d+：.*$/gm) || []).join('\n');
const sameTask = (job, text) => (gradeLines(job.task) ? gradeLines(text) === gradeLines(job.task) : text.includes(job.task));

// files は依頼ファイルの一覧（新しい順）。read は本文を返す。
// 種類・件名・やることが同じ依頼があれば { pending, outputs } を返す（未処理を優先する）
export async function findSameRequest(job, files, read, exists) {
  let done = null;
  for (const f of files.filter(x => x.path.endsWith(requestSuffix(job)))) {
    const text = (await read(f)).replace(/\r\n/g, '\n');
    if (!sameTask(job, text)) continue;
    const m = parseRequest(text);
    const outputs = m.outputs.filter(exists);
    if (m['状態'] !== '完了' && !(m.outputs.length && outputs.length === m.outputs.length)) return { pending: true, outputs };
    if (!done && !REPEATABLE.includes(job.type)) done = { pending: false, outputs };
  }
  return done;
}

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

// Claude の新しい画面を、文とリポジトリを入れた状態で開くリンク（アプリが入っていればアプリで開く）
export const claudeLink = (repo, text) => `https://claude.ai/code/new?q=${encodeURIComponent(text)}&repo=${encodeURIComponent(repo)}`;

// ---- API（Anthropic）で即時作成 ----
export function apiSystem(job) {
  return [
    'あなたは大学入試の指導に長けた講師です。日本語で答えます。',
    `依頼：${job.apiTask || job.task}`,
    job.rules.length ? `書き方：\n${list((job.apiRules || job.rules).filter(r => r !== B4_RULE))}` : '',
    job.wish ? `追加の要望：${job.wish}` : '',
    job.outputs[1]?.endsWith('_解答.md') ? '出力の形：まず問題、次に「===解答===」だけの行、その後に解答を書く。前置きは書かない。' : '前置きや結びのあいさつは書かず、内容だけを Markdown で出力する。',
  ].filter(Boolean).join('\n\n');
}

export async function callClaude({ apiKey, model, system, docs, text, onText, signal, maxTokens = 20000 }) {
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
    body: JSON.stringify({ model, max_tokens: maxTokens, stream: true, system, messages: [{ role: 'user', content }] }),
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

