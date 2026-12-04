# -*- coding: utf-8 -*-
"""论文终稿全维度逐页坐标级审计 + 逐页 PNG 渲染工具。

用法：
    python scripts/audit_thesis_layout.py
    python scripts/audit_thesis_layout.py --render-pages 1-12
    python scripts/audit_thesis_layout.py --render-issues
    python scripts/audit_thesis_layout.py --pages 15-30
"""
import argparse
import collections
import json
import os
import re
import statistics
import sys

import pymupdf

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_PDF = os.path.join(ROOT, "docs", "论文终稿", "论文终稿.pdf")
DEFAULT_SPEC = os.path.join(ROOT, "thesis", "ref_layout_spec.json")
DEFAULT_REPORT = os.path.join(ROOT, "thesis", "reports", "layout_audit.md")
DEFAULT_RENDER_DIR = os.path.join(ROOT, "tmp", "page-audit")

PT_TO_CM = 2.54 / 72.0
ROMAN_MAP = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}


def roman_to_int(s: str) -> int:
    total, prev = 0, 0
    for ch in reversed(s.strip()):
        v = ROMAN_MAP.get(ch, 0)
        if v < prev:
            total -= v
        else:
            total += v
            prev = v
    return total


def parse_page_range(expr: str, total: int):
    if expr == "all":
        return list(range(1, total + 1))
    out = set()
    for part in expr.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            for x in range(max(1, int(a)), min(total, int(b)) + 1):
                out.add(x)
        else:
            x = int(part)
            if 1 <= x <= total:
                out.add(x)
    return sorted(out)


def extract_page_info(page):
    d = page.get_text("dict")
    lines = []
    imgs = []
    for b in d["blocks"]:
        if b["type"] == 1:
            imgs.append(tuple(round(v, 2) for v in b["bbox"]))
        elif b["type"] == 0:
            for l in b.get("lines", []):
                sp = [s for s in l["spans"] if s["text"].strip()]
                if not sp:
                    continue
                t = "".join(x["text"] for x in sp).strip()
                x0 = min(x["bbox"][0] for x in sp)
                y0 = min(x["bbox"][1] for x in sp)
                x1 = max(x["bbox"][2] for x in sp)
                y1 = max(x["bbox"][3] for x in sp)
                fonts = [(x["font"].split("+")[-1], round(x["size"], 2), x["flags"]) for x in sp]
                lines.append(
                    {
                        "text": t,
                        "x0": round(x0, 2),
                        "y0": round(y0, 2),
                        "x1": round(x1, 2),
                        "y1": round(y1, 2),
                        "fonts": fonts,
                    }
                )
    lines.sort(key=lambda r: (r["y0"], r["x0"]))
    imgs.sort(key=lambda im: (im[1], im[0]))

    hdr = [r for r in lines if r["y0"] < 76 and "成都锦城学院" in r["text"]]
    ftr = [
        r
        for r in lines
        if r["y0"] > 750 and (r["text"].isdigit() or re.match(r"^[IVXLCDM]+$", r["text"]))
    ]
    body = [r for r in lines if r not in hdr and r not in ftr]

    # 提取水平线/垂直线用于表格检测
    h_lines, v_lines, hdr_lines = [], [], []
    for dr in page.get_drawings():
        r = dr["rect"]
        if r.y0 < 85 and r.width > 200:
            hdr_lines.append((round(r.x0, 2), round(r.y0, 2), round(r.x1, 2), round(r.height, 2)))
            continue
        if 76 <= r.y0 <= 765:
            if r.width > 30 and r.height < 3:
                h_lines.append((round(r.x0, 2), round(r.y0, 2), round(r.x1, 2), round(r.y1, 2)))
            elif r.height > 12 and r.width < 3:
                v_lines.append((round(r.x0, 2), round(r.y0, 2), round(r.x1, 2), round(r.y1, 2)))

    return {
        "hdr": hdr,
        "ftr": ftr,
        "body": body,
        "imgs": imgs,
        "h_lines": sorted(h_lines, key=lambda x: (x[1], x[0])),
        "v_lines": sorted(v_lines, key=lambda x: (x[0], x[1])),
        "hdr_lines": hdr_lines,
    }


