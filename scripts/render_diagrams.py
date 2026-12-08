# -*- coding: utf-8 -*-
"""按结构化 spec 绘制论文示意图（Pillow）。

输出：thesis/figures/png/*.png 与 thesis/figures/specs.json
说明：本机无 java/graphviz/mermaid，故用固定布局算法绘制示意图；
      spec 与脚本即为可编辑源，需要更高精度时可用同结构重绘。
"""
import json
import math
import os
import re
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PNG_DIR = os.path.join(ROOT, "thesis", "figures", "png")
SPEC_PATH = os.path.join(ROOT, "thesis", "figures", "specs.json")

FONT_PATH = r"C:\Windows\Fonts\msyh.ttc"
BOLD_PATH = r"C:\Windows\Fonts\msyhbd.ttc"
SIMSUN_PATH = r"C:\Windows\Fonts\simsun.ttc"
if not os.path.exists(BOLD_PATH):
    BOLD_PATH = FONT_PATH
if not os.path.exists(SIMSUN_PATH):
    SIMSUN_PATH = FONT_PATH

INK = (34, 34, 34)
LINE = (0, 0, 0)
FILL = (255, 255, 255)
ACCENT = (255, 255, 255)
HEAD_FILL = (255, 255, 255)

_font_cache = {}


def font(size, bold=False, family="msyh"):
    key = (size, bold, family)
    if key not in _font_cache:
        if family == "simsun":
            path = SIMSUN_PATH
        else:
            path = BOLD_PATH if bold else FONT_PATH
        _font_cache[key] = ImageFont.truetype(path, size)
    return _font_cache[key]


def text_size(draw, text, f):
    if not text:
        return 0, 0
    box = draw.textbbox((0, 0), text, font=f)
    return box[2] - box[0], box[3] - box[1]


def wrap(draw, text, f, max_w):
    lines, cur = [], ""
    for ch in text:
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        trial = cur + ch
        if text_size(draw, trial, f)[0] > max_w and cur:
            lines.append(cur)
            cur = ch
        else:
            cur = trial
    if cur:
        lines.append(cur)
    return lines


def text_ink_bbox(draw, cx, cy, text, f, line_gap=None):
    lines = text.split("\n")
    if line_gap is None:
        line_gap = max(4, round(f.size * 0.24))
    metrics = []
    for ln in lines:
        if ln:
            b = draw.textbbox((0, 0), ln, font=f)
            bw, bh = max(1, b[2] - b[0]), max(1, b[3] - b[1])
            metrics.append((ln, b[0], b[1], bw, bh))
        else:
            metrics.append((ln, 0, 0, 0, round(f.size * 0.8)))
    total_h = sum(m[4] for m in metrics) + max(0, len(metrics) - 1) * line_gap
    cur_y = cy - total_h / 2
    placements = []
    min_x, min_y = float("inf"), float("inf")
    max_x, max_y = float("-inf"), float("-inf")
    for ln, bx, by, bw, bh in metrics:
        draw_x = cx - bw / 2 - bx
        draw_y = cur_y - by
        placements.append((ln, draw_x, draw_y))
        x0, y0, x1, y1 = cx - bw / 2, cur_y, cx + bw / 2, cur_y + bh
        min_x = min(min_x, x0)
        min_y = min(min_y, y0)
        max_x = max(max_x, x1)
        max_y = max(max_y, y1)
        cur_y += bh + line_gap
    if min_x == float("inf"):
        return (cx, cy, cx, cy), []
    return (min_x, min_y, max_x, max_y), placements


def text_center(draw, cx, cy, text, f, fill=INK, line_gap=None):
    _, placements = text_ink_bbox(draw, cx, cy, text, f, line_gap=line_gap)
    for ln, draw_x, draw_y in placements:
        if ln:
            draw.text((draw_x, draw_y), ln, font=f, fill=fill)


def box(draw, cx, cy, w, h, text, size=26, bold=False, fill=FILL, radius=12):
    draw.rounded_rectangle(
        [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2],
        radius=radius, fill=fill, outline=LINE, width=3,
    )
    f = font(size, bold)
    text_center(draw, cx, cy, text, f)


def ellipse(draw, cx, cy, w, h, text, size=24):
    draw.ellipse([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2],
                 fill=FILL, outline=LINE, width=2)
    text_center(draw, cx, cy, text, font(size))


def diamond(draw, cx, cy, w, h, text, size=22):
    pts = [(cx, cy - h / 2), (cx + w / 2, cy), (cx, cy + h / 2), (cx - w / 2, cy)]
    draw.polygon(pts, fill=ACCENT, outline=LINE)
    text_center(draw, cx, cy, text, font(size))


def actor(draw, cx, cy, label, size=24):
    r = 16
    draw.ellipse([cx - r, cy - 58, cx + r, cy - 26], outline=LINE, width=3, fill=FILL)
    draw.line([cx, cy - 26, cx, cy + 10], fill=LINE, width=2)
    draw.line([cx - 26, cy - 10, cx + 26, cy - 10], fill=LINE, width=2)
    draw.line([cx, cy + 10, cx - 22, cy + 46], fill=LINE, width=2)
    draw.line([cx, cy + 10, cx + 22, cy + 46], fill=LINE, width=2)
    f = font(size, True)
    w = text_size(draw, label, f)[0]
    draw.text((cx - w / 2, cy + 56), label, font=f, fill=INK)


def arrow(draw, p1, p2, dashed=False, label=None, size=20, offset=(0, -26)):
    x1, y1 = p1
    x2, y2 = p2
    if dashed:
        d = math.hypot(x2 - x1, y2 - y1)
        steps = max(int(d / 14), 1)
        for i in range(steps):
            if i % 2:
                continue
            a = (x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps)
            b = (x1 + (x2 - x1) * (i + 1) / steps, y1 + (y2 - y1) * (i + 1) / steps)
            draw.line([a, b], fill=LINE, width=2)
    else:
        draw.line([p1, p2], fill=LINE, width=2)
    ang = math.atan2(y2 - y1, x2 - x1)
    L, Wd = 16, 7
    tip = (x2, y2)
    left = (x2 - L * math.cos(ang) + Wd * math.sin(ang), y2 - L * math.sin(ang) - Wd * math.cos(ang))
    right = (x2 - L * math.cos(ang) - Wd * math.sin(ang), y2 - L * math.sin(ang) + Wd * math.cos(ang))
    draw.polygon([tip, left, right], fill=LINE)
    if label:
        f = font(size)
        mx, my = (x1 + x2) / 2 + offset[0], (y1 + y2) / 2 + offset[1]
        w = text_size(draw, label, f)[0]
        draw.text((mx - w / 2, my), label, font=f, fill=INK)


