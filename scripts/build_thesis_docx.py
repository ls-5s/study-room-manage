# -*- coding: utf-8 -*-
"""合并草稿并按参考论文实测版式 + layout_overrides.json 生成 DOCX。"""
import json
import os
import re

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DRAFT = os.path.join(ROOT, "thesis", "drafts")
FINAL = os.path.join(ROOT, "docs", "论文终稿")
OVERRIDES_PATH = os.path.join(ROOT, "thesis", "layout_overrides.json")

ORDER = [
    "00-摘要.md", "01-绪论.md", "02-关键技术.md", "03-需求分析.md",
    "04-系统设计.md", "05-详细设计与实现-1.md", "05-详细设计与实现-2.md",
    "06-系统测试.md", "07-结束语.md", "参考文献.md", "08-致谢.md",
]

SONG = "宋体"
HEI = "黑体"
TNR = "Times New Roman"
MONO = "Consolas"


def load_overrides():
    if os.path.exists(OVERRIDES_PATH):
        with open(OVERRIDES_PATH, encoding="utf-8") as fp:
            return json.load(fp)
    return {"images": {}, "tables": {}, "headings": {}}


def merge():
    parts = []
    for name in ORDER:
        with open(os.path.join(DRAFT, name), encoding="utf-8-sig") as fp:
            parts.append(fp.read().strip().replace("](../figures/", "](../../thesis/figures/"))
    text = "\n\n".join(parts)
    os.makedirs(FINAL, exist_ok=True)
    out = os.path.join(FINAL, "论文终稿.md")
    with open(out, "w", encoding="utf-8") as fp:
        fp.write(text + "\n")
    return out, text


def set_font(run, name=SONG, size=12, bold=False, color=None, ascii_font=None):
    run.font.name = name
    run.font.size = Pt(size)
    run.font.bold = bold
    if color:
        run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    af = ascii_font or (TNR if name in (SONG, "楷体", "等线") else name)
    rfonts.set(qn("w:eastAsia"), name)
    rfonts.set(qn("w:ascii"), af)
    rfonts.set(qn("w:hAnsi"), af)


def body_style(doc):
    st = doc.styles["Normal"]
    st.font.name = SONG
    st.font.size = Pt(12)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), SONG)
    st.element.rPr.rFonts.set(qn("w:ascii"), TNR)
    st.element.rPr.rFonts.set(qn("w:hAnsi"), TNR)
    pf = st.paragraph_format
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.line_spacing = Pt(22)
    pf.first_line_indent = Pt(24)
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    pf.widow_control = True


def style_heading(doc, name, size, align, before, after, bold=False):
    st = doc.styles[name]
    st.font.name = HEI
    st.font.size = Pt(size)
    st.font.bold = bold
    st.font.color.rgb = RGBColor(0, 0, 0)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), HEI)
    st.element.rPr.rFonts.set(qn("w:ascii"), HEI)
    st.element.rPr.rFonts.set(qn("w:hAnsi"), HEI)
    pf = st.paragraph_format
    pf.alignment = align
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.first_line_indent = Pt(0)
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.line_spacing = Pt(24)
    pf.keep_with_next = True
    pf.keep_together = True


def ensure_toc_styles(doc):
    styles = doc.styles.element
    existing = {s.get(qn("w:styleId")) for s in styles.findall(qn("w:style"))}
    for level in (1, 2, 3):
        sid = "TOC%d" % level
        if sid in existing:
            continue
        name = "toc %d" % level
        xml = (
            '<w:style %s w:type="paragraph" w:styleId="%s">'
            '<w:name w:val="%s"/><w:basedOn w:val="Normal"/>'
            '<w:pPr><w:spacing w:before="0" w:after="0" w:line="400" w:lineRule="exact"/>'
            '<w:ind w:left="%d" w:firstLine="0"/>'
            '</w:pPr>'
            '<w:rPr><w:rFonts w:ascii="黑体" w:hAnsi="黑体" w:eastAsia="黑体"/>'
            '<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>'
            '</w:style>'
        ) % (nsdecls("w"), sid, name, [0, 442, 878][level - 1])
        styles.append(parse_xml(xml))


def add_field(paragraph, instr, size=10.5):
    run = paragraph.add_run()
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr_el = OxmlElement("w:instrText")
    instr_el.set(qn("xml:space"), "preserve")
    instr_el.text = instr
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run._r.append(fld_begin)
    run._r.append(instr_el)
    run._r.append(fld_sep)
    run._r.append(fld_end)
    set_font(run, SONG, size, ascii_font=TNR)


def page_number_format(section, fmt="decimal", start=1):
    sectPr = section._sectPr
    pg = sectPr.find(qn("w:pgNumType"))
    if pg is None:
        pg = OxmlElement("w:pgNumType")
        sectPr.append(pg)
    pg.set(qn("w:fmt"), fmt)
    pg.set(qn("w:start"), str(start))


def set_section_margins(section, top=2.9, bottom=3.02, left=3.0, right=2.5):
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.left_margin = Cm(left)
    section.right_margin = Cm(right)
    section.top_margin = Cm(top)
    section.bottom_margin = Cm(bottom)


def setup_header_footer(section):
    section.header_distance = Cm(1.95)
    section.footer_distance = Cm(1.85)

    header = section.header
    p = header.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.first_line_indent = Pt(0)
    pf.left_indent = Pt(0)
    pf.right_indent = Pt(0)
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
    run = p.add_run("成都锦城学院毕业论文（设计）")
    set_font(run, "华文行楷", 10.5)

    # 参考论文实测：上细下粗文武线 (Word pBdr bottom 使用 thickThinSmallGap 渲染为上细下粗)
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "thickThinSmallGap")
    bottom.set(qn("w:sz"), "24")
    bottom.set(qn("w:space"), "2")
    bottom.set(qn("w:color"), "000000")
    pBdr.append(bottom)
    pPr.append(pBdr)

    footer = section.footer
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fpf = fp.paragraph_format
    fpf.first_line_indent = Pt(0)
    fpf.left_indent = Pt(0)
    fpf.right_indent = Pt(0)
    fpf.space_before = Pt(0)
    fpf.space_after = Pt(0)
    fpf.line_spacing_rule = WD_LINE_SPACING.SINGLE
    add_field(fp, "PAGE", size=10.5)


