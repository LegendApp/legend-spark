import { Children, isValidElement, type ReactNode } from "react";

interface NamedProps { accessibilityLabel?: string; label?: unknown; detail?: unknown; children?: ReactNode }
const isText = (value: unknown): value is string | number => (typeof value === "string" && value !== "") || typeof value === "number";

/** Icons are characters without a meaning of their own. */
const icons = /[\ue000-\uf8ff]/g;

/** What a row or button that an app draws itself says, for Narrator: its accessibility label, its `label` and `detail`, or its text. */
export function rowName(content: ReactNode): string {
  const parts: string[] = [];
  let previousIsText = false;
  for (const child of Children.toArray(content)) {
    const text = isText(child);
    // React keeps `{count} items` as two texts.
    if (text && previousIsText) parts.push(`${parts.pop()}${child}`);
    else parts.push(...text ? [String(child)] : nameOf(child));
    previousIsText = text;
  }
  return parts.map((part) => part.replace(icons, "").trim()).filter(Boolean).join(", ");
}
function nameOf(child: ReactNode): string[] {
  if (!isValidElement<NamedProps>(child)) return [];
  const { accessibilityLabel, children, detail, label } = child.props;
  if (accessibilityLabel) return [accessibilityLabel];
  if (isText(label)) return [label, detail].filter(isText).map(String);
  return [rowName(children)];
}
