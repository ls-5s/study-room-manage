# -*- coding: utf-8 -*-
"""基于学校原版模板《完整版V2.docx》进行严格原位编辑，生成《专业综合实战2-实训报告册.docx》。

严格守则：
  1. 直接加载原始模板，绝不修改封面、校徽、页边距、页眉页脚、成绩统计表（Table[0]）、
     6 份报告的全部表头行（Row 0..6）与成绩行（Row 8），以及各正文单元格首行
     「内容、过程及结果分析」。
  2. 项目 5（Table[5] 项目部署安装）100% 保持原样，一字不动。
  3. 仅在项目 1–4（原 #EE0000 红字提纲区）和项目 6（项目系统测试）的正文单元格 R7C0 中
     原位填充依据论文终稿与真实前端代码整理的内容、图表与编号代码。
  4. 仅输出 .docx，不生成 PDF。
"""
import os
import re
from PIL import Image
from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF_ROOT = os.environ.get("THESIS_REF_DIR") or ROOT
TEMPLATE_DOCX = os.environ.get("TEMPLATE_DOCX") or os.path.join(
    ROOT, "docs", "实训报告册", "template_original.docx"
)

THESIS_MD = os.path.join(REF_ROOT, "docs", "论文终稿", "论文终稿.md")
THESIS_PNG = os.path.join(REF_ROOT, "thesis", "figures", "png")
THESIS_SHOTS = os.path.join(REF_ROOT, "thesis", "figures", "screenshots")
USER_GUIDE_SHOTS = os.path.join(REF_ROOT, "docs", "assets", "user-guide")
NEW_FIGS = os.path.join(ROOT, "docs", "实训报告册", "figures")
OUT_DIR = os.path.join(ROOT, "docs", "实训报告册")
OUT_DOCX = os.path.join(OUT_DIR, "专业综合实战2-实训报告册.docx")

SONG = "宋体"
HEI = "黑体"
TNR = "Times New Roman"
MONO = "Consolas"

# 原模板 R7C0 实测 tcW = 9894 dxa (17.45 cm)，留足左右边距确保绝不撑破原外框
NESTED_W_CM = 16.0
MAX_IMG_W_CM = 14.8
MAX_IMG_H_CM = 11.8


# =========================
# 1. Markdown 解析与源码读取
# =========================

def load_thesis_text():
    with open(THESIS_MD, encoding="utf-8-sig") as f:
        return f.read()


def clean_md(text):
    text = re.sub(r"<sup>\[[^\]]+\]</sup>", "", text)
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    return text.strip()


def extract_md_table(md_text, caption_prefix):
    pattern = re.compile(
        r"^" + re.escape(caption_prefix) + r"[^\n]*\n+(?:(?:\n)*)((?:\|[^\n]+\n)+)",
        re.M,
    )
    m = pattern.search(md_text)
    if not m:
        raise ValueError(f"未在论文中找到表格：{caption_prefix}")
    raw_lines = [ln.strip() for ln in m.group(1).strip().splitlines() if ln.strip().startswith("|")]
    rows = []
    for idx, ln in enumerate(raw_lines):
        cells = [clean_md(c.strip()) for c in ln.strip("|").split("|")]
        if idx == 1 and all(re.match(r"^:?-{2,}:?$", c.replace(" ", "")) for c in cells):
            continue
        rows.append(cells)
    return rows


def extract_thesis_code_blocks(md_text):
    pattern = re.compile(r"^(代码\s*5-\d+[^\n]*)\n+```[^\n]*\n([\s\S]*?)```", re.M)
    return [(m.group(1).strip(), m.group(2).rstrip()) for m in pattern.finditer(md_text)]


def read_code_slice(rel_path, start_line=1, end_line=None):
    full = os.path.join(ROOT, rel_path)
    with open(full, encoding="utf-8") as f:
        lines = f.read().splitlines()
    return "\n".join(lines[start_line - 1 : end_line]).rstrip()


# =========================
# 2. python-docx 样式辅助
# =========================

def set_font(run, name=SONG, size=10.5, bold=False, color=None, ascii_font=None):
    run.font.name = name
    run.font.size = Pt(size)
    run.font.bold = bold
    if color is not None:
        run.font.color.rgb = color
    else:
        run.font.color.rgb = RGBColor(0, 0, 0)
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    asc = ascii_font or (TNR if name == SONG else name)
    rfonts.set(qn("w:eastAsia"), name)
    rfonts.set(qn("w:ascii"), asc)
    rfonts.set(qn("w:hAnsi"), asc)
    rfonts.set(qn("w:cs"), asc)


def set_cell_shading(cell, fill_hex):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn("w:shd"))
    if shd is not None:
        tcPr.remove(shd)
    tcPr.append(parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>'))


def set_cell_margins(cell, top=60, bottom=60, left=80, right=80):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = tcPr.find(qn("w:tcMar"))
    if tcMar is not None:
        tcPr.remove(tcMar)
    tcMar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")
        tcMar.append(el)
    tcPr.append(tcMar)


def set_table_borders(table, color="444444", sz="6", inside_color="888888", inside_sz="4"):
    tblPr = table._tbl.tblPr
    old = tblPr.find(qn("w:tblBorders"))
    if old is not None:
        tblPr.remove(old)
    xml = (
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:right w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideH w:val="single" w:sz="{inside_sz}" w:space="0" w:color="{inside_color}"/>'
        f'<w:insideV w:val="single" w:sz="{inside_sz}" w:space="0" w:color="{inside_color}"/>'
        f"</w:tblBorders>"
    )
    tblPr.append(parse_xml(xml))


def set_table_fixed_width(table, widths_cm):
    total_dxa = int(round(sum(widths_cm) * 566.929))
    tblPr = table._tbl.tblPr
    for tag in ("w:tblW", "w:tblLayout"):
        el = tblPr.find(qn(tag))
        if el is not None:
            tblPr.remove(el)
    tblW = OxmlElement("w:tblW")
    tblW.set(qn("w:w"), str(total_dxa))
    tblW.set(qn("w:type"), "dxa")
    tblPr.append(tblW)
    tblLayout = OxmlElement("w:tblLayout")
    tblLayout.set(qn("w:type"), "fixed")
    tblPr.append(tblLayout)

    tblGrid = table._tbl.tblGrid
    if tblGrid is not None:
        table._tbl.remove(tblGrid)
    tblGrid = OxmlElement("w:tblGrid")
    for w in widths_cm:
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(int(round(w * 566.929))))
        tblGrid.append(gc)
    tblPr.addnext(tblGrid)


def set_cell_width(cell, width_cm):
    tcPr = cell._tc.get_or_add_tcPr()
    tcW = tcPr.find(qn("w:tcW"))
    if tcW is not None:
        tcPr.remove(tcW)
    tcW = OxmlElement("w:tcW")
    tcW.set(qn("w:w"), str(int(round(width_cm * 566.929))))
    tcW.set(qn("w:type"), "dxa")
    tcPr.append(tcW)


def set_row_cant_split(row):
    trPr = row._tr.get_or_add_trPr()
    if trPr.find(qn("w:cantSplit")) is None:
        trPr.append(OxmlElement("w:cantSplit"))


def set_row_header(row):
    trPr = row._tr.get_or_add_trPr()
    if trPr.find(qn("w:tblHeader")) is None:
        trPr.append(OxmlElement("w:tblHeader"))


def clear_cell_after_first_paragraph(cell):
    """严格保留 cell 的第一个段落（p[0] '内容、过程及结果分析'）与 tcPr，仅删除 p[0] 之后的子节点。"""
    tc = cell._tc
    children = list(tc)
    kept_first_p = False
    for child in children:
        if child.tag == qn("w:tcPr"):
            continue
        if child.tag == qn("w:p") and not kept_first_p:
            kept_first_p = True
            continue
        tc.remove(child)


# =========================
# 3. 单元格内容写入器
# =========================

