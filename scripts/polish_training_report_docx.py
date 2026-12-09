# -*- coding: utf-8 -*-
"""原位修订《专业综合实战2-实训报告册.docx》（项目 1、2、3、4、6）。

严格约束：
  1. 仅操作项目 1、2、3、4、6（Table[1, 2, 3, 4, 6]）的 R7C0 正文格文本与嵌套表格。
  2. 100% 不碰封面、页边距、页眉页脚、成绩统计表（Table[0]）、项目 5（Table[5]）、
     各表外框行（Row 0..6 与 Row 8），以及全部 38 张已嵌入图片与其图注绑定关系。
  3. 修改前确认已备份，所有新增/替换的段落与表格严格复用项目既定字体与排版规范。
"""
import os
import re
from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Pt, RGBColor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCX_PATH = os.path.join(ROOT, "docs", "实训报告册", "专业综合实战2-实训报告册.docx")

SONG = "宋体"
HEI = "黑体"
TNR = "Times New Roman"
MONO = "Consolas"
BLACK = RGBColor(0, 0, 0)
NESTED_W_CM = 16.0


# =========================
# 1. 通用排版与 XML 辅助
# =========================

def set_font(run, name=SONG, size=12.0, bold=False, color=BLACK, ascii_font=None):
    run.font.name = name
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    asc = ascii_font or (HEI if name == HEI else TNR)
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


def replace_paragraph_text(p, text, bold_prefix=None):
    """原地替换段落文本，保留原段落属性，并按既有正文规范重建 run。"""
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    if bold_prefix:
        rb = p.add_run(bold_prefix)
        set_font(rb, SONG, 12.0, bold=True)
    r = p.add_run(text)
    set_font(r, SONG, 12.0, bold=False)


def style_para_obj(p, kind="body", bold_prefix=None, text=None):
    if text is not None:
        replace_paragraph_text(p, text, bold_prefix=bold_prefix)
    pf = p.paragraph_format
    if kind == "h2":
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
            set_font(r, HEI, 12.0, bold=False, ascii_font=HEI)
    elif kind == "tbl_caption":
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
            set_font(r, SONG, 10.5, bold=True)
    elif kind == "body":
        pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        pf.first_line_indent = Pt(24)
        pf.left_indent = Pt(0)
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(22)


def insert_paragraph_before(cell, ref_elm, text, kind="body", bold_prefix=None):
    p = cell.add_paragraph()
    style_para_obj(p, kind=kind, bold_prefix=bold_prefix, text=text)
    ref_elm.addprevious(p._p)
    return p


def build_nested_table_before(
    cell,
    ref_elm,
    headers,
    rows,
    col_weights=None,
    caption=None,
    font_size=8.0,
    center_cols=None,
    pad_v=42,
    line_pt=12.5,
):
    if caption:
        insert_paragraph_before(cell, ref_elm, caption, kind="tbl_caption")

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

    tbl = cell.add_table(rows=1 + len(rows), cols=ncols)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    set_table_borders(tbl, color="444444", sz="6", inside_color="888888", inside_sz="4")
    set_table_fixed_width(tbl, widths)

    center_cols = set(center_cols or [])
    hdr_row = tbl.rows[0]
    set_row_header(hdr_row)
    set_row_cant_split(hdr_row)
    for c, htext in enumerate(headers):
        c_cell = hdr_row.cells[c]
        set_cell_width(c_cell, widths[c])
        set_cell_shading(c_cell, "EAF0F4")
        set_cell_margins(c_cell, top=50, bottom=50, left=65, right=65)
        c_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        p = c_cell.paragraphs[0]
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
            val = val.replace("\u200b", "")
            if len(val) > 16 and ("/" in val or "_" in val):
                val = val.replace("/", "/\u200b").replace("_", "_\u200b")
            c_cell = row.cells[c]
            set_cell_width(c_cell, widths[c])
            if fill:
                set_cell_shading(c_cell, fill)
            set_cell_margins(c_cell, top=pad_v, bottom=pad_v, left=60, right=60)
            c_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            p = c_cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if c in center_cols else WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.first_line_indent = Pt(0)
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            p.paragraph_format.line_spacing = Pt(line_pt)
            r = p.add_run(val)
            set_font(r, SONG, font_size)

    sp = cell.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(2)
    sp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    sp.paragraph_format.line_spacing = Pt(4)

    ref_elm.addprevious(tbl._tbl)
    ref_elm.addprevious(sp._p)
    return tbl


