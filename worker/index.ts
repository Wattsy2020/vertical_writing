import { DurableObject } from "cloudflare:workers";
import { convertRequest, path } from "./api.ts";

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

export class Converter extends DurableObject<Env> {
  private ready?: Promise<void>;

  private async start(container: Container) {
    if (container.running) {
      const current = await container.inspect();
      if (current?.image && current.image !== container.images.base) {
        // Let in-flight conversions finish before switching image versions.
        const stopped = container.monitor().catch(() => {});
        container.signal(15);
        await Promise.race([stopped, scheduler.wait(3000)]);
        if (container.running) await container.destroy();
      }
    }
    if (!container.running) {
      container.start({ image: container.images.base, instance: "basic", enableInternet: false });
    }
    await container.setInactivityTimeout(10 * 60 * 1000);
    const port = container.getTcpPort(8080);
    const deadline = Date.now() + 30_000;
    do {
      try {
        const res = await port.fetch("http://container/health", {
          signal: AbortSignal.timeout(1000),
        });
        await res.body?.cancel();
        if (res.ok) return;
      } catch {
        // The service opens its listener after verifying the dictionary.
      }
      await scheduler.wait(200);
    } while (Date.now() < deadline);
    throw new Error("Service unavailable");
  }

  async fetch(request: Request) {
    const container = this.ctx.container!;
    if (!container.running) this.ready = undefined;
    this.ready ??= this.start(container);
    try {
      await this.ready;
      const body = await request.text();
      const send = () =>
        container.getTcpPort(8080).fetch("http://container" + path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(4000),
        });
      try {
        return await send();
      } catch (error) {
        // A pooled connection can close while idle. Conversion has no side effects.
        if (!(error instanceof Error && "retryable" in error && error.retryable === true))
          throw error;
        return await send();
      }
    } catch {
      this.ready = undefined;
      return new Response(null, { status: 503 });
    }
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/"))
      return env.ASSETS.fetch(request);
    try {
      return await convertRequest(request, env.REQUESTS, (body) =>
        ctx.exports.Converter.getByName("primary").fetch("https://internal" + path, {
          method: "POST",
          body,
        }),
      );
    } catch {
      return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  },
} satisfies ExportedHandler<Env>;
