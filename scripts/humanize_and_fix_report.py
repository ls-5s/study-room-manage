# -*- coding: utf-8 -*-
"""修正审查发现的 4 处细节问题，并按本科生真实工程写作风格润色项目 1–6 正文段落。

严格约束：
  1. 保留所有 34 张嵌入图片、10 个代码块内部源码、封面、Table[0]、各表 Row 0..6 与 Row 8 不变。
  2. 严格保留全部正文引用（表/图/代码编号）、技术指标、测试数字与范围局限说明。
  3. 仅原地修改指定段落文字与少数表内单元格，保持既有排版与段落分类计数不变。
"""
import os
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCX_PATH = os.path.join(ROOT, "docs", "实训报告册", "专业综合实战2-实训报告册.docx")

SONG = "宋体"
TNR = "Times New Roman"
BLACK = RGBColor(0, 0, 0)


def set_song_run(run, size_pt=12.0, bold=False):
    run.font.name = SONG
    run.font.size = Pt(size_pt)
    run.font.bold = bold
    run.font.color.rgb = BLACK
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:eastAsia"), SONG)
    rfonts.set(qn("w:ascii"), TNR)
    rfonts.set(qn("w:hAnsi"), TNR)
    rfonts.set(qn("w:cs"), TNR)


def replace_body(p, text, bold_prefix=None):
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    if bold_prefix:
        rb = p.add_run(bold_prefix)
        set_song_run(rb, 12.0, bold=True)
    r = p.add_run(text)
    set_song_run(r, 12.0, bold=False)


def replace_bullet(p, bold_head, text):
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    r0 = p.add_run("• ")
    set_song_run(r0, 12.0, bold=True)
    r1 = p.add_run(bold_head)
    set_song_run(r1, 12.0, bold=True)
    r2 = p.add_run(text)
    set_song_run(r2, 12.0, bold=False)


def replace_caption(p, text):
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    r = p.add_run(text)
    set_song_run(r, 10.5, bold=True)


def set_cell_text(cell, text, font_size=8.0, center=False):
    val = str(text).replace("\u200b", "")
    if len(val) > 16 and ("/" in val or "_" in val):
        val = val.replace("/", "/\u200b").replace("_", "_\u200b")
    p = cell.paragraphs[0]
    pPr = p._p.pPr
    for child in list(p._p):
        if child is not pPr:
            p._p.remove(child)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if center else WD_ALIGN_PARAGRAPH.LEFT
    r = p.add_run(val)
    set_song_run(r, font_size, bold=False)


def find_para(cell, prefix):
    for p in cell.paragraphs:
        if p.text.strip().startswith(prefix):
            return p
    raise RuntimeError(f"未找到段落：{prefix!r}")


