import { readFileSync } from "node:fs";
import path from "node:path";

// Serve the candidate revision before it exists on GitHub.
export function patchDownload(framework: string) {
  const sha = "b".repeat(40);
  return async (url: string) => {
    if (url.endsWith("/commits/main")) return Response.json({ sha });
    const file = url.match(/\/[a-f0-9]{40}\/patches\/(.+)$/)?.[1];
    if (!file) throw new Error(`Unexpected patch download: ${url}`);
    if (file.startsWith("workspace/") && url.includes(`/${sha}/`)) throw new Error("SDK adapter requested from main");
    return new Response(readFileSync(path.join(framework, "patches", file), "utf8"));
  };
}