class CellBuilder:
    def __init__(self, cell):
        self.cell = cell

    def h1(self, text):
        """一级标题：对齐论文二级标题 14pt（四号）不加粗黑体。"""
        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(10)
        p.paragraph_format.space_after = Pt(6)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        p.paragraph_format.line_spacing = Pt(24)
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.keep_together = True
        r = p.add_run(text)
        set_font(r, HEI, 14, bold=False, ascii_font=HEI)
        return p

    def h2(self, text):
        """二级标题：对齐论文三级标题 12pt（小四）不加粗黑体。"""
        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        p.paragraph_format.line_spacing = Pt(22)
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.keep_together = True
        r = p.add_run(text)
        set_font(r, HEI, 12, bold=False, ascii_font=HEI)
        return p

    def para(self, text, indent=True, bold_prefix=None, space_after=0):
        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.first_line_indent = Pt(24) if indent else Pt(0)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(space_after)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        p.paragraph_format.line_spacing = Pt(22)
        if bold_prefix:
            rb = p.add_run(bold_prefix)
            set_font(rb, SONG, 12, bold=True)
        r = p.add_run(text)
        set_font(r, SONG, 12, bold=False)
        return p

    def bullet(self, bold_head, text):
        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.left_indent = Pt(24)
        p.paragraph_format.first_line_indent = Pt(-14)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        p.paragraph_format.line_spacing = Pt(22)
        r0 = p.add_run("• ")
        set_font(r0, SONG, 12, bold=True)
        if bold_head:
            r1 = p.add_run(bold_head)
            set_font(r1, SONG, 12, bold=True)
        r2 = p.add_run(text)
        set_font(r2, SONG, 12, bold=False)
        return p

    def table_caption(self, caption):
        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.keep_together = True
        r = p.add_run(caption)
        set_font(r, SONG, 10.5, bold=True)
        return p

    def nested_table(self, headers, rows, col_weights=None, caption=None, font_size=8.5, center_cols=None):
        if caption:
            self.table_caption(caption)
        ncols = len(headers)
        if not col_weights or len(col_weights) != ncols:
            lens = [max(len(str(headers[c])), 4) for c in range(ncols)]
            for row in rows[:25]:
                for c in range(min(ncols, len(row))):
                    lens[c] = max(lens[c], min(len(str(row[c])), 36))
            col_weights = [max(w, 4) for w in lens]
        total_w = sum(col_weights)
        widths = [round(NESTED_W_CM * (w / total_w), 2) for w in col_weights]
        widths[-1] = round(NESTED_W_CM - sum(widths[:-1]), 2)

        tbl = self.cell.add_table(rows=1 + len(rows), cols=ncols)
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        tbl.autofit = False
        set_table_borders(tbl, color="444444", sz="6", inside_color="888888", inside_sz="4")
        set_table_fixed_width(tbl, widths)

        center_cols = set(center_cols or [])

        hdr_row = tbl.rows[0]
        set_row_header(hdr_row)
        set_row_cant_split(hdr_row)
        for c, htext in enumerate(headers):
            cell = hdr_row.cells[c]
            set_cell_width(cell, widths[c])
            set_cell_shading(cell, "EAF0F4")
            set_cell_margins(cell, top=50, bottom=50, left=65, right=65)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent = Pt(0)
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            p.paragraph_format.line_spacing = Pt(13)
            r = p.add_run(str(htext))
            set_font(r, HEI, font_size, bold=True)

        for r_idx, rdata in enumerate(rows):
            row = tbl.rows[r_idx + 1]
            set_row_cant_split(row)
            fill = "F9FBFC" if r_idx % 2 == 1 else None
            for c in range(ncols):
                val = str(rdata[c]) if c < len(rdata) else ""
                if len(val) > 16 and ("/" in val or "_" in val):
                    val = val.replace("/", "/\u200b").replace("_", "_\u200b")
                cell = row.cells[c]
                set_cell_width(cell, widths[c])
                if fill:
                    set_cell_shading(cell, fill)
                set_cell_margins(cell, top=42, bottom=42, left=60, right=60)
                cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                p = cell.paragraphs[0]
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER if c in center_cols else WD_ALIGN_PARAGRAPH.LEFT
                p.paragraph_format.first_line_indent = Pt(0)
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(0)
                p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
                p.paragraph_format.line_spacing = Pt(12.5)
                r = p.add_run(val)
                set_font(r, SONG, font_size)

        sp = self.cell.add_paragraph()
        sp.paragraph_format.space_before = Pt(0)
        sp.paragraph_format.space_after = Pt(2)
        sp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        sp.paragraph_format.line_spacing = Pt(4)
        return tbl

    def figure(self, img_path, caption, max_w_cm=MAX_IMG_W_CM, max_h_cm=MAX_IMG_H_CM):
        if not os.path.exists(img_path):
            raise FileNotFoundError(f"图片缺失：{img_path}")
        with Image.open(img_path) as im:
            iw, ih = im.size
        ratio = ih / iw
        w = max_w_cm
        h = w * ratio
        if h > max_h_cm:
            h = max_h_cm
            w = h / ratio

        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(5)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.keep_with_next = True
        run = p.add_run()
        run.add_picture(img_path, width=Cm(round(w, 2)))

        cp = self.cell.add_paragraph()
        cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cp.paragraph_format.first_line_indent = Pt(0)
        cp.paragraph_format.space_before = Pt(4)
        cp.paragraph_format.space_after = Pt(8)
        cp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        cp.paragraph_format.keep_together = True
        cr = cp.add_run(caption)
        set_font(cr, SONG, 10.5, bold=True)

    def code_block(self, code_title, code_text, note=None):
        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.keep_together = True
        r = p.add_run(code_title)
        set_font(r, SONG, 10.5, bold=True)

        tbl = self.cell.add_table(rows=1, cols=1)
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        tbl.autofit = False
        set_table_borders(tbl, color="B8C4CC", sz="4", inside_color="B8C4CC", inside_sz="4")
        set_table_fixed_width(tbl, [NESTED_W_CM])
        cell = tbl.rows[0].cells[0]
        set_cell_width(cell, NESTED_W_CM)
        set_cell_shading(cell, "F5F7F9")
        set_cell_margins(cell, top=65, bottom=65, left=95, right=85)

        lines = code_text.splitlines()
        first = True
        for idx, line in enumerate(lines, 1):
            cp = cell.paragraphs[0] if first else cell.add_paragraph()
            first = False
            cp.alignment = WD_ALIGN_PARAGRAPH.LEFT
            cp.paragraph_format.first_line_indent = Pt(0)
            cp.paragraph_format.space_before = Pt(0)
            cp.paragraph_format.space_after = Pt(0)
            cp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            cp.paragraph_format.line_spacing = Pt(11.5)
            num_run = cp.add_run(f"{idx:02d}  ")
            set_font(num_run, MONO, 8.0, color=RGBColor(130, 140, 148), ascii_font=MONO)
            code_run = cp.add_run(line)
            set_font(code_run, MONO, 8.2, color=RGBColor(28, 34, 40), ascii_font=MONO)

        sp = self.cell.add_paragraph()
        sp.paragraph_format.space_before = Pt(0)
        sp.paragraph_format.space_after = Pt(2)
        sp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        sp.paragraph_format.line_spacing = Pt(4)

        if note:
            self.para(note, indent=True, bold_prefix="实现说明：", space_after=4)


# =========================
# 4. 原位填充各项目正文格
# =========================