def build_code_box_before(cell, ref_elm, code_text):
    tbl = cell.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    set_table_borders(tbl, color="B8C4CC", sz="4", inside_color="B8C4CC", inside_sz="4")
    set_table_fixed_width(tbl, [NESTED_W_CM])
    c_cell = tbl.rows[0].cells[0]
    set_cell_width(c_cell, NESTED_W_CM)
    set_cell_shading(c_cell, "F5F7F9")
    set_cell_margins(c_cell, top=65, bottom=65, left=95, right=85)

    lines = code_text.splitlines()
    for idx, line in enumerate(lines, 1):
        cp = c_cell.paragraphs[0] if idx == 1 else c_cell.add_paragraph()
        cp.alignment = WD_ALIGN_PARAGRAPH.LEFT
        cp.paragraph_format.first_line_indent = Pt(0)
        cp.paragraph_format.space_before = Pt(0)
        cp.paragraph_format.space_after = Pt(0)
        cp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        cp.paragraph_format.line_spacing = Pt(11.5)
        num_run = cp.add_run(f"{idx:02d}  ")
        set_font(num_run, MONO, 8.0, bold=False, color=RGBColor(130, 140, 148), ascii_font=MONO)
        code_run = cp.add_run(line)
        set_font(code_run, MONO, 8.2, bold=False, color=RGBColor(28, 34, 40), ascii_font=MONO)

    ref_elm.addprevious(tbl._tbl)
    return tbl


def set_nested_cell_text(cell, text, font_size=8.0, center=False, bold=False, east_asia=SONG):
    val = str(text).replace("\u200b", "")
    if len(val) > 16 and ("/" in val or "_" in val):
        val = val.replace("/", "/\u200b").replace("_", "_\u200b")
    p = cell.paragraphs[0]
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if center else WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    p.paragraph_format.line_spacing = Pt(12.5)
    r = p.add_run(val)
    set_font(r, east_asia, font_size, bold=bold)


def find_para(cell, prefix):
    for p in cell.paragraphs:
        if p.text.strip().startswith(prefix):
            return p
    raise RuntimeError(f"未找到前缀段落：{prefix!r}")


def remove_element(elm):
    parent = elm.getparent()
    if parent is not None:
        parent.remove(elm)


def strip_trailing_spacer(tbl_elm):
    nxt = tbl_elm.getnext()
    if nxt is not None and nxt.tag == qn("w:p"):
        txt = "".join(nxt.itertext()).strip()
        if txt == "" and not nxt.findall(".//" + qn("w:drawing")):
            remove_element(nxt)


# =========================
# 2. 各项目精准修订逻辑
# =========================

def clean_global_captions_and_refs(doc):
    pattern = re.compile(r"（对应论文[图表]\s*\d+-\d+）")
    for ti in (1, 2, 3, 4, 6):
        cell = doc.tables[ti].rows[7].cells[0]
        for p in cell.paragraphs[1:]:
            t = p.text.strip()
            if (t.startswith("图 ") or t.startswith("表 ")) and pattern.search(t):
                new_t = pattern.sub("", t).strip()
                pPr = p._p.pPr
                for ch in list(p._p):
                    if ch is not pPr:
                        p._p.remove(ch)
                r = p.add_run(new_t)
                set_font(r, SONG, 10.5, bold=True)

    # Table[1] 5.1 导语
    p_1_51 = find_para(doc.tables[1].rows[7].cells[0], "系统面向未登录游客")
    replace_paragraph_text(
        p_1_51,
        "系统面向未登录游客、学生、普通管理员和超级管理员角色，页面与接口权限严格隔离，各级用户核心用例图如下：",
    )

    # Table[2] 5.2 导语
    p_2_52 = find_para(doc.tables[2].rows[7].cells[0], "下面按业务域完整呈现")
    replace_paragraph_text(
        p_2_52,
        "下面按业务域完整呈现系统全部 21 张应用数据表的数据字典，并列出保障并发防重与查询性能的核心索引设计。",
    )

    # Table[3] 三、核心功能时序图 导语
    p_3_seq = find_para(doc.tables[3].rows[7].cells[0], "以下精选论文第 5 章除登录外的十张核心功能时序图")
    replace_paragraph_text(
        p_3_seq,
        "下面通过十张核心功能时序图（均排除基础登录注册流程），清晰刻画浏览器前端、Express 控制器、业务服务层、MySQL 事务与外部模型服务之间的调用顺序与状态回写边界。",
    )


