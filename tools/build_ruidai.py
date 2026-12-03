#!/usr/bin/env python3
"""類題検索モード（ほかの人に配る用）のデータ ruidai/data.json を作る。

使い方（kakomon-app のフォルダで）:
    python3 tools/build_ruidai.py <過去問リポジトリ（b4-kakomon）のパス> [出力先]

<大学>/<科目>/分析データ/ の data.json・類題カード.json と、本質分類.md を読み、
分析と類題に使う項目だけを残して1つのファイルにまとめる。
問題文・答え・PDF・演習の記録は入れない（このファイルは公開される）。
"""
import datetime
import json
import pathlib
import re
import sys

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
    out = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path(__file__).resolve().parent.parent / 'ruidai' / 'data.json'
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
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(bundle, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{out}  {out.stat().st_size // 1024}KB', file=sys.stderr)


if __name__ == '__main__':
    main()
