import type { LayoutNode } from "@/protocol/types";

/**
 * Port of ios/PaloAllyKit/Sources/PaloAllyKit/Workbench/LayoutTree.swift.
 * Operates directly on exact wire LayoutNode JSON (`type: "leaf" | "hsplit" | "vsplit"`)
 * representing fractional rects on the unit canvas [0, 1] x [0, 1].
 */
export const LEGACY_COLS = 160;
export const LEGACY_ROWS = 48;
export const MIN_SHARE = 0.02;
export const PALO_PANE = "palo";
export const DOC_PREFIX = "doc:";
export const DOC_ARTIFACT_PREFIX = "doc:artifact:";

export function isDocumentLeaf(id: string): boolean {
  return id.startsWith(DOC_PREFIX);
}

export interface RectFraction {
  w: number;
  h: number;
  x: number;
  y: number;
}

export function single(paneId: string): LayoutNode {
  return { type: "leaf", session: paneId, w: 1, h: 1, x: 0, y: 0 };
}

export function resized(node: LayoutNode): LayoutNode {
  return renormalized(canonical(node), 1, 1, 0, 0);
}

/**
 * Converts a legacy absolute-cell tree (root extent > 1.5) to unit fractions.
 */
export function canonical(node: LayoutNode): LayoutNode {
  if (node.w <= 1.5 && node.h <= 1.5) return node;
  const sw = node.w > 0 ? 1 / node.w : 1;
  const sh = node.h > 0 ? 1 / node.h : 1;

  const scale = (n: LayoutNode): LayoutNode => {
    if (n.type === "leaf") {
      return {
        type: "leaf",
        session: n.session,
        w: n.w * sw,
        h: n.h * sh,
        x: n.x * sw,
        y: n.y * sh,
      };
    }
    return {
      type: n.type,
      w: n.w * sw,
      h: n.h * sh,
      x: n.x * sw,
      y: n.y * sh,
      children: n.children.map(scale),
    };
  };

  return renormalized(scale(node), 1, 1, 0, 0);
}

/** Leaf session ids in depth-first order. */
export function leafOrder(node: LayoutNode): string[] {
  if (node.type === "leaf") return [node.session];
  return node.children.flatMap(leafOrder);
}

/** Fractional frame of every leaf keyed by session id. */
export function fractions(node: LayoutNode): Record<string, RectFraction> {
  const out: Record<string, RectFraction> = {};
  const walk = (n: LayoutNode) => {
    if (n.type === "leaf") {
      out[n.session] = { w: n.w, h: n.h, x: n.x, y: n.y };
    } else {
      n.children.forEach(walk);
    }
  };
  walk(canonical(node));
  return out;
}

