import { bindings, defineConfig, defineContainer, exports } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

const converter = defineContainer({
  name: "vertical-writing-rust",
  schedulingPolicy: "durable-object",
  images: { base: { dockerfile: "./Dockerfile" } },
});

export default defineConfig(({ mode }) => ({
  worker: {
    name: "vertical-writing",
    compatibilityDate: "2026-12-08",
    entrypoint,
    workersDev: mode === "public",
    previewUrls: false,
    observability: { enabled: false },
    assets: { runWorkerFirst: ["/api", "/api/*"] },
    env: {
      ASSETS: bindings.assets(),
      REQUESTS: bindings.rateLimit({
        namespace: "1001",
        simple: { limit: 30, period: 60 },
      }),
    },
    exports: {
      Converter: exports.durableObject({ storage: "sqlite", container: converter }),
    },
  },
  containers: [converter],
}));
