import { describe, expect, it } from "vitest";
import type { LayoutNode } from "@/protocol/types";
import { LayoutTree, MIN_SHARE } from "./layoutTree";

function assertUnitInvariants(node: LayoutNode) {
  expect(node.x).toBeCloseTo(0, 6);
  expect(node.y).toBeCloseTo(0, 6);
  expect(node.w).toBeCloseTo(1, 6);
  expect(node.h).toBeCloseTo(1, 6);

  const rects = Object.values(LayoutTree.fractions(node));
  const totalArea = rects.reduce((acc, r) => acc + r.w * r.h, 0);
  expect(totalArea).toBeCloseTo(1, 6);
  for (const r of rects) {
    expect(r.w).toBeGreaterThanOrEqual(0);
    expect(r.h).toBeGreaterThanOrEqual(0);
    expect(r.x).toBeGreaterThanOrEqual(-1e-9);
    expect(r.y).toBeGreaterThanOrEqual(-1e-9);
    expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-6);
    expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-6);
  }
}

describe("workbench/layoutTree", () => {
  it("builds single leaf and maintains unit canvas invariants", () => {
    const tree = LayoutTree.single("a");
    expect(tree).toEqual({ type: "leaf", session: "a", w: 1, h: 1, x: 0, y: 0 });
    expect(LayoutTree.leafOrder(tree)).toEqual(["a"]);
    assertUnitInvariants(tree);
  });

  it("inserts panes splitting largest leaf along longer edge (legacy 160x48 aspect)", () => {
    const t1 = LayoutTree.single("a");
    const t2 = LayoutTree.insert("b", t1);
    expect(t2.type).toBe("hsplit");
    expect(LayoutTree.leafOrder(t2)).toEqual(["a", "b"]);
    const f2 = LayoutTree.fractions(t2);
    expect(f2.a.w).toBeCloseTo(0.5, 6);
    expect(f2.b.w).toBeCloseTo(0.5, 6);
    expect(f2.b.x).toBeCloseTo(0.5, 6);
    assertUnitInvariants(t2);

    const t3 = LayoutTree.insert("c", t2);
    expect(LayoutTree.leafOrder(t3)).toEqual(["a", "c", "b"]);
    expect(t3.type).toBe("hsplit"); // flattened same-axis hsplit
    if (t3.type !== "leaf") {
      expect(t3.children.length).toBe(3);
    }
    assertUnitInvariants(t3);
  });

  it("removes leaves, dissolves single-child containers, and returns null on last leaf", () => {
    const t2 = LayoutTree.insert("b", LayoutTree.single("a"));
    const onlyB = LayoutTree.remove("a", t2);
    expect(onlyB).toEqual({ type: "leaf", session: "b", w: 1, h: 1, x: 0, y: 0 });
    expect(LayoutTree.remove("b", onlyB!)).toBeNull();
    expect(LayoutTree.remove("missing", t2)).toEqual(t2);
  });

  it("swaps leaf ids without altering geometry", () => {
    const t2 = LayoutTree.insert("b", LayoutTree.single("a"));
    const swapped = LayoutTree.swap("a", "b", t2);
    expect(LayoutTree.leafOrder(swapped)).toEqual(["b", "a"]);
    const before = LayoutTree.fractions(t2);
    const after = LayoutTree.fractions(swapped);
    expect(after.b).toEqual(before.a);
    expect(after.a).toEqual(before.b);
  });

  it("resizes split divider and clamps to minShare = 0.02", () => {
    const t2 = LayoutTree.insert("b", LayoutTree.single("a"));
    const grown = LayoutTree.resizeSplit(t2, [], 0, 0.2);
    const fGrown = LayoutTree.fractions(grown);
    expect(fGrown.a.w).toBeCloseTo(0.7, 6);
    expect(fGrown.b.w).toBeCloseTo(0.3, 6);
    assertUnitInvariants(grown);

    const clampedLow = LayoutTree.resizeSplit(t2, [], 0, -0.9);
    const fLow = LayoutTree.fractions(clampedLow);
    expect(fLow.a.w).toBeCloseTo(MIN_SHARE, 6);
    expect(fLow.b.w).toBeCloseTo(1 - MIN_SHARE, 6);
    assertUnitInvariants(clampedLow);

    const clampedHigh = LayoutTree.resizeSplit(t2, [], 0, 0.99);
    const fHigh = LayoutTree.fractions(clampedHigh);
    expect(fHigh.b.w).toBeCloseTo(MIN_SHARE, 6);
    expect(fHigh.a.w).toBeCloseTo(1 - MIN_SHARE, 6);
    assertUnitInvariants(clampedHigh);
  });

  it("heals legacy cell-coordinate trees via resized()", () => {
    const legacy: LayoutNode = {
      type: "hsplit",
      w: 160,
      h: 48,
      x: 0,
      y: 0,
      children: [
        { type: "leaf", session: "a", w: 100, h: 48, x: 0, y: 0 },
        { type: "leaf", session: "b", w: 60, h: 48, x: 100, y: 0 },
      ],
    };
    const norm = LayoutTree.resized(legacy);
    const f = LayoutTree.fractions(norm);
    expect(f.a.w).toBeCloseTo(100 / 160, 6);
    expect(f.b.w).toBeCloseTo(60 / 160, 6);
    assertUnitInvariants(norm);
  });

  it("supports tiledPreset, docking, reordering, and neighbor wrapping", () => {
    const grid = LayoutTree.tiledPreset(["a", "b", "c", "d"])!;
    expect(LayoutTree.leafOrder(grid)).toEqual(["a", "b", "c", "d"]);
    assertUnitInvariants(grid);

    expect(LayoutTree.neighbor("a", true, grid)).toBe("d");
    expect(LayoutTree.neighbor("d", false, grid)).toBe("a");

    const docked = LayoutTree.docking("d", "a", false, true, grid)!;
    assertUnitInvariants(docked);
    expect(LayoutTree.leafOrder(docked)).toContain("d");

    const reordered = LayoutTree.reordering(["d", "c", "b", "a"], grid);
    expect(LayoutTree.leafOrder(reordered)).toEqual(["d", "c", "b", "a"]);
    assertUnitInvariants(reordered);
  });

  it("computes dividers on 2-pane and 3-pane nested trees", () => {
    const t2 = LayoutTree.insert("b", LayoutTree.single("a"));
    const d2 = LayoutTree.dividers(t2);
    expect(d2).toHaveLength(1);
    expect(d2[0]).toEqual({
      id: "|0",
      path: [],
      index: 0,
      vertical: true,
      position: 0.5,
      span: [0, 1],
    });

    const nested: LayoutNode = {
      type: "hsplit",
      w: 1,
      h: 1,
      x: 0,
      y: 0,
      children: [
        { type: "leaf", session: "a", w: 0.5, h: 1, x: 0, y: 0 },
        {
          type: "vsplit",
          w: 0.5,
          h: 1,
          x: 0.5,
          y: 0,
          children: [
            { type: "leaf", session: "b", w: 0.5, h: 0.5, x: 0.5, y: 0 },
            { type: "leaf", session: "c", w: 0.5, h: 0.5, x: 0.5, y: 0.5 },
          ],
        },
      ],
    };
    const dn = LayoutTree.dividers(nested);
    expect(dn).toHaveLength(2);
    expect(dn[0].id).toBe("|0");
    expect(dn[0].vertical).toBe(true);
    expect(dn[0].position).toBeCloseTo(0.5, 6);
    expect(dn[1].id).toBe("1|0");
    expect(dn[1].vertical).toBe(false);
    expect(dn[1].position).toBeCloseTo(0.5, 6);
    expect(dn[1].span[0]).toBeCloseTo(0.5, 6);
    expect(dn[1].span[1]).toBeCloseTo(1, 6);
  });

  it("moves and equalizes dividers while clamping to minShare", () => {
    const t2 = LayoutTree.insert("b", LayoutTree.single("a"));
    const moved = LayoutTree.movingDivider([], 0, 0.2, t2, 0.12);
    const fm = LayoutTree.fractions(moved);
    expect(fm.a.w).toBeCloseTo(0.7, 6);
    expect(fm.b.w).toBeCloseTo(0.3, 6);
    assertUnitInvariants(moved);

    const clamped = LayoutTree.movingDivider([], 0, -0.95, t2, 0.12);
    const fc = LayoutTree.fractions(clamped);
    expect(fc.a.w).toBeCloseTo(0.12, 6);
    expect(fc.b.w).toBeCloseTo(0.88, 6);
    assertUnitInvariants(clamped);

    const eq = LayoutTree.equalizeDivider([], 0, moved);
    const fe = LayoutTree.fractions(eq);
    expect(fe.a.w).toBeCloseTo(0.5, 6);
    expect(fe.b.w).toBeCloseTo(0.5, 6);
    assertUnitInvariants(eq);
  });

  it("computes pixel-snapped paneFrames with inner gaps only and zero outer margin", () => {
    const single = LayoutTree.paneFrames(LayoutTree.single("a"), 1000, 600, 10);
    expect(single.a).toEqual({ x: 0, y: 0, width: 1000, height: 600 });

    const two = LayoutTree.paneFrames(
      LayoutTree.insert("b", LayoutTree.single("a")),
      1000,
      600,
      10,
    );
    expect(two.a.x).toBe(0);
    expect(two.a.y).toBe(0);
    expect(two.a.height).toBe(600);
    expect(two.b.x + two.b.width).toBe(1000);
    expect(two.b.x - (two.a.x + two.a.width)).toBe(10);

    const three = LayoutTree.paneFrames(
      {
        type: "hsplit",
        w: 1,
        h: 1,
        x: 0,
        y: 0,
        children: [
          { type: "leaf", session: "a", w: 0.5, h: 1, x: 0, y: 0 },
          {
            type: "vsplit",
            w: 0.5,
            h: 1,
            x: 0.5,
            y: 0,
            children: [
              { type: "leaf", session: "b", w: 0.5, h: 0.5, x: 0.5, y: 0 },
              { type: "leaf", session: "c", w: 0.5, h: 0.5, x: 0.5, y: 0.5 },
            ],
          },
        ],
      },
      1000,
      600,
      10,
    );
    expect(three.a.x).toBe(0);
    expect(three.b.y).toBe(0);
    expect(three.c.y + three.c.height).toBe(600);
    expect(three.c.y - (three.b.y + three.b.height)).toBe(10);
    expect(three.b.x - (three.a.x + three.a.width)).toBe(10);
  });

  it("classifies drop zones, computes highlight rects, and applies swap/dock", () => {
    const rect = { x: 100, y: 50, width: 400, height: 200 };
    expect(LayoutTree.classifyDropZone({ x: 300, y: 150 }, rect)).toBe("center");
    expect(LayoutTree.classifyDropZone({ x: 120, y: 150 }, rect)).toBe("left");
    expect(LayoutTree.classifyDropZone({ x: 480, y: 150 }, rect)).toBe("right");
    expect(LayoutTree.classifyDropZone({ x: 300, y: 60 }, rect)).toBe("top");
    expect(LayoutTree.classifyDropZone({ x: 300, y: 240 }, rect)).toBe("bottom");

    expect(LayoutTree.edgeDropZone({ x: 290, y: 145 }, rect)).toBe("left");
    expect(LayoutTree.dropHighlightRect("bottom", rect)).toEqual({
      x: 100,
      y: 150,
      width: 400,
      height: 100,
    });
    expect(LayoutTree.dropHighlightRect("center", rect)).toEqual(rect);

    const t2 = LayoutTree.insert("b", LayoutTree.single("a"));
    const swapped = LayoutTree.applyDropZone("center", "a", "b", t2)!;
    expect(LayoutTree.leafOrder(swapped)).toEqual(["b", "a"]);

    const docked = LayoutTree.applyDropZone("bottom", "a", "b", t2)!;
    expect(docked.type).toBe("vsplit");
    expect(LayoutTree.leafOrder(docked)).toEqual(["b", "a"]);
    assertUnitInvariants(docked);
  });

  it("reconciles palo and doc leaves and computes focusAfterClosing", () => {
    const tree: LayoutNode = {
      type: "hsplit",
      w: 1,
      h: 1,
      x: 0,
      y: 0,
      children: [
        { type: "leaf", session: "a", w: 0.4, h: 1, x: 0, y: 0 },
        { type: "leaf", session: "removed", w: 0.2, h: 1, x: 0.4, y: 0 },
        { type: "leaf", session: "palo", w: 0.2, h: 1, x: 0.6, y: 0 },
        { type: "leaf", session: "doc:artifact:art-1", w: 0.2, h: 1, x: 0.8, y: 0 },
      ],
    };
    const rec = LayoutTree.reconciled(tree, ["a", "added"])!;
    const ids = LayoutTree.leafOrder(rec);
    expect(ids).toContain("a");
    expect(ids).toContain("added");
    expect(ids).toContain("palo");
    expect(ids).toContain("doc:artifact:art-1");
    expect(ids).not.toContain("removed");
    assertUnitInvariants(rec);

    expect(LayoutTree.focusAfterClosing("a", rec)).toBe(ids[ids.indexOf("a") + 1]);
    expect(LayoutTree.focusAfterClosing(ids[ids.length - 1], rec)).toBe(
      ids[ids.length - 2],
    );
    expect(LayoutTree.focusAfterClosing("a", LayoutTree.single("a"))).toBeNull();
  });
});