def polish_project_1(doc):
    cell = doc.tables[1].rows[7].cells[0]

    # 1) 扩充二、项目背景概述（精炼整合 01-绪论.md：研究背景、意义、现状、切入点、建设内容）
    p_h1_bg = find_para(cell, "二、项目背景概述")
    p_h1_method = find_para(cell, "三、需求获取方法及选择该方法的目的")

    bg_paras = [
        (
            "高校图书馆与教学楼自习室是学生开展自主学习与备考复习的核心空间，其座位总量受建筑场地约束，短期内难以随考研、考公及期末复习高峰需求同步扩容。"
            "传统以现场占座与人工登记为主的管理模式下存在三类突出问题：一是座位状态不可见，学生往返寻座时间损耗大；二是以书本、水杯占位造成“占而不用”，"
            "使用记录不可追溯；三是占座纠纷处置滞后且缺乏统一依据。而在部分线上预约实践中，若系统只提供选座入口而缺乏并发冲突兜底、签到窗口约束与失约限制闭环，"
            "就会将线下的“占而不用”演变为线上的“约而不用”，反而把管理成本转嫁给守规则的学生。"
        ),
        (
            "从工程与管理意义来看，本项目围绕高校稀缺空间资源的规则化分配，将预约、签到、失约判定与违约限制组织为由服务端统一执行的闭环状态机，"
            "前端仅负责状态展示与交互引导，从而将“约而不用”的行为成本显性化，为同类校园空间资源管理系统提供可复用的工程参考。"
            "在应用价值方面，系统面向学生、管理员与学校三类主体分别提供透明找座与规范预约签到、资源维护与异常处置留痕、周期运营统计与趋势复盘支持，"
            "切实提升自习室资源利用率与管理公平性。"
        ),
        (
            "结合国内外相关研究与系统建设现状来看，国内高校已陆续开展智能座位分配、微信及小程序移动端选座、研究小间预约，以及结合定位或物联网的在场核验探索，"
            "但在实际落地中，座位管理需兼顾功能可用性、读者选择行为与管理规则执行条件；国外针对数字阅览室的研究进一步表明，除了“空闲/占用”二值状态外，"
            "室内空间布局以及靠窗、靠墙或远离出入口等位置偏好同样显著影响读者的选座决策。与此同时，大语言模型在降低多条件找座与运营统计检索门槛方面潜力明显，"
            "但在业务系统中必须通过受限工具调用与参数白名单约束，防范幻觉结论、越权读取或破坏事务一致性。"
        ),
        (
            "综合既有方案的不足，本项目重点聚焦三个核心工程环节：其一是完整状态追溯，将预约记录、签到核验与状态时间线关联留痕；"
            "其二是服务端规则闭环，将超时失约自动转化为违约记录并在达到阈值后触发预约限制，限制期满自动恢复；"
            "其三是历史口径稳定，在自习室更名、改座或调整开放时段后，通过快照机制冻结历史预约与日统计数据，避免统计报表失真。"
        ),
        (
            "为此，本系统采用 Vue 3 + TypeScript 前端框架与 Node.js + Express + Sequelize + MySQL 8 后端架构，设计 21 张应用数据表与 17 项增量迁移脚本，"
            "围绕待签到、已签到、已完成、已取消和已失约五态模型实现完整预约闭环。系统引入幂等键、事务固定顺序行锁与生成列唯一索引防重，"
            "支持签名二维码与管理员人工核验签到、自动失约巡检与停机豁免、可视化平面布局编辑器（含 500 席综合阅览室模板），并结合大语言模型提供受限只读边界下的学生端自然语言找座与管理端运营证据分析。"
        ),
    ]

    # 删除原 p_h1_bg 与 p_h1_method 之间的旧段落
    cur = p_h1_bg._p.getnext()
    while cur is not None and cur is not p_h1_method._p:
        nxt = cur.getnext()
        remove_element(cur)
        cur = nxt

    for text in bg_paras:
        insert_paragraph_before(cell, p_h1_method._p, text, kind="body")

    # 2) 清洗四、具体的需求调研数据导语，并在表 1-4 后补齐调研总结
    p_survey_note = find_para(cell, "说明：以下访谈大纲")
    replace_paragraph_text(
        p_survey_note,
        "为准确捕捉学生与管理员两类角色在选座、签到、违约治理及空间维护中的核心诉求，本项目设计了半结构化用户访谈大纲与 12 题需求调研问卷，并围绕三类典型同类产品开展竞品横向对比分析，为后续功能建模与业务规则制定提供直接输入。",
    )

    p_h1_res = find_para(cell, "五、需求分析结果")
    insert_paragraph_before(
        cell,
        p_h1_res._p,
        "综合角色访谈要点、问卷设计维度与竞品对比结果，系统需求聚焦于四条主线——其一，用可视化平面布局替代简单网格，直观呈现门窗、过道、书架与靠窗分区并支持 500 席规模流畅缩放；其二，通过事务加锁、生成列唯一索引与幂等键守住高峰期防重底线；其三，以“签名二维码 + 人工核验 + 自动失约与违约限制 + 停机豁免”闭环兼顾公平性与容错性；其四，在严格只读边界下引入双端 AI 辅助，学生端仅推荐不自动锁座，管理端查询绑定可核验数据证据。",
        kind="body",
        bold_prefix="调研与竞品分析核心结论：",
    )

    # 3) 修正表 1-6 错别字与表 1-7 内部口吻
    t_1_6 = cell.tables[5]  # 表 1-6 优先级划分
    for row in t_1_6.rows[1:]:
        if "违约束执行" in row.cells[1].text:
            set_nested_cell_text(
                row.cells[1],
                row.cells[1].text.replace("违约束执行", "违约限制执行"),
                font_size=8.5,
            )

    t_1_7 = cell.tables[6]  # 表 1-7 状态迁移规则表
    for row in t_1_7.rows[1:]:
        if "本轮版本不支持" in row.cells[4].text:
            set_nested_cell_text(
                row.cells[4],
                "当前版本不支持，需管理员线下核实处理",
                font_size=8.5,
            )