def fill_project_1(cell, md_text):
    clear_cell_after_first_paragraph(cell)
    cb = CellBuilder(cell)

    cb.h1("一、项目名称")
    cb.para("基于 Vue3 的校园自习室预约管理系统", indent=True)

    cb.h1("二、项目背景概述")
    cb.para(
        "高校图书馆与教学楼自习室作为校园核心学习空间，座位总量受物理场地与建筑布局约束，短期内难以随考研、考公及期末复习高峰期的集中需求同步扩容。在传统以现场占座与人工纸质登记为主的管理模式下，普遍存在三类突出问题：一是座位使用状态高度不透明，学生往往需要跨楼层往返寻找空位，造成时间损耗；二是以书本、水杯长时间占位导致“占而不用”，实际资源利用率与公平性均难以保障；三是管理端缺少结构化的预约、签到与违约数据沉淀，难以准确识别高峰时段与热门区域，处理占座纠纷及设施报修往往滞后。"
    )
    cb.para(
        "近年来，国内高校陆续推进线上座位预约与移动端选座服务，但在工程落地过程中，若仅实现“在线选座”而缺少严格的并发冲突兜底、签到时间窗口约束、超窗失约自动处置与违约限制闭环，线上预约反而会将线下的“占而不用”演变为“约而不用”。同时，现有系统在空间可视化编辑方面大多停留在简单行列网格，难以直观呈现真实阅览室的门窗、过道、书架和桌组布局；在交互效率上，面对多房间、多时段与多条件筛选场景，学生查询路径偏长，管理人员对运营数据的交叉分析成本较高。"
    )
    cb.para(
        "为此，本项目围绕“可预约、可签到、可追溯、可配置”的闭环状态机思路，采用 Vue 3 + TypeScript 前端框架与 Node.js + Express + Sequelize + MySQL 后端架构，设计并实现校园自习室预约管理系统。系统以待签到、已签到、已完成、已取消和已失约五种核心状态组织预约生命周期，引入事务加锁与生成列唯一索引防重、签名二维码签到与人工核验、自动失约巡检与违约阈值限制、可视化平面图编辑（含 500 席综合阅览室模板），并结合大语言模型探索受限只读边界下的学生端自然语言找座与管理端运营证据分析。"
    )

    cb.h1("三、需求获取方法及选择该方法的目的")
    cb.para(
        "为全面准确地把握校园自习室场景下学生与管理员的真实诉求，避免仅凭主观臆断堆砌功能，本项目综合采用四种互补的需求获取方法，具体目的与产出见表 1-1。"
    )
    cb.nested_table(
        headers=["需求获取方法", "实施对象与范围", "选择该方法的目的", "核心产出"],
        rows=[
            ["用户访谈法", "高频自习学生（备考/日常）及图书馆/自习室值班管理员", "通过用户访谈深入挖掘占座纠纷、忘记带手机签到、超窗误判申诉、高峰期排座维护等隐性痛点与异常处理期望", "结构化访谈大纲与角色核心诉求清单"],
            ["问卷调查法", "面向校内各年级本科生群体设计结构化问卷", "系统收集选座决策维度（位置/时段/靠窗偏好）、签到窗口容忍度、违约处罚接受度及自然语言找座意愿", "12 题校园自习室预约需求调研问卷"],
            ["竞品分析法", "高校传统座位预约系统、商业付费自习室小程序、通用预约表单工具", "通过竞品分析横向对比既有方案在平面选座、防占座闭环、运营统计、权限边界与 AI 辅助方面的长短板，明确差异化切入点", "竞品多维度功能与机制对照表"],
            ["业务规则与文献调研法", "高校图书馆空间管理制度及相关座位管理、黑盒测试文献", "明确预约时区口径（Asia/Shanghai）、开放时段颗粒度、停机恢复豁免、安全脱敏与可追溯审计等合规与工程边界", "状态迁移规则表与非功能约束基线"],
        ],
        col_weights=[18, 22, 36, 24],
        caption="表 1-1 需求获取方法及选择目的对照表",
        font_size=8.5,
    )

    cb.h1("四、具体的需求调研数据")
    cb.para(
        "说明：以下访谈大纲、调研问卷与竞品对照表均为面向本课题设计的调研工具与横向对比分析框架，严格对应论文实际实现范围与业务边界，不虚构大样本抽样百分比。"
    )

    cb.h2("4.1 访谈大纲")
    cb.nested_table(
        headers=["受访角色", "访谈维度", "核心访谈问题"],
        rows=[
            ["学生代表", "找座与选座习惯", "1. 平时寻找自习座位平均耗时多久？最关注楼栋距离、空闲数量还是靠窗/静音分区？\n2. 面对 200 席以上大型阅览室，希望如何直观查看座位分布和实时占用情况？"],
            ["学生代表", "预约、签到与取消", "3. 希望提前几天开放预约？每日最多预约几个时段比较合理？\n4. 提前 30 分钟至开始后 15 分钟的签到窗口是否合理？若临时无法到场或未带手机该如何补救？"],
            ["学生代表", "违约与占座举报", "5. 对于“约而不来”设置累计违约限制天数是否认同？被他人用品占座时希望通过什么渠道举报与跟进？"],
            ["学生代表", "AI 找座边界", "6. 如果支持用自然语言提问找座，是否接受 AI 只推荐候选座位、最终仍由本人查看平面图并确认提交？"],
            ["自习室管理员", "空间与布局维护", "7. 新增或调整自习室布局时，现有表格维护方式存在哪些困难？是否需要可视化拖拽排座与桌组批量生成？"],
            ["自习室管理员", "异常处置与统计", "8. 现场处理学生漏签、误判违约撤销、反馈工单闭环时最需要哪些留痕信息？\n9. 周期运营复盘最关注哪些核心指标（预约量、签到率、失约率、高峰时段、CSV 导出）？"],
        ],
        col_weights=[16, 20, 64],
        caption="表 1-2 学生与管理员用户访谈大纲",
        font_size=8.5,
    )

    cb.h2("4.2 问卷题目")
    cb.nested_table(
        headers=["题号", "题型", "问卷题目与选项设计"],
        rows=[
            ["Q1", "单选", "您目前所处的年级与学习阶段：A. 大一  B. 大二  C. 大三  D. 大四（考研/考公/毕设）"],
            ["Q2", "单选", "您每周前往校园自习室或图书馆学习的频次：A. 1–2 次  B. 3–4 次  C. 5 次及以上  D. 仅考试周"],
            ["Q3", "多选", "您在自习室选座时遇到过哪些困扰：A. 现场绕行找不到空位  B. 书本水杯占座无人  C. 不清楚开放时段  D. 高峰期抢座卡顿冲突"],
            ["Q4", "单选", "您希望系统支持提前预约的天数窗口：A. 仅当天  B. 3 天内  C. 7 天内（默认）  D. 14 天内"],
            ["Q5", "单选", "您认为单次自习开放时段的理想时长：A. 1 小时  B. 2 小时  C. 3 小时  D. 30 分钟–4 小时灵活配置"],
            ["Q6", "多选", "您在平面图选座时最看重的空间信息：A. 实时空闲/已约/维修状态  B. 靠窗/门/过道相对位置  C. 全屏缩放与编号清晰  D. 区域分区标识"],
            ["Q7", "单选", "您更偏好哪种到场签到核验方式：A. 扫码签到  B. 上传现场二维码图片识别  C. 管理员人工核验兜底  D. 三者均支持"],
            ["Q8", "单选", "预约开始前 30 分钟至开始后 15 分钟完成签到，您认为该窗口：A. 偏紧  B. 合理适中  C. 偏宽"],
            ["Q9", "单选", "针对“预约未到场”的约束机制，您认为累计失约多少次触发短期预约限制最合理：A. 2 次  B. 3 次（默认限制 7 天）  C. 5 次"],
            ["Q10", "单选", "若发生他人占座或桌椅/灯光损坏，您是否愿意通过线上反馈工单关联具体房间与座位并追踪处理结果：A. 非常愿意  B. 一般  C. 不太需要"],
            ["Q11", "单选", "对于“AI 自习助手（自然语言找座与规则问答）”，您更认可哪种提交模式：A. 仅推荐候选，由本人核对平面图后手动提交  B. AI 自动抢座"],
            ["Q12", "开放", "您对校园自习室预约系统在界面易用性、深色模式、手机端访问或规则公平性方面还有哪些具体建议？"],
        ],
        col_weights=[10, 12, 78],
        caption="表 1-3 校园自习室预约需求调研问卷题目设计",
        font_size=8.5,
        center_cols=[0, 1],
    )

    cb.h2("4.3 竞品分析对照表")
    cb.nested_table(
        headers=["对比维度", "高校传统座位预约系统", "商业付费自习室小程序", "通用预约/表单工具", "本系统（校园自习室预约管理系统）"],
        rows=[
            ["空间平面选座", "多为固定行列网格或静态图片，调整座位成本高", "多由开发商定制画图，场地改造难自助调整", "仅支持下拉列表，无可视化选座图", "结构化平面布局编辑器，支持墙/门/窗/过道/桌组与 500 席模板，支持全屏缩放与标签避让"],
            ["并发防重与一致性", "高峰期易出现超卖、重复提交或报错不清", "结合支付订单锁座，适合商业计费场景", "无座位级防冲突与本人时间重叠校验", "幂等键 + 事务固定顺序行锁 + 生成列唯一索引兜底 + 区间相交重叠校验"],
            ["签到与失约闭环", "部分依赖闸机或硬件刷卡，硬件投入大", "依赖智能门禁与电源联动，维护成本高", "无签到核验与自动失约释放能力", "签名二维码扫码/传图/粘贴 + 人工核验兜底 + 定时任务自动失约、停机豁免与违约限制"],
            ["异常与反馈治理", "缺少占座举报工单及违约撤销审计留痕", "以客服微信沟通为主，缺少状态流转记录", "无反馈处理工作台", "反馈工单（占座/设备/环境）全链路闭环 + 违约撤销重算限制 + 全操作审计日志"],
            ["统计分析与导出", "多为固定汇总报表，历史数据随改座失真", "侧重营收与储值统计，缺少高校时段维度", "需手工导出整理，无预约率指标", "日/房间/时段多维趋势 + 历史快照冻结不失真 + 中文表头 CSV 导出"],
            ["AI 辅助能力", "基本无自然语言找座与智能运营分析", "少量客服问答，未接入真实业务数据", "无 AI 能力", "双端受限只读 AI（学生找座不自动锁座、管理运营白名单查询与证据绑定 + SSE 断线恢复）"],
        ],
        col_weights=[15, 20, 20, 18, 27],
        caption="表 1-4 同类系统与本系统竞品分析对照表",
        font_size=8.2,
    )

    cb.h1("五、需求分析结果")
    cb.h2("5.1 用例图呈现各级用户需求")
    cb.para(
        "系统面向未登录游客、学生、普通管理员和超级管理员角色，页面与接口权限严格隔离。核心用例图如下（复用自毕业论文第 3 章）："
    )
    cb.figure(os.path.join(THESIS_PNG, "fig3-1.png"), "图 1-1 学生总用例图（对应论文图 3-1）", max_h_cm=10.5)
    cb.figure(os.path.join(THESIS_PNG, "fig3-5.png"), "图 1-2 学生预约提交用例图（对应论文图 3-5）", max_h_cm=9.5)
    cb.figure(os.path.join(THESIS_PNG, "fig3-6.png"), "图 1-3 学生签到用例图（对应论文图 3-6）", max_h_cm=9.5)
    cb.figure(os.path.join(THESIS_PNG, "fig3-9.png"), "图 1-4 学生 AI 找座与本人查询用例图（对应论文图 3-9）", max_h_cm=9.5)
    cb.figure(os.path.join(THESIS_PNG, "fig3-11.png"), "图 1-5 管理员总用例图（对应论文图 3-11）", max_h_cm=10.5)
    cb.figure(os.path.join(THESIS_PNG, "fig3-13.png"), "图 1-6 管理员平面布局编辑用例图（对应论文图 3-13）", max_h_cm=9.5)
    cb.figure(os.path.join(THESIS_PNG, "fig3-19.png"), "图 1-7 管理员 AI 运营分析用例图（对应论文图 3-19）", max_h_cm=9.5)

    cb.h2("5.2 功能需求列表")
    t31 = extract_md_table(md_text, "表 3-1")
    cb.nested_table(t31[0], t31[1:], col_weights=[46, 16, 18, 20], caption="表 1-5 角色与功能权限矩阵（对应论文表 3-1）", font_size=8.5, center_cols=[1, 2, 3])
    t33 = extract_md_table(md_text, "表 3-3")
    cb.nested_table(t33[0], t33[1:], col_weights=[14, 52, 34], caption="表 1-6 系统功能需求优先级划分（对应论文表 3-3）", font_size=8.5, center_cols=[0])
    t32 = extract_md_table(md_text, "表 3-2")
    cb.nested_table(t32[0], t32[1:], col_weights=[13, 18, 13, 13, 43], caption="表 1-7 预约核心状态迁移规则表（对应论文表 3-2）", font_size=8.5, center_cols=[0, 2, 3])

    cb.h2("5.3 非功能需求列表")
    cb.nested_table(
        headers=["需求类别", "具体指标与工程约束"],
        rows=[
            ["安全性", "用户密码采用 bcrypt 哈希存储；服务端签发并校验会话令牌，注销或改密后旧会话立即失效；接口严格按角色与数据归属校验（未登录 401、越权 403）；敏感字段脱敏输出；对登录、注册、预约、反馈及 AI 请求实施动态限流（返回 429 与 Retry-After）。"],
            ["数据一致性与并发", "预约创建执行幂等校验与固定顺序行锁，并以数据库生成列唯一索引兜底同座同段并发冲突；平面布局采用 layout_version 乐观锁防覆盖；所有业务日期与签到窗口统一按 Asia/Shanghai 解释，数据库以 UTC 存储。"],
            ["可用性与容错", "前端所有页面覆盖加载态、空数据态、错误态与无权限态；支持动态路由分块加载失败保留参数恢复；危险操作（取消预约、撤销违约、停用账号）必须二次确认；AI 服务不可用时平滑降级为手动选座与常规报表。"],
            ["性能与规模边界", "列表查询统一分页，统计报表查询范围上限 366 天，历史日快照冻结不重算；AI 明细证据保存上限 500 行；平面图支持 200 席与 500 席级别流畅缩放与标签避让渲染。"],
            ["多端响应式与主题", "采用响应式布局覆盖 320px/375px/390px/768px/1440px 视口且无横向溢出；支持浅色/深色双主题切换与本地持久化。"],
            ["可维护性与可追溯", "前后端均通过 TypeScript 严格类型检查、ESLint 规范检查和生产构建；账号启停、取消预约、人工核验、违约撤销、工单处理、布局保存与系统配置变更全部写入 audit_logs 审计日志。"],
        ],
        col_weights=[20, 80],
        caption="表 1-8 系统非功能需求清单",
        font_size=8.5,
        center_cols=[0],
    )


