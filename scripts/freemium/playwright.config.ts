import {defineConfig} from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch:"signup.spec.ts",
  outputDir:"/tmp/eic-freemium-browser",
  use:{baseURL:"http://127.0.0.1:48973",serviceWorkers:"block"},
  webServer:{command:"../../node_modules/.bin/vite preview --host 127.0.0.1 --port 48973 --strictPort ../..",url:"http://127.0.0.1:48973",reuseExistingServer:false},
});
