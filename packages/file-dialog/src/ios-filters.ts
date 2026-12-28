import { extensionOf } from "@legendapp/spark-desktop-app/src/ios/paths";

const media: Record<string, string> = {
  "application/pdf": "pdf",
  "audio/*": "aac aif aiff alac flac m4a mp3 ogg opus wav",
  "image/*": "avif bmp gif heic heif jpeg jpg png tif tiff webp",
  "video/*": "m4v mov mp4",
};
const mediaTypes = new Map(Object.entries(media).flatMap(([type, extensions]) => extensions.split(" ").map(extension => [extension, type])));

/**
 * The iOS picker filters by type, not extension, and grays out files whose type it does not know. Only well-known media
 * is narrowed, and matchesExtension checks everything else after the pick.
 */
export function pickerTypes(extensions: readonly string[]): string[] {
  const types = extensions.map(extension => mediaTypes.get(extension.toLowerCase()) ?? "*/*");
  return !types.length || types.includes("*/*") ? ["*/*"] : [...new Set(types)];
}
export function matchesExtension(name: string, extensions: readonly string[]): boolean {
  return !extensions.length || extensions.some(extension => extension.toLowerCase() === extensionOf(name));
}
/** Adds the first allowed extension when the name has none of them. */
export function withExtension(name: string, extensions: readonly string[]): string {
  return matchesExtension(name, extensions) ? name : `${name}.${extensions[0]}`;
}
export function describeExtensions(extensions: readonly string[]): string {
  const names = [...new Set(extensions)].map(extension => `.${extension.toLowerCase()}`);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0] ?? "";
}
