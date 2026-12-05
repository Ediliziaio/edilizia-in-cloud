import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/test/logic/actionPermissionsBillingHistorical.test.ts","src/test/logic/actionPermissionsBillingRead.test.ts", "src/test/logic/actionPermissionsBillingGrants.test.ts", "src/test/logic/actionPermissionsBillingCommands.test.ts", "src/test/logic/actionPermissionsBillingEdit.test.ts", "src/test/logic/actionPermissionsBillingEmit.test.ts", "src/test/logic/actionPermissionsBillingCanonical.test.ts", "src/test/logic/actionPermissionsBillingDelete.test.ts", "src/test/logic/actionPermissionsBillingArtifacts.test.ts", "src/test/logic/actionPermissionsBillingStorage.test.ts", "src/test/logic/actionPermissionsBillingSources.test.ts", "src/test/logic/actionPermissionsBillingAttachments.test.ts"],
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) },
  },
});
