// Exercise the actual conversion endpoint. Only Rust's clock counts towards the target.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import limits from "../web/limits.json" with { type: "json" };

const remote = process.argv.includes("--private");
const samples = 100;
const size = limits.characters;
const repeat = (value) =>
  [...value.repeat(Math.ceil(size / [...value].length))].slice(0, size).join("");
const cases = [
  ["prose", repeat("東京都に行った。春の風が川を渡る。"), 8],
  ["mixed", repeat("国立国語研究所でiPhone 17を3台買う。𠮷野家も。"), 8],
  ["narrow", repeat("猫が走る。"), 1],
  ["many lines", repeat("犬\n\n猫\n"), 2],
  ["uneven", "猫が".repeat(60) + "\n" + "A".repeat(250), 1],
];
const proxy =
  remote &&
  (await (
    await import("wrangler")
  ).getPlatformProxy({
    configPath: "tools/private.jsonc",
    remoteBindings: true,
    persist: false,
  }));
const endpoint = process.env.LOCAL_API || "http://127.0.0.1:8080";
if (!remote && !/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+$/.test(endpoint)) {
  throw new Error("Use a local Rust server or --private");
}
async function run(text, height) {
  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, height }),
  };
  const res = remote
    ? await proxy.env.CONVERTER.fetch("https://vertical-writing.internal/api/convert", options)
    : await fetch(endpoint + "/api/convert", options);
  const output = await res.text();
  const time = /convert;dur=([\d.]+)/.exec(res.headers.get("server-timing"))?.[1];
  return { status: res.status, output, ms: Number(time) };
}

let failed = false;
try {
  const before = performance.now();
  const first = await run("犬\n東京都", 2);
  assert.equal(first.status, 200);
  assert.equal(first.output, "東 犬 \n京 　 \n都 　 \n");
  console.log("First request including transport (ms)", Math.round(performance.now() - before));
  assert.equal((await run("猫".repeat(size + 1), 8)).status, 413);
  assert.equal((await run("猫が".repeat(125) + "A".repeat(250), 1)).status, 413);
  for (const [name, text, height] of cases) {
    if (remote) await wait(4_500);
    const warm = await run(text, height);
    assert.equal(warm.status, 200, name);
    for (const concurrency of [1, 2]) {
      const times = [];
      const errors = {};
      for (let i = 0; i < samples; i += concurrency) {
        // The Worker allows 30 requests per minute. Use the same rate limit in private.
        if (remote) await wait(2250 * concurrency);
        const results = await Promise.all(
          Array.from({ length: concurrency }, () => run(text, height)),
        );
        for (const { status, output, ms } of results) {
          if (status !== 200) {
            errors[status] = (errors[status] ?? 0) + 1;
            continue;
          }
          assert.equal(output, warm.output, name);
          assert(Number.isFinite(ms), "Missing conversion timing");
          times.push(ms);
        }
      }
      times.sort((a, b) => a - b);
      const percentile = (p) => times[Math.ceil(p * times.length) - 1];
      console.log(name, {
        concurrency,
        accepted: times.length,
        errors,
        medianMs: percentile(0.5),
        p99Ms: percentile(0.99),
        maxMs: times.at(-1),
      });
      if (times.length !== samples || times.at(-1) >= 100) failed = true;
    }
  }
} finally {
  if (proxy) await proxy.dispose();
}
if (failed) process.exitCode = 1;
