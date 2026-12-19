import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Tests never call Cloudflare: Workers AI is replaced by a deterministic fake embedder.
      remoteBindings: false,
      miniflare: { bindings: {
          ADMIN_KEY: "test-admin-key",
          HF_TOKEN: "hf_test",
          EMBEDDINGS: "fake",
          // Every long job yields after each saved unit: exercises the resume path on every test.
          JOB_SLICE_MS: "0",
          // Unroutable: a test that forgets to mock fetch fails instead of calling the real provider.
          LLM_BASE_URL: "https://llm.invalid/v1",
        }, },
    }),
  ],
  // workerd cold start under WSL can exceed the default 5 s on the first test of a file.
  test: { testTimeout: 20_000 },
});