def polish_project_1(doc):
    cell = doc.tables[1].rows[7].cells[0]

    # 二、项目背景概述（5 段）
    bg_old_prefixes = [
        "高校图书馆与教学楼自习室是学生开展自主学习",
        "从工程与管理意义来看",
        "结合国内外相关研究与系统建设现状来看",
        "综合既有方案的不足",
        "为此，本系统采用 Vue 3",
    ]
    bg_new = [
        "学校图书馆和教学楼自习室的座位总数受场地限制，一到考研、考公和期末复习高峰期就经常不够用。以前主要靠现场占座和人工登记管理，问题很明显：去之前不知道有没有空位，经常要在楼层间来回跑；不少人用书本、水杯占着位子却人不在场，也没有使用记录，起了纠纷管理员只能现场口头协调。后来一些高校上了线上选座系统，但如果只管约、不管后续到没到场，就会变成新的“线上占座”——学生约了不来也不用担责任，老实按规矩来的人反而抢不到位子。",
        "做这个项目的出发点，就是把预约、签到、失约记录和违约限制串成一套由后端统一校验的流程。前面只负责展示状态和引导操作，真正的规则判定（比如什么时候能签到、超时多久算失约、违约几次触发限制）全部放在服务端执行，让学生端、管理员和学校三方都能查到准确记录，减少人工统计和扯皮成本。",
        "调研了国内外的同类实践：国内高校已经陆续在推智能座位系统、微信或小程序选座、研究小间预约，也有结合定位或物联网做在场核验的方案，但普遍更关注“能不能约上”，规则约束和异常追溯往往偏弱；国外关于数字阅览室的研究也提到，学生选座不只是看空不空闲，还很在意靠窗、靠墙或离出入口远近等位置感受。此外，现在不少系统开始尝试接入大模型来辅助查询，但如果直接让模型写 SQL 或自动替人操作，容易出错甚至越权，工程上一般需要用白名单和只读权限把它限制住。",
        "结合学校自习室的实际情况，这个系统重点解决三个问题：第一，把预约和签到日志完整留下来，方便事后核查；第二，把超时未签到自动记入违约，累计到阈值后自动限制预约，到期再恢复；第三，房间改名、调整座位或修改开放时段后，不影响已经冻结的历史预约和统计数据。",
        "具体实现上，前端使用 Vue 3 + TypeScript，后端采用 Node.js + Express + Sequelize + MySQL 8，通过 17 项增量迁移脚本维护 21 张数据表。系统围绕待签到、已签到、已完成、已取消、已失约五种状态运转，加入幂等键、事务行锁和生成列唯一索引来防止并发抢座冲突，支持签名二维码和管理员人工签到，内置带 500 席模板的可视化平面图编辑器，同时在严格只读的前提下接入了学生端找座和管理员运营分析两个 AI 助手。",
    ]
    for pref, txt in zip(bg_old_prefixes, bg_new):
        replace_body(find_para(cell, pref), txt)

    replace_body(
        find_para(cell, "为全面准确地把握校园自习室场景下学生与管理员"),
        "为了搞清楚学生和值班管理员平时到底怎么用系统、最头疼哪些问题，设计时没有拍脑袋定功能，而是用了四种常见的需求调研方法，具体做法和用途见表 1-1。",
    )
    replace_body(
        find_para(cell, "为准确捕捉学生与管理员两类角色在选座"),
        "为了把上面这些需求落到具体的页面和字段上，下面列出面向学生与管理员的访谈提纲、12 道调研问卷题目以及和同类产品的横向对比表。",
    )
    replace_body(
        find_para(cell, "调研与竞品分析核心结论："),
        "结合访谈提纲、问卷关注点和竞品对比来看，这个系统需要重点做好四件事：首先是用可拖拽、可缩放的平面图替代死板的行列网格，把门、窗、过道和 500 席大型阅览室直观画出来；其次是在高峰期抢座时用幂等键、行锁和唯一索引兜住数据一致性，不能出现一人多座或一席重约；再次是把签名二维码、人工兜底签到、超时自动失约和停机豁免结合起来，既防占座也兼顾突发状况；最后是给两端加上只读约束的 AI 助手，学生端只推荐不自动抢座，管理端给出的分析必须能对照后台数据核实。",
        bold_prefix="调研与对比小结：",
    )
    replace_body(
        find_para(cell, "系统面向未登录游客、学生、普通管理员和超级管理员"),
        "系统分为未登录游客、学生、普通管理员和超级管理员四类角色，不同角色的入口和接口权限相互隔离，主要用例图如下：",
    )

    # Fix #3: 表 1-6 P1 重复项
    t_1_6 = cell.tables[5]
    for row in t_1_6.rows[1:]:
        if "违约限制执行" in row.cells[1].text:
            set_cell_text(
                row.cells[1],
                row.cells[1].text.replace("违约限制执行", "违约规则配置与撤销"),
                font_size=8.5,
            )