def fill_project_2(cell, md_text):
    clear_cell_after_first_paragraph(cell)
    cb = CellBuilder(cell)

    cb.h1("一、系统架构设计")
    cb.para(
        "系统采用前后端分离的三层 Web 架构。前端基于 Vue 3、TypeScript、Vite、Pinia、Vue Router 4、Element Plus 与 ECharts 构建单页应用，通过 Axios 封装统一请求拦截与错误处理，使用原生 Fetch ReadableStream 解析服务器发送事件（SSE）承载双端 AI 实时任务状态；后端基于 Node.js 24、Express 5、Sequelize ORM 与 MySQL 8，按“路由与校验层 → 控制器层 → 业务服务层 → 数据模型与迁移层”分层解耦，并集成后台定时任务调度器（预约状态自动巡检与每日统计快照冻结）及受限只读 AI 编排引擎。"
    )
    cb.figure(os.path.join(THESIS_PNG, "fig4-2.png"), "图 2-1 系统三层架构图（对应论文图 4-2）", max_h_cm=9.6)

    cb.h1("二、信息架构设计")
    cb.para(
        "系统信息架构按照用户身份与任务心智模型划分为“公共访问层”“学生端工作台”与“管理端工作台”三个一级入口域，每个域内部依据核心业务频次组织二级导航与三级详情/编辑视图，确保游客浏览、学生选座预约闭环及管理员空间运维路径清晰、互不干扰，如图 2-2 所示。"
    )
    cb.figure(os.path.join(NEW_FIGS, "ia-architecture.png"), "图 2-2 校园自习室预约管理系统信息架构图", max_h_cm=8.6)

    cb.h1("三、功能结构设计")
    cb.para(
        "系统整体划分为十大功能模块（M01 认证与用户、M02 自习室与可视布局、M03 预约与签到、M04 违约治理、M05 反馈工单、M06 统计报表、M07 系统运维、M08 设计系统与主题、M09 管理端 AI 运营分析、M10 学生端 AI 自习助手），学生端与管理端共享底层空间与预约状态机，功能结构如图 2-3 至图 2-5 所示。"
    )
    cb.figure(os.path.join(THESIS_PNG, "fig4-1.png"), "图 2-3 系统总体功能结构图（对应论文图 4-1）", max_h_cm=11.0)
    cb.figure(os.path.join(THESIS_PNG, "fig3-2.png"), "图 2-4 学生端功能结构图（对应论文图 3-2）", max_w_cm=12.0, max_h_cm=6.8)
    cb.figure(os.path.join(THESIS_PNG, "fig3-10.png"), "图 2-5 管理端功能结构图（对应论文图 3-10）", max_w_cm=12.0, max_h_cm=6.8)

    cb.h1("四、UI整体设计（设计令牌、页面规范、字体规范等统一设计）")
    cb.para(
        "为保证校园学习场景下的视觉克制与阅读舒适度，前端在 frontend/src/styles/main.css 与 frontend/src/design-system/tokens.ts 中构建了统一的设计令牌（Design Tokens）体系，并配套 /admin/design-system 独立设计系统预览页。视觉语言以“雾银中性色 + 冰川强调色 + 轻毛玻璃层次”为核心，通过 :root 与 :root[data-theme='dark'] 原生 CSS 变量同步驱动业务组件与 Element Plus 主题变量，实现明暗双主题无缝切换与持久化。"
    )

    cb.h2("4.1 色彩与语义设计令牌")
    cb.nested_table(
        headers=["令牌类别", "CSS 变量 / 令牌名", "浅色主题值（Light）", "深色主题值（Dark）", "设计用途与约束"],
        rows=[
            ["画布与表面", "--canvas / --surface", "#F1F3F4 / #FBFCFC", "#080C0F / #11171B", "页面底色与卡片主承载面，控制明度层级"],
            ["毛玻璃材质", "--surface-glass", "rgb(255 255 255 / 72%)", "rgb(18 25 30 / 68%)", "顶栏、侧边栏与悬浮面板半透明玻璃质感"],
            ["文本层级", "--text / --text-secondary / --text-muted", "#11181C / #46555C / #5F6D74", "#F2F5F6 / #B8C1C6 / #849198", "标题、正文与辅助说明三级对比度分层"],
            ["边界线", "--border / --border-strong", "rgb(17 24 28 / 10%) / 20%", "rgb(255 255 255 / 8%) / 16%", "卡片轮廓、分割线与表单控件描边"],
            ["冰川强调色", "--accent / --el-color-primary", "#2F6B7E（悬停 #24586A）", "#7DB9CD（悬停 #9ACBDC）", "焦点态、当前选中导航、链接与图表主色"],
            ["主操作色", "--action / --action-text", "#172126 / #F7F9FA", "#EEF2F3 / #080C0F", "首要提交按钮高对比度突出，一屏仅限一处主操作"],
            ["语义状态-成功", "--status-ok / --el-color-success", "#356D52（浅底 9%）", "#67AD88（浅底 12%）", "开放中、空闲座位、已签到、已解决状态"],
            ["语义状态-提醒", "--status-warn / --el-color-warning", "#84601F（浅底 9%）", "#C9A158（浅底 12%）", "待签到、已预约、待处理工单与风险提醒"],
            ["语义状态-危险", "--status-bad / --el-color-danger", "#9F433F（浅底 9%）", "#D57B76（浅底 12%）", "停用、失约、违约限制、驳回及不可逆操作"],
        ],
        col_weights=[15, 24, 19, 19, 23],
        caption="表 2-1 系统色彩与明暗双主题语义设计令牌规范",
        font_size=8.2,
    )

    cb.h2("4.2 字体与字阶规范")
    cb.para(
        "字体栈采用无衬线可变中文字体 'Noto Sans SC Variable'（降级回退 PingFang SC / Microsoft YaHei / sans-serif）保证跨平台清晰渲染；预约编号、座位号、时间段、接口路径及统计指标等数据信息采用等宽字体 'Cascadia Code' / Consolas（--font-mono），确保数字列对齐与扫读效率。全局字阶规范如表 2-2 所示。"
    )
    cb.nested_table(
        headers=["字阶名称", "样式类名", "字号 / 行高", "字重", "适用页面元素"],
        rows=[
            ["Display", ".type-display", "60px / 60px", "Semibold (600)", "品牌展示与设计系统主标题"],
            ["Heading 1", ".type-heading-1", "48px / 52px", "Semibold (600)", "认证页左侧主视觉标题"],
            ["Heading 2", ".type-heading-2", "36px / 44px", "Semibold (600)", "首页 Hero 区主标语"],
            ["Heading 3", ".type-heading-3", "30px / 36px", "Semibold (600)", "大模块概览标题"],
            ["Heading 4", ".type-heading-4", "24px / 32px", "Semibold (600)", "仪表盘核心指标大数字与卡片头"],
            ["Title", ".type-title", "18px / 28px", "Medium (500)", "自习室名称、弹窗标题、区块二级标题"],
            ["Body", ".type-body", "14px–16px / 22px–24px", "Regular (400)", "常规正文、表格单元格、表单输入（Element Plus 基准 14px）"],
            ["Caption", ".type-caption", "12px / 16px", "Regular (400)", "时间戳、状态标签、规则说明与脚注"],
        ],
        col_weights=[15, 21, 18, 17, 29],
        caption="表 2-2 全局字体与字阶规范表（源自 tokens.ts）",
        font_size=8.5,
        center_cols=[0, 2, 3],
    )

    cb.h2("4.3 页面布局、间距、圆角与交互规范")
    cb.nested_table(
        headers=["规范维度", "具体令牌与实现标准"],
        rows=[
            ["布局容器", "划分为 AuthLayout（登录/注册双栏沉浸式卡片布局）与 DefaultLayout（左侧可折叠侧边栏 + 顶部毛玻璃导航栏 + 主内容区 + 页脚）两套外壳。"],
            ["间距体系", "基于 4px 基准网格定义 11 级间距令牌：--space-25(2px)、--space-50(4px)、--space-75(8px)、--space-100(12px)、--space-200(16px)、--space-300(24px)、--space-400(32px) 至 --space-900(96px)。"],
            ["圆角与动效", "四级圆角令牌：--radius-sm(8px，按钮/输入框)、--radius-md(12px，普通卡片)、--radius-lg(16px，弹窗/面板)、--radius-xl(24px，Hero 横幅)；统一缓动函数 --ease-out: cubic-bezier(0.22, 1, 0.36, 1)。"],
            ["响应式断点", "覆盖 320px/375px/390px（移动端抽屉菜单、单列卡片与堆叠筛选栏）、768px（平板双列布局）与 1440px（桌面端宽屏布局），严控无横向溢出。"],
            ["界面状态规范", "统一定义加载骨架/Loading、空数据引导、接口错误重试、403 无权访问与 404 未找到页面；平面图选座严格区分空闲、已预约、当前选中、维修、停用五种视觉状态。"],
        ],
        col_weights=[18, 82],
        caption="表 2-3 页面布局、间距、圆角与交互规范",
        font_size=8.5,
        center_cols=[0],
    )

    home_light = os.path.join(USER_GUIDE_SHOTS, "01-public-home.png")
    home_dark = os.path.join(USER_GUIDE_SHOTS, "02-dark-theme.png")
    if os.path.exists(home_light):
        cb.figure(home_light, "图 2-6 UI 整体设计浅色主题实景（自习室首页）", max_h_cm=9.0)
    if os.path.exists(home_dark):
        cb.figure(home_dark, "图 2-7 UI 整体设计深色主题实景（data-theme='dark'）", max_h_cm=9.0)

    cb.h1("五、数据设计")
    cb.h2("5.1 E-R 图")
    cb.para(
        "系统数据库基于 MySQL 8（InnoDB 引擎、utf8mb4 字符集）构建，通过 17 项增量迁移脚本（001—014、016—018）维护 21 张应用业务表。系统整体 E-R 图及核心业务实体属性图如图 2-8 至图 2-12 所示。"
    )
    cb.figure(os.path.join(THESIS_PNG, "fig4-3.png"), "图 2-8 系统整体 E-R 图（对应论文图 4-3）", max_h_cm=11.2)
    cb.figure(os.path.join(THESIS_PNG, "fig4-4.png"), "图 2-9 用户实体属性图（对应论文图 4-4）", max_h_cm=7.0)
    cb.figure(os.path.join(THESIS_PNG, "fig4-7.png"), "图 2-10 自习室实体属性图（对应论文图 4-5）", max_h_cm=7.0)
    cb.figure(os.path.join(THESIS_PNG, "fig4-9.png"), "图 2-11 座位实体属性图（对应论文图 4-7）", max_h_cm=7.0)
    cb.figure(os.path.join(THESIS_PNG, "fig4-10.png"), "图 2-12 预约实体属性图（对应论文图 4-8）", max_h_cm=7.0)

    cb.h2("5.2 数据字典与主要索引")
    cb.para("下面按业务域完整呈现系统全部 21 张数据表的数据字典（与论文表 4-2 至表 4-22 一致），并列出保障并发防重与查询性能的核心索引设计。")
    table_specs = [
        ("表 4-2 ", "表 2-4 用户表（users）数据字典"),
        ("表 4-3 ", "表 2-5 会话表（user_sessions）数据字典"),
        ("表 4-4 ", "表 2-6 审计日志表（audit_logs）数据字典"),
        ("表 4-5 ", "表 2-7 自习室表（study_rooms）数据字典"),
        ("表 4-6 ", "表 2-8 开放时段表（room_time_slots）数据字典"),
        ("表 4-7 ", "表 2-9 座位表（seats）数据字典"),
        ("表 4-8 ", "表 2-10 预约表（reservations）数据字典"),
        ("表 4-9 ", "表 2-11 签到表（check_ins）数据字典"),
        ("表 4-10 ", "表 2-12 预约状态日志表（reservation_status_logs）数据字典"),
        ("表 4-11 ", "表 2-13 违约记录表（violations）数据字典"),
        ("表 4-12 ", "表 2-14 反馈工单表（feedback_tickets）数据字典"),
        ("表 4-13 ", "表 2-15 系统配置表（system_settings）数据字典"),
        ("表 4-14 ", "表 2-16 分时段指标快照表（daily_slot_metrics）数据字典"),
        ("表 4-15 ", "表 2-17 统计运行表（daily_statistics_runs）数据字典"),
        ("表 4-16 ", "表 2-18 管理 AI 会话表（ai_conversations）数据字典"),
        ("表 4-17 ", "表 2-19 管理 AI 消息表（ai_messages）数据字典"),
        ("表 4-18 ", "表 2-20 管理 AI 任务表（ai_tasks）数据字典"),
        ("表 4-19 ", "表 2-21 管理 AI 报告表（ai_reports）数据字典"),
        ("表 4-20 ", "表 2-22 学生 AI 会话表（student_ai_conversations）数据字典"),
        ("表 4-21 ", "表 2-23 学生 AI 消息表（student_ai_messages）数据字典"),
        ("表 4-22 ", "表 2-24 学生 AI 任务表（student_ai_tasks）数据字典"),
    ]
    for prefix, cap in table_specs:
        rows = extract_md_table(md_text, prefix)
        ncols = len(rows[0])
        weights = [22, 18, 12, 18, 30] if ncols == 5 else ([24, 20, 14, 42] if ncols == 4 else None)
        cb.nested_table(rows[0], rows[1:], col_weights=weights, caption=cap, font_size=8.0)

    t423 = extract_md_table(md_text, "表 4-23")
    cb.nested_table(
        t423[0],
        t423[1:],
        col_weights=[17, 27, 25, 10, 21],
        caption="表 2-25 主要索引与约束设计（对应论文表 4-23）",
        font_size=8.0,
        center_cols=[3],
    )

    cb.h1("六、前端路由设计")
    cb.para(
        "前端采用 Vue Router 4 的 HTML5 History 模式（createWebHistory），在 frontend/src/router/ 下按业务领域拆分为 10 个路由模块并全部采用动态懒加载（import()）以降低首屏体积。全局通过 installAuthGuards 实施前置身份初始化、未登录回跳（携带 redirect 参数）、角色隔离（学生与管理员互访拦截跳转 /403）及已登录访问登录/注册页自动分流；同时通过 installRouteLoadRecovery 捕获前端构建更新导致的动态分块加载异常，提示用户一键重载并保留已选日期、时段与座位查询参数。"
    )
    route_rows = [
        ["/login", "login", "AuthLayout", "auth/LoginView.vue", "public（已登录重定向工作台）", "统一登录页"],
        ["/register", "register", "AuthLayout", "auth/RegisterView.vue", "public（仅学生注册）", "学生账号注册页"],
        ["/home", "home", "DefaultLayout", "studyRoom/HomeView.vue", "public", "自习室列表与多条件筛选首页"],
        ["/study-rooms/:id", "study-room-detail", "DefaultLayout", "studyRoom/StudyRoomDetailView.vue", "public", "自习室详情与可视化平面图选座"],
        ["/reservations/confirm", "reservation-confirm", "DefaultLayout", "reservation/ReservationConfirmView.vue", "student", "预约信息核对、规则提示与确认提交"],
        ["/reservations", "reservations", "DefaultLayout", "reservation/ReservationListView.vue", "student", "我的预约列表、状态筛选与取消"],
        ["/reservations/:id", "reservation-detail", "DefaultLayout", "reservation/ReservationDetailView.vue", "student", "单次预约详情、时间线与签到入口"],
        ["/ai-assistant", "student-ai-assistant", "DefaultLayout", "ai/StudentAiAssistantView.vue", "student", "学生端 AI 自然语言找座与规则答疑"],
        ["/violations", "my-violations", "DefaultLayout", "violation/MyViolationsView.vue", "student", "我的违约记录、累计次数与限制期"],
        ["/feedback", "my-feedback", "DefaultLayout", "feedback/MyFeedbackView.vue", "student", "占座举报/设备问题提交与进度跟踪"],
        ["/profile", "profile", "DefaultLayout", "user/ProfileView.vue", "auth（全登录角色）", "个人资料编辑、密码修改与限制状态"],
        ["/admin/dashboard", "admin-dashboard", "DefaultLayout", "statistics/DashboardView.vue", "admin", "管理端实时运营概览仪表盘"],
        ["/admin/reports", "admin-reports", "DefaultLayout", "statistics/ReportsView.vue", "admin", "多维趋势分析图表与 CSV 导出"],
        ["/admin/ai-operations", "admin-ai-operations", "DefaultLayout", "ai/AiOperationsView.vue", "admin", "管理端 AI 运营分析、证据与报告"],
        ["/admin/study-rooms", "admin-study-rooms", "DefaultLayout", "studyRoom/StudyRoomManagementView.vue", "admin", "自习室信息、状态与开放时段维护"],
        ["/admin/study-rooms/:id/layout", "admin-room-layout", "DefaultLayout", "studyRoom/RoomLayoutEditorView.vue", "admin", "可视化平面布局编辑器与 500 席模板（/:id/seats 重定向至此）"],
        ["/admin/reservations", "admin-reservations", "DefaultLayout", "reservation/ReservationManagementView.vue", "admin", "全量预约查询、人工核验与取消"],
        ["/admin/reservations/check-in-code", "admin-check-in-code", "DefaultLayout", "reservation/CheckInCodeView.vue", "admin", "房间长期签名签到二维码展示"],
        ["/admin/violations", "admin-violations", "DefaultLayout", "violation/ViolationManagementView.vue", "admin", "违约记录核查、规则配置与撤销"],
        ["/admin/feedback", "admin-feedback", "DefaultLayout", "feedback/FeedbackManagementView.vue", "admin", "反馈工单受理、解决与驳回"],
        ["/admin/users", "admin-users", "DefaultLayout", "admin/UserManagementView.vue", "admin", "用户账号查询、停用恢复与创建管理员"],
        ["/admin/system", "admin-system", "DefaultLayout", "system/SystemOperationsView.vue", "admin", "系统健康检查、定时任务与全局配置"],
        ["/admin/design-system", "admin-design-system", "DefaultLayout", "design/DesignSystemView.vue", "admin", "设计令牌、字体、组件与明暗预览"],
        ["/403", "forbidden", "DefaultLayout", "error/ForbiddenView.vue", "auth", "无权访问拦截提示页"],
        ["/:pathMatch(.*)*", "not-found", "DefaultLayout", "error/NotFoundView.vue", "public", "404 页面不存在兜底页"],
    ]
    cb.nested_table(
        headers=["路由路径（Path）", "路由名称", "布局外壳", "页面组件（views/）", "访问权限", "页面功能说明"],
        rows=route_rows,
        col_weights=[20, 15, 11, 22, 12, 20],
        caption="表 2-26 前端完整路由设计表（对应 frontend/src/router/）",
        font_size=7.8,
        center_cols=[2, 4],
    )


