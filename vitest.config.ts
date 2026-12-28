import { defineConfig } from "vitest/config";
export default defineConfig({
  // Spark's Metro configuration gives React Native Windows' own files this name.
  resolve: { alias: { "@legendapp/spark/react-native-windows": "react-native-windows" } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Archive tests rebuild the shared CLI output used by subprocess tests.
    fileParallelism: false,
  },
});
