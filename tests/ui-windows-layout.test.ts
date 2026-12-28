import { expect, test } from "vitest";
import { placeBeside } from "../packages/windows-shell/src/core/placement";
import { fitPanes, moveDivider, scalePanes } from "../packages/ui/src/appkit-split-view/panes";
import { rowForKey, rowForText, selectRow, visibleRows } from "../packages/ui/src/windows/rows";

const window = { height: 600, width: 800 };
const size = { height: 100, width: 200 };

test("centers a popover on its side of the anchor", () => {
  const anchor = { height: 20, width: 40, x: 400, y: 300 };
  expect(placeBeside(anchor, size, window, "bottom")).toEqual({ x: 320, y: 324 });
  expect(placeBeside(anchor, size, window, "top")).toEqual({ x: 320, y: 196 });
  expect(placeBeside(anchor, size, window, "leading")).toEqual({ x: 196, y: 260 });
  expect(placeBeside(anchor, size, window, "trailing")).toEqual({ x: 444, y: 260 });
});

test("turns to the side that has room and stays inside the window", () => {
  expect(placeBeside({ height: 20, width: 40, x: 760, y: 560 }, size, window, "bottom")).toEqual({ x: 592, y: 456 });
  expect(placeBeside({ height: 20, width: 40, x: 760, y: 300 }, size, window, "trailing")).toEqual({ x: 556, y: 260 });
  expect(placeBeside({ height: 580, width: 40, x: 0, y: 10 }, size, window, "bottom")).toEqual({ x: 8, y: 492 });
});

const sidebar = { min: 180 }, content = { flexible: true, min: 320 }, inspector = { max: 400, min: 220 };

test("gives the content what the side panes leave", () => {
  expect(fitPanes(1000, [200, 0, 240], [sidebar, content, inspector])).toEqual([200, 560, 240]);
  expect(fitPanes(1000, [100, 0, 900], [sidebar, content, inspector])).toEqual([180, 420, 400]);
});

test("shrinks side panes once the content is at its minimum", () => {
  expect(fitPanes(800, [300, 400, 260], [sidebar, content, inspector])).toEqual([260, 320, 220]);
  // Nothing fits, so the panes still fill exactly the window.
  expect(fitPanes(300, [180, 320], [sidebar, content])).toEqual([180, 120]);
  expect(fitPanes(100, [180, 320], [sidebar, content])).toEqual([100, 0]);
});

test("keeps proportions when there is no main pane", () => {
  expect(scalePanes(900, [100, 200], [{ min: 0 }, { min: 0 }])).toEqual([300, 600]);
  expect(scalePanes(300, [0, 0, 0], [{ min: 0 }, { min: 0 }, { min: 0 }])).toEqual([100, 100, 100]);
  expect(scalePanes(200, [100, 300], [{ min: 90 }, { min: 0 }])).toEqual([90, 110]);
});

test("moves a divider within the limits of the panes beside it", () => {
  const rules = [sidebar, content, inspector];
  expect(moveDivider([200, 500, 300], rules, 0, 50)).toEqual([250, 450, 300]);
  expect(moveDivider([200, 500, 300], rules, 0, -50)).toEqual([180, 520, 300]);
  expect(moveDivider([200, 500, 300], rules, 0, 400)).toEqual([380, 320, 300]);
  expect(moveDivider([200, 500, 300], rules, 1, -200)).toEqual([200, 400, 400]);
});

const entries = [
  { id: "files", label: "Files", selectable: false },
  { id: "src", label: "src", parentId: "files", selectable: true },
  { id: "app", label: "app.ts", parentId: "src", selectable: true },
  { id: "readme", label: "README.md", parentId: "files", selectable: true },
  { id: "search", label: "Search", selectable: true },
];
const ids = (collapsed: string[]) => visibleRows(entries, new Set(collapsed)).map(({ depth, id }) => `${depth}${id}`);

test("hides everything below a closed row", () => {
  expect(ids([])).toEqual(["0files", "1src", "2app", "1readme", "0search"]);
  expect(ids(["src"])).toEqual(["0files", "1src", "1readme", "0search"]);
  expect(ids(["files"])).toEqual(["0files", "0search"]);
  expect(visibleRows(entries, new Set(["src"])).map(({ expanded, parent }) => [parent, expanded])).toEqual([[true, true], [true, false], [false, true], [false, true]]);
});

test("moves between rows that can be selected", () => {
  const rows = visibleRows(entries, new Set());
  expect(rowForKey(rows, "src", "ArrowUp", 2)).toBe("src");
  expect(rowForKey(rows, "app", "ArrowDown", 2)).toBe("readme");
  expect(rowForKey(rows, undefined, "ArrowDown", 2)).toBe("src");
  expect(rowForKey(rows, undefined, "ArrowUp", 2)).toBe("search");
  const sections = visibleRows([...entries.slice(0, 4), { id: "more", selectable: false }, entries[4]], new Set());
  expect(rowForKey(sections, "more", "ArrowDown", 2)).toBe("search");
  expect(rowForKey(sections, "more", "ArrowUp", 2)).toBe("readme");
  expect(rowForKey(rows, "src", "PageDown", 2)).toBe("readme");
  expect(rowForKey(rows, "search", "Home", 2)).toBe("src");
  expect(rowForKey([], undefined, "End", 2)).toBeUndefined();
});

test("finds a row by typing", () => {
  const rows = visibleRows(entries, new Set());
  expect(rowForText(rows, "src", "s")).toBe("search");
  expect(rowForText(rows, "search", "s")).toBe("src");
  expect(rowForText(rows, "search", "se")).toBe("search");
  expect(rowForText(rows, "src", "x")).toBeUndefined();
});

test("extends a selection with Ctrl and Shift", () => {
  const rows = visibleRows(entries, new Set());
  const none = { control: false, shift: false }, control = { control: true, shift: false }, shift = { control: false, shift: true };
  expect(selectRow(rows, ["src"], "src", "readme", none)).toEqual({ anchor: "readme", ids: ["readme"] });
  expect(selectRow(rows, ["src"], "src", "readme", control)).toEqual({ anchor: "readme", ids: ["src", "readme"] });
  expect(selectRow(rows, ["src", "readme"], "readme", "src", control)).toEqual({ anchor: "src", ids: ["readme"] });
  expect(selectRow(rows, ["search"], "search", "app", shift)).toEqual({ anchor: "search", ids: ["app", "readme", "search"] });
});
