#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""BFT 真题 PDF 离线 ETL：真题卷 -> source_documents/exam_papers/question_groups/questions。

用法:
  python scripts/etl/parse_exam_data.py --sample
  python scripts/etl/parse_exam_data.py --all
输出: .deploy/etl_out/{sources.json,papers.jsonl,quality_report.json,etl_summary.json}
"""
import argparse
import bisect
from concurrent.futures import ProcessPoolExecutor
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
from pathlib import Path

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[2]
WORKSPACE = ROOT.parent
DATA_DIR = WORKSPACE / '数据'
MANIFEST_DIR = WORKSPACE / 'ego-cet4'
OUT_DIR = ROOT / '.deploy' / 'etl_out'

CET_POINT = {
    'listening_a': 7.1, 'listening_b': 7.1, 'listening_c': 14.2,
    'reading_a': 3.55, 'reading_b': 7.1, 'reading_c': 14.2,
    'writing': 106.5, 'translation': 106.5,
}

OPT_RE = re.compile(r'(?m)^[ \t]*(?:([A-H])\)|\[\s*([A-H])\s*\])[ \t]*')
QNUM_RE = re.compile(r'(?m)^[ \t]*(\d{1,2})\.[ \t]*')
PART_RE = re.compile(r'(?m)^[ \t]*Part[ \t]+(IV|III|II|I)\b[^\n]*$')
SECTION_RE = re.compile(r'(?m)^[ \t]*Section[ \t]+([ABC])[ \t]*$')
CET_QGROUP_RE = re.compile(r'(?m)^[ \t]*Questions?[ \t]+(\d+)[ \t]+(?:and|to)[ \t]+(\d+)[ \t]+are[ \t]+based[ \t]+on[^\n]*')
CET_PASSAGE_RE = re.compile(r'(?m)^[ \t]*Questions?[ \t]+(\d+)[ \t]+(?:to|and)[ \t]+(\d+)[ \t]+are[ \t]+based[ \t]+on[^\n]*')
ANS_RE = re.compile(r'【答案】[ \t]*(?:\[\s*([A-O])\s*\]|([A-O]))(?:\s*[（(]([^）)]+)[）)])?')
KAO_SECTION_RE = re.compile(r'(?m)^[ \t]*Section[ \t]+(I|II|III|IV)\b[^\n]*$')
KAO_PART_RE = re.compile(r'(?m)^[ \t]*Part[ \t]+([ABC])[ \t]*$')
KAO_TEXT_RE = re.compile(r'(?m)^[ \t]*Text[ \t]+([1-4])[ \t]*$')


def clean_page(raw: str) -> str:
    s = unicodedata.normalize('NFKC', raw or '')
    out = []
    for line in s.splitlines():
        t = line.strip()
        if any(k in t for k in (
            '懒笔记资料站', '懒笔记刷题站', 'lazynote.cn', 'english-exam.lazynote.cn',
            '录音原声不在纸面', '手机或电脑打开下方地址', '去懒笔记',
        )):
            continue
        if re.fullmatch(r'\d+[ \t]*/[ \t]*\d+', t):
            continue
        out.append(line.rstrip())
    return '\n'.join(out).strip('\n')


class Doc:
    def __init__(self, pages):
        self.pages = pages
        self.text = '\n'.join(pages)
        self.starts = []
        pos = 0
        for p in pages:
            self.starts.append(pos)
            pos += len(p) + 1

    def page_for(self, offset):
        i = bisect.bisect_right(self.starts, max(0, offset)) - 1
        return i + 1 if i >= 0 else 1


def read_pdf(path: Path, layout: bool) -> Doc:
    r = PdfReader(str(path))
    pages = []
    for pg in r.pages:
        try:
            t = pg.extract_text(extraction_mode='layout') if layout else pg.extract_text()
        except Exception:
            t = ''
        pages.append(clean_page(t or ''))
    return Doc(pages)


def collapse(s: str) -> str:
    return re.sub(r'\s+', ' ', (s or '')).strip()


def parse_meta(name: str):
    m = re.match(r'^(英语四级|英语六级)(\d{4})年(\d{1,2})月第(\d+)套真题(及答案解析)?（整卷）\.pdf$', name)
    if m:
        exam = 'cet4' if m.group(1) == '英语四级' else 'cet6'
        y, mo, sn = int(m.group(2)), int(m.group(3)), int(m.group(4))
        role = 'answer' if m.group(5) else 'paper'
        pid = f'{exam}-{y}-{mo:02d}-{sn}'
        return dict(exam_code=exam, year=y, month=mo, set_no=sn, doc_role=role, paper_id=pid,
                    doc_id=f'{pid}-{role}')
    m = re.match(r'^考研英语([一二])(\d{4})年真题(及答案解析)?（整卷）\.pdf$', name)
    if m:
        exam = 'kaoyan1' if m.group(1) == '一' else 'kaoyan2'
        y = int(m.group(2)); role = 'answer' if m.group(3) else 'paper'
        pid = f'{exam}-{y}'
        return dict(exam_code=exam, year=y, month=None, set_no=None, doc_role=role, paper_id=pid,
                    doc_id=f'{pid}-{role}')
    m = re.match(r'^考研英语（旧）(\d{4})年真题(及答案解析)?（整卷）\.pdf$', name)
    if m:
        y = int(m.group(1)); role = 'answer' if m.group(2) else 'paper'
        pid = f'kaoyan_old-{y}'
        return dict(exam_code='kaoyan_old', year=y, month=None, set_no=None, doc_role=role, paper_id=pid,
                    doc_id=f'{pid}-{role}')
    return None


def load_manifests():
    mapping = {}
    for name in ('download-manifest.json', 'download-manifest-2.json', 'download-manifest-3.json'):
        p = MANIFEST_DIR / name
        if not p.exists():
            continue
        try:
            data = json.loads(p.read_text(encoding='utf-8'))
        except Exception:
            continue
        for it in data.get('items', []):
            fn = it.get('file')
            if fn:
                mapping[fn] = {'href': it.get('href'), 'group': it.get('group') or ''}
    return mapping


def split_numbered_blocks(text: str, qnums):
    """Return {qno: (block_text, abs_start)} using first matching line for each qno."""
    qset = set(int(x) for x in qnums)
    ms = []
    seen = set()
    for m in QNUM_RE.finditer(text):
        n = int(m.group(1))
        if n in qset and n not in seen:
            seen.add(n)
            ms.append((m.start(), n, m.end()))
    ms.sort()
    out = {}
    for i, (s, n, e) in enumerate(ms):
        end = ms[i + 1][0] if i + 1 < len(ms) else len(text)
        out[n] = (text[s:end], s)
    return out


def parse_block(block: str):
    m = re.match(r'^[ \t]*\d{1,2}\.[ \t]*', block)
    body = block[m.end():] if m else block
    body = body.strip()
    oms = list(OPT_RE.finditer(body))
    if oms:
        stem = collapse(body[:oms[0].start()])
        opts = []
        for i, om in enumerate(oms):
            end = oms[i + 1].start() if i + 1 < len(oms) else len(body)
            key = om.group(1) or om.group(2)
            txt = collapse(body[om.end():end])
            opts.append({'key': key, 'text': txt})
        return stem, opts
    return collapse(body), []


def find_blank_context(material: str, qno: int) -> str:
    for m in re.finditer(r'(?<!\d)' + str(qno) + r'(?!\d)', material):
        s = max(0, m.start() - 140)
        e = min(len(material), m.end() + 140)
        frag = collapse(material[s:e])
        if frag:
            return frag
    return f'选词填空第 {qno} 空'


def make_group(paper_id, seq, part_code, section_code, group_type, source_document_id, title,
               material_text, page_from=None, page_to=None, **extra):
    g = {
        'id': f'{paper_id}-g{seq:02d}',
        'paper_id': paper_id,
        'source_document_id': source_document_id,
        'part_code': part_code,
        'section_code': section_code,
        'group_type': group_type,
        'seq': seq,
        'title': title,
        'material_text': material_text or '',
        'material_lang': 'en',
        'word_bank_json': None,
        'transcript_text': None,
        'audio_status': 'missing',
        'audio_url': None,
        'page_from': page_from,
        'page_to': page_to,
        'sub_type': extra.get('sub_type'),
        'required_context': 1 if extra.get('required_context', True) else 0,
        'review_status': 'draft',
        'content_hash': None,
    }
    return g


def make_question(paper_id, qid, group_id, source_document_id, qno, task_no, ord_no, qtype, stem,
                  options, points, part_code, section_code, page, answer_key=None,
                  sub_type=None, review_status='draft'):
    return {
        'id': qid,
        'group_id': group_id,
        'paper_id': paper_id,
        'source_document_id': source_document_id,
        'question_no': qno,
        'task_no': task_no,
        'ord': ord_no,
        'qtype': qtype,
        'sub_type': sub_type,
        'stem': stem,
        'options_json': json.dumps(options, ensure_ascii=False),
        'answer_key': answer_key,
        'answer_text': None,
        'answer_explained': None,
        'analysis_json': None,
        'analysis_raw': None,
        'points': points,
        'difficulty': None,
        'tags_json': json.dumps([part_code, section_code], ensure_ascii=False),
        'source_page': page,
        'content_hash': None,
        'review_status': review_status,
    }


def parse_cet_paper(doc: Doc, meta: dict, answers: list):
    text = doc.text
    pid = meta['paper_id']
    exam = meta['exam_code']
    groups = []
    questions = []
    errors = []
    seq = {'n': 0}

    def add_group(*args, **kw):
        seq['n'] += 1
        g = make_group(pid, seq['n'], *args, **kw)
        groups.append(g)
        return g

    part_matches = list(PART_RE.finditer(text))
    part_spans = {}
    for i, m in enumerate(part_matches):
        end = part_matches[i + 1].start() if i + 1 < len(part_matches) else len(text)
        part_spans[m.group(1)] = (m.end(), end, m.start())

    # Part I Writing
    if 'I' in part_spans:
        s, e, _ = part_spans['I']
        body = collapse(text[s:e])
        g = add_group('I', 'writing', 'writing', meta['doc_id'], 'Writing',
                      body, doc.page_for(s), doc.page_for(e))
        questions.append(make_question(pid, f'{pid}-t-writing', g['id'], meta['doc_id'], None,
                                       'writing', 1, 'writing', body, [], CET_POINT['writing'],
                                       'I', 'writing', doc.page_for(s)))
    else:
        errors.append('missing Part I Writing')

    def sections_of(part_key):
        if part_key not in part_spans:
            return []
        s, e, _ = part_spans[part_key]
        raw = text[s:e]
        ms = list(SECTION_RE.finditer(raw))
        out = []
        for i, m in enumerate(ms):
            sec = m.group(1)
            end = ms[i + 1].start() if i + 1 < len(ms) else len(raw)
            out.append((sec, s + m.start(), s + end, s + m.end()))
        return out

    # Part II Listening
    for sec, sec_abs_start, sec_abs_end, sec_body_start in sections_of('II'):
        sec_code = f'listening_{sec.lower()}'
        body = text[sec_body_start:sec_abs_end]
        headers = list(CET_QGROUP_RE.finditer(body))
        if not headers:
            errors.append(f'{sec_code}: no group header')
            continue
        for i, hm in enumerate(headers):
            q1, q2 = int(hm.group(1)), int(hm.group(2))
            g_end = headers[i + 1].start() if i + 1 < len(headers) else len(body)
            content = body[hm.end():g_end]
            blocks = split_numbered_blocks(content, range(q1, q2 + 1))
            gid = add_group('II', sec_code, 'listening_block', meta['doc_id'],
                            collapse(hm.group(0)), '', doc.page_for(sec_body_start + hm.start()),
                            doc.page_for(sec_body_start + g_end))['id']
            for qno in range(q1, q2 + 1):
                if qno not in blocks:
                    errors.append(f'{sec_code}: missing q{qno}')
                    continue
                block, off = blocks[qno]
                stem, opts = parse_block(block)
                q = make_question(pid, f'{pid}-q{qno}', gid, meta['doc_id'], qno, None,
                                  qno, 'listening_single_choice', stem, opts,
                                  CET_POINT[sec_code], 'II', sec_code,
                                  doc.page_for(sec_body_start + hm.end() + off))
                questions.append(q)

    # Part III Reading
    secs = {s[0]: s for s in sections_of('III')}

    # Section A banked cloze
    if 'A' in secs:
        sec, abs_s, abs_e, bs = secs['A']
        body = text[bs:abs_e]
        bank = []
        seen = {}
        for m in re.finditer(r'(?<![A-Za-z])([A-O])\)[ \t]+([A-Za-z][A-Za-z\'\-]*)', body):
            seen[m.group(1)] = {'key': m.group(1), 'text': m.group(2)}
        bank = [seen[k] for k in sorted(seen)]
        # material is before first word-bank token line; easier: whole section (still readable)
        g = add_group('III', 'reading_a', 'banked_cloze', meta['doc_id'],
                      'Section A 选词填空', body, doc.page_for(bs), doc.page_for(abs_e))
        g['word_bank_json'] = json.dumps(bank, ensure_ascii=False)
        if len(bank) != 15:
            errors.append(f'reading_a: word_bank={len(bank)}')
        for qno in range(26, 36):
            stem = find_blank_context(body, qno)
            q = make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno, None,
                              qno, 'banked_cloze', stem, bank, CET_POINT['reading_a'],
                              'III', 'reading_a', doc.page_for(bs), sub_type='banked_cloze')
            questions.append(q)

    # Section B matching
    if 'B' in secs:
        sec, abs_s, abs_e, bs = secs['B']
        body = text[bs:abs_e]
        blocks = split_numbered_blocks(body, range(36, 46))
        first_off = min((v[1] for v in blocks.values()), default=None)
        material = body[:first_off] if first_off is not None else body
        g = add_group('III', 'reading_b', 'matching', meta['doc_id'],
                      'Section B 长篇阅读', material, doc.page_for(bs),
                      doc.page_for(bs + (first_off or len(body))))
        for qno in range(36, 46):
            if qno not in blocks:
                errors.append(f'reading_b: missing q{qno}')
                continue
            block, off = blocks[qno]
            stem, opts = parse_block(block)
            q = make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno, None,
                              qno, 'matching', stem, opts, CET_POINT['reading_b'],
                              'III', 'reading_b', doc.page_for(bs + off))
            questions.append(q)

    # Section C reading passages
    if 'C' in secs:
        sec, abs_s, abs_e, bs = secs['C']
        body = text[bs:abs_e]
        headers = list(CET_PASSAGE_RE.finditer(body))
        if not headers:
            errors.append('reading_c: no passage header')
        for i, hm in enumerate(headers):
            q1, q2 = int(hm.group(1)), int(hm.group(2))
            end = headers[i + 1].start() if i + 1 < len(headers) else len(body)
            content = body[hm.end():end]
            blocks = split_numbered_blocks(content, range(q1, q2 + 1))
            first_off = min((v[1] for v in blocks.values()), default=None)
            material = content[:first_off] if first_off is not None else content
            g = add_group('III', 'reading_c', 'reading_passage', meta['doc_id'],
                          f'Section C Passage (Q{q1}-{q2})', collapse(material)[:20000],
                          doc.page_for(bs + hm.end()),
                          doc.page_for(bs + hm.end() + len(content)))
            for qno in range(q1, q2 + 1):
                if qno not in blocks:
                    errors.append(f'reading_c: missing q{qno}')
                    continue
                block, off = blocks[qno]
                stem, opts = parse_block(block)
                q = make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno, None,
                                  qno, 'single_choice', stem, opts, CET_POINT['reading_c'],
                                  'III', 'reading_c', doc.page_for(bs + hm.end() + off))
                questions.append(q)

    # Part IV Translation
    if 'IV' in part_spans:
        s, e, _ = part_spans['IV']
        body = text[s:e].strip()
        g = add_group('IV', 'translation', 'translation', meta['doc_id'],
                      'Part IV Translation', body, doc.page_for(s), doc.page_for(e))
        questions.append(make_question(pid, f'{pid}-t-translation', g['id'], meta['doc_id'],
                                       None, 'translation', 1, 'translation', body, [],
                                       CET_POINT['translation'], 'IV', 'translation',
                                       doc.page_for(s)))
    else:
        errors.append('missing Part IV Translation')

    # Attach answers by sequence (answers are ordered 1..55 for CET)
    apply_answers(questions, answers, errors)

    return {'paper_id': pid, 'exam_code': exam, 'year': meta['year'], 'month': meta['month'],
            'set_no': meta['set_no'], 'title': meta.get('title') or pid,
            'duration_min': 125 if exam in ('cet4', 'cet6') else 180,
            'total_score': 710 if exam in ('cet4', 'cet6') else 100,
            'paper_document_id': f'{pid}-paper', 'answer_document_id': f'{pid}-answer',
            'groups': groups, 'questions': questions, 'errors': errors}


def apply_answers(questions, answers, errors):
    """answers: list of {letter, qtype, raw, index} in seq order for numbered objective questions."""
    if not answers:
        return
    by_no = {q['question_no']: q for q in questions if q.get('question_no') is not None}
    unmapped = 0
    for i, a in enumerate(answers):
        qno = i + 1
        q = by_no.get(qno)
        if not q:
            # try next free objective question
            unmapped += 1
            continue
        if q['qtype'] in ('writing', 'translation'):
            continue
        q['answer_key'] = a.get('letter')
        q['analysis_raw'] = (a.get('raw') or '')[:6000]
        if a.get('qtype'):
            q['analysis_json'] = json.dumps({'questionType': a.get('qtype')}, ensure_ascii=False)
    # 缺答案由调用方按题号统计（Kaoyan Part B 等可能由答案文件的其它格式补全）


def parse_answers(doc: Doc, meta: dict):
    text = doc.text
    ms = list(ANS_RE.finditer(text))
    answers = []
    for i, m in enumerate(ms):
        letter = m.group(1) or m.group(2)
        typ = m.group(3)
        end = ms[i + 1].start() if i + 1 < len(ms) else len(text)
        answers.append({'letter': letter, 'qtype': typ, 'raw': text[m.start():end],
                        'index': i + 1})
    extra = []
    # Kaoyan English I Part B sorting: e.g. "41. 正确段 D"
    if meta['exam_code'] in ('kaoyan1', 'kaoyan_old'):
        for m in re.finditer(r'(?m)^[ \t]*(\d{2})\.[ \t]*正确段[ \t]*([A-H])', text):
            extra.append((int(m.group(1)), m.group(2), m.group(0)))
    return {'answers': answers, 'extra': extra, 'pages': len(doc.pages), 'chars': len(text)}


def parse_kaoyan_paper(doc: Doc, meta: dict, answer_data: dict):
    text = doc.text
    pid = meta['paper_id']
    exam = meta['exam_code']
    groups = []
    questions = []
    errors = []
    seq = {'n': 0}

    def add_group(*args, **kw):
        seq['n'] += 1
        g = make_group(pid, seq['n'], *args, **kw)
        groups.append(g)
        return g

    sec_matches = list(KAO_SECTION_RE.finditer(text))
    # Find section span by label
    sec_spans = {}
    for i, m in enumerate(sec_matches):
        end = sec_matches[i + 1].start() if i + 1 < len(sec_matches) else len(text)
        sec_spans[m.group(1)] = (m.end(), end, m.start())

    def add_num_questions(gid, base_abs, body, qnums, qtype, points, part_code, section_code):
        blocks = split_numbered_blocks(body, qnums)
        first_off = min((v[1] for v in blocks.values()), default=None)
        for qno in qnums:
            if qno not in blocks:
                errors.append(f'{section_code}: missing q{qno}')
                continue
            block, off = blocks[qno]
            stem, opts = parse_block(block)
            if qno in (51, 52) or qtype == 'writing':
                q = make_question(pid, f'{pid}-q{qno}', gid, meta['doc_id'], qno,
                                  f'writing_{"a" if qno == qnums[0] else "b"}',
                                  qno, qtype, stem, opts, points, part_code, section_code,
                                  doc.page_for(base_abs + off))
            else:
                q = make_question(pid, f'{pid}-q{qno}', gid, meta['doc_id'], qno, None,
                                  qno, qtype, stem, opts, points, part_code, section_code,
                                  doc.page_for(base_abs + off))
            questions.append(q)
        return blocks, first_off

    # Section I Use of English
    if 'I' in sec_spans:
        s, e, hpos = sec_spans['I']
        body = text[s:e]
        blocks = split_numbered_blocks(body, range(1, 21))
        first_off = min((v[1] for v in blocks.values()), default=None)
        material = body[:first_off] if first_off is not None else body
        g = add_group('I', 'use_of_english', 'use_of_english', meta['doc_id'],
                      'Use of English', material, doc.page_for(s), doc.page_for(e))
        for qno in range(1, 21):
            if qno not in blocks:
                errors.append(f'use_of_english: missing q{qno}')
                continue
            block, off = blocks[qno]
            stem, opts = parse_block(block)
            # the "stem" for a cloze item is just the option set; keep blank index as stem
            questions.append(make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno,
                                          None, qno, 'single_choice', f'第 {qno} 空', opts,
                                          0.5, 'I', 'use_of_english', doc.page_for(s + off)))
    else:
        errors.append('missing Section I')

    # Section II Reading Comprehension
    if 'II' in sec_spans:
        s, e, hpos = sec_spans['II']
        sec_text = text[s:e]
        part_ms = list(KAO_PART_RE.finditer(sec_text))
        part_spans = {}
        for i, m in enumerate(part_ms):
            end = part_ms[i + 1].start() if i + 1 < len(part_ms) else len(sec_text)
            part_spans[m.group(1)] = (m.end(), end, m.start())

        # Part A: four texts, questions 21-40 (5 per text)
        if 'A' in part_spans:
            ps, pe, _ = part_spans['A']
            pbody = sec_text[ps:pe]
            text_ms = list(KAO_TEXT_RE.finditer(pbody))
            if text_ms:
                for i, tm in enumerate(text_ms):
                    end = text_ms[i + 1].start() if i + 1 < len(text_ms) else len(pbody)
                    tcontent = pbody[tm.end():end]
                    qstart = 21 + i * 5
                    qnums = range(qstart, qstart + 5)
                    blocks = split_numbered_blocks(tcontent, qnums)
                    first_off = min((v[1] for v in blocks.values()), default=None)
                    material = tcontent[:first_off] if first_off is not None else tcontent
                    g = add_group('II', 'reading_a', 'reading_passage', meta['doc_id'],
                                  f'Text {i+1}', material, doc.page_for(s + ps + tm.end()),
                                  doc.page_for(s + ps + end))
                    for qno in qnums:
                        if qno not in blocks:
                            errors.append(f'reading_a: missing q{qno}')
                            continue
                        block, off = blocks[qno]
                        stem, opts = parse_block(block)
                        questions.append(make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno,
                                                      None, qno, 'single_choice', stem, opts, 2.0,
                                                      'II', 'reading_a', doc.page_for(s + ps + tm.end() + off)))
            else:
                # fallback: one group for all part A
                blocks = split_numbered_blocks(pbody, range(21, 41))
                first_off = min((v[1] for v in blocks.values()), default=None)
                g = add_group('II', 'reading_a', 'reading_passage', meta['doc_id'],
                              'Reading Part A', pbody[:first_off] if first_off is not None else pbody,
                              doc.page_for(s + ps), doc.page_for(s + pe))
                for qno in range(21, 41):
                    if qno not in blocks:
                        errors.append(f'reading_a: missing q{qno}')
                        continue
                    block, off = blocks[qno]
                    stem, opts = parse_block(block)
                    questions.append(make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno,
                                                  None, qno, 'single_choice', stem, opts, 2.0,
                                                  'II', 'reading_a', doc.page_for(s + ps + off)))
        else:
            errors.append('missing Reading Part A')

        # Part B: 41-45
        if 'B' in part_spans:
            ps, pe, _ = part_spans['B']
            pbody = sec_text[ps:pe]
            paren = list(re.finditer(r'\((\d{2})\)[ \t]*([^\n]*)', pbody))
            qstems = {int(m.group(1)): collapse(m.group(2)) for m in paren if 41 <= int(m.group(1)) <= 45}
            blocks = split_numbered_blocks(pbody, range(41, 46))
            first_off = min((v[1] for v in blocks.values()), default=None)
            material = pbody[:first_off] if first_off is not None else pbody
            g = add_group('II', 'reading_b', 'new_type', meta['doc_id'],
                          'Reading Part B', material, doc.page_for(s + ps), doc.page_for(s + pe))
            for qno in range(41, 46):
                if qno in blocks:
                    stem, opts = parse_block(blocks[qno][0])
                    page = doc.page_for(s + ps + blocks[qno][1])
                elif qno in qstems and qstems[qno]:
                    stem, opts = qstems[qno], []
                    page = doc.page_for(s + ps)
                else:
                    stem, opts = f'Part B 第 {qno} 题', []
                    page = doc.page_for(s + ps)
                questions.append(make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno,
                                              None, qno, 'matching', stem, opts, 2.0,
                                              'II', 'reading_b', page))
        else:
            errors.append('missing Reading Part B')

        # Part C: English I/old translation sentences 46-50
        if 'C' in part_spans:
            ps, pe, _ = part_spans['C']
            pbody = sec_text[ps:pe]
            marks = list(re.finditer(r'\((\d{2})\)', pbody))
            g = add_group('II', 'reading_c', 'translation', meta['doc_id'],
                          'Reading Part C 翻译', pbody, doc.page_for(s + ps), doc.page_for(s + pe))
            for i, mm in enumerate(marks):
                qno = int(mm.group(1))
                if not (46 <= qno <= 50):
                    continue
                end = marks[i + 1].start() if i + 1 < len(marks) else len(pbody)
                seg = collapse(pbody[mm.start():end])[:1000]
                questions.append(make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno,
                                              None, qno, 'translation', seg, [], 2.0,
                                              'II', 'reading_c', doc.page_for(s + ps + mm.start())))
            if not any(qno in [q['question_no'] for q in questions] for qno in range(46, 51)):
                errors.append('reading_c: no (46)-(50) markers')

    # English II Translation section (III)
    if exam == 'kaoyan2' and 'III' in sec_spans:
        s, e, _ = sec_spans['III']
        body = text[s:e].strip()
        blocks = split_numbered_blocks(body, range(46, 49))
        g = add_group('III', 'translation', 'translation', meta['doc_id'],
                      'Translation', body, doc.page_for(s), doc.page_for(e))
        for qno in range(46, 49):
            if qno not in blocks:
                errors.append(f'translation: missing q{qno}')
                continue
            block, off = blocks[qno]
            stem, opts = parse_block(block)
            questions.append(make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno,
                                          'translation' if qno == 46 else f'writing_{"a" if qno == 47 else "b"}',
                                          qno, 'translation' if qno == 46 else 'writing', stem, opts,
                                          15.0 if qno == 46 else (10.0 if qno == 47 else 15.0),
                                          'III' if qno == 46 else 'IV',
                                          'translation' if qno == 46 else 'writing',
                                          doc.page_for(s + off)))

    # Writing section(s)
    def parse_writing_section(sec_label):
        if sec_label not in sec_spans:
            return
        s, e, _ = sec_spans[sec_label]
        body = text[s:e]
        # English II already handled q47/48 as writing above; skip duplicates there
        qnums = range(51, 53) if exam in ('kaoyan1', 'kaoyan_old') else range(47, 49)
        blocks = split_numbered_blocks(body, qnums)
        has_q = [q for q in questions if q['question_no'] in qnums and q['qtype'] == 'writing']
        if has_q and exam == 'kaoyan2':
            return
        g = add_group(sec_label, 'writing', 'writing', meta['doc_id'], 'Writing', body,
                      doc.page_for(s), doc.page_for(e))
        for qno in qnums:
            if qno not in blocks:
                errors.append(f'writing: missing q{qno}')
                continue
            block, off = blocks[qno]
            stem, opts = parse_block(block)
            pts = 10 if qno == qnums[0] else 20
            questions.append(make_question(pid, f'{pid}-q{qno}', g['id'], meta['doc_id'], qno,
                                          f'writing_{"a" if qno == qnums[0] else "b"}', qno,
                                          'writing', stem, opts, pts, sec_label, 'writing',
                                          doc.page_for(s + off)))

    if exam in ('kaoyan1', 'kaoyan_old'):
        parse_writing_section('III')
    else:
        parse_writing_section('IV')

    # Answers
    apply_answers(questions, answer_data.get('answers', []), errors)
    # Kaoyan I Part B extra "41. 正确段 D"
    for qno, letter, raw in answer_data.get('extra', []):
        q = next((x for x in questions if x['question_no'] == qno), None)
        if q and qno not in (46, 47, 48):
            q['answer_key'] = letter
            q['analysis_raw'] = raw

    return {'paper_id': pid, 'exam_code': exam, 'year': meta['year'], 'month': meta['month'],
            'set_no': meta['set_no'], 'title': meta.get('title') or pid,
            'duration_min': 180, 'total_score': 100,
            'paper_document_id': f'{pid}-paper', 'answer_document_id': f'{pid}-answer',
            'groups': groups, 'questions': questions, 'errors': errors}


def process_document(path: Path, is_answer: bool):
    meta = parse_meta(path.name)
    if not meta:
        return None
    st = path.stat()
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    info = {
        'meta': meta,
        'file_path': str(path),
        'file_name': path.name,
        'file_sha256': h.hexdigest(),
        'bytes': st.st_size,
        'error': None,
        'page_count': None,
    }
    try:
        if is_answer:
            doc = read_pdf(path, layout=False)
            info['page_count'] = len(doc.pages)
            ad = parse_answers(doc, meta)
            info['answer_data'] = ad
            info['text_chars'] = ad['chars']
        else:
            doc = read_pdf(path, layout=True)
            info['page_count'] = len(doc.pages)
            info['doc_obj'] = doc
            info['text_chars'] = len(doc.text)
    except Exception as e:
        info['error'] = repr(e)
    return info


def expected_summary(paper):
    exam = paper['exam_code']
    qs = paper['questions']
    objective = sum(1 for q in qs if q['qtype'] not in ('writing', 'translation'))
    missing_answer = sum(1 for q in qs if q['qtype'] not in ('writing', 'translation') and not q.get('answer_key'))
    return {'questions': len(qs), 'objective': objective, 'missing_answer': missing_answer,
            'groups': len(paper['groups']), 'errors': paper.get('errors', [])}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sample', action='store_true')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--workers', type=int, default=4)
    ap.add_argument('--out', default=str(OUT_DIR))
    args = ap.parse_args()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    files = sorted(DATA_DIR.glob('*.pdf'))
    exam_files = []
    for p in files:
        if p.name in ('大学英语四级词汇带音标-乱序版.pdf', '大学英语六级词汇乱序版.pdf',
                      '考研英语大纲词汇考频表.pdf', '考研英语熟词僻义表.pdf',
                      '考研英语考点词表.pdf', '考研英语词组短语表.pdf'):
            continue
        m = parse_meta(p.name)
        if m:
            exam_files.append((p, m))
    if args.sample:
        # pick 2025 CET4 pair + 2025 Kaoyan1 pair
        wanted = {'cet4-2025-12-01', 'cet4-2025-12-1', 'kaoyan1-2025'}
        sample = [x for x in exam_files if x[1]['paper_id'] in wanted]
        exam_files = sample
    if args.limit:
        exam_files = exam_files[:args.limit]

    manifests = load_manifests()
    answers = {}
    answer_docs = {}
    paper_docs = []
    sources = []
    errors = []
    t0 = time.time()
    if args.workers > 1:
        with ProcessPoolExecutor(max_workers=args.workers) as ex:
            infos = list(ex.map(process_document, [p for p, m in exam_files],
                                [m['doc_role'] == 'answer' for p, m in exam_files]))
    else:
        infos = [process_document(p, m['doc_role'] == 'answer') for p, m in exam_files]
    for (p, m), info in zip(exam_files, infos):
        is_ans = m['doc_role'] == 'answer'
        print(f'[{len(sources)+1}/{len(exam_files)}] {m["doc_id"]} ...', flush=True)
        if not info:
            continue
        meta = info['meta']
        mfest = manifests.get(p.name) or {}
        src = {
            'id': meta['doc_id'], 'exam_code': meta['exam_code'], 'year': meta['year'],
            'month': meta['month'], 'set_no': meta['set_no'], 'doc_role': meta['doc_role'],
            'title': p.stem, 'file_path': info['file_path'], 'file_sha256': info['file_sha256'],
            'page_count': info['page_count'], 'source_url': mfest.get('href'),
            'source_group': mfest.get('group'), 'parse_status': 'ok' if not info.get('error') else 'quarantined',
            'parse_version': 'etl-v1', 'parse_meta': json.dumps({'bytes': info['bytes'], 'text_chars': info.get('text_chars')}, ensure_ascii=False),
            'parsed_at': None, 'created_at': None,
        }
        if info.get('error'):
            errors.append({'doc': meta['doc_id'], 'error': info['error']})
            src['parse_status'] = 'quarantined'
        sources.append(src)
        if is_ans:
            if info.get('answer_data'):
                answers[meta['paper_id']] = info['answer_data']
        else:
            info['src'] = src
            paper_docs.append(info)

    # If sample, also make sure answer data exists for paper docs even if answered files weren't in sample (load separately)
    papers = []
    for info in paper_docs:
        m = info['meta']
        pid = m['paper_id']
        if pid not in answers:
            ans_meta = dict(m, doc_role='answer', doc_id=f'{pid}-answer')
            apath = DATA_DIR / (info['file_name']
                                .replace('真题（整卷）.pdf', '真题及答案解析（整卷）.pdf'))
            if apath.exists():
                try:
                    adoc = read_pdf(apath, layout=False)
                    answers[pid] = parse_answers(adoc, ans_meta)
                except Exception as e:
                    errors.append({'doc': f'{pid}-answer', 'error': repr(e)})
        try:
            doc = info['doc_obj']
            if m['exam_code'] in ('cet4', 'cet6'):
                paper = parse_cet_paper(doc, m, answers.get(pid, {}).get('answers', []))
            else:
                paper = parse_kaoyan_paper(doc, m, answers.get(pid, {}))
            paper['answer_stats'] = {'answers': len(answers.get(pid, {}).get('answers', [])),
                                     'extra': len(answers.get(pid, {}).get('extra', []))}
            # Mark review statuses
            obj = [q for q in paper['questions'] if q['qtype'] not in ('writing', 'translation')]
            no_answer = sum(1 for q in obj if not q.get('answer_key'))
            for q in paper['questions']:
                if q['qtype'] in ('writing', 'translation'):
                    q['review_status'] = 'ok' if q.get('stem') else 'needs_review'
                else:
                    q['review_status'] = 'ok' if q.get('answer_key') and q.get('stem') is not None else 'needs_review'
            paper['summary'] = expected_summary(paper)
            paper['summary']['no_answer'] = no_answer
            papers.append(paper)
            info['src']['parse_meta'] = json.dumps({
                'bytes': info['bytes'], 'text_chars': info.get('text_chars'),
                'groups': len(paper['groups']), 'questions': len(paper['questions']),
                'errors': paper['errors'],
            }, ensure_ascii=False)
        except Exception as e:
            errors.append({'doc': pid, 'error': repr(e)})
            info['src']['parse_status'] = 'quarantined'
        if args.sample:
            print(json.dumps({'paper_id': papers[-1]['paper_id'],
                              'groups': len(papers[-1]['groups']),
                              'questions': len(papers[-1]['questions']),
                              'errors': papers[-1]['errors'][:10],
                              'answers': papers[-1]['answer_stats']}, ensure_ascii=False, indent=2))

    # Write output
    (out_dir / 'sources.json').write_text(json.dumps(sources, ensure_ascii=False, indent=2), encoding='utf-8')
    with (out_dir / 'papers.jsonl').open('w', encoding='utf-8') as f:
        for p in papers:
            f.write(json.dumps(p, ensure_ascii=False) + '\n')
    # quality
    q = []
    for p in papers:
        s = p['summary']
        q.append({'paper_id': p['paper_id'], 'exam_code': p['exam_code'],
                  'groups': s['groups'], 'questions': s['questions'], 'objective': s['objective'],
                  'missing_answer': s['missing_answer'], 'no_answer': s['no_answer'],
                  'errors': p['errors']})
    quality = {
        'files_total': len(sources), 'papers_total': len(papers),
        'sources_ok': sum(1 for s in sources if s['parse_status'] == 'ok'),
        'papers': q,
        'errors': errors,
    }
    (out_dir / 'quality_report.json').write_text(json.dumps(quality, ensure_ascii=False, indent=2), encoding='utf-8')
    summary = {
        'generated_at': time.strftime('%Y-%m-%d %H:%M:%S'),
        'elapsed_sec': round(time.time() - t0, 1),
        'sources': len(sources), 'papers': len(papers),
        'groups': sum(len(p['groups']) for p in papers),
        'questions': sum(len(p['questions']) for p in papers),
        'objective': sum(1 for p in papers for x in p['questions'] if x['qtype'] not in ('writing', 'translation')),
        'missing_answer': sum(1 for p in papers for x in p['questions'] if x['qtype'] not in ('writing', 'translation') and not x.get('answer_key')),
        'papers_with_errors': sum(1 for p in papers if p['errors']),
        'error_docs': len(errors),
    }
    (out_dir / 'etl_summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    print('SUMMARY:', json.dumps(summary, ensure_ascii=False))
    print('OUT:', out_dir)


if __name__ == '__main__':
    main()
