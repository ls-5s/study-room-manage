"""Render the current thesis specs without running the legacy spec builder.

Run from the repository root: python thesis/figures/render_sync.py
Only thesis/figures/png is written. specs.json is the editable source.
"""
from pathlib import Path
import importlib.util
import json
import math
import sys

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
spec = importlib.util.spec_from_file_location("thesis_renderer", ROOT / "scripts/render_diagrams.py")
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)


def overview(item, target):
    """Domain panels show all application entities; detailed foreign keys stay in local ERs."""
    image, draw = renderer.new_canvas(item["w"], item["h"])
    for panel in item["panels"]:
        x1, y1, x2, y2 = panel["bounds"]
        draw.rounded_rectangle((x1, y1, x2, y2), radius=12, outline=(110, 110, 110), width=2)
        draw.text((x1 + 26, y1 + 18), panel["title"], font=renderer.font(25, True), fill=renderer.INK)
    positions = {node["id"]: node for node in item["entities"]}
    for relation in item["relations"]:
        source, destination = positions[relation["from"]], positions[relation["to"]]
        rx, ry = relation["x"], relation["y"]
        for entity in (source, destination):
            sx, sy = renderer.box_edge(entity["x"], entity["y"], 240, 80, rx, ry)
            ex, ey = renderer.diamond_edge(rx, ry, 130, 64, entity["x"], entity["y"])
            draw.line((sx, sy, ex, ey), fill=renderer.LINE, width=2)
        renderer.diamond(draw, rx, ry, 130, 64, relation["label"], size=20)
        for entity, cardinality in ((source, relation["c1"]), (destination, relation["c2"])):
            dx, dy = entity["x"] - rx, entity["y"] - ry
            length = (dx * dx + dy * dy) ** 0.5 or 1
            tx, ty = rx + dx * .55 - dy / length * 22, ry + dy * .55 + dx / length * 22
            renderer.text_center(draw, tx, ty, cardinality, renderer.font(20))
    for node in item["entities"]:
        renderer.box(draw, node["x"], node["y"], 240, 80, node["label"], size=23, bold=True)
    for note in item["notes"]:
        draw.text(tuple(note["at"]), note["text"], font=renderer.font(21), fill=renderer.INK)
    image.save(target)


def activity(item, target):
    """Vertical main path with explicit exception branches and one shared ending."""
    image, draw = renderer.new_canvas(1700, item["height"])
    center = 540
    renderer.box(draw, center, 65, 180, 58, "开始", size=23)
    renderer.arrow(draw, (center, 94), (center, 136))
    previous = 136
    branches = []
    for node in item["steps"]:
        y = node["y"]
        half = 62 if node.get("decision") else 43
        renderer.arrow(draw, (center, previous), (center, y - half))
        if node.get("decision"):
            renderer.diamond(draw, center, y, 480, 124, node["text"], size=23)
            renderer.text_center(draw, center - 38, y + half + 22, "Y", renderer.font(21))
            renderer.arrow(draw, (780, y), (1050, y), label="N", offset=(0, -26))
            renderer.box(draw, 1300, y, 500, 86, node["otherwise"], size=23)
            branches.append(y)
        else:
            renderer.box(draw, center, y, 720, 86, node["text"], size=23)
        previous = y + half
    end = item["height"] - 100
    renderer.arrow(draw, (center, previous), (center, end - 30))
    if branches:
        right = 1610
        for y in branches:
            draw.line((1550, y, right, y), fill=renderer.LINE, width=2)
        draw.line((right, min(branches), right, end + 50, center, end + 50), fill=renderer.LINE, width=2)
        renderer.arrow(draw, (center, end + 50), (center, end + 30))
    renderer.box(draw, center, end, 180, 60, "结束", size=23)
    image.save(target)


