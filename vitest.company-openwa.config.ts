import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: {
    alias: {
      "https://esm.sh/@supabase/supabase-js@2": "@supabase/supabase-js",
    },
  },
  test: {
    environment: "node",
    include: ["src/test/logic/companyOpenWa*.node.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
    maxWorkers: 1,
  },
});
