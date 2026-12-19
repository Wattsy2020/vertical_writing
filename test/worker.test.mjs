import assert from "node:assert/strict";
import test from "node:test";
import { convertRequest } from "../worker/api.ts";
import limits from "../web/limits.json" with { type: "json" };

const valid = { text: "東京\r\n大阪", height: 2 };
function input(value = valid, headers = {}) {
  return new Request("https://example.test/api/convert", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof value === "string" ? value : JSON.stringify(value),
  });
}
const allowed = { limit: async () => ({ success: true }) };
const never = () => assert.fail("Rejected request reached the converter");

test("malformed requests fail before conversion", async () => {
  const cases = [
    [new Request("https://example.test/api/convert"), 405],
    [new Request("https://example.test/api/health"), 404],
    [new Request("https://example.test/api/dictionary/0.bin"), 404],
    [input(valid, { Origin: "https://other.example" }), 403],
    [input(valid, { "content-type": "text/plain" }), 415],
    [input("{"), 400],
    [input("null"), 400],
    [input({ text: "\n\t", height: 1 }), 400],
    [input({ text: "\ud800", height: 1 }), 400],
    [input({ ...valid, extra: true }), 400],
    ...[0, -1, 1.5, "8", null, limits.height + 1].map((height) => [
      input({ ...valid, height }),
      400,
    ]),
    [input({ ...valid, text: "𠮷".repeat(limits.characters + 1) }), 413],
    [input(valid, { "content-length": String(limits.bytes + 1) }), 413],
    [input(" ".repeat(limits.bytes + 1)), 413],
  ];
  for (const [request, expected] of cases) {
    const response = await convertRequest(request, allowed, never);
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("rate limiting precedes conversion", async () => {
  const limiter = {
    limit: async ({ key }) => {
      assert.equal(key, "192.0.2.1");
      return { success: false };
    },
  };
  const res = await convertRequest(
    input(valid, { "CF-Connecting-IP": "192.0.2.1" }),
    limiter,
    never,
  );
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), "60");
});

test("valid requests use Unicode code points and return literal text", async () => {
  for (const text of [valid.text, "𠮷".repeat(limits.characters)]) {
    const res = await convertRequest(
      input({ text, height: limits.height }),
      allowed,
      async (normalized, height) => {
        assert.equal(normalized, text.replace("\r\n", "\n"));
        assert.equal(height, limits.height);
        return new Response("<b>\n", {
          headers: { "Set-Cookie": "ignored", "X-Converter-State": "warm" },
        });
      },
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(res.headers.get("set-cookie"), null);
    assert.match(res.headers.get("server-timing"), /^convert;dur=[\d.]+;desc="warm"$/);
    assert.equal(await res.text(), "<b>\n");
  }
});

test("input byte ceiling includes whitespace and works without Content-Length", async () => {
  for (const size of [limits.bytes - 1, limits.bytes, limits.bytes + 1]) {
    const req = input(JSON.stringify({ text: "A", height: 1 }).padEnd(size));
    assert(!req.headers.has("content-length"));
    const res = await convertRequest(req, allowed, async () => new Response("ok"));
    assert.equal(res.status, size > limits.bytes ? 413 : 200);
  }
});

test("strip internal error details", async () => {
  for (const [status, expected] of [
    [400, 400],
    [413, 413],
    [500, 503],
    [503, 503],
  ]) {
    const res = await convertRequest(
      input(),
      allowed,
      async () => new Response("internal data", { status }),
    );
    assert.equal(res.status, expected);
    assert.equal(await res.text(), "");
  }
});

import { ensureSubdomain } from "../tools/subdomain.mjs";
test("deployment skips review branches and never renames an account subdomain", async () => {
  const env = {
    WORKERS_SUBDOMAIN: "requested",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_API_TOKEN: "test",
  };
  await assert.rejects(
    ensureSubdomain({ ...env, WORKERS_CI: "1", WORKERS_CI_BRANCH: "review" }, never),
  );
  await ensureSubdomain({}, never);
  await ensureSubdomain(env, async (_, options) => {
    assert.equal(options.method, undefined);
    return Response.json({ success: true, result: { subdomain: "existing" } });
  });
  await assert.rejects(
    ensureSubdomain(env, async () => Response.json({ errors: [{ code: 10000 }] }, { status: 403 })),
  );
  let created = 0;
  await ensureSubdomain(env, async (_, options) => {
    if (!options.method) return Response.json({ errors: [{ code: 10007 }] }, { status: 404 });
    assert.equal(options.method, "PUT");
    created++;
    return Response.json({ success: true, result: JSON.parse(options.body) });
  });
  assert.equal(created, 1);
});