def fill_project_3(cell, md_text):
    clear_cell_after_first_paragraph(cell)
    cb = CellBuilder(cell)

    cb.h1("一、项目名称")
    cb.para("基于 Vue3 的校园自习室预约管理系统", indent=True)

    cb.h1("二、核心功能流程图（除登录、注册外）")
    cb.para(
        "排除基础登录与注册流程，本节针对系统最具业务复杂度的四个核心链路绘制标准业务流程图，覆盖高并发预约事务与幂等防重、签到核验与自动失约违约状态机、可视化平面布局乐观锁保存，以及双端受限 AI 查询与 SSE 断线恢复机制。"
    )
    cb.figure(os.path.join(NEW_FIGS, "flow-reservation.png"), "图 3-1 座位查询与预约提交业务流程图", max_h_cm=11.4)
    cb.figure(os.path.join(NEW_FIGS, "flow-checkin-lifecycle.png"), "图 3-2 签到核验与失约/违约状态流转流程图", max_h_cm=11.4)
    cb.figure(os.path.join(NEW_FIGS, "flow-layout-editor.png"), "图 3-3 可视化平面布局编辑与版本冲突校验流程图", max_h_cm=10.4)
    cb.figure(os.path.join(NEW_FIGS, "flow-ai-assistant.png"), "图 3-4 双端 AI 受限查询与 SSE 任务恢复流程图", max_h_cm=10.4)

    cb.h1("三、核心功能时序图")
    cb.para(
        "以下精选论文第 5 章除登录外的十张核心功能时序图，清晰刻画浏览器前端、Express 控制器、业务服务层、MySQL 事务与外部模型服务之间的调用顺序与状态回写边界。"
    )
    seq_figs = [
        ("fig5-4.png", "图 3-5 座位可用性查询时序图（对应论文图 5-4）"),
        ("fig5-7.png", "图 3-6 预约创建事务与加锁时序图（对应论文图 5-7）"),
        ("fig5-9.png", "图 3-7 学生二维码签到时序图（对应论文图 5-9）"),
        ("fig5-11.png", "图 3-8 学生取消预约时序图（对应论文图 5-11）"),
        ("fig5-22.png", "图 3-9 管理员人工核验签到时序图（对应论文图 5-22）"),
        ("fig5-25.png", "图 3-10 管理员撤销违约与重算限制时序图（对应论文图 5-25）"),
        ("fig5-27.png", "图 3-11 反馈工单处理时序图（对应论文图 5-27）"),
        ("fig5-33.png", "图 3-12 平面布局保存与版本冲突校验时序图（对应论文图 5-33）"),
        ("fig5-37.png", "图 3-13 学生 AI 自然语言找座时序图（对应论文图 5-37）"),
        ("fig5-44.png", "图 3-14 管理 AI 证据查询与报告生成时序图（对应论文图 5-44）"),
    ]
    for fname, cap in seq_figs:
        cb.figure(os.path.join(THESIS_PNG, fname), cap, max_h_cm=9.8)

    cb.h1("四、接口设计")
    cb.h2("4.1 接口规范与统一错误码")
    cb.para(
        "所有后端接口统一挂载于 /api/v1 前缀下，遵循 RESTful 资源风格，请求与响应默认采用 UTF-8 JSON 格式（统计 CSV 导出返回 text/csv，AI 任务状态流返回 text/event-stream）。统一响应结构包含 code、message、data 字段与响应头 X-Request-Id，鉴权统一通过 Authorization: Bearer <JWT> 并在服务端校验 user_sessions 有效性。"
    )
    t41 = extract_md_table(md_text, "表 4-1")
    cb.nested_table(t41[0], t41[1:], col_weights=[14, 24, 62], caption="表 3-1 系统统一错误码定义（对应论文表 4-1）", font_size=8.2, center_cols=[0])

    cb.h2("4.2 核心业务与扩展接口总览")
    t424 = extract_md_table(md_text, "表 4-24")
    cb.nested_table(t424[0], t424[1:], caption="表 3-2 核心业务接口总览（对应论文表 4-24）", font_size=8.0)
    t425 = extract_md_table(md_text, "表 4-25")
    cb.nested_table(t425[0], t425[1:], caption="表 3-3 可视化布局与双端 AI 核心接口（对应论文表 4-25）", font_size=8.0)

    cb.h2("4.3 分模块详细接口清单")
    api_tables = [
        ("表 5-2 ", "表 3-4 自习室与座位查询接口"),
        ("表 5-3 ", "表 3-5 预约创建与查询接口"),
        ("表 5-4 ", "表 3-6 签到与签到码接口"),
        ("表 5-5 ", "表 3-7 预约取消与状态接口"),
        ("表 5-6 ", "表 3-8 违约查询与反馈提交接口"),
        ("表 5-7 ", "表 3-9 统计与报表导出接口"),
        ("表 5-8 ", "表 3-10 管理端资源与时段维护接口"),
        ("表 5-9 ", "表 3-11 管理端预约核验与取消接口"),
        ("表 5-10 ", "表 3-12 管理端违约治理接口"),
        ("表 5-11 ", "表 3-13 管理端反馈处理接口"),
        ("表 5-12 ", "表 3-14 系统配置与运维状态接口"),
        ("表 5-13 ", "表 3-15 平面布局编辑与模板接口"),
        ("表 5-14 ", "表 3-16 学生端 AI 自习助手接口"),
        ("表 5-15 ", "表 3-17 管理端 AI 运营分析接口"),
    ]
    for prefix, cap in api_tables:
        rows = extract_md_table(md_text, prefix)
        cb.nested_table(rows[0], rows[1:], caption=cap, font_size=7.9, center_cols=[0])


