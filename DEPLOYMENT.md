# Deploy Tategaki from GitHub

The deployment consists of one Cloudflare Worker, its static assets, and one SQLite-backed Durable Object named `primary` in the `Converter` namespace. The object runs the Rust converter in WebAssembly. The Worker forwards valid requests and scheduled calls to that same name. The dictionary ships as part of the versioned assets. There is no separate database setup or upload.

## Connect once, after review

1. Confirm the intended account has [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) and enough available Durable Object usage. Merge the reviewed changes into `main` when ready.
2. Under **Workers & Pages → Create application → GitHub**, grant [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) access to `Wattsy2020/vertical_writing`. Reuse the existing `tategaki` Worker if it already exists. A second deployment with a different name and its own schedule would consume another object's duration.
3. Configure the build below. Keep automatic dependency installation enabled. The repository pins Node and pnpm. [The build script](tools/build-wasm.sh) uses uv and installs the pinned Rust toolchain for the ephemeral Workers Builds environment. On a local machine, follow the [local setup](README.md#website).
4. Keep the Workers Builds [deployment token](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#api-token) in Cloudflare. The deployment needs permission to update the Worker and its triggers. Keep credentials out of the repository and browser.

| Setting | Value |
| --- | --- |
| Worker name | `tategaki` |
| Root | Repository root |
| Production branch | `main` |
| Build command | `pnpm run verify` |
| Initial private deploy command | `pnpm run deploy:private` |
| Non-production deployments | Off |
| Deploy command after publication | `pnpm run deploy:public` |

Both deploy commands compile the Wasm and dictionary, run the workerd integrity and memory checks and then invoke `cf deploy`. The [configuration](cloudflare.config.ts) keeps public and preview URLs off by default. The schedule runs on private deployments too. If this Worker is already public, the private command disables its workers.dev route.

Reuse the account's existing workers.dev subdomain. For initial registration, [tools/subdomain.mjs](tools/subdomain.mjs) accepts an optional `WORKERS_SUBDOMAIN` with `CLOUDFLARE_ACCOUNT_ID` and a scoped `CLOUDFLARE_API_TOKEN` from a secure environment. Both deploy scripts reject non-main Workers Builds runs.

## Verify before publication

1. Check that the intended Worker version is live privately, with one `Converter` namespace and one `* * * * *` trigger. [Cron changes can take up to 15 minutes to propagate](https://developers.cloudflare.com/workers/configuration/cron-triggers/). Check the scheduled event outcomes in the dashboard.
2. Inspect the response to a conversion after at least one successful scheduled event. The `Server-Timing` header reports the Worker-to-object round trip in milliseconds, including routing, queueing and any load. A `desc="warm"` result means the dictionary was ready when the call arrived. A `desc="cold"` result includes initialization or a wait for another caller's initialization.
3. Run `pnpm run benchmark:private` from a trusted machine with Wrangler credentials and access to the [remote service binding](https://developers.cloudflare.com/workers/local-development/#using-remote-resources-with-durable-objects-and-workflows). The benchmark sends synthetic text and takes about 40 minutes at the public rate limit. It reports cold loads, failures and timing percentiles. The 100 ms check now covers the whole object call, so geography can affect it. The local smoke benchmark uses 28 requests against `pnpm dev` on port 5173. Use a fresh rate-limit window for `pnpm run benchmark`.
4. After verification, set the deploy command to `pnpm run deploy:public` and check the workers.dev URL while signed out. At height 2, enter 犬 and 東京都 on consecutive lines. Test copy, blank lines and the language switch. Check that `/api/dictionary/0.bin` returns 404. The object reads these files through its [assets binding](https://developers.cloudflare.com/workers/static-assets/binding/).
5. If migrating an existing installation, confirm the former container application has stopped and has no other users before retiring its cloud resources. Keep the existing `Converter` namespace. The new code never starts the old service.

## Usage and recovery

The Worker calls `primary.warm()` once per minute. Each call replaces a single 12-minute timer. A pending timer prevents idle eviction for [up to 15 minutes per operation](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/). The timer covers delayed or missed ticks. The object can still restart during upgrades, relocation or failures. The first subsequent tick or conversion initializes it again, and concurrent calls share that work. A failed checksum or download leaves the object ready to retry. There is no public warmup endpoint.

[Durable Object pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) bills the full 128 MB per live object. For a 31-day month at continuous residency, the duration calculation is `31 × 86,400 × 0.128 = 342,835.2 GB-s`. Calls to an already active object share its duration.

| Usage in a 31-day month | Scheduled operation alone | Paid monthly inclusion | Remaining before other usage |
| --- | ---: | ---: | ---: |
| Durable Object duration | 342,835.2 GB-s | 400,000 GB-s | 57,164.8 GB-s |
| Durable Object requests | 44,640 | 1,000,000 | 955,360 |

Every successful dispatch of a conversion adds one object call. The scheduled Worker also uses 44,640 invocations. Worker CPU, requests, builds, other namespaces and other applications share their respective account allowances. The IP rate limiter allows 30 requests per minute per Cloudflare location and does not cap account-wide spending. Monitor account usage, trigger failures, object memory, cold loads and 429/503 rates. The estimates assume one deployed object with no retries.

For recovery, pause automatic deployments and [restore a known good Worker version](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) with its matching assets. Verify the route, trigger and a real conversion. To stop continuous warmup, remove the scheduled trigger in configuration and redeploy. Without renewals the timer expires and the object can hibernate while idle.
