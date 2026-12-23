import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:3237";
export default defineConfig({
  testDir: "tests",
  use: {
    channel: process.env.PW_CHANNEL,
    baseURL,
    viewport: { width: 375, height: 812 },
  },
  webServer: {
    env: { ENABLE_CLOUDFLARE_WHISPER: "false" },
    command: "npm start -- -H 127.0.0.1 -p 3237",
    url: baseURL,
  },
});
