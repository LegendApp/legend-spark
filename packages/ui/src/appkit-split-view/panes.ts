/** Sizes for panes that share a width or a height. */
export interface PaneRule {
  min: number;
  max?: number;
  /** Takes what the others leave, as a window's content does. */
  flexible?: boolean;
}
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const limit = (size: number, { max = Infinity, min }: PaneRule) => Math.min(max, Math.max(min, size));

/** Makes the panes fill `total`. Flexible panes take the difference first, then the others from last to first. Minimums give way only when nothing else is left. */
export function fitPanes(total: number, sizes: readonly number[], rules: readonly PaneRule[]): number[] {
  const result = sizes.map((size, index) => limit(size, rules[index]));
  const order = [...rules.keys()].sort((a, b) => Number(rules[b].flexible ?? false) - Number(rules[a].flexible ?? false) || b - a);
  for (const index of order) result[index] = limit(result[index] + total - sum(result), rules[index]);
  for (const index of order) result[index] = Math.max(0, result[index] + total - sum(result));
  return result;
}

/** Shares a changed total between panes in proportion to their sizes, as a split view without a main pane does. */
export function scalePanes(total: number, sizes: readonly number[], rules: readonly PaneRule[]): number[] {
  const before = sum(sizes);
  return fitPanes(total, before > 0 ? sizes.map((size) => (size * total) / before) : sizes.map(() => total / sizes.length), rules);
}

/** Moves the divider after pane `index`. Only the panes beside it change. */
export function moveDivider(sizes: readonly number[], rules: readonly PaneRule[], index: number, distance: number): number[] {
  const both = sizes[index] + sizes[index + 1];
  const { max: nextMax = Infinity, min: nextMin } = rules[index + 1];
  const first = Math.max(both - nextMax, Math.min(both - nextMin, limit(sizes[index] + distance, rules[index])));
  const result = [...sizes];
  result[index] = Math.min(both, Math.max(0, first));
  result[index + 1] = both - result[index];
  return result;
}