def fill_project_4(cell, md_text):
    clear_cell_after_first_paragraph(cell)
    cb = CellBuilder(cell)

    cb.h1("一、项目名称")
    cb.para("基于 Vue3 的校园自习室预约管理系统", indent=True)

    cb.h1("二、核心代码（按论文格式编号展现）")
    cb.para(
        "本节严格沿用毕业论文第 5 章的代码编号格式（代码 5-1 至代码 5-10），保留论文终稿中的 6 段核心服务端业务与事务一致性代码（代码 5-1 至代码 5-6），并结合“前端技术开发方向”专业特色补充 4 段取自项目真实 Vue 3 + TypeScript 工程的前端核心实现代码（代码 5-7 至代码 5-10），附核心界面实现截图。"
    )

    thesis_codes = extract_thesis_code_blocks(md_text)
    code_notes = {
        "5-1": "服务端按指定自习室、日期与开放时段实时合并静态座位状态（可用/维修/停用）与有效预约占用记录，避免前端本地推导造成状态偏差。",
        "5-2": "预约创建在单个数据库事务内先执行同用户幂等键复核，再按固定顺序对用户、自习室与座位加行锁，依次校验违约限制、每日额度、本人区间重叠及座位冲突，杜绝死锁与并发抢座超卖。",
        "5-3": "学生扫码签到严格校验预约归属、非重复签到、二维码签名与房间一致性，以及东八区开始前 30 分钟至开始后 15 分钟的签到窗口，确保到场核验可靠可追溯。",
        "5-4": "采用显式允许状态迁移矩阵约束预约五态流转，任何非法状态跃迁在服务端直接拦截，保障预约状态机的封闭性与一致性。",
        "5-5": "失约记录写入违约表时采用预约 ID 幂等防重，并在同一事务内锁用户重算有效违约数，达到系统配置阈值时自动计算或延长 restriction_until 预约限制期。",
        "5-6": "平面布局保存以房间级行锁配合 layout_version 乐观锁防并发覆盖，并在落库前统一校验座位数上限、编号唯一性、过道碰撞及有效预约座位保护。",
    }
    for title, code in thesis_codes:
        m = re.search(r"5-\d+", title)
        note = code_notes.get(m.group(0), "") if m else ""
        cb.code_block(title, code, note=note)

    guards_code = read_code_slice(os.path.join("frontend", "src", "router", "guards.ts"))
    recovery_code = read_code_slice(os.path.join("frontend", "src", "router", "route-load-recovery.ts"))
    cb.code_block(
        "代码 5-7 前端路由权限守卫与动态模块加载恢复（guards.ts / route-load-recovery.ts）",
        guards_code + "\n\n// 动态分块加载失败恢复（route-load-recovery.ts）\n" + recovery_code,
        note="在全局前置守卫中完成会话恢复、未登录携带 redirect 回跳及学生/管理员角色双向隔离；同时监听动态模块加载失败，弹窗引导一键刷新并完整保留用户所选日期、时段与座位参数。",
    )

    layout_code = read_code_slice(os.path.join("frontend", "src", "utils", "study-room-layout.ts"), 36, 95)
    cb.code_block(
        "代码 5-8 平面图缩放与归一化坐标吸附算法（study-room-layout.ts）",
        layout_code,
        note="将画布指针像素位置按容器宽高映射为 [0.02, 0.98] 归一化坐标并吸附到 0.005 精度网格，同时依据座位数（40/80/200/500 席）动态调整渲染密度与图标缩放系数，确保不同分辨率与大规模阅览室均不越界、不重叠。",
    )

    sse_code = read_code_slice(os.path.join("frontend", "src", "utils", "sse.ts"))
    cb.code_block(
        "代码 5-9 前端 SSE 流式事件解析与断线检测（sse.ts）",
        sse_code,
        note="使用原生 Fetch ReadableStream 与 TextDecoder 逐块解码 AI 任务的服务器发送事件（SSE），支持 AbortSignal 主动中断取消、单事件缓冲上限防内存膨胀，以及未闭合残余分片断线感知并交由上层通过 GET 恢复观测。",
    )

    tz_code = read_code_slice(os.path.join("frontend", "src", "utils", "study-room.ts"), 48, 69)
    cb.code_block(
        "代码 5-10 上海业务时区日期计算与时段开始判断（study-room.ts）",
        tz_code,
        note="使用 Intl.DateTimeFormat 强制固定 Asia/Shanghai 业务时区计算当日日期与跨日偏移，并在开放时段到达开始瞬间立即禁用前端选座入口，消除浏览器本地时区差异导致的跨日误判。",
    )

    cb.h2("核心模块前端实现效果")
    cb.para("项目开发完成后，前端核心功能界面运行效果如图 4-1 至图 4-5 所示（取自项目实测界面截图）：")
    demo_shots = [
        (os.path.join(THESIS_SHOTS, "09-seat-select.png"), "图 4-1 学生端自习室平面图实时选座页面"),
        (os.path.join(THESIS_SHOTS, "79-grand-library-editor.png"), "图 4-2 管理端 500 席综合阅览室平面布局编辑器"),
        (os.path.join(THESIS_SHOTS, "10-confirm.png"), "图 4-3 学生端预约确认与每日额度规则核对页面"),
        (os.path.join(THESIS_SHOTS, "20-dashboard.png"), "图 4-4 管理端实时运营统计仪表盘"),
        (os.path.join(THESIS_SHOTS, "84-student-ai-grand-library-candidates.png"), "图 4-5 学生端 AI 自习助手候选座位推荐页面"),
    ]
    for path, cap in demo_shots:
        if os.path.exists(path):
            cb.figure(path, cap, max_h_cm=9.2)


