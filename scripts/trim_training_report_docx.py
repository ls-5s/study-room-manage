# -*- coding: utf-8 -*-
"""精简《专业综合实战2-实训报告册.docx》项目 2（数据字典）与项目 3（时序图、接口详表）。

严格约束：
  1. 仅操作 Table[2]（项目 2）与 Table[3]（项目 3）的 R7C0 正文格。
  2. 100% 不碰封面、Table[0]、Table[1]、Table[4]、Table[5]、Table[6]、各表 Row 0..6 与 Row 8。
  3. 保留全部 34 张有效嵌入图片（项目 1: 7、项目 2: 12、项目 3: 10、项目 4: 5）及其图注绑定。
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


def set_cell_margins(cell, top=42, bottom=42, left=60, right=60):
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
    raise RuntimeError(f"未找到前缀段落：{prefix!r}")


def replace_body_text(p, text):
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    r = p.add_run(text)
    set_font(r, SONG, 12.0, bold=False)


def replace_caption_text(p, text):
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    r = p.add_run(text)
    set_font(r, SONG, 10.5, bold=True)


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
            p.paragraph_format.line_spacing = Pt(11.8)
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


def trim_project_2(doc):
    cell = doc.tables[2].rows[7].cells[0]

    # 1) 更新 5.2 导语
    p_52_intro = find_para(cell, "下面按业务域完整呈现系统全部")
    replace_body_text(
        p_52_intro,
        "系统共包含 21 张应用数据表。下文详细列出 9 张核心业务主表的数据字典（表 2-4 至表 2-12），其余 12 张会话、审计、状态日志、系统运维及双端 AI 扩展表在表 2-13 中汇总说明，并在表 2-14 列出保障并发防重与查询性能的核心索引设计。",
    )

    # 2) 删除 12 张辅助/AI 单表（保留 9 张核心业务主表）
    remove_prefixes = [
        "表 2-5 会话表（user_sessions）",
        "表 2-6 审计日志表（audit_logs）",
        "表 2-12 预约状态日志表（reservation_status_logs）",
        "表 2-15 系统配置表（system_settings）",
        "表 2-17 统计运行表（daily_statistics_runs）",
        "表 2-18 管理 AI 会话表（ai_conversations）",
        "表 2-19 管理 AI 消息表（ai_messages）",
        "表 2-20 管理 AI 任务表（ai_tasks）",
        "表 2-21 管理 AI 报告表（ai_reports）",
        "表 2-22 学生 AI 会话表（student_ai_conversations）",
        "表 2-23 学生 AI 消息表（student_ai_messages）",
        "表 2-24 学生 AI 任务表（student_ai_tasks）",
    ]
    for pref in remove_prefixes:
        p_cap = find_para(cell, pref)
        tbl_elm = p_cap._p.getnext()
        if tbl_elm is not None and tbl_elm.tag == qn("w:tbl"):
            strip_trailing_spacer(tbl_elm)
            remove_element(tbl_elm)
        remove_element(p_cap._p)

    # 3) 在“表 2-25 主要索引与约束设计”前插入表 2-13 汇总表
    p_idx_cap = find_para(cell, "表 2-25 主要索引与约束设计")
    summary_rows = [
        ["user_sessions", "认证与安全", "id (CHAR(36)), user_id, jti, expires_at, revoked_at", "存储登录会话与令牌撤销状态"],
        ["audit_logs", "安全审计", "id (BIGINT), operator_id, action, resource_type, resource_id, before_json, after_json", "记录管理与敏感操作变更快照"],
        ["reservation_status_logs", "预约状态机", "id (BIGINT), reservation_id, from_status, to_status, actor_type, actor_id, occurred_at", "保留预约全生命周期状态时间线"],
        ["system_settings", "系统运维", "key (VARCHAR(100)), value_json, description, updated_by, updated_at", "保存预约天数、每日上限等全局配置"],
        ["daily_statistics_runs", "统计运维", "stat_date (DATE), capacity_snapshotted_at, finalized_at", "记录每日统计容量快照与冻结状态"],
        ["ai_conversations", "管理端 AI", "id (CHAR(36)), user_id, title, context_json, created_at", "保存管理员运营分析对话会话"],
        ["ai_messages", "管理端 AI", "id (CHAR(36)), conversation_id, content, request_id, created_at", "记录管理端自然语言提问与幂等键"],
        ["ai_tasks", "管理端 AI", "id (CHAR(36)), conversation_id, message_id, state, progress, lease_until, result_json", "跟踪管理 AI 异步执行进度与租约"],
        ["ai_reports", "管理端 AI", "id (CHAR(36)), task_id, question, model, narrative_json, evidence_json, usage_json", "持久化运营报告结论及可核验证据"],
        ["student_ai_conversations", "学生端 AI", "id (CHAR(36)), user_id, title, context_json, created_at", "保存学生端 AI 找座对话会话"],
        ["student_ai_messages", "学生端 AI", "id (CHAR(36)), conversation_id, content, request_id, created_at", "记录学生提问文本与幂等请求标识"],
        ["student_ai_tasks", "学生端 AI", "id (CHAR(36)), conversation_id, message_id, state, query_json, result_json", "跟踪学生 AI 查询任务与候选结果"],
    ]
    build_nested_table_before(
        cell,
        p_idx_cap._p,
        headers=["数据表名", "所属业务域", "主键与核心字段", "业务用途"],
        rows=summary_rows,
        col_weights=[24, 14, 34, 28],
        caption="表 2-13 其余辅助、运维及双端 AI 扩展数据表汇总",
        font_size=7.8,
        center_cols=[1],
        pad_v=34,
    )

    # 4) 重编保留的 9 张主表（表 2-4 至 表 2-12）以及 表 2-14、表 2-15
    keep_renumber = [
        ("表 2-4 用户表", "表 2-4 用户表（users）数据字典"),
        ("表 2-7 自习室表", "表 2-5 自习室表（study_rooms）数据字典"),
        ("表 2-8 开放时段表", "表 2-6 开放时段表（room_time_slots）数据字典"),
        ("表 2-9 座位表", "表 2-7 座位表（seats）数据字典"),
        ("表 2-10 预约表", "表 2-8 预约表（reservations）数据字典"),
        ("表 2-11 签到表", "表 2-9 签到表（check_ins）数据字典"),
        ("表 2-13 违约记录表", "表 2-10 违约记录表（violations）数据字典"),
        ("表 2-14 反馈工单表", "表 2-11 反馈工单表（feedback_tickets）数据字典"),
        ("表 2-16 分时段指标快照表", "表 2-12 分时段指标快照表（daily_slot_metrics）数据字典"),
        ("表 2-25 主要索引与约束设计", "表 2-14 主要索引与约束设计"),
        ("表 2-26 前端完整路由设计表", "表 2-15 前端完整路由设计表（对应 frontend/src/router/）"),
    ]
    for old_pref, new_cap in keep_renumber:
        p = find_para(cell, old_pref)
        replace_caption_text(p, new_cap)


def trim_project_3(doc):
    cell = doc.tables[3].rows[7].cells[0]

    # 1) 精简时序图：删除 4 张次要时序图，保留 6 张核心链路图（图 3-5 至 图 3-10）
    p_seq_intro = find_para(cell, "下面通过十张核心功能时序图")
    replace_body_text(
        p_seq_intro,
        "下面精选六张最具代表性的核心业务时序图（排除基础登录注册流程），涵盖预约并发事务加锁、二维码签到核验、违约撤销与限制重算、可视化平面布局乐观锁保存及双端受限 AI 查询链路，清晰刻画前端、Express 控制器、业务服务层、MySQL 事务与外部模型服务之间的调用顺序与状态回写边界。",
    )

    drop_figs = [
        "图 3-5 座位可用性查询时序图",
        "图 3-8 学生取消预约时序图",
        "图 3-9 管理员人工核验签到时序图",
        "图 3-11 反馈工单处理时序图",
    ]
    for f_pref in drop_figs:
        p_cap = find_para(cell, f_pref)
        p_img = p_cap._p.getprevious()
        if p_img is None or not p_img.findall(".//" + qn("w:drawing")):
            raise RuntimeError(f"图注 {f_pref} 前一段落未检测到图片")
        remove_element(p_img)
        remove_element(p_cap._p)

    keep_figs = [
        ("图 3-6 预约创建事务与加锁时序图", "图 3-5 预约创建事务与加锁时序图"),
        ("图 3-7 学生二维码签到时序图", "图 3-6 学生二维码签到时序图"),
        ("图 3-10 管理员撤销违约与重算限制时序图", "图 3-7 管理员撤销违约与重算限制时序图"),
        ("图 3-12 平面布局保存与版本冲突校验时序图", "图 3-8 平面布局保存与版本冲突校验时序图"),
        ("图 3-13 学生 AI 自然语言找座时序图", "图 3-9 学生 AI 自然语言找座时序图"),
        ("图 3-14 管理 AI 证据查询与报告生成时序图", "图 3-10 管理 AI 证据查询与报告生成时序图"),
    ]
    for old_pref, new_cap in keep_figs:
        p = find_para(cell, old_pref)
        replace_caption_text(p, new_cap)

    # 2) 删除 4.3 分模块详细接口清单 之后原有的 14 张细表
    p_h2_43 = find_para(cell, "4.3 分模块详细接口清单")
    cur = p_h2_43._p.getnext()
    while cur is not None:
        nxt = cur.getnext()
        remove_element(cur)
        cur = nxt

    # 3) 按五大业务域合并写入 5 张 6 列详表（表 3-4 至 表 3-8）
    domain_tables = [
        (
            "表 3-4 自习室、座位查询与可视化布局接口",
            [
                ["自习室列表", "GET", "/study-rooms", "按名称与位置筛选", "keyword, status, page", "items, total"],
                ["自习室详情", "GET", "/study-rooms/:roomId", "详情与有效时段", "date", "room, slots"],
                ["座位平面状态", "GET", "/study-rooms/:roomId/seats", "指定日期时段实时图", "date, slotId", "seats, summary"],
                ["新增自习室", "POST", "/admin/study-rooms", "创建自习室资源", "name, location, gridRows, gridColumns", "room"],
                ["修改自习室", "PATCH", "/admin/study-rooms/:roomId", "更新信息或停用", "name, location, status（可选）", "room"],
                ["新增开放时段", "POST", "/admin/study-rooms/:roomId/time-slots", "配置房间开放时段", "label, startTime, endTime", "slot"],
                ["读取 500 席模板", "GET", "/admin/study-rooms/templates/grand-library", "读取综合阅览室模板", "无", "seats, elements, grid"],
                ["保存平面布局", "PUT", "/admin/study-rooms/:roomId/layout", "乐观锁校验后保存", "version, upserts, removeIds, restoreIds, elements", "room, summary"],
            ],
        ),
        (
            "表 3-5 预约创建、取消与签到核验接口",
            [
                ["创建预约", "POST", "/reservations", "幂等加锁提交预约", "roomId, seatId, reserveDate, slotId", "id, status, startAt, endAt"],
                ["我的预约", "GET", "/me/reservations", "分页查询本人预约", "status, page", "items, total"],
                ["预约详情", "GET", "/reservations/:id", "详情与状态时间线", "无", "reservation, logs"],
                ["取消预约", "POST", "/reservations/:id/cancel", "学生或管理员取消", "reason", "reservation"],
                ["学生二维码签到", "POST", "/reservations/:id/check-in", "窗口内扫码/传图签到", "roomId, nonce, issuedAt, signature", "reservation"],
                ["生成房间签到码", "GET", "/admin/check-in-codes", "按自习室生成签名码", "roomId", "roomId, nonce, issuedAt, signature"],
                ["人工核验签到", "POST", "/admin/reservations/:id/check-in", "管理员兜底核验", "remark", "reservation"],
                ["全量预约管理", "GET", "/admin/reservations", "多条件查询全校预约", "date, roomId, status, keyword, page", "items, total"],
            ],
        ),
        (
            "表 3-6 违约治理与反馈工单接口",
            [
                ["我的违约", "GET", "/me/violations", "查询本人违约与限制", "page", "items, restriction"],
                ["违约列表", "GET", "/admin/violations", "按用户与状态查询", "userId, status, page", "items, total"],
                ["撤销违约", "PATCH", "/admin/violations/:id", "撤销并重算限制期", "resolutionReason", "violation"],
                ["修改违约规则", "PUT", "/admin/violation-rules", "更新阈值与限制天数", "threshold, restrictDays", "rule"],
                ["提交反馈工单", "POST", "/feedback-tickets", "占座/设施问题上报", "type, description, roomId, seatId", "ticket"],
                ["我的反馈", "GET", "/me/feedback-tickets", "查询本人提交工单", "status, page", "items, total"],
                ["工单管理列表", "GET", "/admin/feedback-tickets", "管理员查询工单", "status, type, page", "items, total"],
                ["处理反馈工单", "PATCH", "/admin/feedback-tickets/:id", "更新受理状态与结果", "status, result", "ticket"],
            ],
        ),
        (
            "表 3-7 统计报表、用户管理与系统运维接口",
            [
                ["运营统计概览", "GET", "/admin/statistics/overview", "核心指标卡片汇总", "date, roomId", "metrics"],
                ["运营趋势分析", "GET", "/admin/statistics/trend", "按日多维趋势序列", "startDate, endDate, roomId", "series"],
                ["报表导出 CSV", "GET", "/admin/statistics/export", "下载中文表头报表", "startDate, endDate, roomId", "text/csv 文件流"],
                ["用户列表", "GET", "/admin/users", "按角色与状态筛选", "role, status, keyword, page", "items, total"],
                ["创建管理员", "POST", "/admin/users", "超管新增管理员账号", "username, displayName, password, role", "user"],
                ["启停用户账号", "PATCH", "/admin/users/:userId/status", "停用或恢复登录权限", "status, reason", "user"],
                ["公开业务配置", "GET", "/system/public-config", "读取预约天数与上限", "无", "bookingWindowDays, dailyLimit"],
                ["更新系统配置", "PUT", "/admin/system/settings", "批量更新全局参数", "settings[]", "settings"],
                ["运维运行状态", "GET", "/admin/system/status", "服务健康与定时任务", "无", "health, jobs"],
            ],
        ),
        (
            "表 3-8 双端 AI 助手核心接口",
            [
                ["学生 AI 规则", "GET", "/student/ai/rules", "直接读取本人规则约束", "无", "rules, summary"],
                ["学生 AI 会话", "POST / GET", "/student/ai/conversations", "创建或查询本人会话", "page, pageSize（GET）", "conversation / items"],
                ["学生 AI 提问", "POST", "/student/ai/conversations/:id/messages", "自然语言找座或澄清", "content, requestId, choiceId", "message, task"],
                ["学生 AI 任务", "GET", "/student/ai/tasks/:id", "读取任务与候选结果", "无", "task, result"],
                ["学生 AI 事件流", "GET", "/student/ai/tasks/:id/events", "SSE 推送阶段与终态", "无", "event: progress/done"],
                ["学生 AI 取消", "POST", "/student/ai/tasks/:id/cancel", "中止进行中的任务", "无", "task"],
                ["管理 AI 会话", "POST / GET", "/admin/ai/conversations", "创建或查询本人会话", "page, pageSize, search", "conversation / items"],
                ["管理 AI 提问", "POST", "/admin/ai/conversations/:id/messages", "提交运营分析问题", "content, requestId", "message, task"],
                ["管理 AI 事件流", "GET", "/admin/ai/tasks/:id/events", "SSE 草稿、任务与报告", "无", "event: draft/progress/done"],
                ["管理报告与证据", "GET", "/admin/ai/reports/:id（含 /evidence/:evidenceId）", "读取报告及分页证据", "page, pageSize（分页时）", "report, evidence / rows"],
            ],
        ),
    ]

    # 插入到 cell 末尾（使用临时哨兵段落后移除，确保顺序精确）
    sentinel = cell.add_paragraph()
    for cap, rows in domain_tables:
        build_nested_table_before(
            cell,
            sentinel._p,
            headers=["接口", "方法", "路径", "说明", "请求参数", "响应数据"],
            rows=rows,
            col_weights=[13, 10, 30, 16, 17, 14],
            caption=cap,
            font_size=7.8,
            center_cols=[0],
            pad_v=34,
        )
    remove_element(sentinel._p)


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")
    doc = Document(DOCX_PATH)
    if len(doc.tables) != 7:
        raise RuntimeError(f"表格数量异常：期望 7，实际 {len(doc.tables)}")
    trim_project_2(doc)
    trim_project_3(doc)
    doc.save(DOCX_PATH)
    print(f"Trimmed Projects 2 & 3 in {DOCX_PATH}")


if __name__ == "__main__":
    main()
