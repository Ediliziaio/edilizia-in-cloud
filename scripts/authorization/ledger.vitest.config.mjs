import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/test/logic/actionPermissionsLedgerCommands.test.ts", "src/test/logic/actionPermissionsLedgerSourceReads.test.ts", "src/test/logic/actionPermissionsLedgerCanonicalSource.test.ts", "src/test/logic/actionPermissionsLedgerGroups.test.ts", "src/test/logic/actionPermissionsLedgerGroupCallbacks.test.ts", "src/test/logic/actionPermissionsLedgerStorage.test.ts", "src/test/logic/actionPermissionsLedgerLinks.test.ts", "src/test/logic/actionPermissionsLedgerGrants.test.ts"],
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) },
  },
});
