# -*- coding: utf-8 -*-
"""对照《论文终稿.docx》统一《专业综合实战2-实训报告册.docx》的文字字体。

严格约束：
  1. 项目 1–6（Table[1, 2, 3, 4, 5, 6]）的 R7C0 直接段落按论文正文/标题样式同步。
  2. 表格之外只同步封面、成绩表标题和 6 个项目页标题；保留原模板字号与布局。
  3. 不碰成绩表（Table[0]）、外框表头/成绩行，也不碰 R7C0 内部嵌套的数据表和代码块框。
"""
import os
import re
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCX_PATH = os.path.join(ROOT, "docs", "实训报告册", "专业综合实战2-实训报告册.docx")

SONG = "宋体"
HEI = "黑体"
KAI = "楷体"
ZHONGSONG = "华文中宋"
TNR = "Times New Roman"
BLACK = RGBColor(0, 0, 0)


def apply_run_font(run, ea_font, size_pt, bold=None, asc_font=None):
    if bold is not None:
        run.font.bold = bold
    run.font.name = ea_font
    run.font.size = Pt(size_pt)
    run.font.color.rgb = BLACK

    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    asc = asc_font or (HEI if ea_font == HEI else TNR)
    rfonts.set(qn("w:eastAsia"), ea_font)
    rfonts.set(qn("w:ascii"), asc)
    rfonts.set(qn("w:hAnsi"), asc)
    rfonts.set(qn("w:cs"), asc)


def classify_paragraph(p):
    t = p.text.strip()
    if not t:
        return None
    if re.match(r"^[一二三四五六七八九十]+、", t):
        return "h1"
    if re.match(r"^\d+\.\d+\s", t) or t == "核心模块前端实现效果":
        return "h2"
    if t.startswith("图 "):
        return "fig"
    if t.startswith("表 "):
        return "tbl"
    if t.startswith("代码 "):
        return "code"
    if t.startswith("•"):
        return "bullet"

    # 兜底根据当前字体识别一级/二级标题，其余归为正文段落
    if p.runs:
        r = p.runs[0]
        rpr = r._element.find(qn("w:rPr"))
        rf = rpr.find(qn("w:rFonts")) if rpr is not None else None
        ea = rf.get(qn("w:eastAsia")) if rf is not None else None
        sz = r.font.size.pt if r.font.size else None
        if ea == HEI and sz in (12.0, 14.0) and not re.match(r"^\d", t):
            return "h1"
        if ea == HEI and sz in (10.5, 12.0):
            return "h2"
        if ea == SONG:
            return "body"
    return "other"


def style_paragraph(p, cat):
    pf = p.paragraph_format
    if cat == "h1":
        pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
        pf.first_line_indent = Pt(0)
        pf.left_indent = Pt(0)
        pf.space_before = Pt(10)
        pf.space_after = Pt(6)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(24)
        pf.keep_with_next = True
        pf.keep_together = True
        for r in p.runs:
            apply_run_font(r, HEI, 14, bold=False, asc_font=HEI)
    elif cat == "h2":
        pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
        pf.first_line_indent = Pt(0)
        pf.left_indent = Pt(0)
        pf.space_before = Pt(8)
        pf.space_after = Pt(4)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(22)
        pf.keep_with_next = True
        pf.keep_together = True
        for r in p.runs:
            apply_run_font(r, HEI, 12, bold=False, asc_font=HEI)
    elif cat == "fig":
        pf.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pf.first_line_indent = Pt(0)
        pf.left_indent = Pt(0)
        pf.space_before = Pt(4)
        pf.space_after = Pt(8)
        pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
        pf.line_spacing = None
        pf.keep_together = True
        for r in p.runs:
            apply_run_font(r, SONG, 10.5, bold=True, asc_font=TNR)
    elif cat in ("tbl", "code"):
        pf.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pf.first_line_indent = Pt(0)
        pf.left_indent = Pt(0)
        pf.space_before = Pt(8)
        pf.space_after = Pt(3)
        pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
        pf.line_spacing = None
        pf.keep_with_next = True
        pf.keep_together = True
        for r in p.runs:
            apply_run_font(r, SONG, 10.5, bold=True, asc_font=TNR)
    elif cat == "body":
        pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        pf.first_line_indent = Pt(24)
        pf.left_indent = Pt(0)
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(22)
        for r in p.runs:
            apply_run_font(r, SONG, 12, bold=bool(r.font.bold), asc_font=TNR)
    elif cat == "bullet":
        pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        pf.left_indent = Pt(24)
        pf.first_line_indent = Pt(-14)
        pf.space_before = Pt(0)
        pf.space_after = Pt(2)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(22)
        for r in p.runs:
            apply_run_font(r, SONG, 12, bold=bool(r.font.bold), asc_font=TNR)


def style_front_matter(doc):
    """同步表格外文字字体，保留模板字号、行距和对齐方式。"""
    counts = {"cover": 0, "meta": 0, "score": 0, "report": 0}
    for p in doc.paragraphs:
        text = p.text.strip()
        if not text:
            continue
        if text == "实训报告册":
            cat = "cover"
            font_name, asc_font, bold = ZHONGSONG, TNR, True
        elif text.startswith(("课程名称：", "学生姓名：")):
            cat = "meta"
            font_name, asc_font, bold = KAI, TNR, None
        elif text == "实训项目成绩统计表":
            cat = "score"
            font_name, asc_font, bold = HEI, TNR, True
        elif text == "成都锦城学院实训报告":
            cat = "report"
            font_name, asc_font, bold = HEI, TNR, True
        else:
            continue
        for r in p.runs:
            if not r.text:
                continue
            size = r.font.size.pt if r.font.size is not None else None
            if size is None and p.style.font.size is not None:
                size = p.style.font.size.pt
            if size is None:
                raise RuntimeError(f"表格外文字缺少可用字号：{text}")
            apply_run_font(
                r,
                font_name,
                size,
                bold=bold if bold is not None else bool(r.font.bold),
                asc_font=asc_font,
            )
        counts[cat] += 1
    expected = {"cover": 1, "meta": 2, "score": 1, "report": 6}
    if counts != expected:
        raise RuntimeError(f"表格外文字分类计数异常：actual={counts}, expected={expected}")
    return counts


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")

    doc = Document(DOCX_PATH)
    front_counts = style_front_matter(doc)
    counts = {"h1": 0, "h2": 0, "fig": 0, "tbl": 0, "code": 0, "body": 0, "bullet": 0}
    others = []

    for ti in (1, 2, 3, 4, 5, 6):
        cell = doc.tables[ti].rows[7].cells[0]
        for p in cell.paragraphs[1:]:
            cat = classify_paragraph(p)
            if cat is None:
                continue
            if cat == "other":
                others.append((ti, p.text.strip()[:40]))
                continue
            style_paragraph(p, cat)
            counts[cat] += 1

    if others:
        raise RuntimeError(f"发现未分类段落：{others}")

    expected = {"h1": 23, "h2": 23, "fig": 22, "tbl": 37, "code": 10, "body": 50, "bullet": 4}
    if counts != expected:
        raise RuntimeError(f"段落分类计数异常：actual={counts}, expected={expected}")

    doc.save(DOCX_PATH)
    print(f"Synced thesis paragraph styles in {DOCX_PATH}: {counts} (total={sum(counts.values())})")
    print(f"Synced non-table fonts: {front_counts}")


if __name__ == "__main__":
    main()
