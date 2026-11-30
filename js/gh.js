// GitHub REST API クライアント（非公開リポジトリのファイル一覧・取得・保存）
const API = 'https://api.github.com';

export const encPath = p => p.split('/').map(encodeURIComponent).join('/');

export function b64FromBytes(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
export function bytesFromB64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const utf8ToB64 = s => b64FromBytes(new TextEncoder().encode(s));
export const b64ToUtf8 = b => new TextDecoder().decode(bytesFromB64(b));

export class GitHubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export class GitHub {
  constructor({ repo, branch, token }) {
    this.repo = repo;
    this.branch = branch || 'main';
    this.token = token;
    this.writes = Promise.resolve();
  }

  async req(method, path, { body, accept, cache = 'no-store' } = {}) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        cache,
        headers: {
          Authorization: 'Bearer ' + this.token,
          Accept: accept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GitHubError(0, 'GitHubに接続できません（オフラインの可能性）');
    }
    if (!res.ok) {
      let msg = `${res.status} ${res.statusText}`;
      try { const j = await res.json(); if (j.message) msg = j.message; } catch { /* ignore */ }
      if (res.status === 401) msg = 'トークンが無効です（期限切れ・入力ミス）';
      if (res.status === 404 && path === `/repos/${this.repo}`) msg = 'リポジトリが見つからないか、トークンに権限がありません';
      throw new GitHubError(res.status, msg);
    }
    return res;
  }

  repoInfo() { return this.req('GET', `/repos/${this.repo}`).then(r => r.json()); }

  // ブランチの全ファイル（1回のリクエスト）
  async tree() {
    const r = await this.req('GET', `/repos/${this.repo}/git/trees/${encodeURIComponent(this.branch)}?recursive=1`);
    const j = await r.json();
    return j.tree.filter(t => t.type === 'blob').map(t => ({ path: t.path, sha: t.sha, size: t.size }));
  }

  // 中身は sha で不変なのでブラウザキャッシュを使ってよい
  async blob(sha) {
    const r = await this.req('GET', `/repos/${this.repo}/git/blobs/${sha}`, {
      accept: 'application/vnd.github.raw+json', cache: 'default',
    });
    return new Uint8Array(await r.arrayBuffer());
  }

  // テキストファイル取得。なければ null
  async getText(path) {
    try {
      const r = await this.req('GET', `/repos/${this.repo}/contents/${encPath(path)}?ref=${encodeURIComponent(this.branch)}`);
      const j = await r.json();
      const text = j.content ? b64ToUtf8(j.content) : new TextDecoder().decode(await this.blob(j.sha));
      return { text, sha: j.sha };
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  // 書き込みは1件ずつ順番に行う（同じブランチへ同時にコミットすると GitHub が 409 を返すため）。
  // それでもブランチが先に進んでいた場合（「is at … but expected …」）は少し待ってやり直す。
  write(fn) {
    const run = this.writes.then(() => this.retry(fn));
    this.writes = run.catch(() => {});
    return run;
  }
  async retry(fn) {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) {
        if (e.status === 409 && /but expected/.test(e.message) && i < 4) {
          await new Promise(r => setTimeout(r, 700 * (i + 1)));
          continue;
        }
        throw e;
      }
    }
  }

  put(path, base64, message, sha) {
    return this.write(async () => {
      const body = { message, content: base64, branch: this.branch };
      if (sha) body.sha = sha;
      const r = await this.req('PUT', `/repos/${this.repo}/contents/${encPath(path)}`, { body });
      const j = await r.json();
      return { path: j.content.path, sha: j.content.sha, size: j.content.size };
    });
  }

  remove(path, sha, message) {
    return this.write(() => this.req('DELETE', `/repos/${this.repo}/contents/${encPath(path)}`, {
      body: { message, sha, branch: this.branch },
    }));
  }
}
