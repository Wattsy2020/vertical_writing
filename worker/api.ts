import limits from "../web/limits.json" with { type: "json" };

export const path = "/api/convert";

function error(status: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (status === 405) headers.set("Allow", "POST");
  if (status === 429) headers.set("Retry-After", "60");
  return new Response(null, { status, headers });
}

// Content-Length is optional. Stop streaming as soon as the limit is exceeded.
async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  const data = new Uint8Array(limits.bytes);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.byteLength > data.length - offset) {
      void reader.cancel();
      return undefined;
    }
    data.set(value, offset);
    offset += value.byteLength;
  }
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(data.subarray(0, offset)),
  );
}

export async function convertRequest(
  request: Request,
  limiter: RateLimit,
  forward: (text: string, height: number) => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname !== path) return error(404);
  if (request.method !== "POST") return error(405);
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return error(403);
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return error(415);
  if (!request.body || url.search) return error(400);
  if (Number(request.headers.get("Content-Length")) > limits.bytes) return error(413);

  const key = request.headers.get("CF-Connecting-IP") || "local";
  if (!(await limiter.limit({ key })).success) return error(429);
  let payload;
  try {
    payload = await readBody(request);
  } catch {
    return error(400);
  }
  if (payload === undefined) return error(413);
  if (payload === null) return error(400);
  const { text, height } = payload;
  if (
    Object.keys(payload).length !== 2 ||
    typeof text !== "string" ||
    !text.isWellFormed() ||
    !text.trim() ||
    !Number.isInteger(height) ||
    height < 1 ||
    height > limits.height
  )
    return error(400);
  const normalized = text.replace(/\r\n?/g, "\n");
  if ([...normalized].length > limits.characters) return error(413);

  // Cloudflare clocks advance on I/O. Measure the whole Durable Object call.
  const start = performance.now();
  const result = await forward(normalized, height);
  const elapsed = performance.now() - start;
  if (!result.ok) {
    await result.body?.cancel();
    return error([400, 413].includes(result.status) ? result.status : 503);
  }
  const headers = new Headers({
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  const state = result.headers.get("X-Converter-State") === "warm" ? "warm" : "cold";
  headers.set("Server-Timing", `convert;dur=${elapsed.toFixed(3)};desc="${state}"`);
  return new Response(result.body, { headers });
}
