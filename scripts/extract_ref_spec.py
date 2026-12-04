# -*- coding: utf-8 -*-
"""从参考论文 PDF 精确提取版式规格，输出 thesis/ref_layout_spec.json。"""
import json
import os
import re
import statistics
import sys

import pymupdf

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF_PDF = r"C:\Users\11385\Desktop\(修改)223020684_何欣庭_初稿6次(1).pdf"
OUT_JSON = os.path.join(ROOT, "thesis", "ref_layout_spec.json")

PT_TO_CM = 2.54 / 72.0


def extract_lines(page):
    rows = []
    imgs = []
    for b in page.get_text("dict")["blocks"]:
        if b["type"] == 1:
            imgs.append([round(v, 2) for v in b["bbox"]])
        elif b["type"] == 0:
            for l in b.get("lines", []):
                sp = [s for s in l["spans"] if s["text"].strip()]
                if not sp:
                    continue
                t = "".join(s["text"] for s in sp).strip()
                x0 = min(s["bbox"][0] for s in sp)
                y0 = min(s["bbox"][1] for s in sp)
                x1 = max(s["bbox"][2] for s in sp)
                y1 = max(s["bbox"][3] for s in sp)
                spans = [
                    {
                        "text": s["text"],
                        "font": s["font"].split("+")[-1],
                        "size": round(s["size"], 2),
                        "flags": s["flags"],
                        "x0": round(s["bbox"][0], 2),
                        "y0": round(s["bbox"][1], 2),
                        "x1": round(s["bbox"][2], 2),
                        "y1": round(s["bbox"][3], 2),
                    }
                    for s in sp
                ]
                rows.append(
                    {
                        "text": t,
                        "x0": round(x0, 2),
                        "y0": round(y0, 2),
                        "x1": round(x1, 2),
                        "y1": round(y1, 2),
                        "spans": spans,
                    }
                )
    rows.sort(key=lambda r: (r["y0"], r["x0"]))
    return rows, imgs