def polish_project_2(doc):
    cell = doc.tables[2].rows[7].cells[0]

    replace_body(
        find_para(cell, "系统采用前后端分离的三层 Web 架构"),
        "系统采用前后端分离的三层 Web 架构。前端基于 Vue 3、TypeScript、Vite、Pinia、Vue Router 4、Element Plus 和 ECharts 开发，用 Axios 统一做请求拦截和错误提示，并用原生 Fetch ReadableStream 解析 SSE 来刷新 AI 任务进度；后端基于 Node.js 24、Express 5、Sequelize 和 MySQL 8，按“路由校验 → 控制器 → 业务服务 → 数据模型”分层编写，同时带了定时巡检任务（处理超时失约和冻结每日统计快照）和受限只读的 AI 服务模块。",
    )
    replace_body(
        find_para(cell, "系统信息架构按照用户身份与任务心智模型"),
        "信息架构按访问身份分成“公共访问区”“学生端工作台”和“管理端工作台”三个一级入口，再按日常使用频率往下拆二级菜单和详情编辑页，避免不同角色的操作混在一起，如图 2-2 所示。",
    )
    replace_body(
        find_para(cell, "系统整体划分为十大功能模块"),
        "系统一共划分为 10 个功能模块（M01 认证与用户、M02 自习室与可视布局、M03 预约与签到、M04 违约治理、M05 反馈工单、M06 统计报表、M07 系统运维、M08 设计系统与主题、M09 管理端 AI 运营分析、M10 学生端 AI 自习助手），学生端和管理端共用同一套底层资源与状态流转规则，模块结构如图 2-3 至图 2-5 所示。",
    )
    replace_body(
        find_para(cell, "为保证校园学习场景下的视觉克制"),
        "为了让长时间看屏幕选座不刺眼，前端在 frontend/src/styles/main.css 和 frontend/src/design-system/tokens.ts 里统一整理了一套设计令牌（Design Tokens），还配了 /admin/design-system 预览页方便开发时对照。界面主调选用浅灰底色配冰川蓝强调色和半透明导航栏，通过 :root 与 :root[data-theme='dark'] 两套 CSS 变量同时覆盖自定义组件和 Element Plus 变量，支持浅色和深色主题一键切换并记住用户选择。",
    )
    replace_body(
        find_para(cell, "字体栈采用无衬线可变中文字体"),
        "正文字体采用 'Noto Sans SC Variable'（缺失时自动回退到苹方或微软雅黑），预约编号、座位号、时间段和统计数字统一使用等宽字体 'Cascadia Code' / Consolas，方便表格和列表纵向对齐。具体字号和行高规范见表 2-2。",
    )
    replace_body(
        find_para(cell, "系统数据库基于 MySQL 8"),
        "数据库使用 MySQL 8（InnoDB 引擎、utf8mb4 字符集），通过 17 个迁移脚本（001—014、016—018）建了 21 张业务表。系统整体 E-R 图和主要实体的属性图如图 2-8 至图 2-12 所示。",
    )
    replace_body(
        find_para(cell, "系统共包含 21 张应用数据表"),
        "下面详细列出 9 张核心业务主表的字段设计（表 2-4 至表 2-12），其余 12 张会话、审计日志、状态记录、系统配置和双端 AI 扩展表汇总在表 2-13 中说明，主要索引与防重约束见表 2-14。",
    )
    replace_body(
        find_para(cell, "前端采用 Vue Router 4"),
        "前端使用 Vue Router 4 的 History 模式（createWebHistory），在 frontend/src/router/ 下按业务模块拆了 10 个路由文件并全部采用 import() 懒加载；访问根路径 / 时会自动跳转到 /home（已登录管理员跳到 /admin/dashboard）。全局路由守卫 installAuthGuards 负责初始化登录态、未登录跳转回登录页并带上 redirect 参数，以及拦截学生和管理端互访跳 /403；另外通过 installRouteLoadRecovery 监听发版后旧页面分块加载失败的情况，提示用户一键刷新并保留原先选好的日期、时段和座位参数。",
    )

    # Fix #4b: 统一表 2-2 和 表 2-15 表题括号风格
    replace_caption(find_para(cell, "表 2-2 全局字体与字阶规范表"), "表 2-2 全局字体与字阶规范表")
    replace_caption(find_para(cell, "表 2-15 前端完整路由设计表"), "表 2-15 前端完整路由设计表")