def er_overview(item, target):
    """Draw the single relationship overview without duplicating attributes."""
    layout_path = BASE / item["layout_file"]
    layout = json.loads(layout_path.read_text(encoding="utf-8"))
    image, draw = renderer.new_canvas(*layout["canvas"])

    group_fill = (248, 249, 250)
    group_line = (145, 149, 154)
    relation_line = (55, 58, 62)
    ew, eh = layout["entity_size"]
    dw, dh = layout.get("relation_size", [124, 58])
    entities = {node["id"]: node for node in layout["entities"]}

    # Domain panels separate the core business flow from the two AI chains.
    for group in layout["groups"]:
        x1, y1, x2, y2 = group["bounds"]
        draw.rounded_rectangle(
            (x1, y1, x2, y2),
            radius=14,
            fill=group_fill,
            outline=group_line,
            width=2,
        )
        draw.text(
            (x1 + 24, y1 + 15),
            group["title"],
            font=renderer.font(27, True),
            fill=(45, 45, 45),
        )
        if group.get("note"):
            draw.text(
                (x1 + 24, y2 - 38),
                group["note"],
                font=renderer.font(19),
                fill=(80, 83, 88),
            )

    def edge_point(node, tx, ty):
        return renderer.box_edge(node["x"], node["y"], ew, eh, tx, ty)

    def draw_cardinality(x, y, text, tangent_x, tangent_y):
        if not text:
            return
        norm = math.hypot(tangent_x, tangent_y) or 1
        nx, ny = -tangent_y / norm, tangent_x / norm
        f = renderer.font(19, True)
        tw, th = renderer.text_size(draw, text, f)
        px, py = x + nx * 18, y + ny * 18
        draw.rounded_rectangle(
            (px - tw / 2 - 3, py - th / 2 - 1,
             px + tw / 2 + 3, py + th / 2 + 2),
            radius=3,
            fill=(255, 255, 255),
            outline=None,
        )
        renderer.text_center(draw, px, py, text, f)

    # Draw connectors first so node and diamond fills conceal any line ends.
    for rel in layout["relations"]:
        source = entities[rel["from"]]
        destination = entities[rel["to"]]
        route = [tuple(point) for point in rel.get("route", [])]
        if route:
            start = edge_point(source, *route[0])
            end = edge_point(destination, *route[-1])
            points = [start, *route, end]
        else:
            start = edge_point(source, rel["x"], rel["y"])
            end = edge_point(destination, rel["x"], rel["y"])
            points = [start, end]

        for first, second in zip(points, points[1:]):
            draw.line((*first, *second), fill=relation_line, width=2)

        first_dx = points[1][0] - points[0][0]
        first_dy = points[1][1] - points[0][1]
        last_dx = points[-1][0] - points[-2][0]
        last_dy = points[-1][1] - points[-2][1]
        draw_cardinality(
            points[0][0] + first_dx * 0.22,
            points[0][1] + first_dy * 0.22,
            rel.get("c1", ""),
            first_dx,
            first_dy,
        )
        draw_cardinality(
            points[-1][0] - last_dx * 0.22,
            points[-1][1] - last_dy * 0.22,
            rel.get("c2", ""),
            last_dx,
            last_dy,
        )
        renderer.diamond(
            draw, rel["x"], rel["y"], dw, dh, rel["label"], size=19,
        )

    for node in layout["entities"]:
        renderer.box(
            draw, node["x"], node["y"], ew, eh,
            node["label"], size=28, bold=True,
        )

    draw.text(
        (2555, 54),
        "基数说明：1:N 一对多；0..1 表示至多一条",
        font=renderer.font(18),
        fill=(80, 83, 88),
        anchor="ra",
    )
    image.save(target)