export function splitting(
  target: string,
  newId: string,
  horizontal: boolean,
  tree: LayoutNode,
  newFirst = false,
): LayoutNode | null {
  const node = canonical(tree);
  const ids = leafOrder(node);
  if (!ids.includes(target) || ids.includes(newId)) return null;

  const isFreshSplit = (n: LayoutNode): boolean => {
    if (horizontal && n.type !== "hsplit") return false;
    if (!horizontal && n.type !== "vsplit") return false;
    if (n.type === "leaf" || n.children.length !== 2) return false;
    const leafIds = n.children
      .filter((c): c is Extract<LayoutNode, { type: "leaf" }> => c.type === "leaf")
      .map((c) => c.session);
    return leafIds.length === 2 && leafIds.includes(newId) && leafIds.includes(target);
  };

  const rebuild = (n: LayoutNode): LayoutNode => {
    if (n.type === "leaf") {
      if (n.session !== target) return n;
      if (horizontal) {
        const half = n.w / 2;
        const a: LayoutNode = {
          type: "leaf",
          session: newFirst ? newId : n.session,
          w: half,
          h: n.h,
          x: n.x,
          y: n.y,
        };
        const b: LayoutNode = {
          type: "leaf",
          session: newFirst ? n.session : newId,
          w: half,
          h: n.h,
          x: n.x + half,
          y: n.y,
        };
        return { type: "hsplit", w: n.w, h: n.h, x: n.x, y: n.y, children: [a, b] };
      }
      const half = n.h / 2;
      const a: LayoutNode = {
        type: "leaf",
        session: newFirst ? newId : n.session,
        w: n.w,
        h: half,
        x: n.x,
        y: n.y,
      };
      const b: LayoutNode = {
        type: "leaf",
        session: newFirst ? n.session : newId,
        w: n.w,
        h: half,
        x: n.x,
        y: n.y + half,
      };
      return { type: "vsplit", w: n.w, h: n.h, x: n.x, y: n.y, children: [a, b] };
    }

    const out: LayoutNode[] = [];
    for (const child of n.children.map(rebuild)) {
      const sameAxis =
        (horizontal && n.type === "hsplit") || (!horizontal && n.type === "vsplit");
      if (sameAxis && isFreshSplit(child) && child.type !== "leaf") {
        out.push(...child.children);
      } else {
        out.push(child);
      }
    }
    return { type: n.type, w: n.w, h: n.h, x: n.x, y: n.y, children: out };
  };

  return renormalized(rebuild(node), 1, 1, 0, 0);
}

function prune(id: string, node: LayoutNode): LayoutNode | null {
  if (node.type === "leaf") {
    return node.session === id ? null : node;
  }
  const kept = node.children
    .map((child) => prune(id, child))
    .filter((child): child is LayoutNode => child !== null);
  if (kept.length === 0) return null;
  if (kept.length === 1) return kept[0];
  return { type: node.type, w: node.w, h: node.h, x: node.x, y: node.y, children: kept };
}

export function remove(paneId: string, tree: LayoutNode): LayoutNode | null {
  const node = canonical(tree);
  const pruned = prune(paneId, node);
  if (!pruned) return null;
  return renormalized(pruned, 1, 1, 0, 0);
}

function largestLeaf(node: LayoutNode): string | null {
  let best: { id: string; area: number } | null = null;
  const walk = (n: LayoutNode) => {
    if (n.type === "leaf") {
      const area = n.w * n.h;
      if (!best || area > best.area) {
        best = { id: n.session, area };
      }
    } else {
      n.children.forEach(walk);
    }
  };
  walk(node);
  return best ? (best as { id: string; area: number }).id : null;
}

function preferHorizontal(id: string, node: LayoutNode): boolean {
  const frame = fractions(node)[id];
  if (!frame) return true;
  return frame.w * LEGACY_COLS >= frame.h * LEGACY_ROWS;
}

export function insert(paneId: string, tree: LayoutNode): LayoutNode {
  const node = canonical(tree);
  const target = largestLeaf(node);
  if (!target) return node;
  return splitting(target, paneId, preferHorizontal(target, node), node) ?? node;
}

export function swap(a: string, b: string, tree: LayoutNode): LayoutNode {
  const rebuild = (n: LayoutNode): LayoutNode => {
    if (n.type === "leaf") {
      if (n.session === a) return { ...n, session: b };
      if (n.session === b) return { ...n, session: a };
      return n;
    }
    return { ...n, children: n.children.map(rebuild) };
  };
  return rebuild(canonical(tree));
}

export function reordering(order: string[], tree: LayoutNode): LayoutNode {
  const node = canonical(tree);
  const current = leafOrder(node);
  const currentSet = new Set(current);
  if (
    order.length !== current.length ||
    order.some((id) => !currentSet.has(id)) ||
    new Set(order).size !== current.length
  ) {
    return node;
  }
  let idx = 0;
  const rebuild = (n: LayoutNode): LayoutNode => {
    if (n.type === "leaf") {
      return { ...n, session: order[idx++] };
    }
    return { ...n, children: n.children.map(rebuild) };
  };
  return rebuild(node);
}

