# -*- coding: utf-8 -*-
"""填充《专业综合实战2-实训报告册.docx》封面、成绩统计表项目名称及 6 份报告表头信息。

仅修改：
  1. 封面 P[12] 的学生姓名（李洋）与学号（233020152）
  2. 成绩统计表（Table[0]）第 1–6 行的项目名称
  3. 6 份报告表头（Table[1..6]）的姓名、学号与按周递推日期（地点留空）

不触碰任何正文内容、表格数据、嵌入图片或外框结构。
"""
import copy
import os
from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCX_PATH = os.path.join(ROOT, "docs", "实训报告册", "专业综合实战2-实训报告册.docx")

STUDENT_NAME = "李洋"
STUDENT_ID = "233020152"

PROJECT_NAMES = [
    "需求分析",
    "概要设计",
    "详细设计",
    "项目开发",
    "项目部署安装",
    "项目系统测试",
]

PROJECT_DATES = [
    "2026年11月4日",
    "2026年11月11日",
    "2026年11月18日",
    "2026年11月25日",
    "2026年12月2日",
    "2026年12月9日",
]


def set_song_run(run, size_pt=10.5, bold=False, underline=False):
    run.font.name = "宋体"
    run.font.size = Pt(size_pt)
    run.font.bold = bold
    if underline:
        run.font.underline = True
    run.font.color.rgb = RGBColor(0, 0, 0)
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rfonts.set(qn(attr), "宋体")


def fill_cover(doc):
    p = doc.paragraphs[12]
    if "学生姓名：" not in p.text or "学号：" not in p.text:
        raise RuntimeError(f"封面 P[12] 内容异常：{p.text!r}")

    # 1) 定位“学生姓名：”后的空白占位 run（run[3]）
    name_done = False
    for r in p.runs:
        if r.text == "           ":
            r.text = f"   {STUDENT_NAME}    "
            set_song_run(r, size_pt=15.0, bold=True, underline=True)
            name_done = True
            break
    if not name_done:
        raise RuntimeError("未找到封面学生姓名占位 run")

    # 2) 在“学号：”后的第一个 <w:tab/> 前插入带下划线加粗学号 run
    id_done = False
    for idx, r in enumerate(p.runs):
        if r.text == "学号：":
            next_run = p.runs[idx + 1]
            new_r = copy.deepcopy(r._r)
            # 保留下划线与加粗，设置文本
            rPr = new_r.find(qn("w:rPr"))
            if rPr is None:
                rPr = OxmlElement("w:rPr")
                new_r.insert(0, rPr)
            if rPr.find(qn("w:u")) is None:
                u = OxmlElement("w:u")
                u.set(qn("w:val"), "single")
                rPr.append(u)
            t_el = new_r.find(qn("w:t"))
            t_el.set(qn("xml:space"), "preserve")
            t_el.text = f"  {STUDENT_ID} "
            next_run._r.addprevious(new_r)
            id_done = True
            break
    if not id_done:
        raise RuntimeError("未找到封面学号标签 run")


def fill_grade_table(doc):
    t0 = doc.tables[0]
    for idx, pname in enumerate(PROJECT_NAMES, 1):
        cell = t0.rows[idx].cells[0]
        p = cell.paragraphs[0]
        if not p.text.strip().startswith(f"项目 {idx}："):
            raise RuntimeError(f"成绩表 Row {idx} C0 格式异常：{p.text!r}")
        # 适度减小左侧缩进，保证“项目 5：项目部署安装”等 10 字单行不折行
        pPr = p._p.get_or_add_pPr()
        ind = pPr.find(qn("w:ind"))
        if ind is None:
            ind = OxmlElement("w:ind")
            pPr.append(ind)
        ind.set(qn("w:left"), "160")

        # 如尚未追加项目名则追加；所有 run 设为 14pt 以稳妥单行显示
        if pname not in p.text:
            r = p.add_run(pname)
            set_song_run(r, size_pt=14.0, bold=False)
        for r in p.runs:
            r.font.size = Pt(14.0)


def set_header_cell(cell, text):
    cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    # 保留第一个段落，清除多余空段落
    for extra_p in list(cell.paragraphs[1:]):
        extra_p._p.getparent().remove(extra_p._p)
    p = cell.paragraphs[0]
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(text)
    set_song_run(r, size_pt=10.5, bold=False)


def fill_report_headers(doc):
    for ti in range(1, 7):
        tbl = doc.tables[ti]
        date_str = PROJECT_DATES[ti - 1]
        set_header_cell(tbl.rows[1].cells[1], STUDENT_NAME)
        set_header_cell(tbl.rows[1].cells[3], STUDENT_ID)
        set_header_cell(tbl.rows[2].cells[5], date_str)


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")
    doc = Document(DOCX_PATH)
    fill_cover(doc)
    fill_grade_table(doc)
    fill_report_headers(doc)
    doc.save(DOCX_PATH)
    print(f"Filled metadata in {DOCX_PATH}")


if __name__ == "__main__":
    main()
