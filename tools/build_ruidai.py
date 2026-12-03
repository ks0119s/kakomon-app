#!/usr/bin/env python3
"""類題検索モード（ほかの人に配る用）のデータを作る。

使い方（kakomon-app のフォルダで）:
    git -C <過去問リポジトリのパス> fetch origin ikkyo-math-saibunseki
    python3 tools/build_ruidai.py <過去問リポジトリ（b4-kakomon）のパス> [出力先のフォルダ]

ruidai/data.json：<大学>/<科目>/分析データ/ の data.json・類題カード.json と、本質分類.md から、
  分析と類題に使う項目だけを残してまとめる。答え・PDF・演習の記録は入れない（このファイルは公開される）。
ruidai/texts.enc.json：問題文（一橋大は main、ほかの大学はブランチ ikkyo-math-saibunseki の
  <大学>/<科目>/問題文/<年度>.md）を、合言葉（kakomon-data/類題検索の合言葉.txt）で暗号化したもの。
  合言葉を知っている人だけがページで読める（PBKDF2-SHA256 で鍵を作り、AES-GCM で暗号化）。
  合言葉のファイルがなければ作らない。暗号化には cryptography が要る（pip install cryptography）。
"""
import base64
import datetime
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import unicodedata

TEXT_BRANCH = 'ikkyo-math-saibunseki'
PASS_FILE = 'kakomon-data/類題検索の合言葉.txt'
ITER = 300000

MAIN = '一橋大'
# data.json のうち、分析ページと類題の計算に使う項目
DATA_KEYS = ['id', '年', '問', '分野', '題材', '難', '難易度', '本質主', '本質副', '本質文', '決め手', 'きっかけ', '最初の一手',
             'きっかけ→最初の一手', '罠', '典型名', '典型度', '型', '出題意図', '題材タグ', '決め手タグ', '答形', '隠れ構造']
# 類題カード.json の1問ぶんのうち、使う項目
CARD_KEYS = ['分野', '難易度', '難', '題材', '構造', '設定', '特徴', '一般化', '要点', '指標', '検索語', '一橋の類題']
INDEX_KEYS = ['手止まり', '計算量', '誘導', '論理', '問題文', '場合分け', '評価', '最大最小', '対称・不変']


def pick(d, keys):
    return {k: d[k] for k in keys if k in d and d[k] not in (None, '')}


def ess_names(text):
    names = {}
    for line in text.split('\n'):
        p = [x.strip() for x in line.split('|')]
        if len(p) > 2 and re.fullmatch(r'S\d+', p[1]):
            names[p[1]] = {'name': p[2], 'desc': p[3] if len(p) > 3 else ''}
    return names


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    repo = pathlib.Path(sys.argv[1])
    out_dir = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path(__file__).resolve().parent.parent / 'ruidai'
    sources, names = [], {}
    paths = sorted(repo.glob('*/*/分析データ/data.json'), key=lambda p: (p.parts[-4] != MAIN, p.parts[-4]))
    for path in paths:
        univ, subject = path.parts[-4], path.parts[-3]
        data = json.loads(path.read_text(encoding='utf-8'))
        card_path = path.with_name('類題カード.json')
        cards = json.loads(card_path.read_text(encoding='utf-8')) if card_path.exists() else {'problems': {}, '組': []}
        ess_path = path.with_name('本質分類.md')
        if ess_path.exists():
            names.update(ess_names(ess_path.read_text(encoding='utf-8')))
        d_out = {}
        for k, v in data.items():
            o = pick(v, DATA_KEYS)
            if '答形' not in o and v.get('答え'):  # 答えそのものは入れず、答えの形だけ残す
                o['答形'] = '証明' if re.search('証明|示せ', v['答え']) else '値'
            d_out[k] = o
        p_out = {}
        for k, c in (cards.get('problems') or {}).items():
            o = pick(c, CARD_KEYS)
            if isinstance(o.get('指標'), dict):
                o['指標'] = pick(o['指標'], INDEX_KEYS)
            p_out[k] = o
        sources.append({'univ': univ, 'subject': subject, 'data': d_out, 'cards': {'problems': p_out, '組': cards.get('組') or []}})
        print(f'{univ} {subject}: {len(d_out)}問', file=sys.stderr)
    bundle = {'built': datetime.date.today().isoformat(), 'names': names, 'sources': sources}
    out_dir.mkdir(parents=True, exist_ok=True)
    enc_path = out_dir / 'texts.enc.json'
    pass_path = repo / PASS_FILE
    if pass_path.exists() and pass_path.read_text(encoding='utf-8').strip():
        texts = collect_texts(repo, [(s['univ'], s['subject']) for s in sources])
        enc_path.write_text(json.dumps(encrypt(texts, pass_path.read_text(encoding='utf-8')), separators=(',', ':')), encoding='utf-8')
        bundle['texts'] = enc_path.name
        print(f'{enc_path}  問題文 {len(texts)}年度ぶん  {enc_path.stat().st_size // 1024}KB', file=sys.stderr)
    elif enc_path.exists():
        enc_path.unlink()
    out = out_dir / 'data.json'
    out.write_text(json.dumps(bundle, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{out}  {out.stat().st_size // 1024}KB', file=sys.stderr)


def git_ref(repo):
    for ref in (f'origin/{TEXT_BRANCH}', TEXT_BRANCH):
        if subprocess.run(['git', '-C', str(repo), 'rev-parse', '--verify', '-q', ref], capture_output=True).returncode == 0:
            return ref
    return None


def collect_texts(repo, pairs):
    """{"一橋大|数学|2019": "問題文.md の中身", …}。main（作業フォルダ）を先に、なければブランチから"""
    texts = {}
    ref = git_ref(repo)
    if not ref:
        print(f'注意：ブランチ {TEXT_BRANCH} が見つからないので、main の問題文だけを入れます（git fetch origin {TEXT_BRANCH}）', file=sys.stderr)
    for univ, subject in pairs:
        folder = f'{univ}/{subject}/問題文'
        for f in sorted((repo / folder).glob('*.md')):
            if re.fullmatch(r'\d{4}', f.stem):
                texts[f'{univ}|{subject}|{f.stem}'] = f.read_text(encoding='utf-8')
        if not ref:
            continue
        names = subprocess.run(['git', '-C', str(repo), '-c', 'core.quotepath=off', 'ls-tree', '--name-only', f'{ref}:{folder}'],
                               capture_output=True, text=True).stdout.split()
        for name in names:
            m = re.fullmatch(r'(\d{4})\.md', name)
            k = f'{univ}|{subject}|{m.group(1)}' if m else None
            if k and k not in texts:
                texts[k] = subprocess.run(['git', '-C', str(repo), 'show', f'{ref}:{folder}/{name}'], capture_output=True, check=True).stdout.decode('utf-8')
    return texts


def norm_pass(p):
    # ページ側（share.js）と同じ：全角・半角をそろえ、前後の空白を消し、小文字にする
    return unicodedata.normalize('NFKC', p).strip().lower()


def encrypt(texts, passphrase):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    salt, iv = os.urandom(16), os.urandom(12)
    key = hashlib.pbkdf2_hmac('sha256', norm_pass(passphrase).encode('utf-8'), salt, ITER, 32)
    data = AESGCM(key).encrypt(iv, json.dumps(texts, ensure_ascii=False).encode('utf-8'), None)
    b64 = lambda b: base64.b64encode(b).decode('ascii')
    return {'alg': 'PBKDF2-SHA256/AES-GCM', 'iter': ITER, 'salt': b64(salt), 'iv': b64(iv), 'data': b64(data)}


if __name__ == '__main__':
    main()