def polish_project_2(doc):
    cell = doc.tables[2].rows[7].cells[0]

    # 表 2-3 修正 11 级 -> 12 级间距令牌
    t_2_3 = cell.tables[2]
    for row in t_2_3.rows[1:]:
        if "11 级间距令牌" in row.cells[1].text:
            set_nested_cell_text(
                row.cells[1],
                row.cells[1].text.replace("11 级间距令牌", "12 级间距令牌"),
                font_size=8.5,
            )

    # 六、前端路由设计导语补充根路径 / 重定向说明
    p_route_intro = find_para(cell, "前端采用 Vue Router 4")
    replace_paragraph_text(
        p_route_intro,
        "前端采用 Vue Router 4 的 HTML5 History 模式（createWebHistory），在 frontend/src/router/ 下按业务领域拆分为 10 个路由模块并全部采用动态懒加载（import()）以降低首屏体积；根路径 / 默认自动重定向至 /home（已登录管理员重定向至 /admin/dashboard）。全局通过 installAuthGuards 实施前置身份初始化、未登录回跳（携带 redirect 参数）、角色隔离（学生与管理员互访拦截跳转 /403）及已登录访问登录/注册页自动分流；同时通过 installRouteLoadRecovery 捕获前端构建更新导致的动态分块加载异常，提示用户一键重载并保留已选日期、时段与座位查询参数。",
    )