def add_inline(paragraph, text, size=12, bold=False, font=SONG, ascii_font=None):
    tokens = re.split(r"(<sup>.*?</sup>|\*\*.*?\*\*|`[^`]*`)", text)
    for tok in tokens:
        if not tok:
            continue
        if tok.startswith("<sup>"):
            run = paragraph.add_run("\u2060" + tok[5:-6] + "\u2060")
            set_font(run, font, size, bold=bold, ascii_font=ascii_font)
            run.font.superscript = True
        elif tok.startswith("`") and tok.endswith("`") and len(tok) > 2:
            run = paragraph.add_run(tok[1:-1])
            set_font(run, font, size, bold=bold, ascii_font=ascii_font)
        elif tok.startswith("**") and tok.endswith("**") and len(tok) > 4:
            run = paragraph.add_run(tok[2:-2])
            set_font(run, font, size, bold=True, ascii_font=ascii_font)
        else:
            run = paragraph.add_run(tok)
            set_font(run, font, size, bold=bold, ascii_font=ascii_font)


def set_cell_borders(cell, **edges):
    tcPr = cell._tc.get_or_add_tcPr()
    tcB = tcPr.find(qn("w:tcBorders"))
    if tcB is None:
        tcB = OxmlElement("w:tcBorders")
        tcPr.append(tcB)
    for edge, spec in edges.items():
        old = tcB.find(qn(f"w:{edge}"))
        if old is not None:
            tcB.remove(old)
        el = OxmlElement(f"w:{edge}")
        val, sz = spec
        el.set(qn("w:val"), val)
        if val != "none":
            el.set(qn("w:sz"), str(sz))
            el.set(qn("w:color"), "000000")
        tcB.append(el)


def estimate_char_pt(ch: str, font_size: float) -> float:
    code = ord(ch)
    if code > 127:
        return font_size * 1.01
    if ch.isupper():
        return font_size * 0.67
    if ch.isdigit():
        return font_size * 0.52
    if ch in "mwMW@%":
        return font_size * 0.72
    if ch in "ilI1.,;:!'|()[]{} ":
        return font_size * 0.36
    return font_size * 0.51


def simulate_cell_wrap(text: str, col_cm: float, font_size: float) -> tuple:
    """模拟单元格折行，返回 (行数, 尾行字符数, 是否单字/单字母孤行折行, ASCII断词次数)。"""
    clean = re.sub(r"<sup>.*?</sup>|\*\*|`", "", text).strip()
    if not clean:
        return 1, 0, False, 0
    # 单元格有效排版宽：扣去左右内边距 150 dxa (7.5pt) 与 2.5pt 渲染安全余量
    eff_pt = max(18.0, col_cm * 72.0 / 2.54 - 10.0)
    lines = []
    cur = ""
    cur_w = 0.0
    mid_word_splits = 0
    ascii_word_chars = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-.:")
    for ch in clean:
        if ch == "\u200B":
            cw = 0.0
        else:
            cw = estimate_char_pt(ch, font_size)
        if cur and cur_w + cw > eff_pt:
            if cur[-1] in ascii_word_chars and ch in ascii_word_chars:
                mid_word_splits += 1
            lines.append(cur)
            cur = ch
            cur_w = cw
        else:
            cur += ch
            cur_w += cw
    if cur:
        lines.append(cur)
    if len(lines) <= 1:
        return 1, len(clean), False, 0
    tail = lines[-1].strip()
    is_orphan = len(tail) == 1 or (len(tail) <= 2 and all(ord(c) < 128 for c in tail))
    return len(lines), len(tail), is_orphan, mid_word_splits


def compute_optimal_col_widths(rows, total_cm: float, font_size: float):
    """基于真实字符渲染宽度模拟与坐标下降求解最优列宽，系统消除单字/单字母孤行折行。"""
    cols = len(rows[0])
    # 每列估算最大单行宽与平均宽
    max_ws = []
    p90_ws = []
    for c in range(cols):
        ws = []
        for r in rows:
            s = re.sub(r"<sup>.*?</sup>|\*\*|`", "", r[c] if c < len(r) else "").strip()
            w_cm = (sum(estimate_char_pt(ch, font_size) for ch in s) + 11.5) * 2.54 / 72.0
            ws.append(max(1.35, w_cm))
        ws.sort()
        max_ws.append(ws[-1])
        p90_ws.append(ws[int((len(ws) - 1) * 0.85)])

    # 初始宽度按 p90 比例分配，并满足表头最小单行宽
    head_mins = []
    for c in range(cols):
        hs = re.sub(r"<sup>.*?</sup>|\*\*|`", "", rows[0][c]).strip()
        head_mins.append(max(1.45, (sum(estimate_char_pt(ch, font_size) for ch in hs) + 12.0) * 2.54 / 72.0))

    raw = [max(head_mins[c], p90_ws[c] ** 0.82) for c in range(cols)]
    scale = total_cm / sum(raw)
    widths = [max(1.35, w * scale) for w in raw]
    # 归一化总宽
    s = sum(widths)
    widths = [w * total_cm / s for w in widths]

    def col_penalty(c_idx, w_cm):
        pen = 0.0
        for ri, r in enumerate(rows):
            txt = r[c_idx] if c_idx < len(r) else ""
            n_lines, tail_len, is_orphan, mid_splits = simulate_cell_wrap(txt, w_cm, font_size)
            if ri == 0 and n_lines > 1:
                pen += 140.0 * (n_lines - 1)
            elif is_orphan:
                pen += 140.0
            clean_len = len(re.sub(r"<sup>.*?</sup>|\*\*|`", "", txt).strip())
            if clean_len <= 7 and n_lines >= 2:
                pen += 160.0 * (n_lines - 1)
            pen += 80.0 * mid_splits
            pen += 2.5 * (n_lines - 1)
        return pen

    def total_penalty(ws):
        return sum(col_penalty(c, ws[c]) for c in range(cols))

    best_w = list(widths)
    best_p = total_penalty(best_w)

    # 坐标下降：每次把宽裕列的空间按小步长挪给惩罚最高的列，且不压缩表头单行底线
    for step in (0.35, 0.20, 0.12):
        improved = True
        rounds = 0
        while improved and rounds < 30:
            improved = False
            rounds += 1
            for src in range(cols):
                if best_w[src] - step < max(1.55, head_mins[src]):
                    continue
                for dst in range(cols):
                    if src == dst:
                        continue
                    cand = list(best_w)
                    cand[src] -= step
                    cand[dst] += step
                    cp = total_penalty(cand)
                    if cp < best_p - 0.5:
                        best_w = cand
                        best_p = cp
                        improved = True
    return [round(w, 2) for w in best_w]