def norm_title(s: str) -> str:
    return re.sub(r"[\s\.·…]+", "", s)


def audit(pdf_path, spec_path):
    with open(spec_path, encoding="utf-8") as fp:
        spec = json.load(fp)
    doc = pymupdf.open(pdf_path)
    total = doc.page_count
    center_x = spec["margins_pt"]["body_center_x"]
    safe_bottom = 755.0
    safe_right = 528.0

    pages = [extract_page_info(doc[i]) for i in range(total)]

    # 识别页码分区（前置罗马页 / 目录页 / 正文阿拉伯页）
    toc_pages = []
    body_start_pdf = None
    roman_seq = []
    arab_seq = []
    toc_entries = []  # (pdf_page, title, expected_body_pno)

    for idx, info in enumerate(pages):
        pno = idx + 1
        ftr_txt = info["ftr"][0]["text"] if info["ftr"] else ""
        if ftr_txt.isdigit():
            arab_seq.append((pno, int(ftr_txt)))
            if body_start_pdf is None:
                body_start_pdf = pno
        elif re.match(r"^[IVXLCDM]+$", ftr_txt):
            roman_seq.append((pno, roman_to_int(ftr_txt), ftr_txt))

        full_txt = "\n".join(r["text"] for r in info["body"])
        if "目" in full_txt and "录" in full_txt and ("..." in full_txt or "…" in full_txt):
            toc_pages.append(pno)
        elif toc_pages and pno == toc_pages[-1] + 1 and body_start_pdf is None and ("..." in full_txt or "…" in full_txt):
            toc_pages.append(pno)

    # 提取目录条目（兼容一级标题编号与标题名拆成同 y 两段的情况）
    for tp in toc_pages:
        by_y = collections.defaultdict(list)
        for r in pages[tp - 1]["body"]:
            by_y[round(r["y0"] / 2.0) * 2].append(r)
        for _, grp in sorted(by_y.items()):
            grp.sort(key=lambda x: x["x0"])
            line_txt = " ".join(x["text"] for x in grp).strip()
            m = re.match(r"^(.+?)\s*[\.·…]{3,}\s*(\d+)$", line_txt)
            if m:
                toc_entries.append((tp, m.group(1).strip(), int(m.group(2))))

    # 索引正文实际标题 -> 阿拉伯页码
    actual_headings = {}  # norm_title -> list of arab page numbers
    if body_start_pdf:
        for idx in range(body_start_pdf - 1, total):
            info = pages[idx]
            arab = int(info["ftr"][0]["text"]) if info["ftr"] and info["ftr"][0]["text"].isdigit() else (idx + 1 - body_start_pdf + 1)
            # 合并同一行拆分的标题（如 "1" 和 "绪论" y 相近）
            by_y = collections.defaultdict(list)
            for r in info["body"]:
                by_y[round(r["y0"] / 2.0) * 2].append(r)
            for _, grp in sorted(by_y.items()):
                grp.sort(key=lambda x: x["x0"])
                txt = " ".join(x["text"] for x in grp).strip()
                sz = max(f[1] for x in grp for f in x["fonts"])
                has_hei = any("SimHei" in f[0] for x in grp for f in x["fonts"])
                if sz >= 11.8 and (has_hei or sz >= 13.5):
                    if re.match(r"^(\d+(?:\.\d+)*\s*\S|参考文献|致\s*谢)", txt):
                        actual_headings.setdefault(norm_title(txt), []).append(arab)

    per_page_issues = collections.defaultdict(list)
    summary_counts = collections.Counter()

    def add_issue(pno, kind, detail, severity="WARN"):
        per_page_issues[pno].append({"kind": kind, "severity": severity, "detail": detail})
        summary_counts[kind] += 1

    # 1. 页码连续性检查
    for j, (pno, val, raw) in enumerate(roman_seq):
        if val != j + 1:
            add_issue(pno, "page_num_seq", f"罗马页码不连续: 实测 {raw}({val}), 期望 {j+1}", "ERR")
    for j, (pno, val) in enumerate(arab_seq):
        if val != j + 1:
            add_issue(pno, "page_num_seq", f"正文页码不连续: 实测 {val}, 期望 {j+1}", "ERR")

    # 2. 目录页码一致性检查
    toc_mismatches = []
    for tp, title, exp_p in toc_entries:
        nt = norm_title(title)
        found = actual_headings.get(nt)
        if not found:
            toc_mismatches.append((tp, title, exp_p, None))
            add_issue(tp, "toc_mismatch", f"目录项 '{title}' (标页 {exp_p}) 未在正文匹配到标题", "ERR")
        elif exp_p not in found:
            toc_mismatches.append((tp, title, exp_p, found))
            add_issue(tp, "toc_mismatch", f"目录项 '{title}' 标页 {exp_p} != 正文实测 {found}", "ERR")

    # 3. 逐页检查
    for idx, info in enumerate(pages):
        pno = idx + 1
        is_cover = pno == 1
        is_toc = pno in toc_pages
        is_front = body_start_pdf is not None and pno < body_start_pdf
        body = info["body"]
        imgs = info["imgs"]

        # 3.1 页眉检查
        if not is_cover:
            if not info["hdr"]:
                add_issue(pno, "header_missing", "缺少页眉", "ERR")
            else:
                h = info["hdr"][0]
                cx = (h["x0"] + h["x1"]) / 2.0
                if abs(cx - center_x) > 2.0:
                    add_issue(pno, "header_offset", f"页眉中心偏移 {cx - center_x:+.1f}pt (cx={cx:.1f})", "ERR")
                if "STXingkai" not in h["fonts"][0][0]:
                    add_issue(pno, "header_font", f"页眉字体非华文行楷: {h['fonts'][0]}", "ERR")
            if not info["ftr"]:
                add_issue(pno, "footer_missing", "缺少页码", "ERR")
            else:
                f = info["ftr"][0]
                cx = (f["x0"] + f["x1"]) / 2.0
                if abs(cx - center_x) > 2.0:
                    add_issue(pno, "footer_offset", f"页码中心偏移 {cx - center_x:+.1f}pt (cx={cx:.1f})", "ERR")

        # 3.2 边界溢出检查
        max_y = max([r["y1"] for r in body] + [im[3] for im in imgs] + [0])
        max_x = max([r["x1"] for r in body] + [im[2] for im in imgs] + [0])
        if max_y > safe_bottom:
            add_issue(pno, "bottom_overflow", f"底部内容压近页脚 max_y={max_y:.1f}pt (> {safe_bottom})", "ERR")
        if max_x > safe_right:
            add_issue(pno, "right_overflow", f"右侧超出版心 max_x={max_x:.1f}pt (> {safe_right})", "ERR")

        # 3.3 中英文摘要混页检查
        if is_front and not is_cover and not is_toc:
            txt_all = "\n".join(r["text"] for r in body)
            if "摘要：" in txt_all and ("Abstract:" in txt_all or "Design and Implementation" in txt_all):
                add_issue(pno, "abstract_mixed", "中文摘要与英文摘要内容混在同一页", "ERR")

        # 3.4 图片居中与图文同页检查
        for im in imgs:
            iw = im[2] - im[0]
            icx = (im[0] + im[2]) / 2.0
            if abs(icx - center_x) > 4.0 and iw < 420:
                add_issue(pno, "img_offset", f"图片中心偏移 {icx - center_x:+.1f}pt", "WARN")
            # 检查该图片下方是否有 "图 X-Y"
            below_caps = [r for r in body if r["y0"] >= im[3] - 4 and re.match(r"^图\s*\d+-\d+", r["text"])]
            if not below_caps and pno >= (body_start_pdf or 9):
                # 看下一页首行是不是图题
                nxt_first = pages[idx + 1]["body"][0]["text"] if idx + 1 < total and pages[idx + 1]["body"] else ""
                if re.match(r"^图\s*\d+-\d+", nxt_first):
                    add_issue(pno, "fig_cap_split", f"图片与图题跨页分离，下页首行='{nxt_first[:24]}'", "ERR")

        # 3.5 孤标题 / 孤表题检查
        if body and not is_toc and not is_cover:
            last = body[-1]
            has_img_below = any(im[1] > last["y1"] - 6 for im in imgs)
            if not has_img_below and last["y0"] > 560:
                if re.match(r"^(\d+(?:\.\d+)+\s*\S|（[一二三四五六七八九十]）|表\s*\d+-\d+)", last["text"]):
                    add_issue(pno, "orphan_heading", f"页尾孤标题/表题: '{last['text'][:28]}' @ y={last['y0']:.1f}", "ERR")

        # 3.6 图题/表题/代码标题字重与居中检查（先按同 y 合并被拆段的题注）
        if body_start_pdf and pno >= body_start_pdf:
            by_y_cap = collections.defaultdict(list)
            for r in body:
                by_y_cap[round(r["y0"] / 2.0) * 2].append(r)
            for _, grp in sorted(by_y_cap.items()):
                grp.sort(key=lambda x: x["x0"])
                full_t = "".join(x["text"] for x in grp).strip()
                gx0 = min(x["x0"] for x in grp)
                gx1 = max(x["x1"] for x in grp)
                rcx = (gx0 + gx1) / 2.0
                all_fonts = [f for x in grp for f in x["fonts"]]
                is_cap_like = re.match(r"^(图|表|代码)\s*\d+-\d+\s*\S", full_t) and not full_t.endswith(("。", "；", "，")) and len(full_t) <= 60
                if is_cap_like:
                    if abs(rcx - center_x) > 20:
                        add_issue(pno, "caption_not_centered", f"题注未居中: '{full_t[:26]}' cx={rcx:.1f}", "ERR")
                    else:
                        has_bold = any(("Bold" in ft or (fl & 16)) for ft, _, fl in all_fonts)
                        if not has_bold:
                            add_issue(pno, "caption_not_bold", f"题注未加粗: '{full_t[:26]}'", "WARN")

        # 3.6b 代码块外框线 & 代码行贴右框检查（对齐 REF P50）
        if body_start_pdf and pno >= body_start_pdf:
            code_lines = [r for r in body if any("Italic" in f[0] for f in r["fonts"])]
            if len(code_lines) >= 2:
                has_box_l = any(abs(vl[0] - 85.1) < 3.0 for vl in info["v_lines"])
                has_box_r = any(abs(vl[0] - 524.5) < 3.0 for vl in info["v_lines"])
                if not (has_box_l and has_box_r):
                    add_issue(pno, "code_missing_box", "代码块缺少四边单线外框（REF P50 规范）", "ERR")
                for cl in code_lines:
                    if cl["x1"] > 515.0:
                        add_issue(pno, "code_line_near_right", f"代码行贴近右框 x1={cl['x1']:.1f}pt: '{cl['text'][:24]}'", "WARN")

        # 3.6d 单元格单字/单字母孤行折行检查
        if body_start_pdf and pno >= body_start_pdf:
            for r in body:
                sz0 = r["fonts"][0][1]
                if 9.0 <= sz0 <= 10.8 and len(r["text"]) == 1 and re.match(r"^[a-zA-Z\u4e00-\u9fa5]$", r["text"]):
                    if r["text"] not in ("是", "否", "无", "表", "图"):
                        add_issue(pno, "cell_1char_wrap", f"单元格单字折行 '{r['text']}' @ x={r['x0']:.0f},y={r['y0']:.0f}", "WARN")

        # 3.6c 标题编号字体检查（对齐 REF：H1/H2/H3 编号数字应为 SimHei 黑体）
        if body_start_pdf and pno >= body_start_pdf:
            for r in body:
                if re.match(r"^\d+(?:\.\d+){0,2}\s+\S", r["text"]) and any("SimHei" in f[0] for f in r["fonts"]):
                    first_ft = r["fonts"][0][0]
                    if "SimHei" not in first_ft:
                        add_issue(pno, "heading_num_font", f"标题编号非黑体({first_ft}): '{r['text'][:24]}'", "WARN")

        # 3.7 跨页表格表头重复检查 & 表格外竖线检查（排除 1x1 代码框：仅含左右两条 85.1/524.5 竖线且内含斜体代码）
        code_lines_all = [r for r in body if any("Italic" in f[0] for f in r["fonts"])]
        non_code_v = [vl for vl in info["v_lines"] if not (len(code_lines_all) >= 2 and (abs(vl[0] - 85.1) < 3.0 or abs(vl[0] - 524.5) < 3.0))]
        non_code_h = [hl for hl in info["h_lines"] if not (len(code_lines_all) >= 2 and abs(hl[0] - 85.1) < 3.0 and abs(hl[2] - 524.5) < 3.0)]
        if body_start_pdf and pno >= body_start_pdf and non_code_h:
            top_h = [hl for hl in non_code_h if hl[1] < 120]
            if top_h and body:
                above_tbl_cap = [r for r in body if r["y1"] <= top_h[0][1] + 5 and re.match(r"^表\s*\d+-\d+", r["text"])]
                if not above_tbl_cap and body[0]["y0"] >= top_h[0][1] - 4:
                    header_kws = ("字段名称", "字段名", "数据类型", "编号", "用例", "模块", "接口", "路径", "角色", "状态", "类别", "项目", "指标", "说明", "表名", "错误码", "触发", "参数", "维度", "场景", "步骤", "名称", "功能")
                    first_row_lines = [r["text"] for r in body if r["y0"] < top_h[0][1] + 26]
                    first_row_str = " ".join(first_row_lines)
                    if not any(kw in first_row_str for kw in header_kws):
                        add_issue(pno, "split_table_no_header", f"跨页表格缺少重复表头，首行='{first_row_str[:30]}'", "ERR")

            if non_code_v:
                min_hx = min(hl[0] for hl in non_code_h)
                max_hx = max(hl[2] for hl in non_code_h)
                outer_l = any(abs(vl[0] - min_hx) < 2.0 for vl in non_code_v)
                outer_r = any(abs(vl[0] - max_hx) < 2.0 for vl in non_code_v)
                if outer_l or outer_r:
                    add_issue(pno, "table_outer_vborder", "表格含左右外竖线（参考论文无左右外边框）", "WARN")

        # 3.8 大面积异常留白检测（正文区、非章末）
        if body_start_pdf and pno >= body_start_pdf and 0 < max_y < 490:
            nxt_first = ""
            nxt_detail = ""
            if idx + 1 < total:
                ni = pages[idx + 1]
                if ni["body"]:
                    nxt_first = ni["body"][0]["text"]
                if ni["imgs"] and (not ni["body"] or ni["imgs"][0][1] < ni["body"][0]["y0"]):
                    im0 = ni["imgs"][0]
                    nxt_detail = f"下页首图为 {(im0[2]-im0[0])*PT_TO_CM:.1f}x{(im0[3]-im0[1])*PT_TO_CM:.1f}cm"
                elif nxt_first:
                    nxt_detail = f"下页首行='{nxt_first[:22]}'"
            is_ch_end = bool(re.match(r"^([1-7](?:$|\s|[^\d\.])|参考文献|致\s*谢)", nxt_first)) or pno == total
            if not is_ch_end:
                avail_cm = (safe_bottom - max_y) * PT_TO_CM
                add_issue(
                    pno,
                    "large_blank",
                    f"非章末大留白 max_y={max_y:.0f}pt (剩余 {avail_cm:.1f}cm), {nxt_detail}",
                    "WARN",
                )
            elif is_ch_end and pno < total and max_y < 240:
                add_issue(
                    pno,
                    "chapter_tiny_tail",
                    f"章末极短孤尾页 max_y={max_y:.0f}pt (仅1-5行，剩余 {(safe_bottom - max_y)*PT_TO_CM:.1f}cm)",
                    "WARN",
                )

        # 3.9 正文行距检查（使用行中心 yc 消除中英混排字形顶边 1.1pt 抖动）
        if body_start_pdf and pno >= body_start_pdf:
            ys = [
                (r["y0"] + r["y1"]) / 2.0
                for r in body
                if 11.7 <= r["fonts"][0][1] <= 12.3
                and len(r["text"]) > 18
                and not any("SimHei" in f[0] for f in r["fonts"])
            ]
            if len(ys) >= 4:
                u = sorted(set(round(v, 1) for v in ys))
                gaps = [round(b - a, 1) for a, b in zip(u, u[1:]) if 16 < b - a < 28]
                if gaps:
                    med = statistics.median(gaps)
                    if abs(med - 22.0) > 0.9:
                        add_issue(pno, "body_pitch", f"正文行距偏差 med={med:.1f}pt (期望 22.0pt)", "WARN")

    doc.close()
    return {
        "pdf": pdf_path,
        "page_count": total,
        "toc_pages": toc_pages,
        "body_start_pdf": body_start_pdf,
        "toc_entry_count": len(toc_entries),
        "toc_mismatch_count": len(toc_mismatches),
        "summary_counts": dict(summary_counts),
        "per_page_issues": dict(sorted(per_page_issues.items())),
    }