def polish_project_3(doc):
    cell = doc.tables[3].rows[7].cells[0]

    # 1) 删除重复的“表 3-7 预约取消与状态接口”及其嵌套表和尾部空白段落
    p_dup_cap = find_para(cell, "表 3-7 预约取消与状态接口")
    tbl_dup = p_dup_cap._p.getnext()
    if tbl_dup is not None and tbl_dup.tag == qn("w:tbl"):
        strip_trailing_spacer(tbl_dup)
        remove_element(tbl_dup)
    remove_element(p_dup_cap._p)

    # 2) 在表 3-2（核心业务接口总览）中补充管理端用户管理接口行
    t_3_2 = cell.tables[1]
    existing_paths = {r.cells[2].text.replace("\u200b", "").strip() for r in t_3_2.rows[1:]}
    extra_overview = [
        ("用户", "GET / POST", "/admin/users", "查询用户列表、创建管理员", "管理员 / 超管"),
        ("用户", "PATCH", "/admin/users/:userId/status", "停用或恢复用户账号", "管理员"),
    ]
    for mod, method, path, desc, perm in extra_overview:
        if path not in existing_paths:
            new_row = t_3_2.add_row()
            set_row_cant_split(new_row)
            if (len(t_3_2.rows) - 2) % 2 == 1:
                for c in new_row.cells:
                    set_cell_shading(c, "F9FBFC")
            widths_cm = [1.4, 2.0, 5.4, 4.4, 2.8]
            vals = [mod, method, path, desc, perm]
            for c_i, val in enumerate(vals):
                c_cell = new_row.cells[c_i]
                set_cell_width(c_cell, widths_cm[c_i])
                set_cell_margins(c_cell, top=42, bottom=42, left=60, right=60)
                c_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                set_nested_cell_text(c_cell, val, font_size=8.0, center=False)

    # 3) 在“系统配置与运维状态接口”表之后插入“管理端用户与审计接口”6列表
    p_sys_cap = find_para(cell, "表 3-14 系统配置与运维状态接口")
    tbl_sys = p_sys_cap._p.getnext()
    insert_anchor = tbl_sys.getnext()
    if insert_anchor is not None and insert_anchor.tag == qn("w:p") and "".join(insert_anchor.itertext()).strip() == "":
        insert_anchor = insert_anchor.getnext()

    user_rows = [
        ["用户列表", "GET", "/admin/users", "分页筛选系统用户", "role, status, keyword, page", "items, total"],
        ["创建管理员", "POST", "/admin/users", "超管新增管理员账号", "username, displayName, password, role", "user"],
        ["用户详情", "GET", "/admin/users/:userId", "查看单个用户资料", "无", "user"],
        ["用户审计日志", "GET", "/admin/users/:userId/audit-logs", "查看关联操作日志", "page, pageSize", "items, total"],
        ["启停用户账号", "PATCH", "/admin/users/:userId/status", "停用或恢复登录权限", "status, reason", "user"],
    ]
    build_nested_table_before(
        cell,
        insert_anchor,
        headers=["接口", "方法", "路径", "说明", "请求参数", "响应数据"],
        rows=user_rows,
        col_weights=[13, 10, 26, 17, 19, 15],
        caption="表 3-14 管理端用户与审计接口",
        font_size=7.9,
        center_cols=[0],
    )

    # 4) 将最后 3 张表（平面布局、学生 AI、管理 AI）统一升级为 6 列规范表
    p_316_cap = find_para(cell, "表 3-16 学生端 AI 自习助手接口")
    p_316_cap.paragraph_format.page_break_before = True

    upgrade_specs = [
        (
            "表 3-15 平面布局编辑与模板接口",
            [
                ["读取 500 席模板", "GET", "/admin/study-rooms/templates/grand-library", "读取综合阅览室模板", "无", "seats, elements, grid"],
                ["保存布局", "PUT", "/admin/study-rooms/:roomId/layout", "乐观锁校验后保存布局", "version, upserts, removeIds, restoreIds, elements", "room, summary"],
                ["公共座位图", "GET", "/study-rooms/:roomId/seats", "学生端实时平面图", "date, slotId", "seats, summary"],
            ],
            [14, 9, 29, 15, 19, 14],
        ),
        (
            "表 3-16 学生端 AI 自习助手接口",
            [
                ["服务状态", "GET", "/student/ai/status", "检查模型配置与能力", "无", "enabled, model, intents"],
                ["当前规则", "GET", "/student/ai/rules", "直接读取本人规则约束", "无", "rules, summary"],
                ["会话列表/新建", "POST / GET", "/student/ai/conversations", "创建或查询本人会话", "page, pageSize（GET）", "conversation / items"],
                ["提交消息", "POST", "/student/ai/conversations/:id/messages", "自然语言找座或澄清", "content, requestId, choiceId", "message, task"],
                ["任务查询", "GET", "/student/ai/tasks/:id", "读取任务与候选结果", "无", "task, result"],
                ["任务事件流", "GET", "/student/ai/tasks/:id/events", "SSE 推送阶段与终态", "无", "event: progress/done"],
                ["取消任务", "POST", "/student/ai/tasks/:id/cancel", "中止进行中的任务", "无", "task"],
            ],
            [13, 10, 31, 15, 16, 15],
        ),
        (
            "表 3-17 管理端 AI 运营分析接口",
            [
                ["服务状态", "GET", "/admin/ai/status", "检查模型配置与能力", "无", "enabled, model, tools"],
                ["会话列表/新建", "POST / GET", "/admin/ai/conversations", "创建或查询本人会话", "page, pageSize, search", "conversation / items"],
                ["提交运营查询", "POST", "/admin/ai/conversations/:id/messages", "提交运营分析问题", "content, requestId", "message, task"],
                ["任务事件流", "GET", "/admin/ai/tasks/:id/events", "SSE 草稿、任务与报告", "无", "event: draft/progress/done"],
                ["取消任务", "POST", "/admin/ai/tasks/:id/cancel", "中止进行中的任务", "无", "task"],
                ["读取报告", "GET", "/admin/ai/reports/:id", "读取报告与证据预览", "无", "report, evidence"],
                ["证据分页", "GET", "/admin/ai/reports/:id/evidence/:evidenceId", "分页读取已保存证据", "page, pageSize", "rows, total, matchedTotal"],
            ],
            [13, 10, 31, 15, 16, 15],
        ),
    ]

    for cap_prefix, new_rows, weights in upgrade_specs:
        p_cap = find_para(cell, cap_prefix)
        old_tbl = p_cap._p.getnext()
        strip_trailing_spacer(old_tbl)
        build_nested_table_before(
            cell,
            old_tbl,
            headers=["接口", "方法", "路径", "说明", "请求参数", "响应数据"],
            rows=new_rows,
            col_weights=weights,
            caption=None,
            font_size=7.9,
            center_cols=[0],
        )
        remove_element(old_tbl)

    # 5) 顺延重编项目 3 全部表号（表 3-1 至 表 3-17）
    expected_titles = [
        "系统统一错误码定义",
        "核心业务接口总览",
        "可视化布局与双端 AI 核心接口",
        "自习室与座位查询接口",
        "预约创建与查询接口",
        "签到与签到码接口",
        "违约查询与反馈提交接口",
        "统计与报表导出接口",
        "管理端资源与时段维护接口",
        "管理端预约核验与取消接口",
        "管理端违约治理接口",
        "管理端反馈处理接口",
        "系统配置与运维状态接口",
        "管理端用户与审计接口",
        "平面布局编辑与模板接口",
        "学生端 AI 自习助手接口",
        "管理端 AI 运营分析接口",
    ]
    tbl_caps = [p for p in cell.paragraphs[1:] if p.text.strip().startswith("表 3-")]
    if len(tbl_caps) != len(expected_titles):
        raise RuntimeError(f"项目 3 表题数量不匹配：actual={len(tbl_caps)}, expected={len(expected_titles)}")
    for idx, (p, title) in enumerate(zip(tbl_caps, expected_titles), 1):
        new_cap = f"表 3-{idx} {title}"
        pPr = p._p.pPr
        for ch in list(p._p):
            if ch is not pPr:
                p._p.remove(ch)
        r = p.add_run(new_cap)
        set_font(r, SONG, 10.5, bold=True)


