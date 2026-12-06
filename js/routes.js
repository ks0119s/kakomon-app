// 画面のアドレス（#/名前/引数）。どの画面からも使うので、ほかのファイルに頼らない
export const href = (name, arg = '') => `#/${name}${arg !== '' ? '/' + encodeURIComponent(arg) : ''}`;
export const subjHref = (univ, subject) => href('subject', `${univ}|${subject}`);
export const qHref = (key, n) => href('q', `${key}|${n}`);