def polish_project_3(doc):
    cell = doc.tables[3].rows[7].cells[0]

    replace_body(
        find_para(cell, "排除基础登录与注册流程"),
        "去掉基础的登录和注册流程后，这里挑了四个业务最复杂的核心环节画流程图：选座与并发预约提交、签到核验与超窗失约流转、可视化平面图保存校验，以及双端 AI 异步查询与 SSE 断线恢复。",
    )
    replace_body(
        find_para(cell, "下面精选六张最具代表性的核心业务时序图"),
        "下面用六张时序图说明几个关键接口的前后端调用顺序（同样略过登录注册），包括预约创建加锁、二维码签到、撤销违约、平面图保存和双端 AI 查询，重点标出控制器、业务服务和数据库事务之间的配合方式。",
    )
    replace_body(
        find_para(cell, "所有后端接口统一挂载于 /api/v1"),
        "所有后端接口都统一挂在 /api/v1 前缀下，按 RESTful 风格设计，默认返回 UTF-8 JSON（导出报表返回 text/csv，AI 任务流返回 text/event-stream）。响应体统一包含 code、message、data 字段，并在响应头带上 X-Request-Id 方便排查；需要登录的接口通过 Authorization: Bearer <JWT> 鉴权，并核对 user_sessions 会话是否有效。",
    )


def polish_project_4(doc):
    cell = doc.tables[4].rows[7].cells[0]

    replace_body(
        find_para(cell, "本节按论文代码编号规范展示"),
        "这里按统一编号整理了 10 段项目里的核心代码（代码 4-1 至代码 4-10）：前 6 段是后端关键业务逻辑和事务并发控制（座位状态计算、预约加锁、签到校验、状态机流转、违约限制刷新、布局版本锁），后 4 段是前端工程核心代码（路由守卫与加载恢复、平面图缩放吸附、SSE 流解析、东八区时间工具），最后附上主要页面截图。",
    )

    notes_new = {
        "实现说明：服务端按指定自习室": "查询座位时由后端直接把静态维护状态（维修/停用）和有效预约记录合并好返回，避免前端自己推导算错状态。",
        "实现说明：预约创建在单个数据库事务内": "下单时在同一个数据库事务里先查幂等键防手抖连点，再按用户 → 自习室 → 座位的固定顺序加行锁，依次检查违约限制、每日额度、本人时段是否重叠以及座位占用，避免并发抢座超卖或死锁。",
        "实现说明：学生扫码签到严格校验": "扫码签到时依次核对本人归属、是否重复签到、签到窗口（开始前 30 分钟到开始后 15 分钟）、房间匹配以及二维码签名，校验通过再事务更新状态并记入签到表。",
        "实现说明：采用显式允许状态迁移矩阵": "用一张明确的状态流转白名单限制五种状态之间的跳转，只允许合规路径变更并自动记日志，杜绝非法改状态。",
        "实现说明：失约记录写入违约表时": "超时转失约后幂等写入违约记录，同时锁住用户行重新统计有效违约次数，达到后台设定的阈值就自动算好限制结束时间。",
        "实现说明：平面布局保存以房间级行锁": "保存自习室平面图时先锁房间再比对 layout_version，如果被别的管理员先改过就直接返回 409 冲突提示；校验座位数上限、编号重复和过道遮挡后再整体落库。",
        "实现说明：在全局前置守卫中完成": "路由跳转前先恢复用户信息，未登录的自动带 redirect 跳去登录页，学生和管理员角色互访拦截到 /403；另外遇到前端刚发版导致旧分块加载失败时，弹窗提示刷新并保留原先带的参数。",
        "实现说明：将画布指针像素位置按容器宽高": "把鼠标在画布上的像素位置折算成 0.02～0.98 的归一化比例并吸附到 0.005 网格，大房间（超过 200 席）会自动调小图标缩放比例，保证 500 席平面图也点得准、不重叠。",
        "实现说明：使用原生 Fetch ReadableStream": "直接用浏览器原生的 Fetch ReadableStream 解析后端推过来的 SSE 数据块，支持取消请求和超长保护；如果连接半路断了也能立刻感知并切到轮询恢复。",
        "实现说明：使用 Intl.DateTimeFormat": "强制按 Asia/Shanghai 时区计算今天日期和判断时段是否已经开始，防止用户电脑本地时区不对导致跨天错位或踩点下单。",
    }
    for old_pref, new_txt in notes_new.items():
        p = find_para(cell, old_pref)
        body_part = new_txt.replace("实现说明：", "")
        replace_body(p, body_part, bold_prefix="实现说明：")

    replace_body(
        find_para(cell, "项目开发完成后，前端核心功能界面"),
        "系统跑通后，前端几个核心页面的实际运行截图如图 4-1 至图 4-5 所示：",
    )


