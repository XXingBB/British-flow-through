#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
extract_vocab.py — 把 data/sources 下 6 份 PDF 词表抽取为结构化 JSON。
输出: data/vocab/*.json + manifest.json + 顶层 _extract_report.txt
依赖: pypdf, pdfplumber
用法: python scripts/extract_vocab.py
"""
import os, re, json, unicodedata, datetime

import pdfplumber
from pypdf import PdfReader

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'data', 'sources')
OUT = os.path.join(ROOT, 'data', 'vocab')
os.makedirs(OUT, exist_ok=True)

CJK = re.compile(r'[\u4e00-\u9fff]')
DIFF = ('简单', '中等', '困难', '较难', '偏难', '难', '易', '中')
POS_RE = re.compile(r'([A-Za-z][A-Za-z\-\'’.]*?)\s*((?:vt|vi|v|ad|adv|adj|a|n|prep|conj|pron|num|int|aux|art|abbr)\.)')
POS_ONLY_RE = re.compile(r'^[a-z]{1,5}\.(&[a-z]{1,5}\.)*$')


def norm(s):
    if s is None:
        return ''
    s = unicodedata.normalize('NFKC', str(s))
    return s.replace('\u00ad', '').replace('\ufeff', '').strip()


def first_cjk(s):
    for i, ch in enumerate(s):
        if CJK.match(ch):
            return i
    return -1


def clean_word(w):
    w = norm(w)
    w = re.sub(r'^[\s\d]+', '', w)
    return w.strip(' .,;:：-—')


def split_freq_sets(digits):
    """把连在一起的 次数+套数 拆分，套数取 1..40。"""
    digits = digits.strip()
    if not digits.isdigit():
        return None, None
    if len(digits) >= 3:
        s2 = int(digits[-2:])
        if 1 <= s2 <= 40:
            return int(digits[:-2]), s2
    if len(digits) >= 2:
        s1 = int(digits[-1:])
        if 1 <= s1 <= 40:
            return int(digits[:-1]), s1
    return None, None


# ---------------- 通用表格行解析（考频类单栏表） ----------------
def is_diff(tok):
    return (tok in DIFF) or tok.endswith('难') or tok.endswith('易') or tok == '中等'


def detect_split(page, ws):
    """通过页面中部是否存在竖向空白槽判断双栏，返回分栏 x；单栏返回 None。"""
    W = int(page.width)
    cover = [False] * (W + 1)
    for w in ws:
        a = max(0, int(w['x0'])); b = min(W, int(w['x1']))
        for x in range(a, b + 1):
            cover[x] = True
    lo, hi = int(W * 0.40), int(W * 0.60)
    best_run = 0; best_center = None; run = 0
    for x in range(lo, hi + 1):
        if not cover[x]:
            run += 1
            if run > best_run:
                best_run = run; best_center = x - run / 2.0
        else:
            run = 0
    if best_run >= 12 and best_center is not None:
        return best_center
    return None


def rows_from_words(ws, ytol=6):
    ws = sorted(ws, key=lambda w: (round(w['top'], 1), w['x0']))
    rows = []
    for w in ws:
        if rows and abs(w['top'] - rows[-1]['top']) <= ytol:
            rows[-1]['words'].append(w)
        else:
            rows.append({'top': w['top'], 'words': [w]})
    for r in rows:
        r['words'].sort(key=lambda x: x['x0'])
    return rows


def parse_table_records(fname):
    items = []
    with pdfplumber.open(os.path.join(SRC, fname)) as pdf:
        for page in pdf.pages:
            base_ws = [w for w in page.extract_words(use_text_flow=False, keep_blank_chars=False)
                       if 20 < w['x0'] < page.width - 20 and w['top'] > 0]
            split = detect_split(page, base_ws)
            columns = [base_ws] if split is None else [
                [w for w in base_ws if w['x0'] < split],
                [w for w in base_ws if w['x0'] >= split],
            ]
            rows = []
            for col in columns:
                rows.extend(rows_from_words(col))
            for row in rows:
                texts = [norm(w['text']) for w in row['words']]
                texts = [t for t in texts if t]
                if not texts:
                    continue
                joined = ''.join(texts)
                if '难度' in joined or '释义' in joined and '序号' in joined:
                    continue
                if '出现' in joined and '个' in joined and '次' in joined:
                    continue
                if not texts[0].isdigit():
                    # 续行：附到上一个词条
                    if items:
                        if texts[0].startswith('相关'):
                            items[-1]['_related'] = (items[-1].get('_related', '') + ' ' + ' '.join(texts)).strip()
                        else:
                            items[-1]['meaning'] = (items[-1].get('meaning', '') + ' ' + ' '.join(texts)).strip()
                    continue
                # 新记录
                i = 0
                if texts[i].isdigit():
                    i += 1
                word_toks = []
                while i < len(texts) and not is_diff(texts[i]):
                    word_toks.append(texts[i]); i += 1
                if i >= len(texts):
                    continue
                word = clean_word(' '.join(word_toks))
                diff = texts[i]; i += 1
                typ = ''
                freq = sets = None
                kao = 0
                meaning_toks = []
                while i < len(texts):
                    t = texts[i]
                    if t in ('习语', '句型') and not typ:
                        typ = t; i += 1; continue
                    if freq is None and t.endswith('套'):
                        f, s = split_freq_sets(t[:-1])
                        if f is not None:
                            freq, sets = f, s; i += 1; continue
                    if freq is None and re.match(r'^\d+$', t):
                        freq = int(t); i += 1; continue
                    if re.match(r'^考\d+$', t) and kao == 0 and not meaning_toks:
                        kao = int(t[1:]); i += 1; continue
                    meaning_toks.append(t); i += 1
                meaning = ' '.join(meaning_toks).strip()
                if not word or not re.search(r'[A-Za-z]', word):
                    continue
                rec = {'word': word, 'difficulty': diff, 'meaning': meaning}
                if typ:
                    rec['type'] = typ
                if freq is not None:
                    rec['freq'] = freq
                if sets is not None:
                    rec['sets'] = sets
                if kao:
                    rec['examHits'] = kao
                items.append(rec)
    return items


# ---------------- CET4 ----------------
def parse_cet4():
    path = os.path.join(SRC, '大学英语四级词汇带音标-乱序版.pdf')
    items = []
    for page in PdfReader(path).pages:
        txt = page.extract_text() or ''
        for raw in txt.split('\n'):
            line = norm(raw)
            if not line:
                continue
            if line.startswith('序号') or '释义' in line[:6]:
                continue
            m = re.match(r'^(\d+)\s+(\S+)\s*(.*)$', line)
            if not m:
                # 续行
                if items and first_cjk(line) == 0:
                    items[-1]['meaning'] += line
                continue
            num, word, rest = m.groups()
            rest = rest.strip()
            toks = rest.split()
            j = next((k for k, tk in enumerate(toks) if CJK.search(tk)), -1)
            if j == -1:
                if items:
                    items[-1]['meaning'] += rest
                continue
            if j == 0:
                phon = ''
                meaning = ' '.join(toks)
            elif POS_ONLY_RE.match(toks[j - 1]):
                phon = ' '.join(toks[:j - 1])
                meaning = ' '.join(toks[j - 1:])
            else:
                phon = ' '.join(toks[:j])
                meaning = ' '.join(toks[j:])
            word = clean_word(word)
            if not word or not meaning:
                continue
            items.append({'word': word, 'phonetic': phon, 'meaning': meaning})
    return items


# ---------------- CET6 ----------------
def segment_cet6(line):
    text = norm(line)
    ms = list(POS_RE.finditer(text))
    res = []
    for i, m in enumerate(ms):
        word = clean_word(m.group(1))
        pos = m.group(2)
        start = m.end()
        end = ms[i + 1].start() if i + 1 < len(ms) else len(text)
        meaning = text[start:end].strip(' ;；,，')
        if word and re.search(r'[A-Za-z]', word) and meaning:
            res.append({'word': word, 'pos': pos, 'meaning': meaning})
    return res


def parse_cet6():
    path = os.path.join(SRC, '大学英语六级词汇乱序版.pdf')
    items = []
    for page in PdfReader(path).pages:
        txt = page.extract_text() or ''
        for raw in txt.split('\n'):
            line = norm(raw)
            if not line:
                continue
            items.extend(segment_cet6(line))
    return items


def dedupe(items):
    seen = {}
    for it in items:
        w = (it.get('word') or '').strip()
        if not w:
            continue
        k = w.lower()
        # 保留信息量更大（meaning 更长）的一条
        if k not in seen or len(it.get('meaning', '')) > len(seen[k].get('meaning', '')):
            seen[k] = it
    return list(seen.values())


def save(name, items):
    with open(os.path.join(OUT, name), 'w', encoding='utf-8') as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
    return len(items)


def main():
    report = {}

    cet4 = dedupe(parse_cet4())
    for i, it in enumerate(cet4, 1):
        it['id'] = f'cet4-{i:04d}'; it['exam'] = 'cet4'
    report['cet4'] = save('cet4.json', cet4)

    cet6 = dedupe(parse_cet6())
    for i, it in enumerate(cet6, 1):
        it['id'] = f'cet6-{i:04d}'; it['exam'] = 'cet6'
    report['cet6'] = save('cet6.json', cet6)

    syl = dedupe(parse_table_records('考研英语大纲词汇考频表.pdf'))
    for i, it in enumerate(syl, 1):
        it['id'] = f'ky-{i:04d}'; it['exam'] = 'kaoyan'; it['table'] = 'syllabus'
    report['kaoyan_syllabus'] = save('kaoyan_syllabus.json', syl)

    poly = dedupe(parse_table_records('考研英语熟词僻义表.pdf'))
    for i, it in enumerate(poly, 1):
        it['id'] = f'kyp-{i:04d}'; it['exam'] = 'kaoyan'; it['table'] = 'polysemy'
    report['kaoyan_polysemy'] = save('kaoyan_polysemy.json', poly)

    key = dedupe(parse_table_records('考研英语考点词表.pdf'))
    for i, it in enumerate(key, 1):
        it['id'] = f'kyk-{i:04d}'; it['exam'] = 'kaoyan'; it['table'] = 'keywords'
    report['kaoyan_keywords'] = save('kaoyan_keywords.json', key)

    phr = dedupe(parse_table_records('考研英语词组短语表.pdf'))
    for i, it in enumerate(phr, 1):
        it['id'] = f'kyp-p{i:04d}'; it['exam'] = 'kaoyan'; it['table'] = 'phrases'
    report['kaoyan_phrases'] = save('kaoyan_phrases.json', phr)

    report['generatedAt'] = datetime.datetime.now().isoformat(timespec='seconds')
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    lines = ['=== VOCAB EXTRACT REPORT ===']
    for k, v in report.items():
        lines.append(f'{k}: {v}')
    for label, arr in [('cet4', cet4), ('cet6', cet6), ('syllabus', syl),
                       ('polysemy', poly), ('keywords', key), ('phrases', phr)]:
        lines.append(f'\n--- {label} sample ---')
        for it in arr[:4]:
            lines.append(json.dumps(it, ensure_ascii=False))
    with open(os.path.join(ROOT, 'data', '_extract_report.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))
    print(' | '.join(f'{k}={v}' for k, v in report.items() if isinstance(v, int)))


if __name__ == '__main__':
    main()
