// 記録（演習記録・復習）を非公開リポジトリの kakomon-data/records.json に同期する
// mocks は「過去問で模試を作る」機能の名残。読み込み・保存はそのまま通すが、アプリからは使わない（データを消さないため）。
import { utf8ToB64 } from './gh.js';
import { KT_SPEC } from './kyotsu.js';

export const DATA_PATH = 'kakomon-data/records.json';
const LS = { data: 'kk-data', sha: 'kk-data-sha', dirty: 'kk-dirty' };
export const STORE_KEYS = [...Object.values(LS), ...Object.values(KT_SPEC.ls)];

const emptyData = () => ({ version: 1, exams: {}, mocks: [], subjects: {} });
const emptyRec = () => ({ attempts: [], qs: {}, notes: '', redo: false, nextDate: '', tags: [], updatedAt: 0 });

function parse(text) {
  try {
    const d = JSON.parse(text);
    return { ...emptyData(), ...d, exams: d.exams || {}, mocks: d.mocks || [], subjects: d.subjects || {} };
  } catch { return emptyData(); }
}

// 2つの記録を合わせる（試験・模試ごとに新しい方を採用）
function mergeData(a, b) {
  const out = emptyData();
  for (const k of new Set([...Object.keys(a.exams), ...Object.keys(b.exams)])) {
    const x = a.exams[k], y = b.exams[k];
    out.exams[k] = !x ? y : !y ? x : (y.updatedAt || 0) >= (x.updatedAt || 0) ? y : x;
  }
  const mm = new Map();
  for (const m of [...a.mocks, ...b.mocks]) {
    const cur = mm.get(m.id);
    if (!cur || (m.updatedAt || 0) >= (cur.updatedAt || 0)) mm.set(m.id, m);
  }
  out.mocks = [...mm.values()].sort((p, q) => (q.createdAt || 0) - (p.createdAt || 0));
  for (const k of new Set([...Object.keys(a.subjects || {}), ...Object.keys(b.subjects || {})])) {
    const x = a.subjects?.[k], y = b.subjects?.[k];
    out.subjects[k] = !x ? y : !y ? x : (y.updatedAt || 0) >= (x.updatedAt || 0) ? y : x;
  }
  return out;
}

const RECORDS = { path: DATA_PATH, ls: LS, message: 'アプリ: 記録を更新', createIfMissing: true, empty: emptyData, parse, merge: mergeData };

export class Store {
  constructor(gh, onStatus, spec = RECORDS) {
    this.spec = spec;
    this.gh = gh;
    this.onStatus = onStatus || (() => {});
    this.data = spec.empty();
    try {
      const s = localStorage.getItem(spec.ls.data);
      if (s) this.data = spec.parse(s);
      this.sha = localStorage.getItem(spec.ls.sha) || null;
      this.dirty = localStorage.getItem(spec.ls.dirty) === '1';
    } catch { this.sha = null; this.dirty = false; }
    this.state = this.dirty ? 'dirty' : 'saved';
  }

  setState(s, err) { this.state = s; this.error = err; this.onStatus(s, err); }

  persist() {
    try {
      localStorage.setItem(this.spec.ls.data, JSON.stringify(this.data));
      localStorage.setItem(this.spec.ls.sha, this.sha || '');
      localStorage.setItem(this.spec.ls.dirty, this.dirty ? '1' : '0');
    } catch { /* 容量不足などは無視 */ }
  }

  async pull() {
    const f = await this.gh.getText(this.spec.path);
    const remote = f ? this.spec.parse(f.text) : this.spec.empty(); // 読めないときは sha も変えずに失敗させる
    this.sha = f ? f.sha : null;
    this.data = this.dirty ? this.spec.merge(remote, this.data) : remote;
    this.persist();
    if (this.dirty || (!f && this.spec.createIfMissing)) this.scheduleSave(0);
    else this.setState('saved');
  }

  touch() {
    this.dirty = true;
    this.persist();
    this.setState('dirty');
    this.scheduleSave();
  }

