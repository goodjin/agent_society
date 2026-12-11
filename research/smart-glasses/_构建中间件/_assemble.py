#!/usr/bin/env python3
"""把分块重整结果拼装为正式版 Markdown，并生成可打印的 HTML 阅读版。"""
import re, os, html, sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_MD = os.path.join(BASE, '智能眼镜行业调研报告-正式版.md')
OUT_HTML = os.path.join(BASE, '智能眼镜行业调研报告-正式版.html')

parts = []
for i in range(7):
    p = os.path.join(BASE, '_构建中间件', f'_clean_{i}.md')
    if not os.path.exists(p):
        sys.exit(f'缺少分块文件：{p}')
    parts.append(open(p, encoding='utf-8').read().rstrip())

doc = '\n\n'.join(parts) + '\n'

# --- 修正：块引用夹在表格中间会截断表格，把它们移到表格之后 ---
def fix_blockquote_in_table(md):
    lines = md.split('\n')
    out, i = [], 0
    while i < len(lines):
        if lines[i].startswith('|') and i + 1 < len(lines) and lines[i + 1].startswith('|'):
            rows, held = [], []
            while i < len(lines):
                if lines[i].startswith('|'):
                    rows.append(lines[i]); i += 1; continue
                # 引用块（可能前后有空行）：整段取出；若其后仍跟着表格行，
                # 说明它是插在表格中间的，会把表截断，先攒着等表收完再放到表后
                j = i
                while j < len(lines) and not lines[j].strip():
                    j += 1
                if j < len(lines) and lines[j].startswith('>'):
                    e = j
                    while e < len(lines) and lines[e].startswith('>'):
                        e += 1
                    k = e
                    while k < len(lines) and not lines[k].strip():
                        k += 1
                    if k < len(lines) and lines[k].startswith('|'):
                        held.append('\n'.join(lines[j:e])); i = e
                        continue
                if not lines[i].strip() and held:
                    i += 1
                    continue
                break
            out.extend(rows)
            if held:
                out.append('')
                out.extend(held)
            out.append('')
            continue
        out.append(lines[i]); i += 1
    return re.sub(r'\n{3,}', '\n\n', '\n'.join(out))


def merge_split_tables(md):
    """源文件有表格被空行从中间截断，后半段变成无表头的孤块，这里接回去。"""
    lines, out, i = md.split('\n'), [], 0
    while i < len(lines):
        if not lines[i].startswith('|'):
            out.append(lines[i]); i += 1; continue
        blk = []
        while i < len(lines) and lines[i].startswith('|'):
            blk.append(lines[i]); i += 1
        has_sep = len(blk) > 1 and bool(re.match(r'^\|[\s:|-]+\|$', blk[1]))
        if not has_sep and out:
            # 回看：去掉尾部空行后，上一块是否是"有表头且列数相同"的表格
            j = len(out) - 1
            while j >= 0 and not out[j].strip():
                j -= 1
            if j >= 0 and out[j].startswith('|'):
                prev, k = [], j
                while k >= 0 and out[k].startswith('|'):
                    prev.insert(0, out[k]); k -= 1
                prev_sep = len(prev) > 1 and bool(re.match(r'^\|[\s:|-]+\|$', prev[1]))
                w_prev = len(prev[0].strip().strip('|').split('|'))
                w_cur = len(blk[0].strip().strip('|').split('|'))
                if prev_sep and w_prev == w_cur and all(
                        len(r.strip().strip('|').split('|')) == w_cur for r in blk):
                    del out[j + 1:]          # 删掉中间空行
                    out.extend(blk)          # 把尾巴接回去
                    continue
        out.extend(blk)
    return '\n'.join(out)


doc = merge_split_tables(fix_blockquote_in_table(doc))

# --- 去除面向读者的文档里不该出现的内部代号 ---
doc = doc.replace('（agent 728cb578）以子智能体方式派出', '以子智能体方式派出')
doc = doc.replace('由平台侧（agent root）派出', '由平台侧独立派出（不经编制方）')
doc = re.sub(r'，评审员 agent [0-9a-f]{8}，', '，', doc)
doc = re.sub(r'（agent [0-9a-f]{8}）', '', doc)
doc = re.sub(r'agent (?:c213c96d|728cb578)\s*', '', doc)

open(OUT_MD, 'w', encoding='utf-8').write(doc)

# --- 极简 Markdown → HTML，仅覆盖本文档用到的语法 ---
def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
    t = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', t)
    t = re.sub(r'(?<!\*)\*([^*\n]+)\*(?!\*)', r'<em>\1</em>', t)
    t = re.sub(r'~~([^~]+)~~', r'<del>\1</del>', t)
    t = re.sub(r'\[([^\]]+)\]\((https?://[^)]+)\)', r'<a href="\2" rel="noopener">\1</a>', t)
    t = re.sub(r'&lt;(https?://[^&]+)&gt;', r'<a href="\1" rel="noopener">\1</a>', t)
    return t