def box_edge(cx, cy, w, h, tx, ty):
    dx, dy = tx - cx, ty - cy
    if dx == 0 and dy == 0:
        return cx, cy
    sx = (w / 2) / abs(dx) if dx else float("inf")
    sy = (h / 2) / abs(dy) if dy else float("inf")
    s = min(sx, sy)
    return cx + dx * s, cy + dy * s


def diamond_edge(cx, cy, w, h, tx, ty):
    dx, dy = tx - cx, ty - cy
    if dx == 0 and dy == 0:
        return cx, cy
    scale = 1.0 / (abs(dx) / (w / 2) + abs(dy) / (h / 2))
    return cx + dx * scale, cy + dy * scale



def _trim(img, pad=24):
    from PIL import ImageOps
    inv = ImageOps.invert(img.convert("RGB"))
    bbox = inv.getbbox()
    if not bbox:
        return img
    l, t_, r, b = bbox
    l = max(0, l - pad); t_ = max(0, t_ - pad)
    r = min(img.width, r + pad); b = min(img.height, b + pad)
    return img.crop((l, t_, r, b))


def _save_aa(img, out, scale=2, pad=24):
    resample = Image.Resampling.LANCZOS if hasattr(Image, "Resampling") else Image.LANCZOS
    if scale > 1:
        img = img.resize((img.width // scale, img.height // scale), resample=resample)
    _trim(img, pad=pad).save(out, dpi=(300, 300))


def _grad_rounded_rect(img, draw, coords, radius, top_rgb=(250, 250, 250), bot_rgb=(228, 228, 228),
                       outline_rgb=(112, 112, 112), width=3, shadow_offset=(4, 6), shadow_rgb=(175, 175, 175),
                       shadow_blur=4):
    x0, y0, x1, y1 = [round(v) for v in coords]
    bw, bh = max(1, x1 - x0), max(1, y1 - y0)
    if shadow_offset:
        sox, soy = shadow_offset
        pad = round(shadow_blur * 3) + 6
        px0 = max(0, x0 + sox - pad)
        py0 = max(0, y0 + soy - pad)
        px1 = min(img.width, x1 + sox + pad)
        py1 = min(img.height, y1 + soy + pad)
        pw, ph = max(1, px1 - px0), max(1, py1 - py0)
        sh_layer = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh_layer)
        sd.rounded_rectangle(
            [x0 + sox - px0, y0 + soy - py0, x1 + sox - px0, y1 + soy - py0],
            radius=radius,
            fill=(shadow_rgb[0], shadow_rgb[1], shadow_rgb[2], 125),
        )
        if shadow_blur > 0:
            sh_layer = sh_layer.filter(ImageFilter.GaussianBlur(radius=shadow_blur))
        region = img.crop((px0, py0, px1, py1)).convert("RGBA")
        composited = Image.alpha_composite(region, sh_layer).convert("RGB")
        img.paste(composited, (px0, py0))
    grad = Image.new("RGB", (bw, bh), top_rgb)
    gd = ImageDraw.Draw(grad)
    for row in range(bh):
        t = row / max(1, bh - 1)
        col = tuple(round(top_rgb[c] + (bot_rgb[c] - top_rgb[c]) * t) for c in range(3))
        gd.line([(0, row), (bw, row)], fill=col)
    mask = Image.new("L", (bw, bh), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, bw - 1, bh - 1], radius=radius, fill=255)
    img.paste(grad, (x0, y0), mask)
    draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, outline=outline_rgb, width=width)


def _actor_slim(draw, cx, cy, label, size=22, stroke=(34, 34, 34), label_fill=(34, 34, 34),
                scale=2, head_r=18, bold_label=False):
    S = scale
    r = head_r * S
    lw = round(2.0 * S)
    head_cy = cy - 36 * S
    draw.ellipse([cx - r, head_cy - r, cx + r, head_cy + r], outline=stroke, width=lw, fill=FILL)
    neck_y = head_cy + r
    hip_y = cy + 8 * S
    draw.line([cx, neck_y, cx, hip_y], fill=stroke, width=lw)
    arm_y = neck_y + 12 * S
    draw.line([cx - 22 * S, arm_y, cx + 22 * S, arm_y], fill=stroke, width=lw)
    draw.line([cx, hip_y, cx - 18 * S, cy + 40 * S], fill=stroke, width=lw)
    draw.line([cx, hip_y, cx + 18 * S, cy + 40 * S], fill=stroke, width=lw)
    f = font(size * S, bold_label)
    lbl_cy = cy + (54 + size * 0.35) * S
    ink_box, _ = text_ink_bbox(draw, cx, lbl_cy, label, f)
    text_center(draw, cx, lbl_cy, label, f, fill=label_fill)
    return head_cy - r, ink_box[3]