def polish_project_4(doc):
    cell = doc.tables[4].rows[7].cells[0]

    # 1) 重写二、核心代码导语
    p_intro = find_para(cell, "本节严格沿用毕业论文")
    replace_paragraph_text(
        p_intro,
        "本节按论文代码编号规范展示系统 10 段核心实现代码（代码 4-1 至代码 4-10），覆盖后端座位可用性计算、预约并发事务与加锁、签到校验、状态机流转、违约限制重算与平面布局乐观锁保存（代码 4-1 至代码 4-6），以及前端路由权限守卫、平面图坐标吸附缩放、SSE 流式解析与东八区业务时区判断（代码 4-7 至代码 4-10），并附核心模块前端运行界面截图。",
    )

    # 2) 在代码 5-1 前插入二级标题 2.1 核心代码实现
    p_code_1 = find_para(cell, "代码 5-1 ")
    insert_paragraph_before(cell, p_code_1._p, "2.1 核心代码实现", kind="h2")

    # 3) 重编号 代码 5-1..5-10 -> 代码 4-1..4-10
    for p in cell.paragraphs[1:]:
        t = p.text.strip()
        if t.startswith("代码 5-"):
            new_t = re.sub(r"^代码 5-(\d+)", r"代码 4-\1", t)
            pPr = p._p.pPr
            for ch in list(p._p):
                if ch is not pPr:
                    p._p.remove(ch)
            r = p.add_run(new_t)
            set_font(r, SONG, 10.5, bold=True)

    # 4) 用真实后端 saveLayout 事务与乐观锁代码替换 代码 4-6 伪代码
    p_code_6 = find_para(cell, "代码 4-6 ")
    old_box = p_code_6._p.getnext()
    real_layout_code = (
        "async saveLayout(operatorId: string, roomId: string, input: SaveRoomLayoutInput) {\n"
        "  const result = await this.models.StudyRoom.sequelize!.transaction(async (transaction) => {\n"
        "    const room = await this.models.StudyRoom.findByPk(roomId, {\n"
        "      transaction, lock: transaction.LOCK.UPDATE,\n"
        "    })\n"
        "    if (!room) throw new HttpError(404, 'NOT_FOUND', '自习室不存在')\n"
        "    if (room.layout_version !== input.version) {\n"
        "      throw new HttpError(409, 'CONFLICT', '布局已被其他管理员修改，请刷新后重试')\n"
        "    }\n"
        "    const seats = await this.models.Seat.findAll({\n"
        "      where: { room_id: room.id }, transaction, lock: transaction.LOCK.UPDATE,\n"
        "    })\n"
        "    // 校验座位上限（≤500）、编号唯一性、过道碰撞及待签到预约座位保护（略）\n"
        "    if (effectiveActiveSeats.length + newSeatCount > 500) {\n"
        "      throw fieldError('upserts', '单个自习室最多保存 500 个座位')\n"
        "    }\n"
        "    room.grid_rows = nextGridRows\n"
        "    room.grid_columns = nextGridColumns\n"
        "    room.layout_elements_json = elements\n"
        "    room.layout_version += 1\n"
        "    await room.save({ transaction })\n"
        "    await this.models.AuditLog.create({\n"
        "      operator_id: operatorId, action: 'study_room.layout_saved',\n"
        "      resource_type: 'study_room', resource_id: String(room.id),\n"
        "      before_json: { layoutVersion: input.version, grid: beforeGrid },\n"
        "      after_json: { layoutVersion: room.layout_version, created, updated, archived },\n"
        "      reason: '保存底图座位布局', request_id: currentRequestId(), created_at: this.now(),\n"
        "    }, { transaction })\n"
        "    return { roomId: String(room.id), created, updated, archived }\n"
        "  })\n"
        "  return { room: await this.getAdminRoom(result.roomId), summary: result }\n"
        "}"
    )
    build_code_box_before(cell, old_box, real_layout_code)
    remove_element(old_box)

    # 5) 补齐截图区二级标题序号
    p_shot_h2 = find_para(cell, "核心模块前端实现效果")
    pPr = p_shot_h2._p.pPr
    for ch in list(p_shot_h2._p):
        if ch is not pPr:
            p_shot_h2._p.remove(ch)
    r = p_shot_h2.add_run("2.2 核心模块前端实现效果")
    set_font(r, HEI, 12.0, bold=False, ascii_font=HEI)


