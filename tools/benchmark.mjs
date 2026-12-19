// Measure the full Worker-to-Durable-Object call, including any cold load.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import limits from "../web/limits.json" with { type: "json" };

const remote = process.argv.includes("--private");
// The short local run fits in one 30-request rate limit window.
const samples = remote ? 100 : 2;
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
const endpoint = process.env.LOCAL_API || "http://localhost:5173";
if (!remote && !/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+$/.test(endpoint)) {
  throw new Error("Use the local Worker or --private");
}
async function run(text, height) {
  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, height }),
  };
  const res = remote
    ? await proxy.env.CONVERTER.fetch("https://tategaki.internal/api/convert", options)
    : await fetch(endpoint + "/api/convert", options);
  const output = await res.text();
  const timing = res.headers.get("server-timing");
  const time = /convert;dur=([\d.]+)/.exec(timing)?.[1];
  const state = /desc="(warm|cold)"/.exec(timing)?.[1];
  return { status: res.status, output, ms: Number(time), state };
}

let failed = false;
try {
  const before = performance.now();
  const first = await run("犬\n東京都", 2);
  assert.equal(first.status, 200);
  assert.equal(first.output, "東 犬 \n京 　 \n都 　 \n");
  console.log("First request including transport (ms)", Math.round(performance.now() - before), first.state);
  assert.equal((await run("猫".repeat(size + 1), 8)).status, 413);
  assert.equal((await run("猫が".repeat(125) + "A".repeat(250), 1)).status, 413);
  for (const [name, text, height] of cases) {
    if (remote) await wait(4_500);
    const warm = await run(text, height);
    assert.equal(warm.status, 200, name);
    for (const concurrency of [1, 2]) {
      const times = [];
      const errors = {};
      let cold = 0;
      for (let i = 0; i < samples; i += concurrency) {
        // The Worker allows 30 requests per minute. Use the same rate limit in private.
        if (remote) await wait(2250 * concurrency);
        const results = await Promise.all(
          Array.from({ length: concurrency }, () => run(text, height)),
        );
        for (const { status, output, ms, state } of results) {
          if (status !== 200) {
            errors[status] = (errors[status] ?? 0) + 1;
            continue;
          }
          assert.equal(output, warm.output, name);
          assert(Number.isFinite(ms), "Missing conversion timing");
          assert(state, "Missing converter state");
          if (state === "cold") cold++;
          times.push(ms);
        }
      }
      times.sort((a, b) => a - b);
      const percentile = (p) => times[Math.ceil(p * times.length) - 1];
      console.log(name, {
        concurrency,
        accepted: times.length,
        cold,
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