export function neighbor(
  id: string,
  previous: boolean,
  node: LayoutNode,
): string | null {
  const order = leafOrder(node);
  if (order.length <= 1) return null;
  const idx = order.indexOf(id);
  if (idx < 0) return null;
  const n = order.length;
  return order[((idx + (previous ? -1 : 1)) % n + n) % n];
}

export function docking(
  source: string,
  target: string,
  horizontal: boolean,
  before: boolean,
  node: LayoutNode,
): LayoutNode | null {
  if (source === target) return null;
  const without = remove(source, node);
  if (!without) return null;
  if (!leafOrder(without).includes(target)) return null;
  return splitting(target, source, horizontal, without, before);
}

export function tiledPreset(panes: string[]): LayoutNode | null {
  if (panes.length === 0) return null;
  if (panes.length === 1) return single(panes[0]);

  const columns = Math.ceil(Math.sqrt(panes.length));
  const rowCount = Math.ceil(panes.length / columns);
  const rowsNodes: LayoutNode[] = [];
  let index = 0;
  for (let r = 0; r < rowCount; r++) {
    const slice = panes.slice(index, Math.min(index + columns, panes.length));
    index += slice.length;
    const leaves: LayoutNode[] = slice.map((id) => ({
      type: "leaf",
      session: id,
      w: 1,
      h: 1,
      x: 0,
      y: 0,
    }));
    rowsNodes.push(
      leaves.length === 1
        ? leaves[0]
        : { type: "hsplit", w: 1, h: 1, x: 0, y: 0, children: leaves },
    );
  }
  const root: LayoutNode =
    rowsNodes.length === 1
      ? rowsNodes[0]
      : { type: "vsplit", w: 1, h: 1, x: 0, y: 0, children: rowsNodes };
  return renormalized(root, 1, 1, 0, 0);
}

/**
 * Resize the split divider at `path` (index list from root to split container)
 * between `children[dividerIndex]` and `children[dividerIndex + 1]` by `delta`
 * expressed in unit-canvas fraction along that split's axis. Clamps both adjacent
 * children to at least `minShare` (default `MIN_SHARE = 0.02`) of the unit canvas.
 */
export function resizeSplit(
  tree: LayoutNode,
  path: number[],
  dividerIndex: number,
  delta: number,
  minShare = MIN_SHARE,
): LayoutNode {
  const root = canonical(tree);

  const updateAt = (node: LayoutNode, depth: number): LayoutNode => {
    if (node.type === "leaf") return node;
    if (depth < path.length) {
      const idx = path[depth];
      if (idx < 0 || idx >= node.children.length) return node;
      const nextChildren = node.children.map((c, i) =>
        i === idx ? updateAt(c, depth + 1) : c,
      );
      return { ...node, children: nextChildren };
    }

    if (dividerIndex < 0 || dividerIndex >= node.children.length - 1) return node;
    const isH = node.type === "hsplit";
    const totalExtent = isH ? node.w : node.h;
    const a = node.children[dividerIndex];
    const b = node.children[dividerIndex + 1];
    const sizeA = isH ? a.w : a.h;
    const sizeB = isH ? b.w : b.h;
    const pairSum = sizeA + sizeB;
    const clampedMin = Math.min(minShare, totalExtent / node.children.length, pairSum / 2);

    const nextA = Math.min(Math.max(sizeA + delta, clampedMin), pairSum - clampedMin);
    const nextB = pairSum - nextA;

    const nextChildren = node.children.map((child, i) => {
      if (i === dividerIndex) return isH ? { ...child, w: nextA } : { ...child, h: nextA };
      if (i === dividerIndex + 1) return isH ? { ...child, w: nextB } : { ...child, h: nextB };
      return child;
    });

    return { ...node, children: nextChildren };
  };

  return renormalized(updateAt(root, 0), 1, 1, 0, 0);
}