def render(md):
    lines, out, i = md.split('\n'), [], 0
    while i < len(lines):
        ln = lines[i]
        m = re.match(r'^(#{1,6})\s+(.*)$', ln)
        if m:
            lv = len(m.group(1)); out.append(f'<h{lv}>{inline(m.group(2))}</h{lv}>'); i += 1; continue
        if re.match(r'^\s*(-{3,}|\*{3,})\s*$', ln):
            out.append('<hr>'); i += 1; continue
        if ln.startswith('|'):
            tbl = []
            while i < len(lines) and lines[i].startswith('|'):
                tbl.append(lines[i]); i += 1
            cells = [[c.strip() for c in r.strip().strip('|').split('|')] for r in tbl]
            cells = [c for c in cells if not all(re.fullmatch(r':?-{2,}:?', x) for x in c)]
            if not cells: continue
            w = max(len(r) for r in cells)
            cells = [r + [''] * (w - len(r)) for r in cells]
            out.append('<table><thead><tr>' + ''.join(f'<th>{inline(c)}</th>' for c in cells[0]) + '</tr></thead><tbody>')
            for r in cells[1:]:
                out.append('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>')
            out.append('</tbody></table>')
            continue
        if ln.startswith('>'):
            bq = []
            while i < len(lines) and lines[i].startswith('>'):
                bq.append(lines[i].lstrip('>').strip()); i += 1
            out.append('<blockquote>' + '<br>'.join(inline(x) for x in bq if x) + '</blockquote>')
            continue
        if re.match(r'^\s*[-*]\s+', ln):
            ul = []
            while i < len(lines) and re.match(r'^\s*[-*]\s+', lines[i]):
                ul.append(re.sub(r'^\s*[-*]\s+', '', lines[i])); i += 1
            out.append('<ul>' + ''.join(f'<li>{inline(x)}</li>' for x in ul) + '</ul>')
            continue
        if re.match(r'^\s*\d+\.\s+', ln):
            ol = []
            while i < len(lines) and re.match(r'^\s*\d+\.\s+', lines[i]):
                ol.append(re.sub(r'^\s*\d+\.\s+', '', lines[i])); i += 1
            out.append('<ol>' + ''.join(f'<li>{inline(x)}</li>' for x in ol) + '</ol>')
            continue
        if not ln.strip():
            i += 1; continue
        para = []
        while i < len(lines) and lines[i].strip() and not re.match(
                r'^(#{1,6}\s|\||>|\s*[-*]\s|\s*\d+\.\s|\s*(-{3,})\s*$)', lines[i]):
            para.append(lines[i]); i += 1
        if para:
            out.append('<p>' + '<br>'.join(inline(x) for x in para) + '</p>')
        else:
            i += 1
    return '\n'.join(out)

CSS = """
:root{--ink:#1a1d21;--muted:#5b6570;--line:#e3e7ec;--accent:#0b5cad;--warn:#8a4b00;--bg:#fff}
*{box-sizing:border-box}
body{margin:0;background:#f4f6f8;color:var(--ink);
 font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
 line-height:1.85;font-size:16px}
main{max-width:980px;margin:0 auto;background:var(--bg);padding:56px 64px 96px;
 box-shadow:0 0 0 1px var(--line)}
h1{font-size:30px;line-height:1.35;margin:0 0 8px;padding-bottom:16px;border-bottom:2px solid var(--ink)}
h2{font-size:23px;margin:52px 0 18px;padding-bottom:9px;border-bottom:1px solid var(--line)}
h3{font-size:18.5px;margin:34px 0 12px;color:#123}
p,li{margin:12px 0}
strong{font-weight:600}
del{color:var(--muted)}
code{background:#f0f2f5;padding:1.5px 5px;border-radius:3px;font-size:.9em;
 font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
a{color:var(--accent)}
blockquote{margin:20px 0;padding:14px 18px;background:#fbf7ef;
 border-left:4px solid #d9a441;border-radius:0 4px 4px 0;color:#4a3a12}
blockquote strong{color:var(--warn)}
table{width:100%;border-collapse:collapse;margin:20px 0;font-size:14.5px;
 table-layout:auto;word-break:break-word}
th,td{border:1px solid var(--line);padding:9px 12px;text-align:left;vertical-align:top}
th{background:#f2f5f8;font-weight:600;white-space:nowrap}
tr:nth-child(even) td{background:#fafbfc}
hr{border:0;border-top:1px solid var(--line);margin:38px 0}
ul,ol{padding-left:26px}
@media print{body{background:#fff;font-size:11pt}
 main{box-shadow:none;padding:0;max-width:none}
 h2{page-break-after:avoid}table{page-break-inside:avoid;font-size:9.5pt}
 a{color:inherit;text-decoration:none}}
"""

title = '智能眼镜行业调研报告 · 正式版'
body = render(doc)
open(OUT_HTML, 'w', encoding='utf-8').write(
    f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    f'<meta name="viewport" content="width=device-width,initial-scale=1">'
    f'<title>{title}</title><style>{CSS}</style></head>'
    f'<body><main>{body}</main></body></html>')

print(f'MD   {OUT_MD}  {len(doc.splitlines())} 行  {os.path.getsize(OUT_MD)} 字节')
print(f'HTML {OUT_HTML}  {os.path.getsize(OUT_HTML)} 字节')