def _wrap_text_lines(draw, text, f, max_w, max_lines=2):
    if text_size(draw, text, f)[0] <= max_w:
        return [text]
    if max_lines == 2:
        mid = len(text) / 2.0
        split_candidates = []
        for i, ch in enumerate(text):
            if ch in (" ", "/", "、", "，") and 1 <= i <= len(text) - 2:
                if ch == " ":
                    p1, p2 = text[:i].strip(), text[i + 1:].strip()
                else:
                    p1, p2 = text[:i + 1].strip(), text[i + 1:].strip()
                split_candidates.append((i + 1, p1, p2, True))
            elif ch in ("与", "并", "后") and 2 <= i <= len(text) - 2:
                p1, p2 = text[:i].strip(), text[i:].strip()
                split_candidates.append((i, p1, p2, False))
        valid = [
            (pos, p1, p2, is_punct)
            for pos, p1, p2, is_punct in split_candidates
            if len(p1) >= 2 and len(p2) >= 2
            and text_size(draw, p1, f)[0] <= max_w
            and text_size(draw, p2, f)[0] <= max_w
        ]
        if valid:
            _, p1, p2, _ = min(valid, key=lambda item: abs(item[0] - mid) - (1.8 if item[3] else 0.0))
            return [p1, p2]
        mid_i = len(text) // 2
        for offset in range(len(text) // 2):
            for idx in (mid_i + offset, mid_i - offset):
                if 2 <= idx <= len(text) - 2:
                    p1, p2 = text[:idx].strip(), text[idx:].strip()
                    if text_size(draw, p1, f)[0] <= max_w and text_size(draw, p2, f)[0] <= max_w:
                        return [p1, p2]
    return wrap(draw, text, f, max_w)


def new_canvas(w, h):
    img = Image.new("RGB", (w, h), (255, 255, 255))
    return img, ImageDraw.Draw(img)


# ---------------- 用例图（总用例图：参考 P17 图 3-1 风格） ----------------
def draw_usecase(spec, out):
    uses = spec["usecases"]
    n = len(uses)
    S = 3
    tmp_img, tmp_d = new_canvas(100, 100)
    f_role = font(21 * S, False)
    f_cap = font(20 * S, False)

    role_label = spec["actors"][0]
    role_tw = text_size(tmp_d, role_label, f_role)[0] / S
    max_u_tw = max((text_size(tmp_d, u, f_cap)[0] / S for u in uses), default=120)

    step = 74
    cap_w = max(180, round(max_u_tw) + 52)
    cap_h, cap_r = 44, 22
    role_w = max(96, round(role_tw) + 42)
    role_h, role_r = 46, 6

    role_x = 26 + role_w / 2
    rx_right = role_x + role_w / 2
    bend_x = rx_right + 76
    ux_left = bend_x + 22
    ux = ux_left + cap_w / 2

    w = round(ux + cap_w / 2 + 26)
    h = max(320, 76 + step * n)
    img, d = new_canvas(w * S, h * S)

    mid_y = h / 2
    total_span = (n - 1) * step
    start_y = mid_y - total_span / 2

    # 先画折线（无箭头），起点在角色框右缘微分散避免黑疙瘩
    max_spread = max(0.0, role_h / 2 - 8)
    for i in range(n):
        cy = start_y + i * step
        dy_src = (i - (n - 1) / 2) * 3.0
        dy_src = max(-max_spread, min(max_spread, dy_src))
        y_src = mid_y + dy_src
        d.line([(rx_right * S, y_src * S), (bend_x * S, cy * S), (ux_left * S, cy * S)],
               fill=(45, 45, 45), width=round(1.6 * S))

    _grad_rounded_rect(
        img, d,
        [(role_x - role_w / 2) * S, (mid_y - role_h / 2) * S,
         (role_x + role_w / 2) * S, (mid_y + role_h / 2) * S],
        radius=role_r * S,
        outline_rgb=(110, 110, 110),
        width=round(1.5 * S),
        shadow_offset=(2 * S, 3 * S),
        shadow_blur=2.2 * S,
    )
    text_center(d, role_x * S, mid_y * S, role_label, f_role, fill=(20, 20, 20))

    for i, u in enumerate(uses):
        cy = start_y + i * step
        _grad_rounded_rect(
            img, d,
            [(ux - cap_w / 2) * S, (cy - cap_h / 2) * S,
             (ux + cap_w / 2) * S, (cy + cap_h / 2) * S],
            radius=cap_r * S,
            outline_rgb=(110, 110, 110),
            width=round(1.5 * S),
            shadow_offset=(2 * S, 3 * S),
            shadow_blur=2.2 * S,
        )
        text_center(d, ux * S, cy * S, u, f_cap, fill=(20, 20, 20))

    _save_aa(img, out, scale=S, pad=22)


# ---------------- 功能结构树（上-下竖排直角功能树：统一微软雅黑与紧凑比例） ----------------
def draw_tree(spec, out):
    items = spec["items"]
    n = len(items)
    S = 3
    units_list = [re.findall(r"AI|CSV|[A-Za-z0-9]+|[\s\S]", it.replace(" ", "")) for it in items]
    max_rows = max(len(u) for u in units_list)

    col_step = 96
    box_w = 52
    unit_step = 26
    box_h = max(165, max_rows * unit_step + 24)
    top_w = max(160, len(spec["root"]) * 28 + 60)
    top_h = 50
    top_y = 32
    bar_y = top_y + top_h + 34
    leaf_y = bar_y + 32

    w = max(560, col_step * n + 64)
    h = leaf_y + box_h + 32
    img, d = new_canvas(w * S, h * S)

    line_col = (40, 40, 40)
    lw = round(1.6 * S)
    root_cx = w / 2
    xs = [root_cx + (i - (n - 1) / 2) * col_step for i in range(n)]

    d.line([(root_cx * S, (top_y + top_h) * S), (root_cx * S, bar_y * S)], fill=line_col, width=lw)
    d.line([(xs[0] * S, bar_y * S), (xs[-1] * S, bar_y * S)], fill=line_col, width=lw)
    for x in xs:
        d.line([(x * S, bar_y * S), (x * S, leaf_y * S)], fill=line_col, width=lw)

    # 顶框
    d.rectangle([(root_cx - top_w / 2) * S, top_y * S, (root_cx + top_w / 2) * S, (top_y + top_h) * S],
                fill=FILL, outline=line_col, width=lw)
    text_center(d, root_cx * S, (top_y + top_h / 2) * S, spec["root"], font(24 * S, False, family="msyh"), fill=INK)

    # 子项竖排方框
    f_leaf = font(21 * S, False, family="msyh")
    for x, units in zip(xs, units_list):
        d.rectangle([(x - box_w / 2) * S, leaf_y * S, (x + box_w / 2) * S, (leaf_y + box_h) * S],
                    fill=FILL, outline=line_col, width=lw)
        cy_mid = leaf_y + box_h / 2
        if len(units) <= 3:
            eff_step = min(42, unit_step * 1.45)
        elif len(units) == 4:
            eff_step = min(34, unit_step * 1.18)
        else:
            eff_step = unit_step
        if len(units) > 1:
            eff_step = min(eff_step, (box_h - 32) / (len(units) - 1))
        for idx, ch in enumerate(units):
            cy_ch = cy_mid + (idx - (len(units) - 1) / 2) * eff_step
            text_center(d, x * S, cy_ch * S, ch, f_leaf, fill=INK)

    _save_aa(img, out, scale=S, pad=22)


# ---------------- 用例图（主用例 + include 子用例：无外框，居中白底断线 include） ----------------
def draw_usecase_include(spec, out):
    subs = spec["subs"]
    n = len(subs)
    S = 3
    step = 132
    sub_w, sub_h = 240, 112
    main_w, main_h = 236, 122
    w = 1040
    h = max(440, 90 + step * n)
    img, d = new_canvas(w * S, h * S)

    mid = h / 2
    actor_x = 96
    _actor_slim(d, actor_x * S, mid * S, spec["actor"], size=22, stroke=LINE, label_fill=INK,
                scale=S, head_r=18, bold_label=True)

    mx = 335
    lw = round(1.9 * S)
    d.line([(actor_x + 32) * S, mid * S, (mx - main_w / 2) * S, mid * S], fill=LINE, width=lw)

    # 主用例椭圆（支持超 6 字自动两行）
    d.ellipse([(mx - main_w / 2) * S, (mid - main_h / 2) * S, (mx + main_w / 2) * S, (mid + main_h / 2) * S],
              fill=FILL, outline=LINE, width=lw)
    f_main = font(22 * S, False)
    main_lines = _wrap_text_lines(d, spec["main"], f_main, (main_w - 40) * S, max_lines=2)
    text_center(d, mx * S, mid * S, "\n".join(main_lines), f_main, fill=INK)

    # 所有子用例与统一右顶点发出的 include 连线
    sx = 835
    origin = ((mx + main_w / 2) * S, mid * S)
    total_span = (n - 1) * step
    start_y = mid - total_span / 2
    f_sub = font(20 * S, False)
    f_inc = font(19 * S, False)

    ray_endpoints = []
    for i, s in enumerate(subs):
        cy = start_y + i * step
        d.ellipse([(sx - sub_w / 2) * S, (cy - sub_h / 2) * S, (sx + sub_w / 2) * S, (cy + sub_h / 2) * S],
                  fill=FILL, outline=LINE, width=lw)
        sub_lines = _wrap_text_lines(d, s, f_sub, (sub_w - 38) * S, max_lines=2)
        text_center(d, sx * S, cy * S, "\n".join(sub_lines), f_sub, fill=INK)
        p2 = ((sx - sub_w / 2) * S, cy * S)
        ray_endpoints.append((i, p2))

    # 先画全部连线和箭头，再画白底遮罩与 include（避免邻线互相遮挡箭头）
    for i, p2 in ray_endpoints:
        x1, y1 = origin
        x2, y2 = p2
        d.line([origin, p2], fill=LINE, width=lw)
        ang = math.atan2(y2 - y1, x2 - x1)
        L, Wd = 14 * S, 6 * S
        tip = p2
        left = (x2 - L * math.cos(ang) + Wd * math.sin(ang), y2 - L * math.sin(ang) - Wd * math.cos(ang))
        right = (x2 - L * math.cos(ang) - Wd * math.sin(ang), y2 - L * math.sin(ang) + Wd * math.cos(ang))
        d.polygon([tip, left, right], fill=LINE)

    t_presets = {
        3: [0.54, 0.50, 0.54],
        4: [0.56, 0.45, 0.45, 0.56],
        5: [0.58, 0.46, 0.56, 0.46, 0.58],
    }
    ts = t_presets.get(n, [0.50 if n <= 2 else (0.45 + 0.12 * (i % 2)) for i in range(n)])
    for i, p2 in ray_endpoints:
        x1, y1 = origin
        x2, y2 = p2
        t = ts[i]
        lx = x1 + (x2 - x1) * t
        ly = y1 + (y2 - y1) * t
        ink_box, _ = text_ink_bbox(d, lx, ly, "include", f_inc)
        px, py = 9 * S, 6 * S
        d.rectangle([ink_box[0] - px, ink_box[1] - py, ink_box[2] + px, ink_box[3] + py], fill=FILL)
        text_center(d, lx, ly, "include", f_inc, fill=INK)

    _save_aa(img, out, scale=S, pad=22)


# ---------------- 实体属性图（参考 P33~P38 紧凑锐角方框 + 大圆润椭圆 + 统一字号与主键下划线） ----------------
def draw_attr(spec, out):
    attrs = spec["attrs"]
    n = len(attrs)
    S = 3
    w, h = 1040, 680
    img, d = new_canvas(w * S, h * S)

    cx, cy = w / 2, h / 2
    ew, eh = 220, 120
    aw, ah = 248, 108
    border = (43, 43, 43)

    if n == 4:
        offsets = [(0, -205), (315, 0), (0, 205), (-315, 0)]
    elif n == 5:
        offsets = [(0, -205), (320, 0), (185, 200), (-185, 200), (-320, 0)]
    elif n == 6:
        offsets = [(0, -205), (315, -104), (315, 104), (0, 205), (-315, 104), (-315, -104)]
    else:
        rx, ry = 320, 210
        offsets = [(rx * math.cos(-math.pi / 2 + 2 * math.pi * i / n),
                    ry * math.sin(-math.pi / 2 + 2 * math.pi * i / n)) for i in range(n)]

    # 统一整图属性字号：按当前图最长属性选取同一字号，尽量单行显示
    has_explicit_key = any(x.endswith("*") for x in attrs)
    labels_clean = [a.rstrip("*") for a in attrs]
    asize = 22
    for candidate_sz in (22, 21, 20, 19):
        f_test = font(candidate_sz * S, False)
        if all(text_size(d, lb, f_test)[0] <= (aw - 34) * S for lb in labels_clean):
            asize = candidate_sz
            break
        asize = candidate_sz
    f_a = font(asize * S, False)

    # 短连线
    for dx, dy in offsets:
        ax, ay = cx + dx, cy + dy
        sx, sy = box_edge(cx, cy, ew, eh, ax, ay)
        d.line([(sx * S, sy * S), (ax * S, ay * S)], fill=border, width=round(2.0 * S))

    # 属性椭圆与主键下划线
    for idx, (a, (dx, dy)) in enumerate(zip(attrs, offsets)):
        ax, ay = cx + dx, cy + dy
        is_key = a.endswith("*") or (idx == 0 and not has_explicit_key)
        label = a.rstrip("*")
        d.ellipse([(ax - aw / 2) * S, (ay - ah / 2) * S, (ax + aw / 2) * S, (ay + ah / 2) * S],
                  fill=FILL, outline=border, width=round(2.0 * S))
        lines_a = _wrap_text_lines(d, label, f_a, (aw - 34) * S, max_lines=2)
        txt_a = "\n".join(lines_a)
        text_center(d, ax * S, ay * S, txt_a, f_a, fill=INK)
        if is_key:
            ink_box, _ = text_ink_bbox(d, ax * S, ay * S, txt_a, f_a)
            uy = ink_box[3] + 4 * S
            d.line([(ink_box[0], uy), (ink_box[2], uy)], fill=border, width=round(1.6 * S))

    # 中心实体锐角方框（不加粗）
    d.rectangle([(cx - ew / 2) * S, (cy - eh / 2) * S, (cx + ew / 2) * S, (cy + eh / 2) * S],
                fill=FILL, outline=border, width=round(2.4 * S))
    esize = 27 if len(spec["entity"]) <= 5 else 23
    f_e = font(esize * S, False)
    lines_e = _wrap_text_lines(d, spec["entity"], f_e, (ew - 28) * S, max_lines=2)
    text_center(d, cx * S, cy * S, "\n".join(lines_e), f_e, fill=INK)

    _save_aa(img, out, scale=S, pad=22)


# ---------------- 时序图（参考 P48/49/56/61/64 PlantUML 竖向紧凑风格） ----------------
def draw_sequence(spec, out):
    parts = spec["participants"]
    msgs = spec["messages"]
    S = 3
    n_cols = len(parts)
    actor_first = spec.get("actor_first", bool(parts and parts[0] in ("学生", "管理员")))

    tmp_img, tmp_d = new_canvas(100, 100)
    f_part = font(20 * S, False)
    f_msg = font(18 * S, False)
    f_note = font(17 * S, False)

    box_w, bh = 166, 48
    rx_self, ry_self = 48, 18
    r_badge = 10.5

    wrapped_msgs = []
    min_gaps = [205.0] * max(n_cols - 1, 1)
    for i in range(n_cols - 1):
        left_half = 52 if (i == 0 and actor_first) else box_w / 2
        right_half = box_w / 2
        min_gaps[i] = max(min_gaps[i], left_half + right_half + 34)

    for m in msgs:
        if "note" in m:
            wrapped_msgs.append({"kind_item": "note", "note": m["note"], "over": m["over"]})
            continue
        if "self" in m:
            si = parts.index(m["self"])
            lines = _wrap_text_lines(tmp_d, m["label"], f_msg, 230 * S, max_lines=2)
            lbl = "\n".join(lines)
            ink_box, _ = text_ink_bbox(tmp_d, 0, 0, lbl, f_msg)
            tw = (ink_box[2] - ink_box[0]) / S
            th = (ink_box[3] - ink_box[1]) / S
            lbl_off_x = rx_self * 0.45
            if si < n_cols - 1:
                min_gaps[si] = max(min_gaps[si], lbl_off_x + tw / 2 + 34)
            if si > 0:
                min_gaps[si - 1] = max(min_gaps[si - 1], max(0.0, tw / 2 - lbl_off_x) + 34)
            wrapped_msgs.append({"kind_item": "self", "si": si, "lines": lines, "tw": tw, "th": th})
            continue

        src, dst = parts.index(m["from"]), parts.index(m["to"])
        span = abs(dst - src)
        max_allow = 230 if span == 1 else (360 if span == 2 else 480)
        lines = _wrap_text_lines(tmp_d, m["label"], f_msg, max_allow * S, max_lines=2)
        lbl = "\n".join(lines)
        ink_box, _ = text_ink_bbox(tmp_d, 0, 0, lbl, f_msg)
        tw = (ink_box[2] - ink_box[0]) / S
        th = (ink_box[3] - ink_box[1]) / S
        req_span = tw + 68
        cur_span = sum(min_gaps[min(src, dst):max(src, dst)])
        if req_span > cur_span:
            extra = (req_span - cur_span) / span
            for k in range(min(src, dst), max(src, dst)):
                min_gaps[k] += extra
        wrapped_msgs.append({
            "kind_item": "msg",
            "src": src,
            "dst": dst,
            "lines": lines,
            "th": th,
            "return": m.get("kind") == "return",
        })

    left_margin = 92
    xs = [left_margin]
    for g in min_gaps:
        xs.append(xs[-1] + g)
    right_extra = 105
    for wm in wrapped_msgs:
        if wm["kind_item"] == "self" and wm["si"] == n_cols - 1:
            right_extra = max(right_extra, rx_self * 0.45 + wm["tw"] / 2 + 36)
        elif wm["kind_item"] == "self" and wm["si"] == n_cols - 2:
            right_extra = max(right_extra, 110)
    w = round(xs[-1] + right_extra)

    # 精确计算顶部参与者、逐列生命线起止点及消息纵坐标
    top_head_y = 84
    if actor_first:
        _, top_actor_lbl_bot = _actor_slim(
            tmp_d, 100 * S, top_head_y * S, parts[0], size=20, scale=S, head_r=13, bold_label=False
        )
        lifeline_top_0 = top_actor_lbl_bot / S + 10
    else:
        lifeline_top_0 = top_head_y + bh / 2
    lifeline_top_box = top_head_y + bh / 2

    nh = 34
    prev_clear_y = max(lifeline_top_0, lifeline_top_box) + 8
    placements = []
    for wm in wrapped_msgs:
        if wm["kind_item"] == "note":
            y = prev_clear_y + 18 + nh / 2
            placements.append((y, wm))
            prev_clear_y = y + nh / 2
        elif wm["kind_item"] == "self":
            y = prev_clear_y + 18 + wm["th"] + 10 + r_badge
            placements.append((y, wm))
            prev_clear_y = y + 2 * ry_self + 4
        else:
            y = prev_clear_y + 22 + wm["th"] + 10
            placements.append((y, wm))
            prev_clear_y = y + r_badge

    if actor_first:
        # 底部小人头顶为 bot_head_y - 36 - 13 = bot_head_y - 49，留 10px 空隙
        bot_head_y = prev_clear_y + 24 + 59
        lifeline_bot_0 = bot_head_y - 59
        lifeline_bot_box = bot_head_y - bh / 2
        h = round(bot_head_y + 76)
    else:
        bot_head_y = prev_clear_y + 24 + bh / 2
        lifeline_bot_0 = bot_head_y - bh / 2
        lifeline_bot_box = bot_head_y - bh / 2
        h = round(bot_head_y + bh / 2 + 30)

    img, d = new_canvas(w * S, h * S)
    life_col = (200, 200, 200)
    box_fill = (242, 242, 242)
    box_edge_col = (195, 195, 195)
    msg_col = (64, 64, 64)

    # 1. 按列画生命线（小人列避开文字/头顶，矩形列精准衔接框底/框顶）
    for i, x in enumerate(xs):
        lt = lifeline_top_0 if (i == 0 and actor_first) else lifeline_top_box
        lb = lifeline_bot_0 if (i == 0 and actor_first) else lifeline_bot_box
        d.line([(x * S, lt * S), (x * S, lb * S)], fill=life_col, width=round(1.6 * S))

    # 2. 顶部与底部参与者
    def draw_participant(idx, cy):
        px = xs[idx]
        name = parts[idx]
        if idx == 0 and actor_first:
            _actor_slim(d, px * S, cy * S, name, size=20, stroke=(105, 105, 105),
                        label_fill=(40, 40, 40), scale=S, head_r=13, bold_label=False)
        else:
            d.rounded_rectangle(
                [(px - box_w / 2) * S, (cy - bh / 2) * S, (px + box_w / 2) * S, (cy + bh / 2) * S],
                radius=6 * S, fill=box_fill, outline=box_edge_col, width=round(1.6 * S),
            )
            text_center(d, px * S, cy * S, name, f_part, fill=(40, 40, 40))

    for i in range(n_cols):
        draw_participant(i, top_head_y)
        draw_participant(i, bot_head_y)

    def badge(cx, cy, num):
        r = r_badge * S
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(34, 34, 34))
        f_b = font(13 * S, True)
        text_center(d, cx, cy, str(num), f_b, fill=(255, 255, 255))

    def draw_arrowhead(x2, y2, ang):
        L, Wd = 12 * S, 5.2 * S
        tip = (x2, y2)
        left = (x2 - L * math.cos(ang) + Wd * math.sin(ang), y2 - L * math.sin(ang) - Wd * math.cos(ang))
        right = (x2 - L * math.cos(ang) - Wd * math.sin(ang), y2 - L * math.sin(ang) + Wd * math.cos(ang))
        d.polygon([tip, left, right], fill=msg_col)

    step_no = 0
    for y, wm in placements:
        if wm["kind_item"] == "note":
            ov = wm["over"]
            if isinstance(ov, list):
                cx = sum(xs[parts.index(name)] for name in ov) / len(ov)
            else:
                cx = xs[parts.index(ov)]
            tw = text_size(d, wm["note"], f_note)[0] / S
            nw = max(156, tw + 34)
            d.rounded_rectangle(
                [(cx - nw / 2) * S, (y - nh / 2) * S, (cx + nw / 2) * S, (y + nh / 2) * S],
                radius=3 * S,
                fill=(90, 90, 90),
            )
            text_center(d, cx * S, y * S, wm["note"], f_note, fill=(255, 255, 255))
            continue

        step_no += 1
        if wm["kind_item"] == "self":
            x = xs[wm["si"]]
            pts = []
            steps_arc = 32
            y_mid = y + ry_self
            for k in range(steps_arc + 1):
                theta = -math.pi / 2 + math.pi * k / steps_arc
                px_a = x + rx_self * math.cos(theta)
                py_a = y_mid + ry_self * math.sin(theta)
                pts.append((px_a * S, py_a * S))
            d.line(pts, fill=msg_col, width=round(1.7 * S), joint="curve")
            end_x, end_y = (x + 2) * S, (y + 2 * ry_self) * S
            draw_arrowhead(end_x, end_y, math.pi)

            lbl = "\n".join(wm["lines"])
            lbl_cx = (x + rx_self * 0.45) * S
            lbl_cy = (y - r_badge - 10 - wm["th"] / 2) * S
            ink_box, _ = text_ink_bbox(d, lbl_cx, lbl_cy, lbl, f_msg)
            d.rectangle(
                [ink_box[0] - 6 * S, ink_box[1] - 3 * S, ink_box[2] + 6 * S, ink_box[3] + 3 * S],
                fill=FILL,
            )
            text_center(d, lbl_cx, lbl_cy, lbl, f_msg, fill=INK)
            badge(x * S, y * S, step_no)
            continue

        x1, x2 = xs[wm["src"]], xs[wm["dst"]]
        go_right = x2 > x1
        sx_line = (x1 + (r_badge + 1.5 if go_right else -(r_badge + 1.5))) * S
        ex_line = (x2 - (2 if go_right else -2)) * S
        y_s = y * S
        if wm["return"]:
            total_len = abs(ex_line - sx_line)
            dash_len, gap_len = 6 * S, 4 * S
            cur = 0.0
            dir_s = 1 if go_right else -1
            while cur < total_len - 8 * S:
                seg_end = min(cur + dash_len, total_len - 4 * S)
                d.line([(sx_line + dir_s * cur, y_s), (sx_line + dir_s * seg_end, y_s)],
                       fill=msg_col, width=round(1.6 * S))
                cur += dash_len + gap_len
        else:
            d.line([(sx_line, y_s), (ex_line, y_s)], fill=msg_col, width=round(1.6 * S))
        draw_arrowhead(ex_line, y_s, 0.0 if go_right else math.pi)

        lbl = "\n".join(wm["lines"])
        mid_x = ((x1 + x2) / 2) * S
        lbl_cy = (y - 10 - wm["th"] / 2) * S
        ink_box, _ = text_ink_bbox(d, mid_x, lbl_cy, lbl, f_msg)
        d.rectangle(
            [ink_box[0] - 6 * S, ink_box[1] - 3 * S, ink_box[2] + 6 * S, ink_box[3] + 3 * S],
            fill=FILL,
        )
        text_center(d, mid_x, lbl_cy, lbl, f_msg, fill=INK)
        badge(x1 * S, y_s, step_no)

    _save_aa(img, out, scale=S, pad=22)


