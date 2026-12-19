import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "tategaki",
    compatibilityDate: "2026-12-08",
    entrypoint,
    workersDev: mode === "public",
    previewUrls: false,
    observability: { enabled: false },
    assets: { runWorkerFirst: ["/api", "/api/*"] },
    triggers: [triggers.scheduled({ schedule: "* * * * *" })],
    env: {
      ASSETS: bindings.assets(),
      REQUESTS: bindings.rateLimit({
        namespace: "1001",
        simple: { limit: 30, period: 60 },
      }),
    },
    exports: {
      Converter: exports.durableObject({ storage: "sqlite" }),
    },
  },
}));