def write_report(res, report_path):
    lines = [
        "# 论文终稿逐页版式审计报告",
        "",
        f"- 目标 PDF：`{res['pdf']}`",
        f"- 总页数：`{res['page_count']}`（目录页：`{res['toc_pages']}`，正文起始 PDF 页：`{res['body_start_pdf']}`）",
        f"- 目录条目校验：`{res['toc_entry_count']}` 条，页码不匹配 `{res['toc_mismatch_count']}` 条",
        f"- 存在任意问题页数：`{len(res['per_page_issues'])}`",
        "",
        "## 问题类型汇总",
        "",
        "| 类型 | 数量 |",
        "| :--- | ---: |",
    ]
    if res["summary_counts"]:
        for k, v in sorted(res["summary_counts"].items(), key=lambda x: -x[1]):
            lines.append(f"| `{k}` | {v} |")
    else:
        lines.append("| 无问题 | 0 |")

    lines += ["", "## 逐页问题明细", ""]
    if not res["per_page_issues"]:
        lines.append("全部页面零告警。")
    else:
        for pno, items in res["per_page_issues"].items():
            # 过滤掉纯全局重复项便于阅读时，仍在每页列全
            desc = "；".join(f"[{x['severity']}]{x['kind']}: {x['detail']}" for x in items)
            lines.append(f"- **P{pno:03d}**：{desc}")

    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, "w", encoding="utf-8") as fp:
        fp.write("\n".join(lines) + "\n")