def er_reference(item, target):
    """Render the full Chen ER diagram with entity attributes and relationship diamonds."""
    layout_path = BASE / item["layout_file"]
    layout = json.loads(layout_path.read_text(encoding="utf-8"))
    image, draw = renderer.new_canvas(*layout["canvas"])

    relation_line = (46, 46, 46)
    ew, eh = layout["entity_size"]
    dw, dh = layout["relation_size"]
    aw, ah = layout.get("attribute_size", [164, 58])
    positions = {node["id"]: node for node in layout["entities"]}

    def entity_edge(node, tx, ty):
        return renderer.box_edge(node["x"], node["y"], ew, eh, tx, ty)

    def attribute_positions(node):
        attrs = node.get("attrs", [])
        if not attrs:
            return []
        if attrs and isinstance(attrs[0], (list, tuple)):
            return [(entry[0], entry[1], entry[2]) for entry in attrs]
        radius_x, radius_y = node.get("attr_radius", [198, 154])
        start = math.radians(node.get("attr_start", -90))
        return [
            (
                name,
                node["x"] + radius_x * math.cos(start + 2 * math.pi * index / len(attrs)),
                node["y"] + radius_y * math.sin(start + 2 * math.pi * index / len(attrs)),
            )
            for index, name in enumerate(attrs)
        ]

    def cardinality(point, toward, text):
        if not text:
            return
        x, y = point
        tx, ty = toward
        dx, dy = tx - x, ty - y
        norm = math.hypot(dx, dy) or 1
        px = x + dx / norm * 28 - dy / norm * 16
        py = y + dy / norm * 28 + dx / norm * 16
        card_font = renderer.font(20, True)
        tw, th = renderer.text_size(draw, text, card_font)
        draw.rounded_rectangle(
            (px - tw / 2 - 5, py - th / 2 - 2,
             px + tw / 2 + 5, py + th / 2 + 3),
            radius=3,
            fill=(255, 255, 255),
            outline=None,
        )
        renderer.text_center(draw, px, py, text, card_font)

    # Put relationship geometry behind entities and attributes, as in the supplied reference.
    for relation in layout["relations"]:
        source = positions[relation["from"]]
        destination = positions[relation["to"]]
        rx, ry = relation["x"], relation["y"]

        source_point = entity_edge(source, *relation.get("source_via", [[rx, ry]])[0])
        start = source_point
        for waypoint in relation.get("source_via", []):
            draw.line((start[0], start[1], waypoint[0], waypoint[1]), fill=relation_line, width=2)
            start = tuple(waypoint)
        source_diamond = renderer.diamond_edge(rx, ry, dw, dh, *start)
        draw.line((*start, *source_diamond), fill=relation_line, width=2)

        target_point = entity_edge(destination, *relation.get("target_via", [[rx, ry]])[-1])
        diamond_target = renderer.diamond_edge(rx, ry, dw, dh, *target_point)
        draw.line((*diamond_target, *target_point), fill=relation_line, width=2)
        previous = target_point
        for waypoint in reversed(relation.get("target_via", [])):
            draw.line((previous[0], previous[1], waypoint[0], waypoint[1]), fill=relation_line, width=2)
            previous = tuple(waypoint)

        renderer.diamond(draw, rx, ry, dw, dh, relation["label"], size=20)
        cardinality(source_point, (rx, ry), relation.get("c1", ""))
        cardinality(target_point, (rx, ry), relation.get("c2", ""))

    # Attributes are opaque so incidental crossings do not show through their labels.
    for node in layout["entities"]:
        for name, ax, ay in attribute_positions(node):
            sx, sy = entity_edge(node, ax, ay)
            draw.line((sx, sy, ax, ay), fill=relation_line, width=2)
            is_key = name.endswith("*")
            label = name.rstrip("*")
            renderer.ellipse(draw, ax, ay, aw, ah, label, size=20)
            if is_key:
                key_font = renderer.font(20)
                tw = renderer.text_size(draw, label, key_font)[0]
                underline_y = ay + 13
                draw.line((ax - tw / 2, underline_y, ax + tw / 2, underline_y),
                          fill=relation_line, width=2)

    for node in layout["entities"]:
        renderer.box(
            draw,
            node["x"],
            node["y"],
            ew,
            eh,
            node["label"],
            size=25,
            bold=True,
            radius=3,
        )

    image.save(str(target))


def main():
    selected = set(sys.argv[1:])
    output = BASE / "png"
    output.mkdir(exist_ok=True)
    specs = json.loads((BASE / "specs.json").read_text(encoding="utf-8"))
    for item in specs:
        if item.get("skip_render"):
            continue
        if selected and item["file"] not in selected:
            continue
        target = output / item["file"]
        kind = item["kind"]
        if item.get("layout_file") and item.get("render_mode") == "chen":
            er_reference(item, target)
        elif item.get("layout_file"):
            er_overview(item, target)
        elif kind == "function_tree":
            from render_function_tree import render
            render(item, target)
        elif kind == "overview":
            overview(item, target)
        elif kind == "activity":
            activity(item, target)
        elif kind == "usecase":
            if "main" in item:
                renderer.draw_usecase_include(item, str(target))
            else:
                renderer.draw_usecase(item, str(target))
        else:
            method = {"tree": "draw_tree", "structure": "draw_structure", "arch": "draw_structure",
                      "er": "draw_er", "er_full": "draw_er_full", "attr": "draw_attr",
                      "sequence": "draw_sequence", "state": "draw_state"}[kind]
            getattr(renderer, method)(item, str(target))
        print(item["file"])


if __name__ == "__main__":
    main()