def wrap_url_for_cell(text: str, col_cm: float, font_size: float) -> str:
    """对超出列宽且含 `/` 的接口路径按 `/` 边界断行，避免 WPS 因零宽字符或强行折行产生异常间距或单字母拆词。"""
    s = text.strip()
    if not (s.startswith("/") and " " not in s and len(s) > 1):
        return text
    eff_pt = max(18.0, col_cm * 72.0 / 2.54 - 16.0)
    if sum(estimate_char_pt(ch, font_size) for ch in s) <= eff_pt:
        return text
    parts = re.findall(r"/[^/]*", s)
    if len(parts) <= 1 or "".join(parts) != s:
        return text
    lines = []
    cur = ""
    for part in parts:
        cand = cur + part
        if cur and sum(estimate_char_pt(ch, font_size) for ch in cand) > eff_pt:
            lines.append(cur)
            cur = part
        else:
            cur = cand
    if cur:
        lines.append(cur)
    return "\n".join(lines)


def build_table(doc, rows, caption_key="", overrides=None):
    """按参考论文样式建表：开放式无左右外框线、垂直居中、跨页重复表头、自动防单字折行。"""
    ov = (overrides or {}).get("tables", {}).get(caption_key, {})
    cols = len(rows[0])
    head = [c.strip() for c in rows[0]]
    font_size = ov.get("font_size_pt", 10.5)
    total_cm = ov.get("width_cm", 15.5)

    if "col_widths_cm" in ov and len(ov["col_widths_cm"]) == cols:
        widths = list(ov["col_widths_cm"])
        total_cm = sum(widths)
    elif head[:3] in (["字段名称", "数据类型", "是否为主键"], ["字段名", "数据类型", "主键"]) and cols == 5:
        # 5列数据库表：4.25cm 首列容纳长字段名，2.25cm 保障表头单行，总宽 15.5cm 满版心
        widths = [4.25, 2.95, 2.25, 2.25, 3.80]
        total_cm = sum(widths)
    elif head == ["接口", "方法", "路径", "说明", "请求参数", "响应数据"] and cols == 6:
        # 第5章6列接口表：基于字符渲染与断词惩罚求解 15.5cm 最优列宽
        widths = compute_optimal_col_widths(rows, 15.5, font_size)
        total_cm = sum(widths)
    else:
        widths = compute_optimal_col_widths(rows, total_cm, font_size)
        total_cm = sum(widths)
    line_sp = ov.get("line_spacing_pt", 15.5)
    # 默认仅短表（<=8行且无显式关闭）整表不跨页；长表允许自然跨页并重复表头
    keep_together = ov.get("keep_together", len(rows) <= 8)

    table = doc.add_table(rows=len(rows), cols=cols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False

    tbl = table._tbl
    tblPr = tbl.tblPr

    total_twips = int(Cm(total_cm).twips)
    tblW = tblPr.find(qn("w:tblW"))
    if tblW is None:
        tblW = OxmlElement("w:tblW")
        tblPr.insert(0, tblW)
    tblW.set(qn("w:w"), str(total_twips))
    tblW.set(qn("w:type"), "dxa")

    layout = tblPr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tblPr.append(layout)
    layout.set(qn("w:type"), "fixed")

    # 合理内边距：左右留呼吸空间防止文字贴框，上下紧凑使单行高对齐参考论文 ~22.5pt
    margins = OxmlElement("w:tblCellMar")
    for side, val in (("top", "55"), ("bottom", "55"), ("left", "75"), ("right", "75")):
        el = OxmlElement("w:" + side)
        el.set(qn("w:w"), val)
        el.set(qn("w:type"), "dxa")
        margins.append(el)
    tblPr.append(margins)

    grid = tbl.find(qn("w:tblGrid"))
    if grid is not None:
        cols_el = grid.findall(qn("w:gridCol"))
        for idx_w, wcm in enumerate(widths[:len(cols_el)]):
            cols_el[idx_w].set(qn("w:w"), str(int(Cm(wcm).twips)))

    # 开放边框（对齐参考论文 P39）：无左右外框线，保留顶底与内部网格线
    borders = OxmlElement("w:tblBorders")
    border_spec = {
        "top": ("single", "6"),
        "bottom": ("single", "6"),
        "left": ("none", "0"),
        "right": ("none", "0"),
        "insideH": ("single", "4"),
        "insideV": ("single", "4"),
    }
    for edge, (val, sz) in border_spec.items():
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), val)
        if val != "none":
            el.set(qn("w:sz"), sz)
            el.set(qn("w:color"), "000000")
        borders.append(el)
    tblPr.append(borders)

    for idx_w, wcm in enumerate(widths):
        for cell in table.columns[idx_w].cells:
            cell.width = Cm(wcm)

    for ri, row in enumerate(table.rows):
        trPr = row._tr.get_or_add_trPr()
        trPr.append(OxmlElement("w:cantSplit"))
        if ri == 0:
            trPr.append(OxmlElement("w:tblHeader"))

        for ci, cell_text in enumerate(rows[ri]):
            cell = table.cell(ri, ci)
            cell.width = Cm(widths[ci])
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            cell.text = ""
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            pf = p.paragraph_format
            pf.first_line_indent = Pt(0)
            pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            pf.line_spacing = Pt(line_sp)
            pf.space_before = Pt(0)
            pf.space_after = Pt(0)
            if ri == 0 or (keep_together and ri < len(rows) - 1):
                pf.keep_with_next = True
            cell_render = wrap_url_for_cell(cell_text, widths[ci], font_size)
            for li, part in enumerate(cell_render.split("\n")):
                if li > 0:
                    p.add_run().add_break()
                add_inline(p, part, size=font_size, bold=(ri == 0 and ov.get("bold_header", False)))

            if ri == 0:
                set_cell_borders(cell, bottom=("single", 6))

    # 表后追加 4pt 紧凑空段，避免连续两表或紧邻正文贴边
    sp = doc.add_paragraph()
    spf = sp.paragraph_format
    spf.first_line_indent = Pt(0)
    spf.space_before = Pt(0)
    spf.space_after = Pt(0)
    spf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    spf.line_spacing = Pt(4)
    return table


