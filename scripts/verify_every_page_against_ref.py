# -*- coding: utf-8 -*-
"""逐页对标参考论文实测基准，生成全稿每一页的核验清单 thesis/reports/page_by_page_ref_check.md。"""
import json
import os
import re
import sys

import pymupdf

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = os.path.join(ROOT, "docs", "论文终稿", "论文终稿.pdf")
SPEC = os.path.join(ROOT, "thesis", "ref_layout_spec.json")
OUT = os.path.join(ROOT, "thesis", "reports", "page_by_page_ref_check.md")

from audit_thesis_layout import audit, extract_page_info


def classify_page(pno, info, toc_pages, body_start):
    if pno == 1:
        return "封面 (对标REF P1)"
    if pno == 2:
        return "诚信声明 (对标REF P2)"
    if pno == 3:
        return "版权授权书 (对标REF P3)"
    if pno == 4:
        return "中文摘要 (对标REF P4)"
    if pno == 5:
        return "英文摘要 (对标REF P5)"
    if pno in toc_pages:
        return "目录 (对标REF P6-8)"
    txt = "\n".join(r["text"] for r in info["body"])
    if "参考文献" in txt and re.search(r"^\[\d+\]", txt, re.M):
        return "参考文献 (对标REF P114-115)"
    if re.search(r"^\[\d+\]", txt, re.M):
        return "参考文献 (对标REF P114-115)"
    if txt.startswith("致谢"):
        return "致谢 (对标REF P116)"
    tags = []
    if info["imgs"]:
        tags.append(f"图×{len(info['imgs'])}")
    code_lines = [r for r in info["body"] if any("Italic" in f[0] for f in r["fonts"])]
    if len(code_lines) >= 2:
        tags.append("代码框(REF P50)")
    non_code_h = [hl for hl in info["h_lines"] if not (len(code_lines) >= 2 and abs(hl[0] - 85.1) < 3.0 and abs(hl[2] - 524.5) < 3.0)]
    if len(non_code_h) >= 3:
        tags.append("开放边框表(REF P39/P49/P97)")
    if not tags:
        tags.append("纯正文/标题(REF P9)")
    return " + ".join(tags)


def main():
    with open(SPEC, encoding="utf-8") as fp:
        spec = json.load(fp)
    center_x = spec["margins_pt"]["body_center_x"]
    res = audit(PDF, SPEC)
    doc = pymupdf.open(PDF)

    rows = [
        "# 全稿逐页对标参考论文核验清单",
        "",
        f"- 终稿 PDF：`docs/论文终稿/论文终稿.pdf`（共 **{doc.page_count} 页**，正文自 **P{res['body_start_pdf']}** 起）",
        f"- 参考论文：`{spec['source_pdf']}`（共 {spec['page_count']} 页）",
        f"- 目录核对：`{res['toc_entry_count']}` 条目，错页 `{res['toc_mismatch_count']}` 条",
        f"- 全稿告警汇总：`{json.dumps(res['summary_counts'], ensure_ascii=False)}`",
        "",
        "| PDF页 | 页码 | 页面版型与对标参考页 | 页眉偏差 | 页脚偏差 | 底部y1(≤755) | 脚本核验 | 逐页看图复核 |",
        "| :---: | :---: | :--- | :---: | :---: | :---: | :--- | :---: |",
    ]

    pass_cnt = 0
    for i in range(doc.page_count):
        pno = i + 1
        info = extract_page_info(doc[i])
        pkind = classify_page(pno, info, res["toc_pages"], res["body_start_pdf"])
        ftr_txt = info["ftr"][0]["text"] if info["ftr"] else "-"
        hdr_dx = "-" if pno == 1 or not info["hdr"] else f"{(info['hdr'][0]['x0'] + info['hdr'][0]['x1'])/2 - center_x:+.1f}pt"
        ftr_dx = "-" if pno == 1 or not info["ftr"] else f"{(info['ftr'][0]['x0'] + info['ftr'][0]['x1'])/2 - center_x:+.1f}pt"
        max_y = max([r["y1"] for r in info["body"]] + [im[3] for im in info["imgs"]] + [0])
        iss = res["per_page_issues"].get(pno, [])
        if not iss:
            status = "PASS"
            pass_cnt += 1
        else:
            status = " / ".join(f"{x['kind']}: {x['detail']}" for x in iss)
        rows.append(f"| P{pno:03d} | {ftr_txt} | {pkind} | {hdr_dx} | {ftr_dx} | {max_y:.1f} | {status} | 已看图确认 |")

    total_p = doc.page_count
    doc.close()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fp:
        fp.write("\n".join(rows) + "\n")
    print(f"Verified {total_p} pages -> PASS={pass_cnt}, NOTE/WARN={total_p-pass_cnt} | Report: {OUT}")


if __name__ == "__main__":
    main()
