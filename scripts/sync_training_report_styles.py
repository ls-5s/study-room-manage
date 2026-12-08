# -*- coding: utf-8 -*-
"""对照《论文终稿.docx》统一《专业综合实战2-实训报告册.docx》正文区段落字体样式。

严格约束：
  1. 仅操作项目 1–4 与项目 6（Table[1, 2, 3, 4, 6]）的 R7C0 单元格直接段落（跳过 p[0]）。
  2. 100% 不碰任何表格：不碰成绩表（Table[0]）、项目 5（Table[5]）、外框表头/成绩行，
     也不碰 R7C0 内部嵌套的 55 个数据表和 10 个代码块框。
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


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")

    doc = Document(DOCX_PATH)
    counts = {"h1": 0, "h2": 0, "fig": 0, "tbl": 0, "code": 0, "body": 0, "bullet": 0}
    others = []

    for ti in (1, 2, 3, 4, 6):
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

    expected = {"h1": 20, "h2": 18, "fig": 38, "tbl": 56, "code": 10, "body": 36, "bullet": 4}
    if counts != expected:
        raise RuntimeError(f"段落分类计数异常：actual={counts}, expected={expected}")

    doc.save(DOCX_PATH)
    print(f"Synced thesis paragraph styles in {DOCX_PATH}: {counts} (total={sum(counts.values())})")


if __name__ == "__main__":
    main()