def fill_project_6(cell, md_text):
    clear_cell_after_first_paragraph(cell)
    cb = CellBuilder(cell)

    cb.h1("一、项目名称")
    cb.para("基于 Vue3 的校园自习室预约管理系统", indent=True)

    cb.h1("二、测试方法概述")
    cb.para(
        "系统测试以 2026 年 12 月 3 日的工作区代码为验收基线，采用“规则单元测试 + 真实数据库 HTTP 接口测试 + 端到端浏览器交互回归 + 非功能安全/响应式核验”四层递进策略。用例设计结合黑盒等价类划分与边界值分析，重点覆盖有效输入、无效输入、权限越界、时间窗口临界点、高并发抢座与异常恢复场景，并引入回归测试分层管理核心状态机规则与扩展模块（可视化平面布局、双端 AI 助手）。"
    )
    cb.bullet("自动规则测试：", "后端基于 Node.js 内置测试运行器与 tsx 覆盖日期时区、预约冲突与加锁、签到窗口、违约重算、500 席布局几何校验、管理端与学生端 AI 证据校验等 329 项单元测试；前端覆盖时间规则、坐标吸附、桌组生成、标签避让、SSE 断线恢复与路由加载恢复等 60 项规则测试。")
    cb.bullet("真实 HTTP 与实库测试：", "连接本地 MySQL 8 实库，验证账号注册登录、跨用户 403 隔离、匿名 401 拒绝、并发抢座（201/409）、幂等提交、二维码与人工核验签到、工单流转、统计刷新与 CSV 导出。")
    cb.bullet("浏览器与响应式测试：", "在桌面端（1440px）与移动端（320px/375px/390px/768px）明暗双主题下验证页面渲染、无横向溢出、表单校验、全屏选座与路由加载失败故障注入恢复。")
    cb.bullet("安全与边界核验：", "校验密码哈希与令牌注销失效、动态限流返回 429 与 Retry-After、AI 白名单只读查询边界与降级提示，并据实记录未覆盖的真机摄像头与生产容灾范围。")

    t61 = extract_md_table(md_text, "表 6-1")
    cb.nested_table(t61[0], t61[1:], col_weights=[22, 78], caption="表 6-1 系统测试环境与初始数据条件（对应论文表 6-1）", font_size=8.5, center_cols=[0])

    cb.h1("三、测试数据")
    cb.h2("3.1 核心功能测试用例与实测数据")
    cb.para(
        "表 6-2 汇总各核心业务模块的主流程、拒绝路径与权限隔离测试用例。表中“实测”指 2026 年 12 月 3 日在真实本地数据库与服务下的浏览器或 HTTP 检查记录，“自动”指对应自动化单元测试覆盖，“历史”指前期验收轮次记录。"
    )
    t62 = extract_md_table(md_text, "表 6-2")
    cb.nested_table(t62[0], t62[1:], col_weights=[11, 27, 26, 36], caption="表 6-2 核心功能测试用例与实测结果（对应论文表 6-2）", font_size=8.0, center_cols=[0])

    cb.h2("3.2 边界条件、并发与扩展功能测试数据")
    t63 = extract_md_table(md_text, "表 6-3")
    cb.nested_table(t63[0], t63[1:], col_weights=[16, 34, 50], caption="表 6-3 边界场景与扩展模块测试数据（对应论文表 6-3）", font_size=8.2, center_cols=[0])

    cb.h2("3.3 分阶段测试统计与结果分析")
    t64 = extract_md_table(md_text, "表 6-4")
    cb.nested_table(t64[0], t64[1:], col_weights=[24, 34, 42], caption="表 6-4 分阶段测试统计结果汇总（对应论文表 6-4）", font_size=8.2)

    cb.para(
        "2026 年 12 月 3 日实测最终数据库快照包含 1 名超级管理员、2 名学生与 10 条预约记录（其中 2 条已签到、8 条已取消；qr 扫码签到与 manual 人工核验各 1 条；反馈工单 1 条已解决），全量自动化检查实现后端 329/329 通过、前端 60/60 通过，两端 TypeScript 类型检查、ESLint 规范检查与生产构建均一次通过（前端图表公共分块约 557.28 kB，存在构建体积告警提示）。测试过程推动并验证了重叠预约改为区间相交校验、已开始时段即时禁用、每日预约上限动态读取配置、历史统计快照冻结不补零以及路由加载失败保留参数恢复等多项关键改进。",
        bold_prefix="测试结果分析：",
    )
    cb.para(
        "现有测试结果充分验证了本地环境下核心预约状态机、可视化布局与双端 AI 受限查询的功能正确性与一致性；但尚未开展生产多实例部署、高并发压力与延迟分位数压测、物理手机摄像头扫码与系统无障碍读屏测试，测试结论严格限定于上述已记录的环境、日期与场景。",
        bold_prefix="测试覆盖边界与局限：",
    )