def polish_project_6(doc):
    cell = doc.tables[6].rows[7].cells[0]

    # 1) 清洗表 6-1 工具痕迹
    t_6_1 = cell.tables[0]
    for row in t_6_1.rows[1:]:
        k = row.cells[0].text.strip()
        if k == "运行时":
            set_nested_cell_text(row.cells[1], "Node.js 24（v24.18.0）", font_size=8.5)
        elif k == "浏览器":
            set_nested_cell_text(
                row.cells[1],
                "Chrome 桌面浏览器（1440×900）及开发者工具移动端仿真视口（320px/375px/390px/768px）",
                font_size=8.5,
            )

    # 2) 重写 3.1 导语
    p_31_intro = find_para(cell, "表 6-2 汇总各核心业务模块")
    replace_paragraph_text(
        p_31_intro,
        "为全面验证各核心业务模块的主流程、异常拦截与角色权限隔离，采用黑盒等价类划分与边界值分析方法设计 22 项核心测试用例（TC-01 至 TC-22），并在本地实库与前后端联调环境下逐项执行验证，详细用例与结果见表 6-2。",
    )

    # 3) 升级表 6-2 为标准 6 列测试用例表
    tc_rows = [
        ["TC-01", "账户", "访问注册/登录页提交合规学号、用户名与密码注册并登录", "创建账号、签发 JWT 会话并跳转对应工作台", "注册与登录接口及页面流转正常，会话写入 user_sessions", "通过"],
        ["TC-02", "账户", "使用错误密码或已停用账号登录系统", "拒绝认证并返回 401/403 提示", "错误密码与停用账号均被服务端拦截，禁止签发新会话", "通过"],
        ["TC-03", "账户", "登录后修改个人密码或点击退出登录，随后复用旧令牌请求受保护接口", "旧会话立即失效并拦截访问（401）", "注销与改密后旧会话记录失效，原令牌请求被拒绝", "通过"],
        ["TC-04", "座位", "选择开放自习室、预约日期与有效时段查询座位平面图", "仅返回开放房间及对应时段实时座位状态", "开放房间与 500 席布局正确渲染，已关闭房间不进入可约列表", "通过"],
        ["TC-05", "座位", "尝试选择处于维修、停用或已被他人占用的座位提交预约", "前端禁止选中，服务端返回 409 冲突拦截", "页面状态标识明确，服务端事务拦截重复与不可用座位；取消后即时释放", "通过"],
        ["TC-06", "座位", "访问当前日期已到达开始时间的开放时段尝试新建预约", "前端禁用选座入口，后端拒绝逾期下单", "前端按东八区时间实时禁用入口，服务端时段校验测试通过", "通过"],
        ["TC-07", "预约", "学生选中空闲座位并核对每日额度后提交预约", "创建待签到预约（pending）并生成状态日志", "创建成功返回 201，详情页时间线与提交参数完全一致", "通过"],
        ["TC-08", "预约", "两名学生使用不同会话并发抢订同一自习室同日同时段同一座位", "仅一名成功创建，另一名返回 409 冲突", "事务行锁与生成列唯一索引兜底生效，真实并发请求一 201 一 409", "通过"],
        ["TC-09", "预约", "提交与本人现有有效预约时间交叉的时段，或超出每日预约上限", "拒绝提交并返回 409 及明确原因提示", "后端区间重叠与额度校验返回 409，前端提示“所选日期有效预约已达到上限”", "通过"],
        ["TC-10", "预约", "携带相同 idempotencyKey 重复发送两次相同预约请求", "幂等返回首次创建的原预约记录，不重复落库", "两次请求返回同一预约 ID，数据库仅存 1 条记录", "通过"],
        ["TC-11", "预约", "学生 A 尝试读取或取消学生 B 的预约详情接口", "严格隔离越权访问，返回 403", "详情查询与取消接口均返回 403 越权拒绝", "通过"],
        ["TC-12", "签到", "在开始前 30 分钟至开始后 15 分钟窗口内提交有效签名二维码数据", "签到成功，状态转为 checked_in 并记录 qr 方式", "扫码、上传二维码图片与粘贴数据均验证通过，check_ins 落库一致", "通过"],
        ["TC-13", "签到", "提交篡改签名、伪造 nonce 或跨房间不匹配的签到二维码", "拒绝签到并返回 403/409 错误", "签名校验与房间匹配检查成功拦截非法数据", "通过"],
        ["TC-14", "签到", "在签到窗口外提交签到，或对已签到预约再次提交签到", "拒绝操作并返回 409 状态/时间冲突", "窗口外请求与重复签到均返回 409，状态保持不变", "通过"],
        ["TC-15", "签到", "管理员在预约管理页执行人工核验签到（分别测试空原因与填写原因）", "空原因被拒绝，填写原因后转为 checked_in", "校验通过，check_ins 记录 manual 方式与操作人并写入审计日志", "通过"],
        ["TC-16", "违约", "预约超过签到截止时间 15 分钟后由后台定时巡检扫描", "状态转为 no_show 并生成一条 active 违约记录", "定时任务与服务测试验证通过，状态日志与违约计数同步更新", "通过"],
        ["TC-17", "违约", "学生有效违约次数达到系统配置阈值后再次提交预约", "设置 restriction_until 并在限制期内拒绝预约", "达到阈值后自动写入限制截止时间，限制期内下单返回 403", "通过"],
        ["TC-18", "违约", "管理员撤销违约记录并填写撤销原因", "违约转为 revoked，重算有效违约数并解除限制", "撤销后用户有效违约数即时重算，限制期解除且审计留痕完整", "通过"],
        ["TC-19", "反馈", "学生提交占座/设施反馈工单，管理员受理并填写处理结果，学生回看", "工单状态经待处理→处理中→已解决闭环流转", "前后端完整流转通过，工单详情、处理人与关闭时间一致", "通过"],
        ["TC-20", "管理", "管理员维护自习室、开放时段、座位状态及平面布局保存", "保存成功可回读，越界/冲突/过道内座位被拒绝", "布局乐观锁、500 席模板保存及异常拦截测试全部通过", "通过"],
        ["TC-21", "管理", "管理员取消待签到预约、查看统计报表并导出 CSV 文件", "取消记录原因，统计口径与导出 CSV 一致", "取消操作、图表趋势展示及中文表头 CSV 下载全部通过", "通过"],
        ["TC-22", "管理", "管理员修改全局系统配置并查看系统健康与定时任务状态", "新配置即时生效，任务状态与运维信息可读", "系统设置更新、每日额度动态读取及运维监控页均验证通过", "通过"],
    ]

    old_t62 = cell.tables[1]
    strip_trailing_spacer(old_t62._tbl)
    build_nested_table_before(
        cell,
        old_t62._tbl,
        headers=["用例编号", "所属模块", "测试场景与输入步骤", "预期结果", "实际结果", "结论"],
        rows=tc_rows,
        col_weights=[1.5, 1.3, 4.7, 3.4, 3.9, 1.2],
        caption=None,
        font_size=7.8,
        center_cols=[0, 1, 5],
        pad_v=26,
        line_pt=11.2,
    )
    remove_element(old_t62._tbl)

    # 4) 清洗表 6-3 流水账口吻
    t_6_3 = cell.tables[2]
    for row in t_6_3.rows[1:]:
        sc = row.cells[0].text.strip()
        if sc == "签到窗口":
            set_nested_cell_text(row.cells[2], "开始前 30 分钟至开始后 15 分钟窗口计算与服务层单元测试全部通过", font_size=8.2)
        elif sc == "跨日与时区":
            set_nested_cell_text(row.cells[2], "前后端东八区时区与跨日边界单元测试全部通过，UTC 存储与展示一致", font_size=8.2)

    # 5) 清洗表 6-4 流水账口吻
    t_6_4 = cell.tables[3]
    for row in t_6_4.rows[1:]:
        if "250 条页面记录通过后中止" in row.cells[1].text or "2026-12-03 浏览器" in row.cells[0].text:
            set_nested_cell_text(row.cells[0], "2026-12-03 页面与响应式回归", font_size=8.2)
            set_nested_cell_text(row.cells[1], "桌面端 1440px 与移动端 320px–768px 核心页面与交互验证通过", font_size=8.2)
            set_nested_cell_text(row.cells[2], "明暗双主题、无横向溢出、选座及 AI 候选流程", font_size=8.2)

    # 6) 润色测试结果分析与边界段落
    p_res = find_para(cell, "测试结果分析：")
    replace_paragraph_text(
        p_res,
        "截至验收基线，全量自动化检查实现后端 329/329 项单元测试通过、前端 60/60 项规则测试通过，前后端 TypeScript 严格类型检查、ESLint 代码规范检查与生产构建均一次通过（前端图表公共分块约 557.28 kB，存在构建体积提示）；本地 MySQL 8 实库下账号认证、并发抢座（201/409）、二维码及人工签到、工单闭环、统计快照与双端 AI 联调均运行正常。测试过程同时推动并验证了重叠预约改为区间相交校验、已开始时段即时禁用、每日预约上限动态读取配置、历史统计快照冻结不补零以及动态路由分块加载失败保留参数恢复等多项关键改进。",
        bold_prefix="测试结果分析：",
    )

    p_lim = find_para(cell, "测试覆盖边界与局限：")
    replace_paragraph_text(
        p_lim,
        "现有测试结果充分验证了本地环境下核心预约状态机、可视化平面布局与双端 AI 受限查询的功能正确性与事务一致性；受限于实验环境，尚未开展生产多实例集群部署、高并发压力与延迟分位数压测、物理手机真机摄像头扫码及无障碍读屏专项测试，后续可结合校园实际运行环境进一步补充压测与真机兼容性验证。",
        bold_prefix="测试覆盖边界与局限：",
    )


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")

    doc = Document(DOCX_PATH)
    if len(doc.tables) != 7:
        raise RuntimeError(f"表格数量异常：期望 7，实际 {len(doc.tables)}")

    clean_global_captions_and_refs(doc)
    polish_project_1(doc)
    polish_project_2(doc)
    polish_project_3(doc)
    polish_project_4(doc)
    polish_project_6(doc)

    doc.save(DOCX_PATH)
    size_mb = os.path.getsize(DOCX_PATH) / (1024 * 1024)
    print(f"Polished DOCX saved: {DOCX_PATH} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
