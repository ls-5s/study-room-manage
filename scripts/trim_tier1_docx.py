# -*- coding: utf-8 -*-
"""第一档精简《专业综合实战2-实训报告册.docx》（项目 1、2、3 去重）。

严格约束：
  1. 仅修改 Table[1]、Table[2]、Table[3] 的 R7C0 正文格。
  2. 100% 不碰封面、Table[0]、Table[4..6]、各表 Row 0..6 与 Row 8，以及 10 段代码块。
  3. 删除 12 张重复插图与 2 张重复接口总览表（同时把总览中独有的认证/账户接口补入详表）。
"""
import os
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
BLACK = RGBColor(0, 0, 0)
NESTED_W_CM = 16.0


def set_font(run, name=SONG, size=12.0, bold=False, ascii_font=None):
    run.font.name = name
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = BLACK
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


def set_cell_margins(cell, top=34, bottom=34, left=56, right=56):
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


def find_para(cell, prefix):
    for p in cell.paragraphs:
        if p.text.strip().startswith(prefix):
            return p
    raise RuntimeError(f"未找到段落：{prefix!r}")


def replace_text_keep_style(p, text, font_name=SONG, size_pt=12.0, bold=False, ascii_font=None):
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    r = p.add_run(text)
    set_font(r, font_name, size_pt, bold=bold, ascii_font=ascii_font)


def remove_element(elm):
    parent = elm.getparent()
    if parent is not None:
        parent.remove(elm)


def remove_figure_by_caption(cell, cap_prefix):
    p_cap = find_para(cell, cap_prefix)
    p_img = p_cap._p.getprevious()
    if p_img is None or not p_img.findall(".//" + qn("w:drawing")):
        raise RuntimeError(f"图注 {cap_prefix!r} 前一段落未检测到图片")
    remove_element(p_img)
    remove_element(p_cap._p)


def remove_table_by_caption(cell, cap_prefix):
    p_cap = find_para(cell, cap_prefix)
    tbl_elm = p_cap._p.getnext()
    if tbl_elm is not None and tbl_elm.tag == qn("w:tbl"):
        nxt = tbl_elm.getnext()
        if nxt is not None and nxt.tag == qn("w:p"):
            if "".join(nxt.itertext()).strip() == "" and not nxt.findall(".//" + qn("w:drawing")):
                remove_element(nxt)
        remove_element(tbl_elm)
    remove_element(p_cap._p)


def insert_caption_before(cell, ref_elm, text):
    p = cell.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.keep_together = True
    r = p.add_run(text)
    set_font(r, SONG, 10.5, bold=True)
    ref_elm.addprevious(p._p)
    return p


def build_nested_table_before(
    cell,
    ref_elm,
    headers,
    rows,
    col_weights,
    caption,
    font_size=7.8,
    center_cols=None,
    pad_v=34,
):
    if caption:
        insert_caption_before(cell, ref_elm, caption)

    ncols = len(headers)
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
        set_cell_margins(c_cell, top=46, bottom=46, left=60, right=60)
        c_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        p = c_cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        p.paragraph_format.line_spacing = Pt(12.5)
        r = p.add_run(str(htext))
        set_font(r, HEI, font_size, bold=True)

    for r_idx, rdata in enumerate(rows):
        row = tbl.rows[r_idx + 1]
        set_row_cant_split(row)
        fill = "F9FBFC" if r_idx % 2 == 1 else None
        for c in range(ncols):
            val = str(rdata[c]).replace("\u200b", "")
            if len(val) > 16 and ("/" in val or "_" in val):
                val = val.replace("/", "/\u200b").replace("_", "_\u200b")
            c_cell = row.cells[c]
            set_cell_width(c_cell, widths[c])
            if fill:
                set_cell_shading(c_cell, fill)
            set_cell_margins(c_cell, top=pad_v, bottom=pad_v, left=56, right=56)
            c_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            p = c_cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if c in center_cols else WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.first_line_indent = Pt(0)
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            p.paragraph_format.line_spacing = Pt(11.2)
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


def trim_project_1(doc):
    cell = doc.tables[1].rows[7].cells[0]
    for pref in (
        "图 1-2 学生预约提交用例图",
        "图 1-3 学生签到用例图",
        "图 1-4 学生 AI 找座与本人查询用例图",
        "图 1-6 管理员平面布局编辑用例图",
        "图 1-7 管理员 AI 运营分析用例图",
    ):
        remove_figure_by_caption(cell, pref)

    replace_text_keep_style(
        find_para(cell, "图 1-5 管理员总用例图"),
        "图 1-2 管理员总用例图",
        font_name=SONG,
        size_pt=10.5,
        bold=True,
    )


