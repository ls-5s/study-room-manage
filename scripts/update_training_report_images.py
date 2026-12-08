# -*- coding: utf-8 -*-
"""原位更新《专业综合实战2-实训报告册.docx》中来自 thesis/figures/png/ 的已更新图片与排版尺寸。

仅替换指定 25 张论文插图的二进制内容与 Word 显示尺寸（wp:extent 与 pic:spPr/a:xfrm/a:ext），
微调 3 张未换图（图 2-2、3-3、3-4）的显示尺寸防止图与图注跨页分离，并避免 5.2 标题孤立挂在页尾；
同步修正第 4 章 3 张实体属性图错配，不触碰封面、页眉页脚、成绩表、项目 5 及任何正文或表格。
"""
import io
import os
from PIL import Image
from docx import Document
from docx.oxml.ns import qn

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCX_PATH = os.path.join(ROOT, "docs", "实训报告册", "专业综合实战2-实训报告册.docx")
THESIS_PNG = os.path.join(ROOT, "thesis", "figures", "png")

EMU_PER_CM = 360000

# (图注前缀, 目标文件名, 最大宽cm, 最大高cm)
IMAGE_UPDATES = [
    # 项目 1：用例图
    ("图 1-1 ", "fig3-1.png", 14.8, 10.5),
    ("图 1-2 ", "fig3-5.png", 14.8, 9.5),
    ("图 1-3 ", "fig3-6.png", 14.8, 9.5),
    ("图 1-4 ", "fig3-9.png", 14.8, 9.5),
    ("图 1-5 ", "fig3-11.png", 14.8, 10.5),
    ("图 1-6 ", "fig3-13.png", 14.8, 9.5),
    ("图 1-7 ", "fig3-19.png", 14.8, 9.5),
    # 项目 2：架构、结构、E-R 与实体属性图（含修正图 2-10/2-11/2-12 错配）
    ("图 2-1 ", "fig4-2.png", 14.8, 9.6),
    ("图 2-4 ", "fig3-2.png", 12.0, 6.8),
    ("图 2-5 ", "fig3-10.png", 12.0, 6.8),
    ("图 2-8 ", "fig4-3.png", 14.8, 11.2),
    ("图 2-9 ", "fig4-4.png", 14.8, 7.0),
    ("图 2-10 ", "fig4-7.png", 14.8, 7.0),
    ("图 2-11 ", "fig4-9.png", 14.8, 7.0),
    ("图 2-12 ", "fig4-10.png", 14.8, 7.0),
    # 项目 3：时序图
    ("图 3-5 ", "fig5-4.png", 14.8, 9.8),
    ("图 3-6 ", "fig5-7.png", 14.8, 9.8),
    ("图 3-7 ", "fig5-9.png", 14.8, 9.8),
    ("图 3-8 ", "fig5-11.png", 14.8, 9.8),
    ("图 3-9 ", "fig5-22.png", 14.8, 9.8),
    ("图 3-10 ", "fig5-25.png", 14.8, 9.8),
    ("图 3-11 ", "fig5-27.png", 14.8, 9.8),
    ("图 3-12 ", "fig5-33.png", 14.8, 9.8),
    ("图 3-13 ", "fig5-37.png", 14.8, 9.8),
    ("图 3-14 ", "fig5-44.png", 14.8, 9.8),
]

# 保持原有嵌入图片字节不变，仅按新边界等比调整 Word 显示尺寸，避免图与图注跨页分离
# (图注前缀, 最大宽cm, 最大高cm)
RESIZE_ONLY_FIGURES = [
    ("图 2-2 ", 14.8, 8.6),
    ("图 3-3 ", 14.8, 10.4),
    ("图 3-4 ", 14.8, 10.4),
]


def calc_proportional_cm(iw, ih, max_w_cm, max_h_cm):
    ratio = ih / iw
    w_cm = max_w_cm
    h_cm = w_cm * ratio
    if h_cm > max_h_cm:
        h_cm = max_h_cm
        w_cm = h_cm / ratio
    return w_cm, h_cm


def apply_drawing_extent(drawing_el, w_cm, h_cm):
    cx = int(round(w_cm * EMU_PER_CM))
    cy = int(round(h_cm * EMU_PER_CM))

    for extent in drawing_el.findall("./" + qn("wp:inline") + "/" + qn("wp:extent")):
        extent.set("cx", str(cx))
        extent.set("cy", str(cy))

    for ext in drawing_el.findall(".//" + qn("pic:spPr") + "/" + qn("a:xfrm") + "/" + qn("a:ext")):
        ext.set("cx", str(cx))
        ext.set("cy", str(cy))


