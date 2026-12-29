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
          // Web Push: a key pair made only for the tests (it signs nothing real).
          VAPID_PUBLIC_KEY: "BAeTyszr5dkFbfTu-RszCKEusu-Ls4DW83FQXiCO1h0nyH5EhhTpVW83OiCHSW0cV6LXFJ9ieWCjkOxNOgiOi3Y",
          VAPID_PRIVATE_KEY: "VQKk1DulkkiYiyf7biYi2Go7AMwlqKErWiQmd37qa78",
        }, },
    }),
  ],
  // workerd cold start under WSL can exceed the default 5 s; long turn tests near 21 s under a full run (21/12/2026).
  test: { testTimeout: 60_000, setupFiles: ["./test/helpers/no-ids.ts"] },
});
