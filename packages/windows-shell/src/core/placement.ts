export interface Box { x: number; y: number; width: number; height: number }
export interface Size { width: number; height: number }
export type Edge = "bottom" | "top" | "leading" | "trailing";

const gap = 4;
const margin = 8;
const opposite: Record<Edge, Edge> = { bottom: "top", leading: "trailing", top: "bottom", trailing: "leading" };

/** Where a popover goes: centered on its side of the anchor, on the other side when only that has room, and always inside the window. */
export function placeBeside(anchor: Box, size: Size, window: Size, edge: Edge): { x: number; y: number } {
  const room: Record<Edge, number> = {
    bottom: window.height - anchor.y - anchor.height, leading: anchor.x, top: anchor.y, trailing: window.width - anchor.x - anchor.width,
  };
  const needed = (edge === "bottom" || edge === "top" ? size.height : size.width) + gap + margin;
  const side = room[edge] < needed && room[opposite[edge]] > room[edge] ? opposite[edge] : edge;
  const centered = { x: anchor.x + (anchor.width - size.width) / 2, y: anchor.y + (anchor.height - size.height) / 2 };
  const wanted = {
    bottom: { x: centered.x, y: anchor.y + anchor.height + gap }, top: { x: centered.x, y: anchor.y - size.height - gap },
    leading: { x: anchor.x - size.width - gap, y: centered.y }, trailing: { x: anchor.x + anchor.width + gap, y: centered.y },
  }[side];
  const inside = (value: number, length: number, total: number) => Math.max(margin, Math.min(value, total - length - margin));
  return { x: inside(wanted.x, size.width, window.width), y: inside(wanted.y, size.height, window.height) };
}
