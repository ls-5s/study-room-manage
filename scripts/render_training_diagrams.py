# -*- coding: utf-8 -*-
"""绘制《专业综合实战-2 实训报告册》新增高清学术示意图（Pillow）。

风格与 thesis/figures/png/*.png 保持一致：纯白底、黑色清晰线框、微软雅黑字体、
标准流程图符号（起止胶囊框、处理矩形、判断菱形、实线箭头）。
输出目录：docs/实训报告册/figures/
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "docs", "实训报告册", "figures")
os.makedirs(OUT_DIR, exist_ok=True)

FONT_PATH = r"C:\Windows\Fonts\msyh.ttc"
BOLD_PATH = r"C:\Windows\Fonts\msyhbd.ttc"
if not os.path.exists(BOLD_PATH):
    BOLD_PATH = FONT_PATH

INK = (24, 24, 24)
LINE = (30, 30, 30)
FILL = (255, 255, 255)
SOFT_FILL = (245, 248, 250)
HEADER_FILL = (234, 242, 246)
DASH_COLOR = (110, 120, 128)

_font_cache = {}


def get_font(size, bold=False):
    key = (size, bold)
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(BOLD_PATH if bold else FONT_PATH, size)
    return _font_cache[key]


def text_size(draw, text, f):
    if not text:
        return 0, 0
    b = draw.textbbox((0, 0), text, font=f)
    return b[2] - b[0], b[3] - b[1]


def draw_centered_text(draw, cx, cy, text, size=24, bold=False, fill=INK, line_gap=6):
    f = get_font(size, bold)
    lines = text.split("\n")
    metrics = [text_size(draw, ln, f) for ln in lines]
    total_h = sum(h for _, h in metrics) + (len(lines) - 1) * line_gap
    y = cy - total_h / 2
    for ln, (w, h) in zip(lines, metrics):
        draw.text((cx - w / 2, y - 2), ln, font=f, fill=fill)
        y += h + line_gap


def draw_rect(draw, cx, cy, w, h, text, size=24, bold=False, fill=FILL, radius=10, width=3):
    x0, y0, x1, y1 = cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2
    draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=fill, outline=LINE, width=width)
    draw_centered_text(draw, cx, cy, text, size=size, bold=bold)
    return (x0, y0, x1, y1)


def draw_pill(draw, cx, cy, w, h, text, size=24, bold=True, fill=HEADER_FILL):
    return draw_rect(draw, cx, cy, w, h, text, size=size, bold=bold, fill=fill, radius=int(h / 2), width=3)


def draw_diamond(draw, cx, cy, w, h, text, size=21, bold=False, fill=SOFT_FILL):
    pts = [(cx, cy - h / 2), (cx + w / 2, cy), (cx, cy + h / 2), (cx - w / 2, cy)]
    draw.polygon(pts, fill=fill, outline=LINE)
    for i in range(4):
        draw.line([pts[i], pts[(i + 1) % 4]], fill=LINE, width=3)
    draw_centered_text(draw, cx, cy, text, size=size, bold=bold)
    return (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)


def draw_arrow(draw, pts, label=None, label_pos=None, size=20, width=3):
    for i in range(len(pts) - 1):
        draw.line([pts[i], pts[i + 1]], fill=LINE, width=width)
    x1, y1 = pts[-2]
    x2, y2 = pts[-1]
    ang = math.atan2(y2 - y1, x2 - x1)
    alen = 15
    a1 = ang + math.pi * 0.83
    a2 = ang - math.pi * 0.83
    head = [
        (x2, y2),
        (x2 + alen * math.cos(a1), y2 + alen * math.sin(a1)),
        (x2 + alen * math.cos(a2), y2 + alen * math.sin(a2)),
    ]
    draw.polygon(head, fill=LINE)
    if label:
        if label_pos is None:
            lx = (pts[0][0] + pts[1][0]) / 2
            ly = (pts[0][1] + pts[1][1]) / 2 - 18
        else:
            lx, ly = label_pos
        f = get_font(size, bold=True)
        tw, th = text_size(draw, label, f)
        pad = 6
        draw.rectangle([lx - tw / 2 - pad, ly - th / 2 - 3, lx + tw / 2 + pad, ly + th / 2 + 3], fill=FILL)
        draw.text((lx - tw / 2, ly - th / 2 - 2), label, font=f, fill=INK)


def draw_dashed_group(draw, x0, y0, x1, y1, title, size=22):
    dash = 14
    gap = 10
    for x in range(int(x0), int(x1), dash + gap):
        draw.line([(x, y0), (min(x + dash, x1), y0)], fill=DASH_COLOR, width=2)
        draw.line([(x, y1), (min(x + dash, x1), y1)], fill=DASH_COLOR, width=2)
    for y in range(int(y0), int(y1), dash + gap):
        draw.line([(x0, y), (x0, min(y + dash, y1))], fill=DASH_COLOR, width=2)
        draw.line([(x1, y), (x1, min(y + dash, y1))], fill=DASH_COLOR, width=2)
    f = get_font(size, bold=True)
    tw, th = text_size(draw, title, f)
    draw.rectangle([x0 + 18, y0 - th / 2 - 4, x0 + 28 + tw, y0 + th / 2 + 4], fill=FILL)
    draw.text((x0 + 23, y0 - th / 2 - 2), title, font=f, fill=(55, 75, 88))


def draw_ia_architecture():
    W, H = 2000, 1220
    img = Image.new("RGB", (W, H), FILL)
    d = ImageDraw.Draw(img)

    draw_rect(d, 1000, 82, 620, 78, "校园自习室预约管理系统（信息架构）", size=30, bold=True, fill=HEADER_FILL, radius=14)

    cols = [
        (330, "一、公共访问层（游客）", [
            ("自习室首页（/home）", "开放房间列表 · 名称/日期/时段筛选\n明暗主题切换 · 移动端折叠导航"),
            ("自习室详情（/study-rooms/:id）", "开放时段列表 · 平面图座位状态预览\n全屏查看 · 缩放与标签避让"),
            ("身份认证与异常页", "登录（/login） · 学生注册（/register）\n403 越权页 · 404 未找到页"),
        ]),
        (980, "二、学生端工作台（Student）", [
            ("选座与预约闭环", "平面图选座 → 预约确认（/reservations/confirm）\n每日额度与规则提示 · 幂等提交"),
            ("我的预约与签到（/reservations）", "状态筛选 · 预约详情与状态时间线\n窗口内扫码/传图/粘贴签到 · 取消预约"),
            ("学生 AI 自习助手（/ai-assistant）", "自然语言找座 · 规则答疑 · 澄清交互\n候选跳转定位与返回原会话 · 历史检索"),
            ("违约、反馈与个人中心", "我的违约与限制期（/violations）\n占座举报与设备工单（/feedback）\n个人资料与密码修改（/profile）"),
        ]),
        (1650, "三、管理端工作台（Admin / Super）", [
            ("空间与可视化布局管理", "自习室与开放时段维护（/admin/study-rooms）\n平面布局编辑器与 500 席模板（/:id/layout）"),
            ("预约、签到码与违约处理", "预约管理与人工核验/取消（/admin/reservations）\n房间签名签到码展示（/check-in-code）\n违约规则配置与撤销（/admin/violations）"),
            ("反馈工单与统计报表", "反馈受理/解决/驳回（/admin/feedback）\n运营仪表盘（/admin/dashboard）\n趋势分析与 CSV 导出（/admin/reports）"),
            ("AI 运营分析与系统运维", "管理 AI 证据查询与报告（/admin/ai-operations）\n用户管理与启停（/admin/users）\n系统健康/配置/设计系统（/admin/system）"),
        ]),
    ]

    d.line([(1000, 121), (1000, 165)], fill=LINE, width=3)
    d.line([(330, 165), (1650, 165)], fill=LINE, width=3)

    for cx, title, items in cols:
        draw_arrow(d, [(cx, 165), (cx, 208)])
        draw_rect(d, cx, 248, 560, 74, title, size=26, bold=True, fill=SOFT_FILL, radius=12)

        box_top = 315
        card_h = 186 if len(items) == 4 else 220
        gap = 26
        total_h = len(items) * card_h + (len(items) - 1) * gap
        d.line([(cx, 285), (cx, box_top)], fill=LINE, width=3)
        draw_dashed_group(d, cx - 295, box_top, cx + 295, box_top + total_h + 44, "页面与信息模块", size=20)

        y = box_top + 28 + card_h / 2
        for head, desc in items:
            x0, y0, x1, y1 = cx - 270, y - card_h / 2, cx + 270, y + card_h / 2
            d.rounded_rectangle([x0, y0, x1, y1], radius=10, fill=FILL, outline=LINE, width=2)
            d.rounded_rectangle([x0, y0, x1, y0 + 52], radius=10, fill=HEADER_FILL, outline=LINE, width=2)
            d.rectangle([x0, y0 + 36, x1, y0 + 52], fill=HEADER_FILL)
            d.line([(x0, y0 + 52), (x1, y0 + 52)], fill=LINE, width=2)
            draw_centered_text(d, cx, y0 + 26, head, size=22, bold=True)
            draw_centered_text(d, cx, y0 + 52 + (card_h - 52) / 2, desc, size=19, bold=False, line_gap=8)
            y += card_h + gap

    out = os.path.join(OUT_DIR, "ia-architecture.png")
    img.save(out)
    print("Saved:", out)


def draw_flow_reservation():
    W, H = 1760, 1490
    img = Image.new("RGB", (W, H), FILL)
    d = ImageDraw.Draw(img)

    cx = 620
    rx = 1290
    bypass_x = 1640

    draw_pill(d, cx, 72, 380, 68, "开始：进入自习室详情")
    draw_arrow(d, [(cx, 106), (cx, 150)])

    draw_rect(d, cx, 194, 560, 84, "选择预约日期与开放时段\n服务端实时计算座位可用性", size=23)
    draw_arrow(d, [(cx, 236), (cx, 280)])

    draw_diamond(d, cx, 354, 520, 144, "时段未开始且所选座位\n处于空闲状态？", size=21)
    draw_arrow(d, [(cx + 260, 354), (rx - 220, 354)], label="否", label_pos=(975, 330))
    draw_rect(d, rx, 354, 440, 86, "前端禁用选座/提示刷新\n重新选择日期、时段或座位", size=21, fill=SOFT_FILL)

    draw_arrow(d, [(cx, 426), (cx, 470)], label="是", label_pos=(cx - 28, 445))
    draw_rect(d, cx, 514, 560, 84, "进入预约确认页核对每日额度与规则\n携带幂等键提交 POST /reservations", size=22)
    draw_arrow(d, [(cx, 556), (cx, 608)])

    draw_dashed_group(d, 190, 592, 1565, 1300, "数据库事务与并发一致性校验边界", size=22)

    draw_diamond(d, cx, 678, 520, 136, "同用户相同幂等键\n是否已存在记录？", size=21)
    draw_arrow(d, [(cx + 260, 678), (rx - 220, 678)], label="是", label_pos=(975, 654))
    draw_rect(d, rx, 678, 440, 86, "直接返回已有预约记录\n避免弱网/连点重复创建", size=21, fill=SOFT_FILL)
    # Route cleanly outside the dashed box so it NEVER crosses the 409 box below
    draw_arrow(d, [(rx + 220, 678), (bypass_x, 678), (bypass_x, 1392), (cx + 190, 1392)])

    draw_arrow(d, [(cx, 746), (cx, 792)], label="否", label_pos=(cx - 28, 766))
    draw_rect(d, cx, 836, 560, 84, "按固定顺序加行锁（用户 → 房间 → 座位）\n复核资源开放状态、时段与预约窗口", size=22)
    draw_arrow(d, [(cx, 878), (cx, 922)])

    draw_diamond(d, cx, 1000, 560, 150, "违约限制、每日额度、\n本人重叠与座位占用校验通过？", size=20)
    draw_arrow(d, [(cx + 280, 1000), (rx - 220, 1000)], label="否", label_pos=(985, 976))
    draw_rect(d, rx, 1000, 440, 94, "事务回滚并返回 409/403\n页面明确提示冲突或上限原因", size=21, fill=SOFT_FILL)

    draw_arrow(d, [(cx, 1075), (cx, 1120)], label="是", label_pos=(cx - 28, 1094))
    draw_rect(d, cx, 1176, 560, 108, "写入预约记录（status=pending）\n生成列唯一索引兜底同座同段冲突\n写入 reservation_status_logs 审计日志", size=21, fill=HEADER_FILL)
    draw_arrow(d, [(cx, 1230), (cx, 1358)])

    draw_pill(d, cx, 1392, 380, 68, "结束：返回预约详情")

    out = os.path.join(OUT_DIR, "flow-reservation.png")
    img.save(out)
    print("Saved:", out)


def draw_flow_checkin_lifecycle():
    W, H = 2040, 1480
    img = Image.new("RGB", (W, H), FILL)
    d = ImageDraw.Draw(img)

    mx = 1020
    # Left lane coords
    l_main = 635
    l_side = 215
    # Right lane coords
    r_main = 1365
    r_side = 1805

    draw_pill(d, mx, 70, 480, 68, "开始：预约进入待签到（pending）")
    d.line([(mx, 104), (mx, 150)], fill=LINE, width=3)
    d.line([(l_main, 150), (r_main, 150)], fill=LINE, width=3)
    draw_arrow(d, [(l_main, 150), (l_main, 200)])
    draw_arrow(d, [(r_main, 150), (r_main, 200)])

    # Left lane: Active check-in / cancel
    draw_dashed_group(d, 60, 178, 960, 1300, "路径 A：学生到场签到 / 人工核验 / 取消", size=22)

    draw_diamond(d, l_main, 268, 430, 132, "是否在开始前\n主动取消预约？", size=21)
    draw_arrow(d, [(l_main - 215, 268), (l_side, 268), (l_side, 412)], label="是", label_pos=(330, 245))
    draw_rect(d, l_side, 458, 250, 90, "转为已取消\n立即释放座位", size=20, fill=SOFT_FILL)

    draw_arrow(d, [(l_main, 334), (l_main, 412)], label="否", label_pos=(l_main + 28, 368))
    draw_rect(d, l_main, 458, 440, 90, "进入签到窗口\n（开始前 30 分 至 开始后 15 分）", size=20)
    draw_arrow(d, [(l_main, 503), (l_main, 560)])

    draw_rect(d, l_main, 610, 460, 96, "学生扫码/上传二维码图片/粘贴数据\n或管理员填写原因执行人工核验", size=20)
    draw_arrow(d, [(l_main, 658), (l_main, 712)])

    draw_diamond(d, l_main, 788, 480, 148, "身份、签名、房间归属、\n时间窗口与状态校验通过？", size=20)
    draw_arrow(d, [(l_main - 240, 788), (l_side, 788), (l_side, 922)], label="否", label_pos=(315, 765))
    draw_rect(d, l_side, 968, 250, 90, "拒绝签到\n返回 400/409", size=20, fill=SOFT_FILL)

    draw_arrow(d, [(l_main, 862), (l_main, 922)], label="是", label_pos=(l_main + 28, 888))
    draw_rect(d, l_main, 968, 460, 90, "写入 check_ins（qr / manual）\n状态转为已签到（checked_in）", size=20)
    draw_arrow(d, [(l_main, 1013), (l_main, 1086)])
    draw_rect(d, l_main, 1136, 460, 96, "到达预约结束时间后定时任务巡检\n状态自动转为已完成（completed）", size=20, fill=HEADER_FILL)

    # Right lane: No-show & violation
    draw_dashed_group(d, 1040, 178, 1980, 1300, "路径 B：超窗未签到巡检与违约限制", size=22)

    draw_rect(d, r_main, 248, 520, 90, "后台定时任务按东八区业务时间\n扫描超窗（开始后 >15 分钟）待签到记录", size=20)
    draw_arrow(d, [(r_main, 293), (r_main, 354)])

    draw_diamond(d, r_main, 434, 520, 152, "是否超过签到截止 30 分钟\n（判定为服务停机恢复）？", size=20)
    draw_arrow(d, [(r_main + 260, 434), (r_side, 434), (r_side, 576)], label="是", label_pos=(1715, 410))
    draw_rect(d, r_side, 624, 290, 94, "触发停机豁免\n系统取消且不计违约", size=20, fill=SOFT_FILL)

    draw_arrow(d, [(r_main, 510), (r_main, 576)], label="否", label_pos=(r_main - 28, 538))
    draw_rect(d, r_main, 624, 460, 94, "行锁预约并转为已失约（no_show）\n释放座位并写入状态日志", size=20)
    draw_arrow(d, [(r_main, 671), (r_main, 738)])

    draw_rect(d, r_main, 786, 460, 92, "幂等写入 violations 违约记录\n行锁用户重算有效违约数", size=20)
    draw_arrow(d, [(r_main, 832), (r_main, 898)])

    draw_diamond(d, r_main, 974, 480, 146, "有效违约数是否达到\n系统配置限制阈值？", size=20)
    draw_arrow(d, [(r_main + 240, 974), (r_side - 125, 974)], label="否", label_pos=(1642, 950))
    draw_rect(d, r_side, 974, 250, 88, "仅记录违约\n暂不限制预约", size=19, fill=SOFT_FILL)

    draw_arrow(d, [(r_main, 1047), (r_main, 1106)], label="是", label_pos=(r_main - 28, 1072))
    draw_rect(d, r_main, 1158, 520, 98, "设置用户 restriction_until 限制期\n限制期内拒绝新建预约（管理员可撤销恢复）", size=20, fill=HEADER_FILL)

    # Bottom converge
    draw_arrow(d, [(l_main, 1184), (l_main, 1392), (mx - 230, 1392)])
    draw_arrow(d, [(r_main, 1207), (r_main, 1392), (mx + 230, 1392)])
    draw_pill(d, mx, 1392, 460, 68, "结束：预约进入终态并归档")

    out = os.path.join(OUT_DIR, "flow-checkin-lifecycle.png")
    img.save(out)
    print("Saved:", out)


def draw_flow_layout_editor():
    W, H = 1760, 1440
    img = Image.new("RGB", (W, H), FILL)
    d = ImageDraw.Draw(img)

    cx = 640
    rx = 1320

    draw_pill(d, cx, 72, 440, 68, "开始：打开房间平面布局工作台")
    draw_arrow(d, [(cx, 106), (cx, 150)])

    draw_rect(d, cx, 196, 600, 88, "读取房间结构元素、座位列表与当前 layout_version\n按需加载底图或应用 500 席标准图书馆模板", size=21)
    draw_arrow(d, [(cx, 240), (cx, 286)])

    draw_rect(d, cx, 338, 600, 98, "画布编辑：绘制墙体/门窗/过道/书架/分区\n单点排座、框选批量排座或生成桌组并吸附 0.005 网格", size=21)
    draw_arrow(d, [(cx, 387), (cx, 434)])

    draw_diamond(d, cx, 512, 580, 152, "前端预检：座位坐标在安全边距内\n且未落入旋转过道区域？", size=20)
    draw_arrow(d, [(cx + 290, 512), (rx - 220, 512)], label="否", label_pos=(1010, 488))
    draw_rect(d, rx, 512, 440, 88, "前端实时高亮拦截并提示\n管理员微调座位或过道位置", size=21, fill=SOFT_FILL)
    draw_arrow(d, [(rx, 468), (rx, 338), (cx + 300, 338)])

    draw_arrow(d, [(cx, 588), (cx, 634)], label="是", label_pos=(cx - 28, 606))
    draw_rect(d, cx, 678, 600, 84, "提交 PUT /admin/study-rooms/:id/layout\n携带预期版本号 layoutVersion 与完整元素/座位差量", size=21)
    draw_arrow(d, [(cx, 720), (cx, 774)])

    draw_dashed_group(d, 190, 756, 1580, 1270, "后端事务乐观锁与数据完整性校验", size=22)

    draw_diamond(d, cx, 850, 580, 150, "行锁房间后校验：库内 layout_version\n与提交版本号一致？", size=20)
    draw_arrow(d, [(cx + 290, 850), (rx - 220, 850)], label="否", label_pos=(1010, 826))
    draw_rect(d, rx, 850, 440, 92, "事务回滚返回 409 版本冲突\n提示管理员重新加载最新布局", size=21, fill=SOFT_FILL)

    draw_arrow(d, [(cx, 925), (cx, 974)], label="是", label_pos=(cx - 28, 946))
    draw_diamond(d, cx, 1052, 600, 154, "座位上限(≤500)、编号唯一、无过道冲突\n及有效预约座位保护校验通过？", size=19)
    draw_arrow(d, [(cx + 300, 1052), (rx - 220, 1052)], label="否", label_pos=(1015, 1028))
    draw_rect(d, rx, 1052, 440, 90, "拒绝保存并返回 400/409 详情\n禁止误删或重命名已有有效预约座位", size=20, fill=SOFT_FILL)

    draw_arrow(d, [(cx, 1129), (cx, 1172)], label="是", label_pos=(cx - 28, 1146))
    draw_rect(d, cx, 1214, 600, 88, "持久化结构元素与座位（历史引用座位归档保留）\n递增 layout_version 并写入操作审计日志", size=21, fill=HEADER_FILL)
    draw_arrow(d, [(cx, 1258), (cx, 1326)])

    draw_pill(d, cx, 1362, 420, 68, "结束：返回最新布局与版本号")

    out = os.path.join(OUT_DIR, "flow-layout-editor.png")
    img.save(out)
    print("Saved:", out)


def draw_flow_ai_assistant():
    W, H = 1900, 1460
    img = Image.new("RGB", (W, H), FILL)
    d = ImageDraw.Draw(img)

    cx = 700
    rx = 1460

    draw_pill(d, cx, 70, 500, 68, "开始：学生 / 管理员提交自然语言问题")
    draw_arrow(d, [(cx, 104), (cx, 148)])

    draw_rect(d, cx, 192, 620, 86, "鉴权与角色隔离校验（学生仅查本人，管理仅查授权域）\n检查会话归属、频次限流与最大并发任务数", size=21)
    draw_arrow(d, [(cx, 235), (cx, 282)])

    draw_rect(d, cx, 326, 620, 84, "持久化任务（queued → running）返回 taskId\n前端建立 SSE 连接订阅实时阶段状态", size=21)
    draw_arrow(d, [(cx, 368), (cx, 418)])

    # Side recovery path for SSE disconnect
    draw_dashed_group(d, 1165, 275, 1795, 558, "SSE 断线与刷新恢复机制", size=21)
    draw_arrow(d, [(cx + 310, 326), (1220, 326), (1220, 365), (1222, 365)], label="连接中断/刷新", label_pos=(1090, 302), size=18)
    draw_rect(d, 1482, 365, 520, 86, "读取本地持久化 activeTaskId\n调用 GET 轮询/核对任务终态", size=20, fill=SOFT_FILL)
    draw_arrow(d, [(1482, 408), (1482, 452)])
    draw_rect(d, 1482, 496, 520, 82, "仅恢复观测已有任务结果\n绝不自动重发 POST 避免重复执行", size=20, fill=SOFT_FILL)

    draw_rect(d, cx, 464, 620, 88, "后端调用 DeepSeek 模型并约束白名单只读工具\n严禁执行任何预约、修改或删除写操作", size=21)
    draw_arrow(d, [(cx, 508), (cx, 556)])

    draw_diamond(d, cx, 634, 580, 152, "查询条件（日期/时段/房间等）是否\n明确且唯一，无模型或限流异常？", size=20)
    draw_arrow(d, [(cx + 290, 634), (rx - 260, 634)], label="条件不足/歧义", label_pos=(1095, 610), size=19)
    draw_rect(d, rx, 634, 520, 96, "任务转为澄清终态（clarifying）\n返回真实房间/时段选项供用户点选确认", size=20, fill=SOFT_FILL)

    draw_arrow(d, [(cx, 710), (cx, 760)], label="明确", label_pos=(cx - 34, 732))
    draw_rect(d, cx, 808, 620, 92, "服务端执行受限业务查询并生成结构化证据\n校验回复数值、引用编号与数据边界（拒绝虚构数字）", size=21)

    # Split student vs admin output cleanly (line down then branch)
    lx_out = 415
    mx_out = 1020
    d.line([(cx, 854), (cx, 922)], fill=LINE, width=3)
    d.line([(lx_out, 922), (mx_out, 922)], fill=LINE, width=3)
    draw_arrow(d, [(lx_out, 922), (lx_out, 976)])
    draw_arrow(d, [(mx_out, 922), (mx_out, 976)])

    draw_rect(d, lx_out, 1052, 520, 148, "【学生端 AI 助手】\n返回最多 3 张真实候选座位卡（不锁座）\n点击“查看座位图”定位并高亮目标座位\n由本人手动确认提交预约，支持返回原对话", size=20, fill=HEADER_FILL)
    draw_rect(d, mx_out, 1052, 540, 148, "【管理端 AI 运营分析】\n保存结构化报告与明细证据快照（≤500行）\n报告异常时保留已采集证据供展开核查\n对话简短答复与详细分析独立存储", size=20, fill=HEADER_FILL)

    draw_rect(d, 1580, 1052, 410, 148, "【降级与人工兜底】\n模型未配置或上游故障时\n明确提示降级原因\n学生仍可手选座位\n管理仍可查统计报表", size=20, fill=SOFT_FILL)
    draw_arrow(d, [(rx, 682), (rx, 875), (1580, 875), (1580, 978)], label="模型异常", label_pos=(1545, 852), size=19)

    draw_arrow(d, [(lx_out, 1126), (lx_out, 1345), (cx - 240, 1345)])
    draw_arrow(d, [(mx_out, 1126), (mx_out, 1345), (cx + 240, 1345)])
    draw_pill(d, cx, 1345, 480, 68, "结束：推送 done 事件并归档消息")

    out = os.path.join(OUT_DIR, "flow-ai-assistant.png")
    img.save(out)
    print("Saved:", out)


if __name__ == "__main__":
    draw_ia_architecture()
    draw_flow_reservation()
    draw_flow_checkin_lifecycle()
    draw_flow_layout_editor()
    draw_flow_ai_assistant()
    print("All 5 training report diagrams regenerated.")
