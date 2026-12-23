// 重いライブラリは使うときに読み込む（起動を速くするため）
const base = new URL('../lib/', import.meta.url).href;
const cache = {};

const script = src => new Promise((ok, ng) => {
  const s = document.createElement('script');
  s.src = src;
  s.onload = ok;
  s.onerror = () => ng(new Error('部品を読み込めません。通信を確認してください'));
  document.head.appendChild(s);
});
const css = href => new Promise(ok => {
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = href;
  l.onload = l.onerror = ok;
  document.head.appendChild(l);
});

const LOADERS = {
  pdf: () => script(base + 'pdf.min.js'),
  md: () => Promise.all([script(base + 'marked.min.js'), script(base + 'purify.min.js'), css(base + 'katex/katex.min.css'), script(base + 'katex/katex.min.js').then(() => script(base + 'katex/contrib/mhchem.min.js'))]), // mhchem は化学式の \ce{} 用
};

export function loadLib(name) {
  if (!cache[name]) cache[name] = LOADERS[name]().catch(e => { delete cache[name]; throw e; });
  return cache[name];
}