# ---------------- 分层系统架构图（严格对齐参考论文 P30 图 4-2） ----------------
def draw_arch_layered(spec, out):
    S = 3
    w = 960
    line_col = (50, 50, 50)
    lw = round(1.8 * S)
    lw_thin = round(1.5 * S)

    ox = 26
    top_y1 = 26
    in_y1 = top_y1 + 50
    in_h = 210
    sy1 = in_y1 + in_h + 16
    top_y2 = sy1 + 46 + 20

    mid_y1 = top_y2 + 78
    bin_y1 = mid_y1 + 50
    bin_h = 158
    bsy1 = bin_y1 + bin_h + 16
    mid_y2 = bsy1 + 46 + 20

    bot_y1 = mid_y2 + 72
    bot_y2 = bot_y1 + 152
    h = bot_y2 + 26

    img, d = new_canvas(w * S, h * S)
    f_h = font(23 * S, False)
    f_sub = font(20 * S, False)
    f_item = font(19 * S, False)

    def rect(x1, y1, x2, y2, width=lw, fill=FILL):
        d.rectangle([x1 * S, y1 * S, x2 * S, y2 * S], fill=fill, outline=line_col, width=width)

    def v_arrow(cx, y1, y2, label=None):
        d.line([(cx * S, y1 * S), (cx * S, (y2 - 2) * S)], fill=line_col, width=round(2.0 * S))
        L, Wd = 15 * S, 6.5 * S
        tip = (cx * S, y2 * S)
        d.polygon([tip, (cx * S - Wd, y2 * S - L), (cx * S + Wd, y2 * S - L)], fill=line_col)
        if label:
            ink_box, _ = text_ink_bbox(d, 0, ((y1 + y2) / 2) * S, label, f_sub)
            tw = ink_box[2] - ink_box[0]
            text_center(d, cx * S + 16 * S + tw / 2, ((y1 + y2) / 2) * S, label, f_sub, fill=INK)

    # 1. 前端外框
    rect(ox, top_y1, w - ox, top_y2)
    text_center(d, (w / 2) * S, ((top_y1 + in_y1) / 2) * S, "前端", f_h, fill=INK)

    # 前台框（2列×3行，上下左右边距对称）
    lx1, lx2 = 50, 606
    rect(lx1, in_y1, lx2, in_y1 + in_h, width=lw_thin)
    text_center(d, (lx1 + 38) * S, (in_y1 + in_h / 2) * S, "前台", f_sub, fill=INK)
    f_items = spec["frontend"]["front_items"]
    cw_f, ch_f, gx_f, gy_f = 224, 48, 16, 15
    gx0_f = lx1 + 74
    gy0_f = in_y1 + 18
    for idx, label in enumerate(f_items):
        r, c = divmod(idx, 2)
        bx1 = gx0_f + c * (cw_f + gx_f)
        by1 = gy0_f + r * (ch_f + gy_f)
        rect(bx1, by1, bx1 + cw_f, by1 + ch_f, width=lw_thin)
        text_center(d, (bx1 + cw_f / 2) * S, (by1 + ch_f / 2) * S, label, f_item, fill=INK)

    # 后台框（1列×3行）
    rx1, rx2 = 624, 910
    rect(rx1, in_y1, rx2, in_y1 + in_h, width=lw_thin)
    text_center(d, (rx1 + 38) * S, (in_y1 + in_h / 2) * S, "后台", f_sub, fill=INK)
    a_items = spec["frontend"]["admin_items"]
    cw_a = 194
    gx0_a = rx1 + 74
    for idx, label in enumerate(a_items):
        by1 = gy0_f + idx * (ch_f + gy_f)
        rect(gx0_a, by1, gx0_a + cw_a, by1 + ch_f, width=lw_thin)
        text_center(d, (gx0_a + cw_a / 2) * S, (by1 + ch_f / 2) * S, label, f_item, fill=INK)

    # 前端技术栈通栏
    rect(50, sy1, 910, sy1 + 46, width=lw_thin)
    text_center(d, (w / 2) * S, (sy1 + 23) * S, spec["frontend"]["stack"], f_sub, fill=INK)

    # 箭头 1
    v_arrow(w / 2, top_y2, mid_y1, label=spec.get("transport", "Axios / HTTP / SSE"))

    # 2. 后端外框
    rect(ox, mid_y1, w - ox, mid_y2)
    text_center(d, (w / 2) * S, ((mid_y1 + bin_y1) / 2) * S, "后端", f_h, fill=INK)

    bx1, bx2 = 50, 910
    rect(bx1, bin_y1, bx2, bin_y1 + bin_h, width=lw_thin)
    text_center(d, (bx1 + 48) * S, (bin_y1 + bin_h / 2) * S, "业务端", f_sub, fill=INK)
    b_items = spec["backend"]["items"]
    cw_b, ch_b, gx_b, gy_b = 236, 52, 18, 18
    gx0_b = bx1 + 96
    gy0_b = bin_y1 + 18
    for idx, label in enumerate(b_items):
        r, c = divmod(idx, 3)
        ix1 = gx0_b + c * (cw_b + gx_b)
        iy1 = gy0_b + r * (ch_b + gy_b)
        rect(ix1, iy1, ix1 + cw_b, iy1 + ch_b, width=lw_thin)
        text_center(d, (ix1 + cw_b / 2) * S, (iy1 + ch_b / 2) * S, label, f_item, fill=INK)

    rect(50, bsy1, 910, bsy1 + 46, width=lw_thin)
    text_center(d, (w / 2) * S, (bsy1 + 23) * S, spec["backend"]["stack"], f_sub, fill=INK)

    # 箭头 2
    v_arrow(w / 2, mid_y2, bot_y1)

    # 3. 数据存储外框 + 数据库圆柱体（arc + 精确端点竖线，无接缝毛刺）
    rect(ox, bot_y1, w - ox, bot_y2)
    cy_bot = (bot_y1 + bot_y2) / 2
    text_center(d, 195 * S, cy_bot * S, "数据存储", f_sub, fill=INK)

    db_cx = w / 2
    db_w, db_bh, db_eh = 176, 68, 34
    ix0 = round((db_cx - db_w / 2) * S)
    ix1 = round((db_cx + db_w / 2) * S)
    iyt = round((cy_bot - db_bh / 2) * S)
    iyb = round((cy_bot + db_bh / 2) * S)
    ieh2 = round((db_eh / 2) * S)
    d.arc([ix0, iyb - ieh2, ix1, iyb + ieh2], start=0, end=180, fill=line_col, width=lw_thin)
    d.line([(ix0, iyt), (ix0, iyb)], fill=line_col, width=lw_thin)
    d.line([(ix1, iyt), (ix1, iyb)], fill=line_col, width=lw_thin)
    d.ellipse([ix0, iyt - ieh2, ix1, iyt + ieh2], fill=FILL, outline=line_col, width=lw_thin)
    wall_mid_y = (iyt + ieh2 + iyb + ieh2) / 2
    text_center(d, db_cx * S, wall_mid_y, spec.get("database", "MySQL 8"), f_sub, fill=INK)

    _save_aa(img, out, scale=S, pad=22)