def update_drawing_image(doc, drawing_el, img_path, max_w_cm, max_h_cm):
    if not os.path.exists(img_path):
        raise FileNotFoundError(f"目标图片不存在：{img_path}")

    blips = drawing_el.findall(".//" + qn("a:blip"))
    if len(blips) != 1:
        raise RuntimeError(f"期望 drawing 中有 1 个 a:blip，实际为 {len(blips)}")

    rid = blips[0].get(qn("r:embed"))
    if not rid or rid not in doc.part.rels:
        raise RuntimeError(f"未找到有效图片关系：{rid}")

    with open(img_path, "rb") as f:
        new_bytes = f.read()

    with Image.open(io.BytesIO(new_bytes)) as im:
        iw, ih = im.size
    w_cm, h_cm = calc_proportional_cm(iw, ih, max_w_cm, max_h_cm)

    doc.part.rels[rid].target_part._blob = new_bytes
    apply_drawing_extent(drawing_el, w_cm, h_cm)

    fname = os.path.basename(img_path)
    for cnpr in drawing_el.findall(".//" + qn("pic:nvPicPr") + "/" + qn("pic:cNvPr")):
        cnpr.set("name", fname)

    return rid, iw, ih, w_cm, h_cm


def resize_existing_drawing(doc, drawing_el, max_w_cm, max_h_cm):
    blips = drawing_el.findall(".//" + qn("a:blip"))
    if len(blips) != 1:
        raise RuntimeError(f"期望 drawing 中有 1 个 a:blip，实际为 {len(blips)}")

    rid = blips[0].get(qn("r:embed"))
    if not rid or rid not in doc.part.rels:
        raise RuntimeError(f"未找到有效图片关系：{rid}")

    blob = doc.part.rels[rid].target_part.blob
    with Image.open(io.BytesIO(blob)) as im:
        iw, ih = im.size
    w_cm, h_cm = calc_proportional_cm(iw, ih, max_w_cm, max_h_cm)
    apply_drawing_extent(drawing_el, w_cm, h_cm)
    return rid, iw, ih, w_cm, h_cm


def main():
    if not os.path.exists(DOCX_PATH):
        raise FileNotFoundError(f"实训报告册不存在：{DOCX_PATH}")

    doc = Document(DOCX_PATH)
    spec_by_prefix = {prefix: (fname, mw, mh) for prefix, fname, mw, mh in IMAGE_UPDATES}
    resize_by_prefix = {prefix: (mw, mh) for prefix, mw, mh in RESIZE_ONLY_FIGURES}
    match_counts = {prefix: 0 for prefix in spec_by_prefix}
    resize_counts = {prefix: 0 for prefix in resize_by_prefix}
    summary = []
    orphan_fixed = False

    seen_cells = set()
    for t_idx, table in enumerate(doc.tables):
        for row in table.rows:
            for cell in row.cells:
                if cell._tc in seen_cells:
                    continue
                seen_cells.add(cell._tc)
                paras = cell.paragraphs
                for idx, p in enumerate(paras):
                    if t_idx == 2 and p.text.strip() == "5.2 数据字典与主要索引":
                        p.paragraph_format.page_break_before = True
                        orphan_fixed = True

                    if idx >= len(paras) - 1:
                        continue
                    drawings = p._element.findall(".//" + qn("w:drawing"))
                    if not drawings:
                        continue
                    cap_text = paras[idx + 1].text.strip()

                    matched_prefix = next(
                        (pref for pref in spec_by_prefix if cap_text.startswith(pref)),
                        None,
                    )
                    if matched_prefix:
                        if len(drawings) != 1:
                            raise RuntimeError(f"图注 '{cap_text}' 对应段落包含 {len(drawings)} 个 drawing")
                        fname, mw, mh = spec_by_prefix[matched_prefix]
                        img_path = os.path.join(THESIS_PNG, fname)
                        rid, iw, ih, w_cm, h_cm = update_drawing_image(
                            doc, drawings[0], img_path, mw, mh
                        )
                        match_counts[matched_prefix] += 1
                        summary.append(("UPDATE", matched_prefix.strip(), fname, rid, iw, ih, w_cm, h_cm))
                        continue

                    resize_prefix = next(
                        (pref for pref in resize_by_prefix if cap_text.startswith(pref)),
                        None,
                    )
                    if resize_prefix:
                        if len(drawings) != 1:
                            raise RuntimeError(f"图注 '{cap_text}' 对应段落包含 {len(drawings)} 个 drawing")
                        mw, mh = resize_by_prefix[resize_prefix]
                        rid, iw, ih, w_cm, h_cm = resize_existing_drawing(
                            doc, drawings[0], mw, mh
                        )
                        resize_counts[resize_prefix] += 1
                        summary.append(("RESIZE", resize_prefix.strip(), "-", rid, iw, ih, w_cm, h_cm))

    bad_u = [p for p, c in match_counts.items() if c != 1]
    bad_r = [p for p, c in resize_counts.items() if c != 1]
    if bad_u or bad_r or not orphan_fixed:
        raise RuntimeError(f"匹配异常：bad_u={bad_u}, bad_r={bad_r}, orphan_fixed={orphan_fixed}")

    doc.save(DOCX_PATH)
    print(f"Updated {sum(match_counts.values())} + resized {sum(resize_counts.values())} images in {DOCX_PATH} (orphan_fixed={orphan_fixed}):")
    for kind, prefix, fname, rid, iw, ih, w_cm, h_cm in summary:
        print(f"  [{kind}] {prefix:6s} | {fname:11s} | {rid:5s} | {iw:4d}x{ih:4d}px | {w_cm:5.2f}x{h_cm:5.2f}cm")


if __name__ == "__main__":
    main()