def polish_project_5(doc):
    cell = doc.tables[5].rows[7].cells[0]

    replace_body(
        find_para(cell, "为实现校园自习室预约管理系统的公网免运维上线"),
        "为了不用自己买和维护服务器就能把系统挂到公网上演示访问，项目在本地 MySQL 8 开发版本之外，又整理了一套基于 Vercel 和 Turso 的云端轻量化部署方案：Vue 3 前端和 Express 5 后端接口一起部署到 Vercel，数据库换用兼容 SQLite/libSQL 的 Turso 云数据库。整个迁移过程尽量只改连接和方言层，保证前文 21 张表的业务字段、预约状态机和防重逻辑保持一致。",
    )
    replace_body(
        find_para(cell, "系统云端拓扑分为接入展示层"),
        "云端部署分成三层：用户通过 HTTPS 打开 Vercel 托管的前端页面，所有 /api/v1/* 请求通过同源代理转发给 Vercel Serverless Functions 里的后端接口，后端再通过加密连接串读写 Turso 云数据库，需要 AI 助手时再去调 DeepSeek 接口。部署前先在本地确认前后端代码都能正常通过类型检查和构建，并统一固定 Node.js 24 和 pnpm --frozen-lockfile。",
    )
    replace_body(
        find_para(cell, "首先通过 Turso CLI 登录并创建云端数据库实例"),
        "先用 Turso CLI 登录建一个亚太节点的数据库实例，拿到服务端用的连接地址（TURSO_DATABASE_URL）和读写令牌（TURSO_AUTH_TOKEN）。因为前面开发和本地测试用的是 MySQL 8，而 Turso 底层是类 SQLite 的 libSQL 引擎，上云时把 17 项迁移脚本里的类型和锁语法做了对应替换（见表 5-1），然后顺次跑完建表迁移和 admin:seed 初始化脚本，把默认管理员、示例自习室和基础配置写进去。",
    )
    replace_body(
        find_para(cell, "Vercel 平台以无状态 Serverless Functions"),
        "Vercel 上的后端运行在无状态的 Serverless 函数里，不能像本地那样一直开着端口监听。所以部署时加了一个 api/index.ts 入口文件直接导出 Express 实例（去掉强制 app.listen()），并在后端 vercel.json 里把 /api/v1/(.*) 路由到这个入口，同时把客户端连接对象缓存到模块作用域里减少重复握手。",
    )
    replace_body(
        find_para(cell, "针对原后端进程内的预约超窗失约巡检"),
        "原来跑在后台进程里的两个定时任务（超时未签到转失约、每天冻结统计快照），在无状态函数里请求完就会休眠，没法靠定时器自己触发。云端部署时把它们改成了由 Vercel Cron Jobs 按周期主动请求受保护的内部接口（如 /api/v1/internal/cron/sweep-reservations 和 /api/v1/internal/cron/freeze-daily-metrics），服务端比对请求头里的 CRON_SECRET 密钥通过后再执行任务。",
    )
    replace_body(
        find_para(cell, "在 Vercel 控制台新建前端项目并关联仓库"),
        "前端在 Vercel 控制台选定 frontend/ 目录和 Vite 预设，安装命令填 pnpm install --frozen-lockfile，构建命令填 pnpm build，输出目录填 dist。为了解决跨域和刷新 404 两个常见部署问题，在前端 vercel.json 里加了两条规则：一条把 /api/v1/:path* 代理到后端部署地址，另一条把非静态文件请求全部重写回 /index.html，这样直接在 /study-rooms/:id 或 /admin/dashboard 页面按 F5 刷新也不会报 404。",
    )
    replace_body(
        find_para(cell, "部署阶段严格遵循“配置与代码分离”原则"),
        "所有数据库密码、令牌和签名密钥都不写进 Git 代码库，统一在 Vercel 后台的 Environment Variables 里按 Production 和 Preview 环境分开配置，用到的关键变量见表 5-2。",
    )
    replace_body(
        find_para(cell, "完成上述云端适配与平台配置后"),
        "代码推上去以后，Vercel 自动完成了前后端打包发布并配好了 HTTPS 证书，Turso 这边也顺利建好 21 张表并写入了初始数据。上线后重点核对了数据库连通性、接口状态、同源代理、子路由刷新、防重落库和 Cron 定时触发这几块，验证情况见表 5-3。",
    )
    replace_body(
        find_para(cell, "云端部署运行边界说明："),
        "Vercel + Turso 这套方案免去了买服务器、配 Nginx 和管数据库的麻烦，用来做公网演示和多端访问很顺手；但 Serverless 函数存在冷启动延迟，免费版的单次执行超时（会影响耗时较长的 SSE 流式推送）和数据库读写行数也有限额。如果以后要真正在全校大并发场景下长期上线，直接拿本项目原有的 MySQL 8 迁移脚本和容器配置切回常驻云服务器就行。",
        bold_prefix="云端部署说明：",
    )