# ---------------- 状态图 ----------------
def draw_state(spec, out):
    nodes = spec["nodes"]
    w, h = 1400, 760
    img, d = new_canvas(w, h)

    pos, size = {}, {}
    for nd in nodes:
        pos[nd["id"]] = (nd["x"], nd["y"])
        size[nd["id"]] = (nd["w"], nd["h"])

    dot = spec.get("start", (90, 360))
    d.ellipse([dot[0] - 16, dot[1] - 16, dot[0] + 16, dot[1] + 16], fill=(45, 45, 45))

    for e in spec["edges"]:
        p1, p2 = pos[e["from"]], pos[e["to"]]
        e1 = box_edge(p1[0], p1[1], *size[e["from"]], p2[0], p2[1])
        e2 = box_edge(p2[0], p2[1], *size[e["to"]], p1[0], p1[1])
        arrow(d, e1, e2, label=e.get("label"), offset=e.get("lpos", (0, -22)))

    first = nodes[0]["id"]
    p1 = pos[first]
    e1 = box_edge(p1[0], p1[1], *size[first], dot[0], dot[1])
    arrow(d, (dot[0] + 18, dot[1]), e1)

    for nd in nodes:
        box(d, nd["x"], nd["y"], nd["w"], nd["h"], nd["label"], size=24, bold=True,
            fill=HEAD_FILL if nd.get("start") else FILL)
    _trim(img).save(out)


