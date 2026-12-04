import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// The isolated CI container mounts the checkout read-only. This plain ESM
// configuration needs no bundled config file or persistent Vitest cache.
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/test/logic/actionPermissionsNativeQuantity.test.ts"],
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) },
  },
});
