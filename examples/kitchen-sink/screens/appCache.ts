import { getDirectory } from "@legendapp/spark/files";

// Native libraries write to the bundle cache. Spark reserves a subdirectory inside it.
export async function appCache() {
  return (await getDirectory("cache")).replace(/\/Spark(?:\/spark\.desktop\.[a-f0-9]+)?$/, "");
}
