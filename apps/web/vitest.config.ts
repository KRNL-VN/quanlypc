import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@quanlypc/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
      "@quanlypc/protocol": path.resolve(__dirname, "../../packages/protocol/src/index.ts"),
    },
  },
});