def add_caption(doc, text, keep_next=False, space_before=None, space_after=None, page_break_before=False):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.first_line_indent = Pt(0)
    pf.space_before = Pt(space_before if space_before is not None else (8.0 if keep_next else 4.0))
    pf.space_after = Pt(space_after if space_after is not None else (3.0 if keep_next else 8.0))
    pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
    pf.keep_together = True
    if page_break_before:
        pf.page_break_before = True
    if keep_next:
        pf.keep_with_next = True
    # 参考论文实测：图题、表题均为五号（10.5pt）全行加粗
    add_inline(p, text, size=10.5, bold=True)
    return p


def add_code(doc, lines):
    """按参考论文 P50 样式渲染代码块：15.5cm 版心单细线矩形框，英文斜体 TNR / 中文正体宋体，15.5pt 紧凑行距。"""
    cleaned = []
    for ln in lines:
        s = ln.rstrip()
        if not s:
            continue
        cleaned.append(s)
    if not cleaned:
        cleaned = [" "]

    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    tbl = table._tbl
    tblPr = tbl.tblPr

    total_twips = int(Cm(15.5).twips)
    tblW = tblPr.find(qn("w:tblW"))
    if tblW is None:
        tblW = OxmlElement("w:tblW")
        tblPr.insert(0, tblW)
    tblW.set(qn("w:w"), str(total_twips))
    tblW.set(qn("w:type"), "dxa")

    layout = tblPr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tblPr.append(layout)
    layout.set(qn("w:type"), "fixed")

    margins = OxmlElement("w:tblCellMar")
    for side, val in (("top", "80"), ("bottom", "80"), ("left", "150"), ("right", "112")):
        el = OxmlElement("w:" + side)
        el.set(qn("w:w"), val)
        el.set(qn("w:type"), "dxa")
        margins.append(el)
    tblPr.append(margins)

    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "bottom", "left", "right"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:color"), "000000")
        borders.append(el)
    tblPr.append(borders)

    grid = tbl.find(qn("w:tblGrid"))
    if grid is not None:
        for col in grid.findall(qn("w:gridCol")):
            col.set(qn("w:w"), str(total_twips))

    cell = table.cell(0, 0)
    cell.width = Cm(15.5)
    cell.text = ""

    # 15.5cm = 439.4pt，扣边距 13.1pt 余 426pt，留 20pt 余量 => 406pt
    code_sz = 10.5
    max_line_pt = max((sum(estimate_char_pt(ch, 10.5) for ch in ln) for ln in cleaned), default=0.0)
    if max_line_pt > 406.0:
        code_sz = max(9.2, round(10.5 * 402.0 / max_line_pt, 1))

    for idx, raw_line in enumerate(cleaned):
        p = cell.paragraphs[0] if idx == 0 else cell.add_paragraph()
        pf = p.paragraph_format
        pf.first_line_indent = Pt(0)
        pf.left_indent = Pt(0)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(15.5)
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
        lead = len(raw_line) - len(raw_line.lstrip(" "))
        rendered = ("\u00A0" * lead) + raw_line.lstrip(" ")
        parts = re.split(r"([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+)", rendered)
        for seg in parts:
            if not seg:
                continue
            run = p.add_run(seg)
            if re.match(r"^[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+$", seg):
                set_font(run, SONG, code_sz)
                run.font.italic = False
            else:
                set_font(run, TNR, code_sz, ascii_font=TNR)
                run.font.italic = True

    spacer = doc.add_paragraph()
    spf = spacer.paragraph_format
    spf.first_line_indent = Pt(0)
    spf.space_before = Pt(0)
    spf.space_after = Pt(0)
    spf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    spf.line_spacing = Pt(5)


