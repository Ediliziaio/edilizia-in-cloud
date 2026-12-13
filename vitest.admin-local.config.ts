import { defineConfig } from "vitest/config";
import base from "./vitest.config";

/** Local audit only. No real Auth sessions or external backend connections. */
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    maxWorkers: 2,
    include: [
      "src/test/**/*[Aa]dmin*.test.{ts,tsx}",
      "src/test/**/*[Ii]mperson*.test.{ts,tsx}",
      "src/test/**/*[Qq]uickLogin*.test.{ts,tsx}",
      "src/test/ui/companyAdminReorganization.test.tsx",
      "src/test/ui/postaOutreach.test.tsx",
      "src/test/ui/supabaseRichiesteAutorizzate.test.tsx",
    ],
    setupFiles: ["./src/test/setup.ts", "./src/test/helpers/adminLocalNetworkGuard.ts"],
  },
});
