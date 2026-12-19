import { DurableObject } from "cloudflare:workers";
import module from "../target/release/vertical-writing.wasm";
import { convertRequest } from "./api.ts";
import { createConverter } from "./wasm.mjs";

interface Env {
  ASSETS: Fetcher;
  REQUESTS: RateLimit;
}

declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import("./index.ts");
      durableNamespaces: "Converter";
    }
  }
}

// All conversions and scheduled calls must address this one object, even
// when the public Worker runs in several locations.
function primary(ctx: ExecutionContext) {
  return ctx.exports.Converter.getByName("primary");
}

export class Converter extends DurableObject<Env> {
  #get = createConverter(module, this.env.ASSETS);
  #timer?: ReturnType<typeof setTimeout>;
  #loaded = false;

  async warm() {
    // A pending timer prevents idle eviction for up to 15 minutes. Cron
    // replaces it every minute, including when there are no users. Let it
    // expire if the schedule is disabled. Never hold an RPC open to wait.
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
    }, 12 * 60_000);
    await this.#get();
    this.#loaded = true;
  }

  async convert(text: string, height: number) {
    const warm = this.#loaded;
    if (!warm || this.#timer === undefined) await this.warm();
    const converter = await this.#get();
    let response;
    try {
      response = converter.convert(text, height);
    } catch {
      // A Wasm trap may leave Rust state unusable. Restart on the next
      // scheduled call or request without logging the input.
      this.ctx.abort("Converter failed");
      return new Response(null, { status: 503 });
    }
    response.headers.set("X-Converter-State", warm ? "warm" : "cold");
    return response;
  }
}

export default {
  async scheduled(_event, _env, ctx) {
    await primary(ctx).warm();
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/"))
      return env.ASSETS.fetch(request);
    try {
      return await convertRequest(request, env.REQUESTS, (text, height) =>
        primary(ctx).convert(text, height),
      );
    } catch {
      return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  },
} satisfies ExportedHandler<Env>;