def add_image(doc, path, width_cm=15.0, overrides=None):
    basename = os.path.basename(path)
    ov = (overrides or {}).get("images", {}).get(basename, {})
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.first_line_indent = Pt(0)
    pf.space_before = Pt(ov.get("space_before_pt", 6))
    pf.space_after = Pt(ov.get("space_after_pt", 3))
    pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
    pf.keep_with_next = True
    if ov.get("page_break_before"):
        pf.page_break_before = True

    from PIL import Image as _Img
    with _Img.open(path) as im:
        w, h = im.size

    target_w = ov.get("width_cm", width_cm)
    max_h = ov.get("max_height_cm", None)
    path_norm = path.replace("\\", "/")

    if max_h is not None and w and h:
        target_w = min(target_w, max_h * w / h)
    elif w and h and re.search(r"fig3-(?:[3-9]|1[2-9])\.png$", path_norm):
        target_w = min(target_w, 9.7, 6.4 * w / h)
    elif w and h and re.search(r"fig4-2\.png$", path_norm):
        target_w = min(target_w, 11.2 * w / h)
    elif w and h and re.search(r"fig4-(?:[4-9]|1[0-9]|2[0-4])\.png$", path_norm):
        target_w = min(target_w, 8.0 * w / h)
    elif w and h and re.search(r"fig5-(?:37|44)\.png$", path_norm):
        target_w = min(target_w, 10.2 * w / h)
    elif w and h and re.search(r"fig5-(?:1|4|7|9|11|14|16|19|22|25|27|30|33)\.png$", path_norm):
        target_w = min(target_w, 8.8 * w / h)
    elif w and h and (h / w) * target_w > 17.8:
        target_w = 17.8 * w / h

    run = p.add_run()
    run.add_picture(path, width=Cm(target_w))
    return p