# ---------------- 结构图 / 架构图 ----------------
def draw_structure(spec, out):
    groups = spec["groups"]
    w = 1500
    h = 200 + sum(g["h"] for g in groups) + 60 * (len(groups) - 1)
    img, d = new_canvas(w, h)
    y = 130
    for g in groups:
        d.rounded_rectangle([70, y, w - 70, y + g["h"]], radius=14,
                            outline=LINE, width=3, fill=(255, 255, 255))
        d.text((96, y + 12), g["label"], font=font(22, True), fill=(0, 0, 0))
        items = g["items"]
        n = len(items)
        cw = (w - 260) / n
        for i, it in enumerate(items):
            cx = 130 + cw * (i + 0.5)
            box(d, cx, y + g["h"] * 0.62, cw - 26, g["h"] * 0.46, it, size=21)
        y += g["h"] + 60
    _trim(img).save(out)


# ---------------- E-R 图 ----------------
def draw_er(spec, out):
    ents = spec["entities"]
    rels = spec["relations"]
    w = spec.get("w", 1500)
    h = spec.get("h", 980)
    img, d = new_canvas(w, h)

    EW, EH = 200, 72
    DW, DH = 136, 66
    pos = {e["id"]: (e["x"], e["y"]) for e in ents}

    for e in ents:
        box(d, e["x"], e["y"], EW, EH, e["label"], size=22, bold=True, fill=HEAD_FILL)

    for r in rels:
        rx, ry = r["x"], r["y"]
        p1, p2 = pos[r["from"]], pos[r["to"]]

        # 连线：实体边框 -> 菱形边框，无箭头（Chen 记法）
        for px, py in (p1, p2):
            sx, sy = box_edge(px, py, EW, EH, rx, ry)
            ex, ey = diamond_edge(rx, ry, DW, DH, px, py)
            d.line([sx, sy, ex, ey], fill=LINE, width=2)

        diamond(d, rx, ry, DW, DH, r["label"], size=20)

        # 基数标注：靠实体一端，自动避开实体框与菱形
        def occupied(x, y):
            for e in ents:
                if abs(x - e["x"]) < EW / 2 + 10 and abs(y - e["y"]) < EH / 2 + 10:
                    return True
            for r2 in rels:
                if abs(x - r2["x"]) < DW / 2 + 4 and abs(y - r2["y"]) < DH / 2 + 4:
                    return True
            return False

        for (px, py), lab in ((p1, r.get("c1", "")), (p2, r.get("c2", ""))):
            if not lab:
                continue
            sx, sy = box_edge(px, py, EW, EH, rx, ry)
            ex, ey = diamond_edge(rx, ry, DW, DH, px, py)
            vx, vy = px - rx, py - ry
            norm = math.hypot(vx, vy) or 1
            perx, pery = -vy / norm, vx / norm
            f = font(19)
            tw, th = text_size(d, lab, f)
            placed = False
            for t in (0.42, 0.58, 0.72):
                bx = sx + (ex - sx) * t
                by = sy + (ey - sy) * t
                for sign in (1, -1):
                    tx = bx + perx * 22 * sign
                    ty = by + pery * 22 * sign
                    if not occupied(tx, ty):
                        d.text((tx - tw / 2, ty - th / 2), lab, font=f, fill=INK)
                        placed = True
                        break
                if placed:
                    break
            if not placed:
                tx = sx + perx * 22
                ty = sy + pery * 22
                d.text((tx - tw / 2, ty - th / 2), lab, font=f, fill=INK)
    _trim(img).save(out)


