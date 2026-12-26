import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include:["src/test/logic/actionPermissionsPayments.test.ts","src/test/logic/actionPermissionsPaymentsEffects.test.ts","src/test/logic/actionPermissionsPaymentsCommands.test.ts"],
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) },
  },
});
