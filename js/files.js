// ファイルの行のボタンと、保存・削除（過去問の画面・共通テスト・依頼一覧で共通）
import { S, getBytes, deletePath } from './core.js';
import { esc, toast, confirmBox, ext, baseName, saveBytes } from './ui.js';
import { href } from './routes.js';

export const fileButtons = f => `<a class="btn" href="${href('file', f.path)}">開く</a><button class="btn" data-dl="${esc(f.path)}">保存</button>`;

export async function download(path) {
  try {
    toast('ダウンロード中…');
    const bytes = await getBytes(path);
    saveBytes(bytes, baseName(path), ext(path) === 'pdf' ? 'application/pdf' : 'application/octet-stream');
  } catch (err) { toast('取得できません：' + err.message); }
}

// 確かめてから GitHub のファイルを消して、画面を描き直す。done：消したあとに出す知らせ
export async function deleteAfterConfirm(path, message, done) {
  if (!(await confirmBox(message, '削除'))) return;
  try {
    await deletePath(path);
    if (done) toast(done);
    S.rerender(true);
  } catch (err) { toast('削除できません：' + err.message); }
}
