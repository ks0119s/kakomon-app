// Markdown + 数式（KaTeX）の表示。Claude の解答や予想問題を読むために使う
const escHtml = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// 「0\,^\circ」のように空白命令の直後に ^ や _ があると KaTeX がエラー（赤字でそのまま表示）になるので、空の {} をはさむ
const fixTex = t => t.replace(/(\\[,;:!>]|\\(?:thinspace|medspace|thickspace|negthinspace|negmedspace|negthickspace)(?![a-zA-Z]))\s*(?=[\^_'])/g, '$1{}');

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
      return window.katex.renderToString(fixTex(m.tex), { displayMode: m.display, throwOnError: false, output: 'html' });
    } catch { return escHtml(m.tex); }
  });
}