# ---------------- 整体 E-R 图（实体+属性+联系） ----------------
def draw_er_full(spec, out):
    ents = spec["entities"]
    rels = spec["relations"]
    w = spec.get("w", 2000)
    h = spec.get("h", 1500)
    img, d = new_canvas(w, h)

    EW, EH = 200, 84
    DW, DH = 156, 74
    AW, AH = 152, 54
    cx0, cy0 = w / 2, h / 2 + 20
    pos = {e["id"]: (e["x"], e["y"]) for e in ents}

    # 实体
    for e in ents:
        box(d, e["x"], e["y"], EW, EH, e["label"], size=26, bold=True, fill=HEAD_FILL)

    # 属性：支持手动坐标，缺省时环绕实体均匀分布
    for e in ents:
        attrs = e.get("attrs", [])
        k = len(attrs)
        if not k:
            continue
        base = math.atan2(e["y"] - cy0, e["x"] - cx0)
        for i, a in enumerate(attrs):
            if isinstance(a, (list, tuple)):
                name, ax, ay = a[0], a[1], a[2]
            else:
                ang = base + 2 * math.pi * i / k
                name = a
                ax = e["x"] + 172 * math.cos(ang)
                ay = e["y"] + 150 * math.sin(ang)
            is_key = name.endswith("*")
            name = name.rstrip("*")
            sx, sy = box_edge(e["x"], e["y"], EW, EH, ax, ay)
            d.line([sx, sy, ax, ay], fill=LINE, width=2)
            ellipse(d, ax, ay, AW, AH, name, size=22)
            if is_key:
                f22 = font(22)
                tw = d.textlength(name, font=f22)
                uy = ay + 14
                d.line([ax - tw / 2, uy, ax + tw / 2, uy], fill=LINE, width=3)

    # 联系
    for r in rels:
        rx, ry = r["x"], r["y"]
        p1, p2 = pos[r["from"]], pos[r["to"]]
        for px, py in (p1, p2):
            sx, sy = box_edge(px, py, EW, EH, rx, ry)
            ex, ey = diamond_edge(rx, ry, DW, DH, px, py)
            d.line([sx, sy, ex, ey], fill=LINE, width=2)
        diamond(d, rx, ry, DW, DH, r["label"], size=22)

        for (px, py), lab in ((p1, r.get("c1", "")), (p2, r.get("c2", ""))):
            if not lab:
                continue
            sx, sy = box_edge(px, py, EW, EH, rx, ry)
            ex, ey = diamond_edge(rx, ry, DW, DH, px, py)
            vx, vy = px - rx, py - ry
            norm = math.hypot(vx, vy) or 1
            perx, pery = -vy / norm, vx / norm
            f = font(20)
            tw, th = text_size(d, lab, f)
            tx = ex + (sx - ex) * 0.72
            ty = ey + (sy - ey) * 0.72
            mx = tx + perx * 8
            my = ty + pery * 8
            d.text((mx - tw / 2, my - th / 2), lab, font=f, fill=INK)
    _trim(img).save(out)


def main():
    os.makedirs(PNG_DIR, exist_ok=True)
    with open(SPEC_PATH, encoding="utf-8") as fp:
        specs = json.load(fp)
    for s in specs:
        out = os.path.join(PNG_DIR, s["file"])
        kind = s["kind"]
        if kind == "usecase" and "main" in s:
            draw_usecase_include(s, out)
        elif kind == "usecase":
            draw_usecase(s, out)
        elif kind == "sequence":
            draw_sequence(s, out)
        elif kind == "state":
            draw_state(s, out)
        elif kind == "arch_layered":
            draw_arch_layered(s, out)
        elif kind in ("structure", "arch"):
            draw_structure(s, out)
        elif kind == "er":
            draw_er(s, out)
        elif kind == "er_full":
            draw_er_full(s, out)
        elif kind == "attr":
            draw_attr(s, out)
        elif kind == "tree":
            draw_tree(s, out)
        else:
            raise ValueError(kind)
        print("ok", s["file"])


if __name__ == "__main__":
    main()