def render_pages(pdf_path, out_dir, page_list, dpi=150):
    os.makedirs(out_dir, exist_ok=True)
    doc = pymupdf.open(pdf_path)
    mat = pymupdf.Matrix(dpi / 72.0, dpi / 72.0)
    for pno in page_list:
        pix = doc[pno - 1].get_pixmap(matrix=mat, alpha=False)
        pix.save(os.path.join(out_dir, f"p{pno:03d}.png"))
    doc.close()
    print(f"Rendered {len(page_list)} pages to {out_dir}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", default=DEFAULT_PDF)
    ap.add_argument("--spec", default=DEFAULT_SPEC)
    ap.add_argument("--report", default=DEFAULT_REPORT)
    ap.add_argument("--pages", default="")
    ap.add_argument("--render-pages", default="")
    ap.add_argument("--render-issues", action="store_true")
    ap.add_argument("--render-dir", default=DEFAULT_RENDER_DIR)
    ap.add_argument("--dpi", type=int, default=150)
    args = ap.parse_args()

    res = audit(args.pdf, args.spec)
    write_report(res, args.report)

    print(f"Pages: {res['page_count']} | Body start: P{res['body_start_pdf']} | TOC: {res['toc_entry_count']} (mismatch: {res['toc_mismatch_count']})")
    print("Summary:", json.dumps(res["summary_counts"], ensure_ascii=False))

    filter_set = set(parse_page_range(args.pages, res["page_count"])) if args.pages else None
    shown = 0
    for pno, items in res["per_page_issues"].items():
        if filter_set is not None and pno not in filter_set:
            continue
        non_global = [x for x in items if x["kind"] not in ("header_offset", "footer_offset", "caption_not_bold", "table_outer_vborder")]
        target = items if filter_set is not None else non_global
        if target:
            print(f"  P{pno:03d}: " + " | ".join(f"{x['kind']}({x['detail']})" for x in target))
            shown += 1
    if not filter_set:
        print(f"Non-global issue pages: {shown} | Full report: {args.report}")

    if args.render_pages:
        plist = parse_page_range(args.render_pages, res["page_count"])
        render_pages(args.pdf, args.render_dir, plist, args.dpi)
    elif args.render_issues:
        plist = sorted(res["per_page_issues"].keys())
        render_pages(args.pdf, args.render_dir, plist, args.dpi)


if __name__ == "__main__":
    main()