  // つなぎ直したとき、古い接続の保存予定を止める（古いトークンで保存して 401 にならないように）
  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
  }

  scheduleSave(ms = 1200) {
    if (this.disposed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), ms);
  }

  async save() {
    if (this.disposed) return;
    if (this.saving) { this.again = true; return; }
    this.saving = true;
    this.setState('saving');
    try {
      for (let i = 0; ; i++) {
        const snapshot = JSON.stringify(this.data, null, 1);
        try {
          const r = await this.gh.put(this.spec.path, utf8ToB64(snapshot), this.spec.message, this.sha);
          this.sha = r.sha;
          if (JSON.stringify(this.data, null, 1) === snapshot) this.dirty = false;
          break;
        } catch (e) {
          // 他の端末が先に保存していた → 取り直して合わせてから再保存
          if ((e.status === 409 || e.status === 422) && i < 3) {
            const f = await this.gh.getText(this.spec.path);
            if (f) this.data = this.spec.merge(this.spec.parse(f.text), this.data);
            this.sha = f?.sha || null;
            continue;
          }
          throw e;
        }
      }
      if (this.disposed) return;
      this.persist();
      this.setState(this.dirty ? 'dirty' : 'saved');
    } catch (e) {
      if (this.disposed) return;
      this.persist();
      this.setState('error', e);
      if (e.status === 401) this.onAuthError?.();
    } finally {
      this.saving = false;
      if (this.again) { this.again = false; this.scheduleSave(300); }
    }
  }

  // データを直接書き換えて保存の予定を入れる
  mutate(fn) { fn(this.data); this.touch(); }

  // ---- 試験ごとの記録 ----
  rec(key) { return this.data.exams[key] || emptyRec(); }

  update(key, fn) {
    const r = structuredClone({ ...emptyRec(), ...this.rec(key) });
    fn(r);
    r.updatedAt = Date.now();
    this.data.exams[key] = r;
    this.touch();
    return r;
  }

  status(key) {
    const r = this.data.exams[key];
    if (!r) return 'todo';
    if (r.redo) return 'redo';
    if (r.attempts?.length) return 'done';
    if (this.qDone(key) > 0) return 'part';
    if (r.nextDate) return 'plan';
    return 'todo';
  }

  best(key) {
    const r = this.data.exams[key];
    let b = null;
    for (const a of r?.attempts || []) {
      if (a.max > 0 && a.score !== '' && a.score != null) {
        const p = Math.round((a.score / a.max) * 100);
        if (b == null || p > b) b = p;
      }
    }
    return b;
  }

  // ---- 大問ごとの記録 ----
  qTries(key, n) { return this.data.exams[key]?.qs?.[n]?.tries || []; }
  qLast(key, n) { const t = this.qTries(key, n); return t[t.length - 1] || null; }
  qDone(key) { return Object.values(this.data.exams[key]?.qs || {}).filter(q => q.tries?.length).length; }
  addQTry(key, n, field, tr) {
    return this.update(key, r => {
      r.qs = r.qs || {};
      const q = (r.qs[n] = r.qs[n] || { tries: [] });
      if (field !== undefined) q.field = field;
      if (tr) { q.tries.push(tr); q.tries.sort((x, y) => (x.date || '').localeCompare(y.date || '')); }
      if (tr && r.nextDate && r.nextDate <= tr.date) r.nextDate = '';
    });
  }

  // ---- 教科ごとの設定（大問数・目標） ----
  subj(univ, subject) { return this.data.subjects[`${univ}|${subject}`] || {}; }
  setSubj(univ, subject, patch) {
    this.data.subjects[`${univ}|${subject}`] = { ...this.subj(univ, subject), ...patch, updatedAt: Date.now() };
    this.touch();
  }

}

export const STATUS_LABEL = { todo: '未着手', plan: '予定', part: '一部演習', done: '演習済', redo: 'やり直し' };
export const RESULT = { o: { mark: '○', label: '完答' }, t: { mark: '△', label: '部分点' }, x: { mark: '×', label: '解けず' } };