def build_docx(md_path, out_path):
    overrides = load_overrides()
    doc = Document()
    body_style(doc)
    ensure_toc_styles(doc)
    style_heading(doc, "Heading 1", 18, WD_ALIGN_PARAGRAPH.LEFT, 10, 8, bold=False)
    style_heading(doc, "Heading 2", 14, WD_ALIGN_PARAGRAPH.LEFT, 10, 6, bold=False)
    style_heading(doc, "Heading 3", 12, WD_ALIGN_PARAGRAPH.LEFT, 8, 5, bold=False)
    style_heading(doc, "Heading 4", 12, WD_ALIGN_PARAGRAPH.LEFT, 4, 3, bold=True)

    sec = doc.sections[0]
    set_section_margins(sec, top=2.9, bottom=2.5, left=3.0, right=2.5)

    # 封面独立成节：无页眉、无页码
    sec.header.is_linked_to_previous = False
    sec.footer.is_linked_to_previous = False
    for p in sec.header.paragraphs:
        p.text = ""
    for p in sec.footer.paragraphs:
        p.text = ""

    # ---- 封面 ----
    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(44)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_after = Pt(32)
    run = p.add_run("成都锦城学院")
    set_font(run, "微软雅黑", 24.5, True, ascii_font="微软雅黑")

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_after = Pt(46)
    run = p.add_run("本科生毕业论文（设计）")
    set_font(run, "华文中宋", 26, False, ascii_font="华文中宋")

    def para_bottom_border(paragraph, sz=6):
        pPr = paragraph._p.get_or_add_pPr()
        pBdr = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        bottom.set(qn("w:val"), "single")
        bottom.set(qn("w:sz"), str(sz))
        bottom.set(qn("w:space"), "0")
        bottom.set(qn("w:color"), "000000")
        pBdr.append(bottom)
        pPr.append(pBdr)

    def fix_layout(table, widths):
        table.autofit = False
        tbl = table._tbl
        tblPr = tbl.tblPr
        total = sum(int(w.twips) for w in widths)
        tblW = tblPr.find(qn("w:tblW"))
        if tblW is None:
            tblW = OxmlElement("w:tblW")
            tblPr.insert(0, tblW)
        tblW.set(qn("w:w"), str(total))
        tblW.set(qn("w:type"), "dxa")
        layout = tblPr.find(qn("w:tblLayout"))
        if layout is None:
            layout = OxmlElement("w:tblLayout")
            tblPr.append(layout)
        layout.set(qn("w:type"), "fixed")
        jc = tblPr.find(qn("w:jc"))
        if jc is not None:
            tblPr.remove(jc)
        ind = tblPr.find(qn("w:tblInd"))
        if ind is None:
            ind = OxmlElement("w:tblInd")
            tblPr.append(ind)
        ind.set(qn("w:w"), str(Cm(3.69).twips))
        ind.set(qn("w:type"), "dxa")
        mar = tblPr.find(qn("w:tblCellMar"))
        if mar is None:
            mar = OxmlElement("w:tblCellMar")
            tblPr.append(mar)
        for side, val in (("top", "0"), ("bottom", "0"), ("left", "28"), ("right", "28")):
            el = mar.find(qn("w:" + side))
            if el is None:
                el = OxmlElement("w:" + side)
                mar.append(el)
            el.set(qn("w:w"), val)
            el.set(qn("w:type"), "dxa")
        grid = tbl.find(qn("w:tblGrid"))
        if grid is not None:
            for col, w in zip(grid.findall(qn("w:gridCol")), widths):
                col.set(qn("w:w"), str(int(w.twips)))
        for j, w in enumerate(widths):
            for cell in table.columns[j].cells:
                cell.width = w

    SIZE = 14
    W_LABEL, W_VALUE = Cm(2.27), Cm(6.98)

    def cell_text(cell, text, width, is_label, size=SIZE, align=None):
        cell.width = width
        cell.vertical_alignment = WD_ALIGN_VERTICAL.BOTTOM
        para = cell.paragraphs[0]
        pf = para.paragraph_format
        pf.first_line_indent = Pt(0)
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(size)
        if is_label:
            para.alignment = (WD_ALIGN_PARAGRAPH.DISTRIBUTE if len(text) <= 2 else WD_ALIGN_PARAGRAPH.LEFT)
        else:
            para.alignment = align or WD_ALIGN_PARAGRAPH.CENTER
            tcPr = cell._tc.get_or_add_tcPr()
            tcMar = tcPr.find(qn("w:tcMar"))
            if tcMar is None:
                tcMar = OxmlElement("w:tcMar")
                tcPr.append(tcMar)
            for s_name, s_val in (("top", "0"), ("bottom", "0"), ("left", "140"), ("right", "28")):
                el = tcMar.find(qn("w:" + s_name))
                if el is None:
                    el = OxmlElement("w:" + s_name)
                    tcMar.append(el)
                el.set(qn("w:w"), s_val)
                el.set(qn("w:type"), "dxa")
            para_bottom_border(para)
        run = para.add_run(text)
        set_font(run, SONG, size)

    # 题目两行
    table = doc.add_table(rows=2, cols=2)
    for i, line in enumerate(["基于 Vue3 的校园自习室", "预约管理系统的设计与实现"]):
        table.rows[i].height = Cm(0.95)
        cell_text(table.cell(i, 0), "题目" if i == 0 else "", W_LABEL, True)
        cell_text(table.cell(i, 1), line, W_VALUE, False)
    fix_layout(table, [W_LABEL, W_VALUE])

    table = doc.add_table(rows=3, cols=2)
    for i, (label, value) in enumerate([
        ("二级学院", "计算机学院"),
        ("专业", "计算机科学与技术"),
        ("学生姓名", "李洋"),
    ]):
        table.rows[i].height = Cm(1.92)
        cell_text(table.cell(i, 0), label, W_LABEL, True)
        cell_text(table.cell(i, 1), value, W_VALUE, False)
    fix_layout(table, [W_LABEL, W_VALUE])

    table = doc.add_table(rows=1, cols=4)
    table.rows[0].height = Cm(1.92)
    widths = [Cm(2.27), Cm(3.22), Cm(1.15), Cm(2.56)]
    cell_text(table.cell(0, 0), "学号", widths[0], True)
    cell_text(table.cell(0, 1), "233020152", widths[1], False, align=WD_ALIGN_PARAGRAPH.CENTER)
    cell_text(table.cell(0, 2), "年级", widths[2], True)
    cell_text(table.cell(0, 3), "2023", widths[3], False, align=WD_ALIGN_PARAGRAPH.CENTER)
    fix_layout(table, widths)

    table = doc.add_table(rows=1, cols=2)
    table.rows[0].height = Cm(1.92)
    cell_text(table.cell(0, 0), "指导教师", W_LABEL, True)
    cell_text(table.cell(0, 1), "黄媛媛", W_VALUE, False)
    fix_layout(table, [W_LABEL, W_VALUE])

    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(63)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.left_indent = Cm(8.24)
    p.paragraph_format.first_line_indent = Pt(0)
    add_inline(p, "教务处  制表", size=16)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.left_indent = Cm(8.24)
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(12)
    add_inline(p, "2026 年 11 月 12 日", size=15)

    # ---- 前置节：声明、授权书、中英文摘要、目录（罗马页码） ----
    front_sec = doc.add_section(WD_SECTION.NEW_PAGE)
    set_section_margins(front_sec, top=2.9, bottom=3.02, left=3.0, right=2.5)
    front_sec.header.is_linked_to_previous = False
    front_sec.footer.is_linked_to_previous = False
    setup_header_footer(front_sec)
    page_number_format(front_sec, "upperRoman", 1)

    # P2：学术诚信声明（参考论文标题黑体 18pt 加粗居中）
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(20)
    run = p.add_run("成都锦城学院")
    set_font(run, HEI, 18, True)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_after = Pt(14)
    run = p.add_run("毕业论文（设计）学术诚信声明")
    set_font(run, HEI, 18, True)

    def decl_body(text, spacing=38, gap_before=40):
        para = doc.add_paragraph()
        pf = para.paragraph_format
        pf.first_line_indent = Pt(28)
        pf.space_before = Pt(gap_before)
        pf.space_after = Pt(0)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(spacing)
        add_inline(para, text, size=14, font="等线")
        return para

    decl_body(
        "本人郑重声明：所呈交的毕业论文（设计），是本人在导师的指导下，独立进行研究工作所取得的成果。除文中已经注明引用的内容外，本论文（设计）不包含任何其他个人或集体已经发表或撰写过的作品成果。对本文的研究做出重要贡献的个人和集体，均已在文中以明确方式标明。本人完全意识到本声明的法律结果由本人承担。"
    )

    for _ in range(9):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.left_indent = Cm(6.67)
    p.paragraph_format.first_line_indent = Pt(0)
    add_inline(p, "作者签名：", size=14, font="等线")
    for _ in range(3):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.left_indent = Cm(6.67)
    p.paragraph_format.first_line_indent = Pt(0)
    for pos in (Cm(9.63), Cm(10.86), Cm(12.09)):
        p.paragraph_format.tab_stops.add_tab_stop(pos)
    add_inline(p, "日期：\t年\t月\t日", size=14, font="等线")

    # P3：版权使用授权书（精确对齐参考论文 P3：无下划线、精确制表位与 y 坐标）
    doc.add_page_break()
    sp = doc.add_paragraph()
    sp.paragraph_format.first_line_indent = Pt(0)
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    sp.paragraph_format.line_spacing = Pt(82)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(14)
    run = p.add_run("成都锦城学院")
    set_font(run, HEI, 18, True)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_after = Pt(16)
    run = p.add_run("毕业论文（设计）版权使用授权书")
    set_font(run, HEI, 18, True)

    decl_body(
        "本毕业论文（设计）作者同意学校保留并向国家有关部门或机构送交论文的复印件和电子版，允许论文被查阅和借阅。本人授权成都锦城学院可以将本毕业论文（设计）的全部或部分内容编入有关数据库进行检索，可以采用影印、缩印或扫描等复制手段保存和汇编本毕业论文（设计）。",
        spacing=28.5,
        gap_before=52,
    )

    for _ in range(5):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(10.13))
    add_inline(p, "作者签名：\t指导教师签名：", size=14, font="等线")
    for _ in range(2):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(6)
    for pos in (Cm(2.47), Cm(3.71), Cm(4.95), Cm(9.15), Cm(11.61), Cm(12.85), Cm(14.09)):
        p.paragraph_format.tab_stops.add_tab_stop(pos)
    add_inline(p, "日期：\t年\t月\t日\t日期：\t年\t月\t日", size=14, font="等线")

    # ---- 正文 Markdown ----
    with open(md_path, encoding="utf-8") as fp:
        lines = fp.read().split("\n")

    def is_chapter(title):
        return bool(re.match(r"^\d+\s", title))

    i = 0
    toc_done = False
    in_en_abstract = False
    n = len(lines)

    doc.add_page_break()

    while i < n:
        line = lines[i].rstrip()
        if not line.strip():
            i += 1
            continue

        if line.startswith("# "):
            title = line[2:].strip()
            in_en_abstract = (title == "Abstract")
            if is_chapter(title) and title.startswith("1") and not toc_done:
                doc.add_page_break()
                h = doc.add_paragraph()
                h.alignment = WD_ALIGN_PARAGRAPH.CENTER
                h.paragraph_format.first_line_indent = Pt(0)
                h.paragraph_format.space_before = Pt(2)
                h.paragraph_format.space_after = Pt(10)
                run = h.add_run("目  录")
                set_font(run, HEI, 18, False)

                p = doc.add_paragraph()
                p.paragraph_format.first_line_indent = Pt(0)
                add_field(p, 'TOC \\o "1-3" \\h \\z \\u', size=12)

                new_sec = doc.add_section(WD_SECTION.NEW_PAGE)
                set_section_margins(new_sec, top=2.9, bottom=3.02, left=3.0, right=2.5)
                new_sec.header.is_linked_to_previous = True
                new_sec.footer.is_linked_to_previous = True
                page_number_format(new_sec, "decimal", 1)
                toc_done = True

            if title in ("摘要", "Abstract"):
                if title == "Abstract":
                    # 强制分页：彻底杜绝英文摘要标题掉进中文摘要页
                    doc.add_page_break()
                i += 1
                picked = []
                while i < n and len(picked) < 3:
                    if lines[i].strip():
                        picked.append(lines[i].strip())
                    i += 1
                tight = title == "Abstract"
                for k, txt in enumerate(picked):
                    para = doc.add_paragraph()
                    para.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    pf = para.paragraph_format
                    pf.first_line_indent = Pt(0)
                    pf.keep_with_next = True
                    if k == 0:
                        pf.space_before = Pt(2)
                        pf.space_after = Pt(14 if tight else 26)
                        if tight:
                            pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
                            pf.line_spacing = Pt(23)
                        add_inline(para, txt, size=18, bold=tight, font=(TNR if tight else HEI))
                    elif tight:
                        pf.space_after = Pt(10 if k == 1 else 14)
                        add_inline(para, txt, size=14, bold=True, font=TNR)
                    else:
                        pf.space_after = Pt(18 if k == 1 else 20)
                        # 参考论文实测：中文摘要“专业/学生/指导老师”为楷体 14pt 加粗
                        add_inline(para, txt, size=14, bold=True, font="楷体")
                continue

            hov = overrides.get("headings", {}).get(title, {})
            top_offset = (is_chapter(title) and not title.startswith("1 ")) or title in ("参考文献", "致谢")

            h = doc.add_paragraph(style="Heading 1")
            h.paragraph_format.page_break_before = hov.get("page_break_before", top_offset)
            if is_chapter(title):
                h.paragraph_format.space_before = Pt(hov.get("space_before_pt", 8 if title.startswith("1 ") else 0))
            if title in ("参考文献", "致谢"):
                h.paragraph_format.space_before = Pt(0)
                h.paragraph_format.space_after = Pt(8)
            if top_offset:
                h.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
                h.paragraph_format.line_spacing = Pt(25.5)
            # 编号与标题文本之间统一为 2 个半角空格（对齐 REF 实测）
            fmt_title = re.sub(r"^(\d+(?:\.\d+)*)\s+", r"\1  ", title)
            add_inline(h, fmt_title, size=18, font=HEI)
            i += 1
            continue

        if line.startswith("## "):
            title = line[3:].strip()
            hov = overrides.get("headings", {}).get(title, {})
            h = doc.add_paragraph(style="Heading 2")
            if hov.get("page_break_before"):
                h.paragraph_format.page_break_before = True
            if "space_before_pt" in hov:
                h.paragraph_format.space_before = Pt(hov["space_before_pt"])
            fmt_title = re.sub(r"^(\d+(?:\.\d+)*)\s+", r"\1  ", title)
            add_inline(h, fmt_title, size=14, font=HEI)
            i += 1
            continue

        if line.startswith("### "):
            title = line[4:].strip()
            hov = overrides.get("headings", {}).get(title, {})
            h = doc.add_paragraph(style="Heading 3")
            if hov.get("page_break_before"):
                h.paragraph_format.page_break_before = True
            if "space_before_pt" in hov:
                h.paragraph_format.space_before = Pt(hov["space_before_pt"])
            fmt_title = re.sub(r"^(\d+(?:\.\d+)*)\s+", r"\1  ", title)
            add_inline(h, fmt_title, size=12, font=HEI)
            i += 1
            continue

        if line.startswith("#### "):
            title = line[5:].strip()
            hov = overrides.get("headings", {}).get(title, {})
            h = doc.add_paragraph(style="Heading 4")
            if hov.get("page_break_before"):
                h.paragraph_format.page_break_before = True
            add_inline(h, title, size=12, font=HEI)
            i += 1
            continue

        m = re.match(r"^\*\*（[一二三四五六七八九十]+）.*\*\*$", line.strip())
        if m:
            sub_txt = line.strip().strip("*")
            hov = overrides.get("headings", {}).get(sub_txt, {})
            h = doc.add_paragraph()
            pf = h.paragraph_format
            pf.first_line_indent = Pt(24)
            pf.space_before = Pt(hov.get("space_before_pt", 2))
            pf.space_after = Pt(0)
            pf.keep_with_next = True
            pf.keep_together = True
            if hov.get("page_break_before"):
                pf.page_break_before = True
            add_inline(h, sub_txt, size=12, font=SONG)
            i += 1
            continue

        if line.strip() == "<!--break-->":
            doc.add_page_break()
            i += 1
            continue

        if line.startswith("!["):
            m = re.match(r"^!\[(.*?)\]\((.*?)\)$", line.strip())
            if m:
                img = os.path.normpath(os.path.join(FINAL, m.group(2)))
                if os.path.exists(img):
                    add_image(doc, img, overrides=overrides)
                i += 1
                continue

        sline = line.strip()
        if (
            sline.startswith("图 ")
            and re.match(r"^图 \d+-\d+\s+\S", sline)
            and not sline.endswith(("。", "；", "，", "："))
            and len(sline) <= 60
        ):
            add_caption(doc, sline, keep_next=False)
            i += 1
            continue

        if (
            sline.startswith("表 ")
            and re.match(r"^表 \d+-\d+\s+\S", sline)
            and not sline.endswith(("。", "；", "，", "："))
            and len(sline) <= 60
        ):
            caption = sline
            cap_m = re.match(r"^(表\s*\d+-\d+)", caption)
            cap_key = cap_m.group(1) if cap_m else caption
            tov = overrides.get("tables", {}).get(cap_key, {})
            j = i + 1
            while j < n and not lines[j].strip():
                j += 1
            if j < n and lines[j].lstrip().startswith("|"):
                add_caption(
                    doc,
                    caption,
                    keep_next=True,
                    page_break_before=tov.get("page_break_before", False),
                )
                rows = []
                while j < n and lines[j].lstrip().startswith("|"):
                    raw = lines[j].strip().strip("|")
                    cells = [c.strip() for c in raw.split("|")]
                    if not re.match(r"^:?-{2,}", cells[0]):
                        rows.append(cells)
                    j += 1
                if rows:
                    build_table(doc, rows, caption_key=cap_key, overrides=overrides)
                i = j
                continue
            add_caption(doc, caption)
            i += 1
            continue

        if (
            sline.startswith("代码 ")
            and re.match(r"^代码 \d+-\d+\s+\S", sline)
            and not sline.endswith(("。", "；", "，", "："))
            and len(sline) <= 60
        ):
            # 参考论文 P49：代码标题居中、五号（10.5pt）全行加粗，与下方代码框绑定
            add_caption(doc, sline, keep_next=True, space_before=6.0, space_after=3.0)
            i += 1
            continue

        if line.strip().startswith("```"):
            j = i + 1
            block = []
            while j < n and not lines[j].strip().startswith("```"):
                block.append(lines[j].rstrip())
                j += 1
            add_code(doc, block)
            i = j + 1
            continue

        if line.lstrip().startswith("|"):
            rows = []
            j = i
            while j < n and lines[j].lstrip().startswith("|"):
                raw = lines[j].strip().strip("|")
                cells = [c.strip() for c in raw.split("|")]
                if not re.match(r"^:?-{2,}", cells[0]):
                    rows.append(cells)
                j += 1
            if rows:
                build_table(doc, rows, overrides=overrides)
            i = j
            continue

        p = doc.add_paragraph()
        text = line.strip()
        if re.match(r"^\[\d+\]", text):
            pf = p.paragraph_format
            pf.left_indent = Cm(0.65)
            pf.first_line_indent = Cm(-0.65)
            pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            pf.line_spacing = Pt(22)
            pf.space_before = Pt(0)
            pf.space_after = Pt(0)
            # 左对齐防止长 DOI 导致第一行汉字被两端对齐拉得稀疏难看
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            add_inline(p, text, size=10.5)
            i += 1
            continue

        # 兼容 Markdown 加粗标签（如 **关键词**：）
        if in_en_abstract:
            p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            p.paragraph_format.line_spacing = Pt(18.5)
        clean_head = re.sub(r"^\*\*(摘要|关键词|Abstract|Key Words)\*\*", r"\1", text)
        label_specs = [
            ("摘要：", 12, False, HEI, 0),
            ("关键词：", 12, False, HEI, 14),
            ("Abstract:", 12, True, TNR, 0),
            ("Key Words:", 12, True, TNR, 10),
        ]
        matched = False
        for label, size, bold, font, sp_before in label_specs:
            if clean_head.startswith(label):
                if label == "Key Words:":
                    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                if sp_before:
                    p.paragraph_format.space_before = Pt(sp_before)
                r1 = p.add_run(label)
                set_font(r1, font, size, bold=bold)
                rest = clean_head[len(label):]
                if rest.startswith(" "):
                    rest = rest[1:]
                    r1.text = label + " "
                add_inline(p, rest, size=size)
                matched = True
                break
        if not matched:
            if (
                (re.match(r"^代码\s*\d+-\d+\s+\S", text) and not text.endswith(("。", "；")))
                or re.match(r"^\d+、[^\n]{2,35}$", text)
                or re.match(r"^（[一二三四五六七八九十]+）[^\n]{2,25}$", text)
            ):
                p.paragraph_format.keep_with_next = True
            add_inline(p, text)
        i += 1

    doc.save(out_path)
    return out_path


if __name__ == "__main__":
    md, _ = merge()
    out = build_docx(md, os.path.join(FINAL, "论文终稿.docx"))
    print("docx:", out, os.path.getsize(out), "bytes")