def polish_project_6(doc):
    cell = doc.tables[6].rows[7].cells[0]

    # 二、测试方法概述（加入项目 5 衔接说明，并自然化 bullet）
    replace_body(
        find_para(cell, "系统测试以 2026 年 12 月 3 日的工作区代码为验收基线"),
        "系统功能与自动化测试主要以 2026 年 12 月 3 日的本地 MySQL 8 验收基线为准（云端部署后的连通性已在项目 5 中单独验证）。测试按“单元测试 → 真实数据库接口测试 → 浏览器交互回归 → 安全与自适应核验”四步推进，结合等价类划分和边界值方法，重点覆盖异常输入、越权拦截、签到时间窗口边界和并发抢座冲突等容易出问题的场景。",
    )

    bullets_new = [
        ("自动规则测试：", "后端基于 Node.js 内置测试运行器与 tsx 跑了 329 项单元测试，覆盖时区换算、预约冲突加锁、签到窗口、违约重算、500 席布局校验和 AI 证据校验；前端跑了 60 项规则测试，覆盖时段禁用、坐标吸附、桌组生成、标签避让、SSE 断线恢复和路由加载恢复。"),
        ("真实 HTTP 与实库测试：", "连上本地 MySQL 8 真实数据库，挨个测过注册登录、401 未登录和 403 越权拦截、并发抢座（一 201 一 409）、幂等提交、二维码和人工核验签到、工单流转、统计查询与 CSV 导出。"),
        ("浏览器与响应式测试：", "在桌面端（1440px）和移动端（320px/375px/390px/768px）的浅色、深色双主题下检查页面显示、有无横向滚动条、表单校验提示、全屏选座以及路由分块加载失败恢复流程。"),
        ("安全与边界核验：", "检查密码哈希存储与改密/注销后旧令牌失效、高频接口限流返回 429 与 Retry-After、AI 白名单只读边界和降级提示，并如实记录未测到的真机摄像头和生产压测范围。"),
    ]
    bullet_paras = [p for p in cell.paragraphs[1:] if p.text.strip().startswith("•")]
    if len(bullet_paras) != len(bullets_new):
        raise RuntimeError(f"项目 6 bullet 数量异常：{len(bullet_paras)}")
    for p, (bh, bt) in zip(bullet_paras, bullets_new):
        replace_bullet(p, bh, bt)

    replace_body(
        find_para(cell, "为全面验证各核心业务模块的主流程"),
        "为了验证各主要模块的正向流程、错误拦截和角色权限隔离，按黑盒方法设计了 22 条核心测试用例（TC-01 至 TC-22），在本地实库与前后端联调环境中逐条验证，结果见表 6-2。",
    )

    # Fix #2: TC-12 实际结果去掉“扫码”二字，与真机摄像头局限一致
    t_6_2 = cell.tables[1]
    for row in t_6_2.rows[1:]:
        if row.cells[0].text.strip() == "TC-12":
            set_cell_text(
                row.cells[4],
                "二维码载荷解析、上传图片识别与粘贴数据签到均验证通过，check_ins 落库一致",
                font_size=7.8,
            )

    # Fix #1: 表 6-4 时间线修正到项目 4 (11-25) 之后
    t_6_4 = cell.tables[3]
    new_64 = [
        ["第 1 轮（11-26）核心接口验收", "56 项接口、49 项后端、3 项前端检查通过", "账户、自习室、预约与签到主流程"],
        ["第 2 轮（11-28）生命周期补测", "16 个断言分组通过", "签到、失约、限制、撤销和停机豁免"],
        ["第 3 轮（12-02）扩展模块联调", "后端 327/327、前端 57/57", "学生 AI 和 500 席布局页面"],
        ["第 4 轮（12-03）全量自动检查", "后端 329/329、前端 60/60", "类型检查、ESLint 和生产构建同时通过"],
        ["第 5 轮（12-03）真实接口复测", "首轮 24 次、修复后 14 次检查", "401、403、409 和统计导出场景"],
        ["第 6 轮（12-03）页面与响应式回归", "桌面端 1440px 与移动端 320px–768px 核心页面通过", "明暗双主题、无横向溢出、选座及 AI 候选流程"],
    ]
    if len(t_6_4.rows) - 1 != len(new_64):
        raise RuntimeError(f"表 6-4 行数异常：{len(t_6_4.rows) - 1}")
    for r_i, vals in enumerate(new_64, 1):
        for c_i, v in enumerate(vals):
            set_cell_text(t_6_4.rows[r_i].cells[c_i], v, font_size=8.2)

    replace_body(
        find_para(cell, "测试结果分析："),
        "最后一次本地验收基线跑完后，后端 329 项、前端 60 项自动测试全部通过，前后端 TypeScript 类型检查、ESLint 检查和生产构建也一次通过（前端图表公共分块约 557.28 kB，构建时有体积偏大提示）；本地实库里的登录鉴权、并发抢座（201/409）、二维码和人工签到、工单流转、统计快照以及双端 AI 联调都能跑通。测试过程中也顺带修掉了几个细节问题，比如把重叠预约从只比起点改成了按时间区间相交判断、时段一到开始时间就立刻禁选、每日额度改成直接读系统配置、历史统计快照冻结不乱补零，以及发版后分块加载失败时刷新保留查询参数。",
        bold_prefix="测试结果分析：",
    )
    replace_body(
        find_para(cell, "测试覆盖边界与局限："),
        "整体来看，本地环境下核心预约状态机、可视化布局编辑和双端 AI 只读查询的逻辑基本测稳了；不过受条件所限，还没有在多台生产服务器上做高并发压测，也没有真机实拍二维码扫码和无障碍读屏测试，相关结论只针对当前已测到的本地环境和场景。",
        bold_prefix="测试范围与局限：",
    )


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")
    doc = Document(DOCX_PATH)
    polish_project_1(doc)
    polish_project_2(doc)
    polish_project_3(doc)
    polish_project_4(doc)
    polish_project_5(doc)
    polish_project_6(doc)
    doc.save(DOCX_PATH)
    print(f"Humanized and fixed {DOCX_PATH}")


if __name__ == "__main__":
    main()