def main():
    doc = pymupdf.open(REF_PDF)
    p0 = doc[0]
    pw, ph = round(p0.rect.width, 2), round(p0.rect.height, 2)

    # 页眉、页脚、正文框
    hdr_cx, hdr_y0, hdr_sizes = [], [], []
    ftr_cx, ftr_y0, ftr_sizes = [], [], []
    body_x0, body_x1, body_y0, body_y1 = [], [], [], []
    body_pitches, code_pitches, toc_pitches, ref_pitches = [], [], [], []
    tbl_widths, tbl_x0s, tbl_x1s, tbl_row_hs = [], [], [], []
    hdr_rule = []

    for i in range(doc.page_count):
        page = doc[i]
        pno = i + 1
        rows, imgs = extract_lines(page)

        if pno == 9:
            for d in page.get_drawings():
                r = d["rect"]
                if r.y0 < 90 and r.width > 200:
                    hdr_rule.append(
                        {
                            "x0": round(r.x0, 2),
                            "y0": round(r.y0, 2),
                            "x1": round(r.x1, 2),
                            "y1": round(r.y1, 2),
                            "thickness_pt": round(r.height, 2),
                        }
                    )

        content = []
        for r in rows:
            if r["y0"] < 78 and "成都锦城学院" in r["text"]:
                hdr_cx.append((r["x0"] + r["x1"]) / 2.0)
                hdr_y0.append(r["y0"])
                hdr_sizes.append(r["spans"][0]["size"])
            elif r["y0"] > 750 and (r["text"].isdigit() or re.match(r"^[IVXLCDM]+$", r["text"])):
                ftr_cx.append((r["x0"] + r["x1"]) / 2.0)
                ftr_y0.append(r["y0"])
                ftr_sizes.append(r["spans"][0]["size"])
            else:
                content.append(r)

        if 6 <= pno <= 8:
            ys = [r["y0"] for r in content if "...." in r["text"]]
            gaps = [round(b - a, 2) for a, b in zip(ys, ys[1:]) if 10 < b - a < 30]
            toc_pitches.extend(gaps)

        if pno >= 9:
            ys, cys = [], []
            for r in content:
                sz = r["spans"][0]["size"]
                ft = r["spans"][0]["font"]
                if 11.7 <= sz <= 12.3 and len(r["text"]) > 18 and "SimHei" not in ft:
                    body_x0.append(r["x0"])
                    body_x1.append(r["x1"])
                    ys.append(r["y0"])
                elif "Italic" in ft and 10.0 <= sz <= 11.0:
                    cys.append(r["y0"])
            if ys:
                u = sorted(set(round(v, 1) for v in ys))
                body_pitches.extend([round(b - a, 2) for a, b in zip(u, u[1:]) if 15 < b - a < 28])
            if cys:
                u = sorted(set(round(v, 1) for v in cys))
                code_pitches.extend([round(b - a, 2) for a, b in zip(u, u[1:]) if 15 < b - a < 26])
            max_y = max([r["y1"] for r in content] + [im[3] for im in imgs] + [0])
            min_y = min([r["y0"] for r in content] + [im[1] for im in imgs] + [999])
            if max_y > 0:
                body_y0.append(min_y)
                body_y1.append(max_y)

        # 参考文献行距 (P114-115)
        if pno in (114, 115):
            ys = [r["y0"] for r in content if 10.0 <= r["spans"][0]["size"] <= 11.0]
            ref_pitches.extend([round(b - a, 2) for a, b in zip(ys, ys[1:]) if 15 < b - a < 28])

        # 表格边界 (P39-44)
        if 39 <= pno <= 44:
            xs0, xs1, h_ys = [], [], []
            for d in page.get_drawings():
                r = d["rect"]
                if 90 < r.y0 < 755 and r.width > 30 and r.height < 3:
                    xs0.append(r.x0)
                    xs1.append(r.x1)
                    h_ys.append(round(r.y0, 1))
            if xs0:
                x0_min, x1_max = min(xs0), max(xs1)
                tbl_x0s.append(x0_min)
                tbl_x1s.append(x1_max)
                tbl_widths.append(x1_max - x0_min)
                uy = sorted(set(h_ys))
                tbl_row_hs.extend([round(b - a, 1) for a, b in zip(uy, uy[1:]) if 15 < b - a < 50])

    # 前置页关键坐标样本
    front = {}
    for pno in (1, 2, 3, 4, 5, 6):
        rows, _ = extract_lines(doc[pno - 1])
        front[f"p{pno:03d}"] = [
            {
                "text": r["text"][:40],
                "x0": r["x0"],
                "y0": r["y0"],
                "x1": r["x1"],
                "y1": r["y1"],
                "font": r["spans"][0]["font"],
                "size": r["spans"][0]["size"],
            }
            for r in rows
        ]

    # 表格边框特征（检验左右外框线）
    p39 = doc[38]
    v_xs = sorted(
        set(
            round(d["rect"].x0, 1)
            for d in p39.get_drawings()
            if 90 < d["rect"].y0 < 755 and d["rect"].height > 15 and d["rect"].width < 3
        )
    )
    h_x0 = round(min(d["rect"].x0 for d in p39.get_drawings() if 90 < d["rect"].y0 < 755 and d["rect"].width > 30 and d["rect"].height < 3), 1)
    h_x1 = round(max(d["rect"].x1 for d in p39.get_drawings() if 90 < d["rect"].y0 < 755 and d["rect"].width > 30 and d["rect"].height < 3), 1)

    spec = {
        "source_pdf": REF_PDF,
        "page_count": doc.page_count,
        "page_size_pt": {"width": pw, "height": ph},
        "margins_pt": {
            "left": round(min(body_x0), 2),
            "right": round(pw - statistics.median(body_x1), 2),
            "top_content_min_y": round(min(body_y0), 2),
            "bottom_content_max_y": round(max(body_y1), 2),
            "bottom_content_p95_y": round(sorted(body_y1)[int(len(body_y1) * 0.95)], 2),
            "body_center_x": round((min(body_x0) + statistics.median(body_x1)) / 2.0, 2),
        },
        "margins_cm": {
            "left": round(min(body_x0) * PT_TO_CM, 2),
            "right": round((pw - statistics.median(body_x1)) * PT_TO_CM, 2),
        },
        "header": {
            "text": "成都锦城学院毕业论文（设计）",
            "font": "STXingkai",
            "size_pt": round(statistics.median(hdr_sizes), 2),
            "y0_pt": round(statistics.median(hdr_y0), 2),
            "center_x_pt": round(statistics.median(hdr_cx), 2),
            "rule_drawings": hdr_rule,
            "rule_style": "thinThickSmallGap",
        },
        "footer": {
            "font": "TimesNewRomanPSMT",
            "size_pt": round(statistics.median(ftr_sizes), 2),
            "y0_pt": round(statistics.median(ftr_y0), 2),
            "center_x_pt": round(statistics.median(ftr_cx), 2),
        },
        "typography": {
            "body_pitch_pt": round(statistics.median(body_pitches), 2),
            "code_pitch_pt": round(statistics.median(code_pitches), 2),
            "toc_pitch_pt": round(statistics.median(toc_pitches), 2),
            "ref_pitch_pt": round(statistics.median(ref_pitches), 2),
            "caption_bold": True,
            "caption_size_pt": 10.5,
        },
        "table": {
            "x0_pt": round(statistics.median(tbl_x0s), 2),
            "x1_pt": round(statistics.median(tbl_x1s), 2),
            "width_pt": round(statistics.median(tbl_widths), 2),
            "width_cm": round(statistics.median(tbl_widths) * PT_TO_CM, 2),
            "single_row_height_pt": round(statistics.median([h for h in tbl_row_hs if h < 28]), 2),
            "has_outer_left_border": any(abs(vx - h_x0) < 2.0 for vx in v_xs),
            "has_outer_right_border": any(abs(vx - h_x1) < 2.0 for vx in v_xs),
            "inner_v_line_xs": v_xs,
            "h_line_span_x": [h_x0, h_x1],
        },
        "front_matter_samples": front,
    }

    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as fp:
        json.dump(spec, fp, ensure_ascii=False, indent=2)
    doc.close()
    print("Saved:", OUT_JSON)
    print(json.dumps({k: v for k, v in spec.items() if k != "front_matter_samples"}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