def main():
    if not os.path.exists(TEMPLATE_DOCX):
        raise FileNotFoundError(f"原始模板文件不存在：{TEMPLATE_DOCX}")
    os.makedirs(OUT_DIR, exist_ok=True)
    md_text = load_thesis_text()

    # 直接打开原始模板，保留全部原有样式、校徽、页眉页脚、表头与项目 5
    doc = Document(TEMPLATE_DOCX)
    if len(doc.tables) != 7:
        raise RuntimeError(f"原模板表格数量异常：期望 7，实际 {len(doc.tables)}")

    # Table[0]: 成绩统计表 -> 不动
    # Table[1]: 项目 1 需求分析 -> 原位填充 R7C0
    fill_project_1(doc.tables[1].rows[7].cells[0], md_text)
    # Table[2]: 项目 2 概要设计 -> 原位填充 R7C0
    fill_project_2(doc.tables[2].rows[7].cells[0], md_text)
    # Table[3]: 项目 3 详细设计 -> 原位填充 R7C0
    fill_project_3(doc.tables[3].rows[7].cells[0], md_text)
    # Table[4]: 项目 4 项目开发 -> 原位填充 R7C0
    fill_project_4(doc.tables[4].rows[7].cells[0], md_text)
    # Table[5]: 项目 5 项目部署安装 -> 按用户要求 100% 原样保留不动
    # Table[6]: 项目 6 项目系统测试 -> 按用户确认原位填充 R7C0
    fill_project_6(doc.tables[6].rows[7].cells[0], md_text)

    doc.save(OUT_DOCX)
    size_mb = os.path.getsize(OUT_DOCX) / (1024 * 1024)
    print(f"In-place edited DOCX saved: {OUT_DOCX} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