function distribute(total: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (sum <= 0) return Array.from({ length: n }, () => total / n);
  const out: number[] = [];
  let used = 0;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) {
      out.push(Math.max(total - used, 0));
    } else {
      const share = (total * weights[i]) / sum;
      out.push(share);
      used += share;
    }
  }
  return out;
}

export function renormalized(
  node: LayoutNode,
  w: number,
  h: number,
  x: number,
  y: number,
): LayoutNode {
  if (node.type === "leaf") {
    return { type: "leaf", session: node.session, w, h, x, y };
  }
  if (node.type === "hsplit") {
    const sizes = distribute(
      w,
      node.children.map((c) => Math.max(c.w, Number.EPSILON)),
    );
    let cx = x;
    const children = node.children.map((child, i) => {
      const cw = sizes[i];
      const next = renormalized(child, cw, h, cx, y);
      cx += cw;
      return next;
    });
    return { type: "hsplit", w, h, x, y, children };
  }
  const sizes = distribute(
    h,
    node.children.map((c) => Math.max(c.h, Number.EPSILON)),
  );
  let cy = y;
  const children = node.children.map((child, i) => {
    const ch = sizes[i];
    const next = renormalized(child, w, ch, x, cy);
    cy += ch;
    return next;
  });
  return { type: "vsplit", w, h, x, y, children };
}

export interface LayoutDivider {
  id: string;
  path: number[];
  index: number;
  vertical: boolean;
  position: number;
  span: [number, number];
}

export interface PaneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PaneDropZone = "center" | "left" | "right" | "top" | "bottom";

/** Every divider of a normalized tree (ported from LayoutTree+Workbench.swift). */
export function dividers(tree: LayoutNode): LayoutDivider[] {
  const out: LayoutDivider[] = [];
  const walk = (n: LayoutNode, path: number[]) => {
    if (n.type === "leaf") return;
    if (n.type === "hsplit") {
      for (let i = 0; i < Math.max(n.children.length - 1, 0); i++) {
        out.push({
          id: `${path.join(".")}|${i}`,
          path,
          index: i,
          vertical: true,
          position: n.children[i].x + n.children[i].w,
          span: [n.y, n.y + n.h],
        });
      }
      n.children.forEach((child, i) => walk(child, [...path, i]));
      return;
    }
    for (let i = 0; i < Math.max(n.children.length - 1, 0); i++) {
      out.push({
        id: `${path.join(".")}|${i}`,
        path,
        index: i,
        vertical: false,
        position: n.children[i].y + n.children[i].h,
        span: [n.x, n.x + n.w],
      });
    }
    n.children.forEach((child, i) => walk(child, [...path, i]));
  };
  walk(canonical(tree), []);
  return out;
}

/**
 * Move a divider by `delta` (a fraction of the whole canvas along its axis;
 * positive = right or down). Clamps both adjacent children to at least `minShare`
 * of the unit canvas (or half their combined extent if smaller).
 */
export function movingDivider(
  path: number[],
  index: number,
  delta: number,
  tree: LayoutNode,
  minShare = MIN_SHARE,
): LayoutNode {
  const root = canonical(tree);

  const edit = (n: LayoutNode, depth: number): LayoutNode | null => {
    if (depth < path.length) {
      if (n.type === "leaf") return null;
      const head = path[depth];
      if (head < 0 || head >= n.children.length) return null;
      const next = edit(n.children[head], depth + 1);
      if (!next) return null;
      const children = n.children.map((c, i) => (i === head ? next : c));
      return { ...n, children };
    }
    if (n.type === "leaf") return null;
    if (index < 0 || index + 1 >= n.children.length) return null;
    const isH = n.type === "hsplit";
    const a = isH ? n.children[index].w : n.children[index].h;
    const b = isH ? n.children[index + 1].w : n.children[index + 1].h;
    const clampedMin = Math.min(minShare, (a + b) / 2);
    const d = Math.max(Math.min(delta, b - clampedMin), clampedMin - a);
    const children = n.children.map((c, i) => {
      if (i === index) return isH ? { ...c, w: a + d } : { ...c, h: a + d };
      if (i === index + 1) return isH ? { ...c, w: b - d } : { ...c, h: b - d };
      return c;
    });
    return { ...n, children };
  };

  const edited = edit(root, 0);
  if (!edited) return root;
  return renormalized(edited, 1, 1, 0, 0);
}

