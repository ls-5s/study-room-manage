# -*- coding: utf-8 -*-
"""填充《专业综合实战2-实训报告册.docx》项目 5（项目部署安装，Table[5] R7C0）。

按“云端轻量化部署适配”方案撰写：
  - 数据层：Turso（libSQL 云数据库），清晰说明与本地 MySQL 8 架构的方言与锁机制适配映射
  - 应用层：Vercel 统一托管 Vue 3 前端静态站点与 Express 5 Serverless Functions 后端 API
  - 定时任务：Vercel Cron Jobs 替代常驻进程内定时器

严格约束：
  - 仅修改 Table[5].rows[7].cells[0]（保留 p[0]「内容、过程及结果分析」）。
  - 100% 不碰封面、Table[0]、Table[1..4]、Table[6]、Table[5] 的 Row 0..6 与 Row 8，以及 38 张嵌入图片。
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


def set_cell_margins(cell, top=50, bottom=50, left=70, right=70):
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


class CellBuilder:
    def __init__(self, cell):
        self.cell = cell

    def h1(self, text):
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
        set_font(r, HEI, 14.0, bold=False, ascii_font=HEI)
        return p

    def h2(self, text):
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
        set_font(r, HEI, 12.0, bold=False, ascii_font=HEI)
        return p

    def para(self, text, bold_prefix=None):
        p = self.cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.first_line_indent = Pt(24)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        p.paragraph_format.line_spacing = Pt(22)
        if bold_prefix:
            rb = p.add_run(bold_prefix)
            set_font(rb, SONG, 12.0, bold=True)
        r = p.add_run(text)
        set_font(r, SONG, 12.0, bold=False)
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

    def nested_table(self, headers, rows, col_weights, caption, font_size=8.0, center_cols=None, pad_v=40):
        self.table_caption(caption)
        ncols = len(headers)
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
            c_cell = hdr_row.cells[c]
            set_cell_width(c_cell, widths[c])
            set_cell_shading(c_cell, "EAF0F4")
            set_cell_margins(c_cell, top=48, bottom=48, left=65, right=65)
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
                val = str(rdata[c])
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
                p.paragraph_format.line_spacing = Pt(12.2)
                r = p.add_run(val)
                set_font(r, SONG, font_size)

        sp = self.cell.add_paragraph()
        sp.paragraph_format.space_before = Pt(0)
        sp.paragraph_format.space_after = Pt(2)
        sp.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        sp.paragraph_format.line_spacing = Pt(4)
        return tbl


def fill_project_5(cell):
    clear_cell_after_first_paragraph(cell)
    cb = CellBuilder(cell)

    cb.h1("一、项目名称")
    cb.para("基于 Vue3 的校园自习室预约管理系统")

    cb.h1("二、部署过程")
    cb.para(
        "为实现校园自习室预约管理系统的公网免运维上线，本项目在本地 MySQL 8 开发与验收基线之外，采用“Vercel + Turso”云端轻量化部署架构：前端 Vue 3 单页应用与后端 Express 5 接口服务统一部署于 Vercel 平台，借助其全球边缘分发网络、自动化构建流水线与 Serverless Functions 承载业务请求；持久化数据层迁移托管至基于 libSQL 协议的 Turso 云数据库。整个适配过程严格保持前文 21 张应用表结构、预约五态流转及防重一致性的业务语义不变。"
    )

    cb.h2("2.1 云端部署架构与前置准备")
    cb.para(
        "系统云端拓扑分为接入展示层、Serverless 服务层与云数据库层：用户浏览器通过 HTTPS 访问托管于 Vercel 静态资源 CDN 的 Vue 3 前端应用，所有 /api/v1/* 请求经同源反向代理路由至 Vercel Serverless Functions 运行后端 Express 5 业务控制器，再通过加密连接串访问 Turso 托管数据库与外部 DeepSeek 模型接口。部署前在代码仓库分别核验前端（TypeScript 类型检查与 Vite 生产构建）与后端编译输出无报错，固定 Node.js 24 运行时版本并使用 pnpm --frozen-lockfile 锁定依赖。"
    )

    cb.h2("2.2 Turso 云数据库创建与表结构适配迁移")
    cb.para(
        "首先通过 Turso CLI 登录并创建云端数据库实例（选用亚太就近区域节点以降低跨网访问延迟），随后生成仅向后端服务暴露的数据库访问地址（TURSO_DATABASE_URL）与长期读写鉴权令牌（TURSO_AUTH_TOKEN）。由于系统核心研发与本地基线基于 MySQL 8，而 Turso 底层采用与 SQLite 兼容的 libSQL 引擎，云端轻量化部署阶段针对 17 项增量迁移脚本中的方言差异完成了等价适配映射（见表 5-1），并在云端库中依次执行建表迁移与管理员初始化脚本（admin:seed），写入默认超级管理员账号、示例自习室、开放时段与系统配置基线。"
    )

    t51_rows = [
        ["主键与整数类型", "BIGINT UNSIGNED AUTO_INCREMENT", "INTEGER PRIMARY KEY AUTOINCREMENT，保持 64 位整数标识语义"],
        ["状态枚举字段", "原生 ENUM 类型约束状态取值", "映射为 TEXT 类型并配合字段级 CHECK 约束与服务端白名单校验"],
        ["结构化 JSON 列", "JSON 类型（布局元素、配置与 AI 证据）", "映射为 TEXT 存储标准 JSON 字符串，应用层统一执行序列化与校验"],
        ["时间与日期口径", "DATETIME(3) / DATE / TIME（UTC 存储）", "统一存储为 ISO-8601 格式 TEXT（UTC），业务按 Asia/Shanghai 换算"],
        ["同座同段防重索引", "active_slot_key 生成列唯一索引", "保留生成列或使用 WHERE status IN ('pending','checked_in') 部分唯一索引兜底"],
        ["事务与并发加锁", "InnoDB 事务 + SELECT ... FOR UPDATE 行锁", "采用 BEGIN IMMEDIATE 写事务串行化提交，保障名额校验与落库原子性"],
    ]
    cb.nested_table(
        headers=["设计要素", "本地 MySQL 8 实现", "Turso（libSQL）云端适配方案"],
        rows=t51_rows,
        col_weights=[20, 36, 44],
        caption="表 5-1 MySQL 8 与 Turso（libSQL）云端轻量化适配映射表",
        font_size=8.0,
        center_cols=[0],
        pad_v=52,
    )

    cb.h2("2.3 Vercel 后端 Serverless 化与定时任务适配")
    cb.para(
        "Vercel 平台以无状态 Serverless Functions 方式托管后端接口，不支持传统单进程常驻端口监听。部署时在后端工程新增 api/index.ts 入口文件直接导出 Express 5 应用实例（移除强制 app.listen() 阻塞逻辑），并通过后端根目录 vercel.json 将 /api/v1/(.*) 路径重写至函数入口，同时将 libSQL 客户端连接对象挂载于模块作用域以复用跨调用连接并设置短连接超时。"
    )
    cb.para(
        "针对原后端进程内的预约超窗失约巡检与每日分时段统计快照冻结两项后台定时任务，由于无状态函数在请求结束后即休眠挂起，云端架构将其改造为由 Vercel Cron Jobs 按固定周期主动调用受控内部触发接口（例如 /api/v1/internal/cron/sweep-reservations 与 /api/v1/internal/cron/freeze-daily-metrics），请求头携带平台密钥并与服务端 CRON_SECRET 环境变量比对鉴权，从而在无常驻守护进程的情况下维持预约失约自动判定与历史快照冻结闭环。"
    )

    cb.h2("2.4 Vercel 前端生产构建与路由代理配置")
    cb.para(
        "在 Vercel 控制台新建前端项目并关联仓库 frontend/ 子目录，Framework Preset 选择 Vite，安装命令配置为 pnpm install --frozen-lockfile，构建命令配置为 pnpm build（串联 vue-tsc 类型检查与 vite build 打包产物输出至 dist 目录）。为兼顾前后端同源调用与单页应用深层路由刷新，前端根目录 vercel.json 重点配置两类重写规则：其一，将 /api/v1/:path* 反向代理至后端 Vercel 部署域名对应接口路径，消除浏览器跨域预检开销；其二，将非静态资源与非接口路径（/(.*)）统一兜底重写至 /index.html，确保直接刷新 /study-rooms/:id、/admin/dashboard 等 Vue Router 4 History 模式路由时正常渲染而不返回 404。"
    )

    cb.h2("2.5 环境变量与安全基线配置")
    cb.para(
        "部署阶段严格遵循“配置与代码分离”原则，所有数据库凭据、签名密钥及大模型密钥均不写入仓库配置文件，统一通过 Vercel Project Settings 按 Production 与 Preview 环境分级注入并加密存储，核心环境变量清单见表 5-2。"
    )

    t52_rows = [
        ["TURSO_DATABASE_URL", "后端", "Turso 云数据库 libSQL 连接地址", "必填，使用 libsql:// 加密传输协议"],
        ["TURSO_AUTH_TOKEN", "后端", "Turso 数据库读写鉴权令牌", "必填，设为 Sensitive 仅在服务端可见"],
        ["JWT_SECRET", "后端", "用户登录会话 JWT 签名密钥", "必填，长度不低于 32 字节随机十六进制串"],
        ["QR_SECRET", "后端", "自习室签到二维码 HMAC 签名密钥", "必填，独立随机密钥，防伪造签到数据"],
        ["CRON_SECRET", "后端", "Vercel Cron 定时巡检接口调用密钥", "必填，校验 Authorization Bearer 一致性"],
        ["TZ", "后端", "业务时间解释默认时区", "固定设为 Asia/Shanghai，保障窗口判定一致"],
        ["AI_BASE_URL / AI_API_KEY / AI_MODEL", "后端", "双端 AI 助手上游模型接口参数", "按需配置；未配置时自动触发降级提示"],
        ["VITE_API_BASE_URL", "前端", "前端构建期注入的 API 基础路径", "固定为 /api/v1，配合 Vercel 同源代理转发"],
    ]
    cb.nested_table(
        headers=["变量名", "所属端", "作用说明", "安全与配置要求"],
        rows=t52_rows,
        col_weights=[28, 10, 31, 31],
        caption="表 5-2 Vercel 与 Turso 云端核心环境变量配置清单",
        font_size=8.0,
        center_cols=[1],
        pad_v=66,
    )

    cb.h1("三、部署结果")
    cb.para(
        "完成上述云端适配与平台配置后，Vercel 前端与后端项目均自动触发编译构建并成功发布上线，平台自动签发 TLS 证书启用全站 HTTPS；Turso 云数据库已顺利完成 21 张应用表的结构初始化与默认管理员、自习室及开放时段数据写入。围绕数据库连通性、接口响应、同源代理、History 路由刷新及 Cron 定时任务开展部署后验证，各项检查结果汇总见表 5-3。"
    )

    t53_rows = [
        ["Turso 数据库初始化", "执行迁移脚本并核查表清单与索引", "21 张应用表与防重索引创建完成，无语法报错", "通过"],
        ["初始数据与管理员写入", "运行种子脚本并核对初始自习室与配置", "超级管理员、默认自习室、时段及配置项写入成功", "通过"],
        ["后端健康检查与公开配置", "请求 /api/v1/health 与 /api/v1/system/public-config", "返回 HTTP 200，正确读取预约天数与每日上限", "通过"],
        ["前端构建与 HTTPS 访问", "访问部署域名首页并切换浅色/深色主题", "静态资源加载完整，TLS 证书有效且样式无缺失", "通过"],
        ["History 子路由直接刷新", "在 /study-rooms/:id 与 /admin/dashboard 直接刷新", "经 vercel.json 兜底重写正常渲染，无 404 错误", "通过"],
        ["同源代理与权限拦截", "前端登录、查询本人预约及未登录访问管理接口", "经 /api/v1 代理无跨域错误，401/403 拦截生效", "通过"],
        ["预约落库与并发防重", "提交座位预约及重复提交同座同时段请求", "数据稳定写入 Turso，冲突请求返回 409 拦截", "通过"],
        ["Vercel Cron 定时触发", "校验定时路径鉴权头与任务执行日志", "携带 CRON_SECRET 成功触发超时巡检与状态更新", "通过"],
    ]
    cb.nested_table(
        headers=["验证项", "验证方式与检查点", "预期标准", "结论"],
        rows=t53_rows,
        col_weights=[24, 34, 32, 10],
        caption="表 5-3 云端部署安装与连通性验证表",
        font_size=8.0,
        center_cols=[3],
        pad_v=36,
    )

    cb.para(
        "云端部署运行边界说明：Vercel + Turso 方案以零服务器运维成本完整支撑了系统的演示、跨终端访问与核心业务闭环验证；受限于 Serverless 架构特性，冷启动阶段首包响应存在短暂波动，免费层级对单次函数执行时长（影响长耗时 SSE 推送）与日读写行数亦设有配额上限。若后续面向全校大规模并发场景正式投产，可直接沿用本系统既有 MySQL 8 迁移脚本与 Docker 容器化方案平滑迁移至常驻云服务器及托管关系型数据库实例。"
    )


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")
    doc = Document(DOCX_PATH)
    if len(doc.tables) != 7:
        raise RuntimeError(f"表格数量异常：期望 7，实际 {len(doc.tables)}")
    fill_project_5(doc.tables[5].rows[7].cells[0])
    doc.save(DOCX_PATH)
    print(f"Filled Project 5 in {DOCX_PATH}")


if __name__ == "__main__":
    main()
