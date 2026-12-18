import type { LayoutNode, PaneId, SplitDir } from '$lib/gen';
import {
  equalRatios,
  normalizeRatios,
  type DropZone,
  type NodePath,
  type PaneNode,
  type Rect,
} from '$lib/layout';

export interface PlacedPane {
  pane: PaneNode;
  rect: Rect;
}

export interface Gutter {
  path: NodePath;
  index: number;
  dir: SplitDir;
  line: Rect;
  split: Rect;
}

export interface Geometry {
  panes: PlacedPane[];
  gutters: Gutter[];
}

export function layoutGeometry(root: LayoutNode): Geometry {
  const panes: PlacedPane[] = [];
  const gutters: Gutter[] = [];
  const visit = (node: LayoutNode, rect: Rect, path: NodePath): void => {
    if (node.type === 'pane') {
      panes.push({ pane: node, rect });
      return;
    }
    const shares =
      node.ratios.length === node.children.length
        ? normalizeRatios(node.ratios, 0)
        : equalRatios(node.children.length);
    let offset = 0;
    node.children.forEach((child, i) => {
      const share = shares[i] ?? 0;
      const childRect: Rect =
        node.dir === 'row'
          ? { x: rect.x + rect.w * offset, y: rect.y, w: rect.w * share, h: rect.h }
          : { x: rect.x, y: rect.y + rect.h * offset, w: rect.w, h: rect.h * share };
      offset += share;
      visit(child, childRect, [...path, i]);
      if (i < node.children.length - 1) {
        const line: Rect =
          node.dir === 'row'
            ? { x: rect.x + rect.w * offset, y: rect.y, w: 0, h: rect.h }
            : { x: rect.x, y: rect.y + rect.h * offset, w: rect.w, h: 0 };
        gutters.push({ path, index: i, dir: node.dir, line, split: rect });
      }
    });
  };
  visit(root, { x: 0, y: 0, w: 1, h: 1 }, []);
  return { panes, gutters };
}

export interface Drawn {
  root: LayoutNode | null;
  src: Map<string, { path: NodePath; keep: number[] }>;
}

export function drawnTree(root: LayoutNode, hide: (pane: PaneNode) => boolean): Drawn {
  const note = new WeakMap<LayoutNode, { path: NodePath; keep: number[] }>();
  const prune = (node: LayoutNode, path: NodePath): LayoutNode | null => {
    if (node.type === 'pane') return hide(node) ? null : node;
    const kept: { child: LayoutNode; i: number }[] = [];
    node.children.forEach((c, i) => {
      const child = prune(c, [...path, i]);
      if (child) kept.push({ child, i });
    });
    if (kept.length === 0) return null;
    if (kept.length === 1) return kept[0]!.child;
    const base =
      node.ratios.length === node.children.length ? node.ratios : equalRatios(node.children.length);
    const out: LayoutNode = {
      ...node,
      children: kept.map((k) => k.child),
      ratios: normalizeRatios(
        kept.map((k) => base[k.i] ?? 0),
        0,
      ),
    };
    note.set(out, { path, keep: kept.map((k) => k.i) });
    return out;
  };
  const tree = prune(root, []);
  const src: Drawn['src'] = new Map();
  const walk = (n: LayoutNode, at: NodePath): void => {
    if (n.type !== 'split') return;
    const a = note.get(n);
    if (a) src.set(at.join('.'), a);
    n.children.forEach((c, i) => walk(c, [...at, i]));
  };
  if (tree) walk(tree, []);
  return { root: tree, src };
}

export function applyZoom(geometry: Geometry, zoomed: PaneId | null): Geometry {
  if (!zoomed || !geometry.panes.some((p) => p.pane.id === zoomed)) return geometry;
  return {
    panes: geometry.panes.map((p) =>
      p.pane.id === zoomed ? { pane: p.pane, rect: { x: 0, y: 0, w: 1, h: 1 } } : p,
    ),
    gutters: [],
  };
}

export function dropTarget(
  panes: readonly PlacedPane[],
  x: number,
  y: number,
): { pane: PaneNode; zone: DropZone; area: Rect } | null {
  const hit = panes.find(({ rect: r }) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  if (!hit) return null;
  const r = hit.rect;
  const u = r.w > 0 ? (x - r.x) / r.w : 0.5;
  const v = r.h > 0 ? (y - r.y) / r.h : 0.5;
  const edges: [DropZone, number][] = [
    ['left', u],
    ['right', 1 - u],
    ['top', v],
    ['bottom', 1 - v],
  ];
  const [edge, dist] = edges.reduce((a, b) => (b[1] < a[1] ? b : a));
  const zone: DropZone = dist > 0.25 ? 'center' : edge;
  const areas: Record<DropZone, Rect> = {
    left: { ...r, w: r.w / 2 },
    right: { ...r, x: r.x + r.w / 2, w: r.w / 2 },
    top: { ...r, h: r.h / 2 },
    bottom: { ...r, y: r.y + r.h / 2, h: r.h / 2 },
    center: r,
  };
  const area = areas[zone];
  return { pane: hit.pane, zone, area };
}