/** Equalize the two adjacent children separated by a divider. */
export function equalizeDivider(
  path: number[],
  index: number,
  tree: LayoutNode,
): LayoutNode {
  const root = canonical(tree);

  const edit = (n: LayoutNode, depth: number): LayoutNode | null => {
    if (depth < path.length) {
      if (n.type === "leaf") return null;
      const head = path[depth];
      if (head < 0 || head >= n.children.length) return null;
      const next = edit(n.children[head], depth + 1);
      if (!next) return null;
      const children = n.children.map((c, i) => (i === head ? next : c));
      return { ...n, children };
    }
    if (n.type === "leaf") return null;
    if (index < 0 || index + 1 >= n.children.length) return null;
    const isH = n.type === "hsplit";
    const a = isH ? n.children[index].w : n.children[index].h;
    const b = isH ? n.children[index + 1].w : n.children[index + 1].h;
    const avg = (a + b) / 2;
    const children = n.children.map((c, i) => {
      if (i === index || i === index + 1) {
        return isH ? { ...c, w: avg } : { ...c, h: avg };
      }
      return c;
    });
    return { ...n, children };
  };

  const edited = edit(root, 0);
  if (!edited) return root;
  return renormalized(edited, 1, 1, 0, 0);
}

/**
 * Pixel-snapped pane rects with `gap` only between adjacent panes and zero outer
 * margin against the canvas edges.
 */
export function paneFrames(
  tree: LayoutNode,
  width: number,
  height: number,
  gap = 10,
): Record<string, PaneRect> {
  const out: Record<string, PaneRect> = {};
  const map = fractions(tree);
  for (const [id, f] of Object.entries(map)) {
    const left = Math.round(f.x * width + (f.x > 1e-6 ? gap / 2 : 0));
    const right = Math.round((f.x + f.w) * width - (f.x + f.w < 1 - 1e-6 ? gap / 2 : 0));
    const top = Math.round(f.y * height + (f.y > 1e-6 ? gap / 2 : 0));
    const bottom = Math.round((f.y + f.h) * height - (f.y + f.h < 1 - 1e-6 ? gap / 2 : 0));
    out[id] = {
      x: left,
      y: top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    };
  }
  return out;
}

/** Classify a point inside `rect`: middle 50%×50% swaps, else nearest edge docks. */
export function classifyDropZone(
  point: { x: number; y: number },
  rect: PaneRect,
): PaneDropZone {
  if (rect.width <= 0 || rect.height <= 0) return "center";
  const u = (point.x - rect.x) / rect.width;
  const v = (point.y - rect.y) / rect.height;
  if (u >= 0.25 && u <= 0.75 && v >= 0.25 && v <= 0.75) return "center";
  return edgeDropZone(point, rect);
}

/** Nearest edge zone (used for external drops from sidebar / right inspector). */
export function edgeDropZone(
  point: { x: number; y: number },
  rect: PaneRect,
): Exclude<PaneDropZone, "center"> {
  if (rect.width <= 0 || rect.height <= 0) return "right";
  const u = (point.x - rect.x) / rect.width;
  const v = (point.y - rect.y) / rect.height;
  const edges: Array<[number, Exclude<PaneDropZone, "center">]> = [
    [u, "left"],
    [1 - u, "right"],
    [v, "top"],
    [1 - v, "bottom"],
  ];
  edges.sort((a, b) => a[0] - b[0]);
  return edges[0][1];
}

