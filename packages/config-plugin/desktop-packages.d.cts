export function desktopModules(root: string, platform?: string): string;
export function desktopCopy(root: string, name: string, source: string, installed?: {root: string}[]): string;
export function packages(root: string, platform?: string): Map<string, string>;
export function desktopSearchPath(root: string, platform?: string): string;
export function linkDependencies(source: string, copy: string, sdk?: NodeJS.Require): void;