def trim_project_2(doc):
    cell = doc.tables[2].rows[7].cells[0]
    for pref in (
        "图 2-4 学生端功能结构图",
        "图 2-5 管理端功能结构图",
        "图 2-7 UI 整体设计深色主题实景",
        "图 2-9 用户实体属性图",
        "图 2-10 自习室实体属性图",
        "图 2-11 座位实体属性图",
        "图 2-12 预约实体属性图",
    ):
        remove_figure_by_caption(cell, pref)

    replace_text_keep_style(
        find_para(cell, "图 2-6 UI 整体设计浅色主题实景"),
        "图 2-4 UI 整体设计实景（自习室首页）",
        font_name=SONG,
        size_pt=10.5,
        bold=True,
    )
    replace_text_keep_style(
        find_para(cell, "图 2-8 系统整体 E-R 图"),
        "图 2-5 系统整体 E-R 图",
        font_name=SONG,
        size_pt=10.5,
        bold=True,
    )

    p_func = find_para(cell, "系统一共划分为 10 个功能模块")
    replace_text_keep_style(
        p_func,
        p_func.text.replace("模块结构如图 2-3 至图 2-5 所示", "总体功能结构如图 2-3 所示"),
        font_name=SONG,
        size_pt=12.0,
        bold=False,
    )

    p_er = find_para(cell, "数据库使用 MySQL 8")
    replace_text_keep_style(
        p_er,
        p_er.text.replace("系统整体 E-R 图和主要实体的属性图如图 2-8 至图 2-12 所示", "系统整体 E-R 图如图 2-5 所示"),
        font_name=SONG,
        size_pt=12.0,
        bold=False,
    )

    # 5.2 取消强制分页，让排版在图 2-5 后自然衔接
    p_52 = find_para(cell, "5.2 数据字典与主要索引")
    p_52.paragraph_format.page_break_before = False


def trim_project_3(doc):
    cell = doc.tables[3].rows[7].cells[0]

    # 1) 删除 4.2 接口总览及其两张重复表
    remove_table_by_caption(cell, "表 3-2 核心业务接口总览")
    remove_table_by_caption(cell, "表 3-3 可视化布局与双端 AI 核心接口")
    remove_element(find_para(cell, "4.2 核心业务与扩展接口总览")._p)

    # 2) 原 4.3 改名为 4.2，并在其后补入认证与账户详表（表 3-2）
    p_43 = find_para(cell, "4.3 分模块详细接口清单")
    replace_text_keep_style(p_43, "4.2 分模块详细接口清单", font_name=HEI, size_pt=12.0, bold=False, ascii_font=HEI)

    p_t34_cap = find_para(cell, "表 3-4 自习室、座位查询与可视化布局接口")
    auth_rows = [
        ["学生注册", "POST", "/auth/register", "注册学生账号", "studentNo, username, password, displayName", "user, token"],
        ["用户登录", "POST", "/auth/login", "校验密码并签发 JWT", "username, password", "user, token"],
        ["退出登录", "POST", "/auth/logout", "吊销当前会话记录", "无", "loggedOut"],
        ["当前用户信息", "GET", "/me", "查询个人资料与限制", "无", "user"],
        ["修改个人资料", "PATCH", "/me", "更新昵称、邮箱与手机", "displayName, email, phone", "user"],
        ["修改登录密码", "PATCH", "/me/password", "改密并吊销旧会话", "currentPassword, newPassword", "updated"],
    ]
    build_nested_table_before(
        cell,
        p_t34_cap._p,
        headers=["接口", "方法", "路径", "说明", "请求参数", "响应数据"],
        rows=auth_rows,
        col_weights=[13, 10, 30, 16, 17, 14],
        caption="表 3-2 认证与个人账户接口",
        font_size=7.8,
        center_cols=[0],
        pad_v=24,
    )

    # 3) 顺延重编原 表 3-4 .. 表 3-8 -> 表 3-3 .. 表 3-7，并适度收紧表内行距避免末尾成绩行孤立跨页
    renumber = [
        ("表 3-4 自习室、座位查询与可视化布局接口", "表 3-3 自习室、座位查询与可视化布局接口"),
        ("表 3-5 预约创建、取消与签到核验接口", "表 3-4 预约创建、取消与签到核验接口"),
        ("表 3-6 违约治理与反馈工单接口", "表 3-5 违约治理与反馈工单接口"),
        ("表 3-7 统计报表、用户管理与系统运维接口", "表 3-6 统计报表、用户管理与系统运维接口"),
        ("表 3-8 双端 AI 助手核心接口", "表 3-7 双端 AI 助手核心接口"),
    ]
    for old_cap, new_cap in renumber:
        p_cap = find_para(cell, old_cap)
        replace_text_keep_style(p_cap, new_cap, font_name=SONG, size_pt=10.5, bold=True)
        tbl_elm = p_cap._p.getnext()
        if tbl_elm is not None and tbl_elm.tag == qn("w:tbl"):
            for nt in cell.tables:
                if nt._tbl is tbl_elm:
                    for r in nt.rows[1:]:
                        for c_cell in r.cells:
                            set_cell_margins(c_cell, top=24, bottom=24, left=56, right=56)
                            for cp in c_cell.paragraphs:
                                cp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
                                cp.paragraph_format.line_spacing = Pt(11.2)
                    break


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")
    doc = Document(DOCX_PATH)
    trim_project_1(doc)
    trim_project_2(doc)
    trim_project_3(doc)
    doc.save(DOCX_PATH)
    print(f"Applied Tier-1 trim to {DOCX_PATH}")


if __name__ == "__main__":
    main()
