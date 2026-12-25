// Markdown + 数式（KaTeX）の表示。Claude の解答や予想問題を読むために使う
const escHtml = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// 「0\,^\circ」のように空白命令の直後に ^ や _ があると KaTeX がエラー（赤字でそのまま表示）になるので、空の {} をはさむ
const fixTex = t => t.replace(/(\\[,;:!>]|\\(?:thinspace|medspace|thickspace|negthinspace|negmedspace|negthickspace)(?![a-zA-Z]))\s*(?=[\^_'])/g, '$1{}');

// それでも表示できない数式は、赤いコードを出さずに、読める文字に直して本文の色で出す
const SYM = { circ: '°', times: '×', cdot: '·', div: '÷', pm: '±', to: '→', rightarrow: '→', longrightarrow: '→', rightleftharpoons: '⇄', le: '≦', leq: '≦', ge: '≧', geq: '≧', neq: '≠', approx: '≒', sqrt: '√', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', theta: 'θ', pi: 'π', mu: 'μ', left: '', right: '' };
function plainTex(tex) {
  let t = tex.replace(/\\(begin|end)\{[^{}]*\}/g, '').replace(/\\\\/g, ' ').replace(/\^\s*\{?\s*\\circ\s*\}?/g, '°');
  for (let prev; prev !== t;) {
    prev = t;
    t = t.replace(/\\(?:SI|qty)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1 $2')
      .replace(/\\(?:mathrm|mathbf|boldsymbol|text|textbf|operatorname|ce|pu)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/([\^_])\{([^{}]{2,})\}/g, '$1($2)');
  }
  return t.replace(/\\([a-zA-Z]+)/g, (_, n) => SYM[n] ?? n).replace(/\\[,;:!> ]|~/g, ' ').replace(/\\(.)/g, '$1').replace(/[{}&]/g, '').trim();
}

export function renderMarkdown(src) {
  const maths = [];
  const keep = (tex, display) => { maths.push({ tex, display }); return `KKMATH${maths.length - 1}KK`; };
  // コードブロック内の $ は数式扱いしない
  const parts = String(src).replace(/\r\n/g, '\n').split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  const text = parts.map((p, i) => (i % 2 ? p : p
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => keep(t, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => keep(t, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => keep(t, false))
    .replace(/(^|[^\\$])\$(?!\s)([^$\n]+?)\$(?!\d)/g, (_, pre, t) => pre + keep(t, false))
    // 「**『史記』**の」のように日本語のかっこが端にあると ** のまま残るので、先に <strong> にする
    .replace(/\*\*(?=[^\s*])([^\n]*?[^\s*])\*\*/g, '<strong>$1</strong>')
  )).join('');

  let html = window.marked.parse(text, { breaks: true, gfm: true });
  html = window.DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'] });
  return html.replace(/KKMATH(\d+)KK/g, (_, i) => {
    const m = maths[+i];
    try {
      const out = window.katex.renderToString(fixTex(m.tex), { displayMode: m.display, throwOnError: true, strict: 'ignore', output: 'html' });
      // 長い化学反応式は途中で折り返せず、画面全体が横に広がるので、その式だけを横にスクロールさせる
      return !m.display && m.tex.length >= 40 ? `<span class="tex-long">${out}</span>` : out;
    } catch { return `<span class="tex-plain">${escHtml(plainTex(m.tex))}</span>`; }
  });
}