export function dropZoneDock(
  zone: PaneDropZone,
): { horizontal: boolean; before: boolean } | null {
  switch (zone) {
    case "center":
      return null;
    case "left":
      return { horizontal: true, before: true };
    case "right":
      return { horizontal: true, before: false };
    case "top":
      return { horizontal: false, before: true };
    case "bottom":
      return { horizontal: false, before: false };
  }
}

export function dropHighlightRect(zone: PaneDropZone, rect: PaneRect): PaneRect {
  switch (zone) {
    case "center":
      return rect;
    case "left":
      return { x: rect.x, y: rect.y, width: rect.width / 2, height: rect.height };
    case "right":
      return {
        x: rect.x + rect.width / 2,
        y: rect.y,
        width: rect.width / 2,
        height: rect.height,
      };
    case "top":
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height / 2 };
    case "bottom":
      return {
        x: rect.x,
        y: rect.y + rect.height / 2,
        width: rect.width,
        height: rect.height / 2,
      };
  }
}

export function applyDropZone(
  zone: PaneDropZone,
  sourceId: string,
  targetId: string,
  tree: LayoutNode,
): LayoutNode | null {
  if (sourceId === targetId) return null;
  const dock = dropZoneDock(zone);
  if (!dock) return swap(sourceId, targetId, tree);
  return docking(sourceId, targetId, dock.horizontal, dock.before, tree);
}

/**
 * Reconcile a workspace layout tree with its members while preserving `palo`
 * and `doc:*` view leaves (ported from LayoutTree+Workbench.swift).
 */
export function reconciled(
  tree: LayoutNode | null,
  members: string[],
): LayoutNode | null {
  const had = tree ? leafOrder(tree) : [];
  const palo = had.includes(PALO_PANE);
  const docs: string[] = [];
  for (const id of had) {
    if (isDocumentLeaf(id) && !docs.includes(id)) docs.push(id);
  }
  const panes = [
    ...members.filter((m) => m !== PALO_PANE && !isDocumentLeaf(m)),
    ...(palo ? [PALO_PANE] : []),
    ...docs,
  ];
  if (panes.length === 0) return null;
  if (!tree) return tiledPreset(panes);

  let node = canonical(tree);
  const keep = new Set(panes);
  const order = leafOrder(node);
  const counts = new Map<string, number>();
  for (const id of order) counts.set(id, (counts.get(id) ?? 0) + 1);

  const toRemove = new Set<string>();
  for (const id of order) {
    if (!keep.has(id) || (counts.get(id) ?? 0) > 1) {
      toRemove.add(id);
    }
  }
  for (const id of toRemove) {
    const r = remove(id, node);
    if (!r) return tiledPreset(panes);
    node = r;
  }
  for (const id of panes) {
    if (!leafOrder(node).includes(id)) {
      node = insert(id, node);
    }
  }
  return renormalized(node, 1, 1, 0, 0);
}

/** Who receives focus once `id` is closed: the neighbour after it, else before. */
export function focusAfterClosing(id: string, tree: LayoutNode): string | null {
  const order = leafOrder(tree);
  const idx = order.indexOf(id);
  if (idx < 0 || order.length <= 1) return null;
  return idx + 1 < order.length ? order[idx + 1] : order[idx - 1];
}

export const LayoutTree = {
  minShare: MIN_SHARE,
  paloPane: PALO_PANE,
  docPrefix: DOC_PREFIX,
  docArtifactPrefix: DOC_ARTIFACT_PREFIX,
  isDocumentLeaf,
  single,
  resized,
  canonical,
  leafOrder,
  fractions,
  splitting,
  insert,
  inserting: insert,
  remove,
  removing: remove,
  swap,
  swapping: swap,
  reordering,
  neighbor,
  docking,
  tiledPreset,
  resizeSplit,
  renormalized,
  dividers,
  movingDivider,
  equalizeDivider,
  paneFrames,
  classifyDropZone,
  edgeDropZone,
  dropZoneDock,
  dropHighlightRect,
  applyDropZone,
  reconciled,
  focusAfterClosing,
};
