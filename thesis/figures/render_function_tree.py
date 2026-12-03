"""Render fig4-1 as a three-level monochrome functional decomposition.

The shared specs.json is the editable content source. PNG and SVG have the
same measured geometry; SVG retains editable text. Run from any directory.
"""
from pathlib import Path
import json
import re
from xml.sax.saxutils import escape

from PIL import Image, ImageDraw, ImageFont

BASE = Path(__file__).resolve().parent
FONT = Path("C:/Windows/Fonts/simsun.ttc")
WIDTH, HEIGHT = 2540, 910
SCALE = 2


def vertical_units(label):
    return re.findall(r"AI|CSV|[\s\S]", label)


def render(item, target):
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (WIDTH * SCALE, HEIGHT * SCALE), "white")
    draw = ImageDraw.Draw(image)
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">',
           f'<title>{escape(item["title"])}</title>',
           '<desc>系统、十个功能模块及四十项子功能。连线表示功能包含关系。</desc>',
           f'<rect width="{WIDTH}" height="{HEIGHT}" fill="white"/>',
           '<g fill="white" stroke="black" stroke-width="1.8" stroke-linejoin="miter">']
    text_svg = []
    boxes = []
    texts = []

    def line(points):
        draw.line([(round(x * SCALE), round(y * SCALE)) for x, y in points], fill="black", width=round(1.8 * SCALE))
        svg.append('<polyline points="' + ' '.join(f'{x},{y}' for x, y in points) + '" fill="none"/>')

    def box(x, y, w, h, label, size=28, vertical=False):
        bounds = (x, y, x + w, y + h)
        boxes.append(bounds)
        draw.rectangle(tuple(round(v * SCALE) for v in bounds), fill="white", outline="black", width=round(1.8 * SCALE))
        svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}"/>')
        rows = vertical_units(label) if vertical else [label]
        step = size + 5
        font = ImageFont.truetype(str(FONT), size * SCALE)
        assert step * len(rows) <= h - 12, (label, h)
        for index, row in enumerate(rows):
            cx = x + w / 2
            cy = y + h / 2 + (index - (len(rows) - 1) / 2) * step
            bb = draw.textbbox((0, 0), row, font=font)
            tw, th = (bb[2] - bb[0]) / SCALE, (bb[3] - bb[1]) / SCALE
            assert tw <= w - 8, (row, tw, w)
            tx = cx * SCALE - (bb[0] + bb[2]) / 2
            ty = cy * SCALE - (bb[1] + bb[3]) / 2
            draw.text((round(tx), round(ty)), row, font=font, fill="black")
            text_svg.append(f'<text x="{cx}" y="{cy}" dominant-baseline="central" text-anchor="middle" font-family="SimSun,Songti SC,serif" font-size="{size}" fill="black">{escape(row)}</text>')
            texts.append((cx - tw / 2, cy - th / 2, cx + tw / 2, cy + th / 2))

    groups = item["modules"]
    assert len(groups) == 10
    centers = [145 + 250 * i for i in range(len(groups))]
    root_x = WIDTH / 2
    line([(root_x, 112), (root_x, 170)])
    line([(centers[0], 170), (centers[-1], 170)])
    for cx, module in zip(centers, groups):
        assert len(module["functions"]) == 4
        line([(cx, 170), (cx, 220)])
        line([(cx, 500), (cx, 552)])
        children = [cx + shift for shift in (-87, -29, 29, 87)]
        line([(children[0], 552), (children[-1], 552)])
        for child in children:
            line([(child, 552), (child, 602)])
        box(cx - 32, 220, 64, 280, module["label"], size=28, vertical=True)
        for child, function in zip(children, module["functions"]):
            box(child - 24, 602, 48, 264, function, size=27, vertical=True)
    box(root_x - 298, 38, 596, 74, item["root"], size=35)
    svg.append('</g>')
    svg.extend(text_svg)
    svg.append('</svg>')
    for i, a in enumerate(boxes):
        assert 0 < a[0] < a[2] < WIDTH and 0 < a[1] < a[3] < HEIGHT
        for b in boxes[i + 1:]:
            assert min(a[2], b[2]) <= max(a[0], b[0]) or min(a[3], b[3]) <= max(a[1], b[1]), (a, b)
    image.save(target, dpi=(600, 600))
    vector = target.with_suffix('.svg') if target.parent.name != 'png' else BASE / 'svg' / target.with_suffix('.svg').name
    vector.parent.mkdir(parents=True, exist_ok=True)
    vector.write_text('\n'.join(svg), encoding='utf-8')
    return {"modules": len(groups), "functions": sum(len(g["functions"]) for g in groups),
            "boxes": len(boxes), "png_pixels": list(image.size), "dpi": 600,
            "box_overlap": False, "text_overflow": False,
            "png": str(target), "svg": str(vector)}


if __name__ == '__main__':
    specs = json.loads((BASE / 'specs.json').read_text(encoding='utf-8'))
    item = next(s for s in specs if s['file'] == 'fig4-1.png')
    print(json.dumps(render(item, BASE / 'png' / item['file']), ensure_ascii=False, indent=2))
