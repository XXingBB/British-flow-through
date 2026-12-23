#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""BFT 6 份词汇表 -> vocab_lists / vocab_source_items / vocab_words 的离线 ETL。
输出 .deploy/etl_out/vocab_items.jsonl 与 vocab_stats.json。
"""
import json
import re
import sys
from pathlib import Path

from pypdf import PdfReader
import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT.parent / '数据'
OUT_DIR = ROOT / '.deploy' / 'etl_out'

FILES = {
    'cet4_vocab': ('大学英语四级词汇带音标-乱序版.pdf', 'cet4', 4368),
    'cet6_vocab': ('大学英语六级词汇乱序版.pdf', 'cet6', 2078),
    'kaoyan_syllabus': ('考研英语大纲词汇考频表.pdf', 'kaoyan', 3988),
    'kaoyan_polysemy': ('考研英语熟词僻义表.pdf', 'kaoyan', 308),
    'kaoyan_keywords': ('考研英语考点词表.pdf', 'kaoyan', 1525),
    'kaoyan_phrases': ('考研英语词组短语表.pdf', 'kaoyan', 1066),
}


def clean(s):
    return re.sub(r'\s+', ' ', s or '').strip()


def parse_cet4(path):
    """四级：pdfplumber 表格（序号/单词/注音/释义）。"""
    out = []
    with pdfplumber.open(str(path)) as pdf:
        for pi, page in enumerate(pdf.pages):
            for tbl in (page.extract_tables() or []):
                for row in tbl:
                    if not row or not row[0]:
                        continue
                    no = str(row[0]).strip().replace(' ', '')
                    if not no.isdigit():
                        continue
                    word = clean(row[1]) if len(row) > 1 else ''
                    phonetic = clean(row[2]) if len(row) > 2 else ''
                    meaning = clean(row[3]) if len(row) > 3 else ''
                    if not word and len(out) > 0:
                        # numeric cell on separate row from word (page break)
                        continue
                    out.append({'row_no': int(no), 'word': word, 'phonetic': phonetic,
                                'pos': '', 'meaning': meaning, 'page': pi + 1,
                                'raw': ' | '.join(clean(x) for x in row)})
    return out


def parse_cet6(path):
    """六级：双栏密排。用 pdfplumber 词坐标按 x 分左右栏再按行拼。"""
    out = []
    pos_re = re.compile(r'(?i)(?:^|\s|\b)((?:ad|a|n|v|vt|vi|prep|conj|pron|num|aux|art)\.)')
    with pdfplumber.open(str(path)) as pdf:
        for pi, page in enumerate(pdf.pages):
            words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
            # group by line (top rounded)
            lines = {}
            for w in words:
                key = round(w['top'] / 3) * 3
                lines.setdefault(key, []).append(w)
            for key in sorted(lines):
                ws = sorted(lines[key], key=lambda x: x['x0'])
                mid = page.width / 2
                for side in (0, 1):
                    chunk = ' '.join(w['text'] for w in ws if (w['x0'] < mid) == (side == 0))
                    chunk = clean(chunk)
                    if not chunk:
                        continue
                    # only entries with a POS token
                    m = pos_re.search(chunk)
                    if not m:
                        continue
                    head = chunk[:m.start()].strip()
                    body = chunk[m.start():].strip()
                    if not re.match(r'^[A-Za-z][A-Za-z\-\' ]*$', head):
                        continue
                    out.append({'row_no': len(out) + 1, 'word': head, 'phonetic': '',
                                'pos': body.split()[0] if body else '', 'meaning': body,
                                'page': pi + 1, 'raw': chunk})
    return out


def parse_kaoyan(path, list_code):
    """考研四张表：pypdf 纯文本，每条以行首序号开始。"""
    text = '\n'.join((p.extract_text() or '') for p in PdfReader(str(path)).pages)
    lines = text.splitlines()
    out = []
    cur = None
    rx = re.compile(r'^\s*(\d{1,4})\s+(.+)$')
    for ln in lines:
        m = rx.match(ln)
        if m:
            if cur:
                out.append(cur)
            cur = {'row_no': int(m.group(1)), 'raw': ln.strip(), 'text': m.group(2).strip()}
        elif cur is not None and ln.strip():
            cur['text'] += ' ' + ln.strip()
    if cur:
        out.append(cur)
    for r in out:
        s = r['text']
        # 词条：以难度标记拆开（look for 简单/中等/困难）
        m = re.search(r'^(.*?)\s*(简单|中等|困难)\s*(.*)$', s)
        if m:
            r['word'] = clean(m.group(1)); r['difficulty'] = m.group(2); r['rest'] = m.group(3)
        else:
            r['word'] = ''
            r['difficulty'] = ''
            r['rest'] = s
        # 次数 / 套数 / 考点
        mm = re.search(r'(\d+)\s*(\d+套)', r.get('rest', ''))
        if mm:
            r['total_count'] = int(mm.group(1)); r['set_count'] = int(mm.group(2).rstrip('套')); r['rest'] = r['rest'][mm.end():].strip()
        mm = re.search(r'考\s*(\d+)', r.get('rest', ''))
        if mm: r['exam_point_count'] = int(mm.group(1)); r['rest'] = r['rest'][mm.end():].strip()
        # 去掉上标残留 / 取释义部分，保留足够原文本
        r['meaning'] = clean(r.get('rest', ''))[:1200]
    return out


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    all_items = []
    stats = {}
    for code, (fn, exam, expected) in FILES.items():
        path = DATA_DIR / fn
        print('parsing', code, fn, flush=True)
        try:
            if code == 'cet4_vocab': arr = parse_cet4(path)
            elif code == 'cet6_vocab': arr = parse_cet6(path)
            else: arr = parse_kaoyan(path, code)
        except Exception as e:
            print('ERROR', repr(e)); arr = []
        for i, r in enumerate(arr):
            it = {'list_code': code, 'exam_code': exam, 'row_no': r.get('row_no', i + 1),
                  'word': r.get('word', ''), 'phonetic': r.get('phonetic', ''),
                  'pos': r.get('pos', ''), 'meaning': r.get('meaning', ''),
                  'difficulty': r.get('difficulty', ''), 'total_count': r.get('total_count'),
                  'set_count': r.get('set_count'), 'exam_point_count': r.get('exam_point_count'),
                  'is_rare': 1 if code == 'kaoyan_polysemy' else 0,
                  'raw': (r.get('raw') or '')[:2000], 'page': r.get('page')}
            all_items.append(it)
        stats[code] = {'file': fn, 'expected': expected, 'parsed': len(arr),
                       'with_word': sum(1 for x in arr if x.get('word'))}
    with (OUT_DIR / 'vocab_items.jsonl').open('w', encoding='utf-8') as f:
        for it in all_items:
            f.write(json.dumps(it, ensure_ascii=False) + '\n')
    (OUT_DIR / 'vocab_stats.json').write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == '__main__':
    main()
