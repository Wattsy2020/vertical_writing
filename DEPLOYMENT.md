# Deploy Tategaki from GitHub

Use [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) to publish from GitHub. Cloudflare builds the Dockerfile and serves the site. This path needs no local CLI login to deploy. The private benchmark needs separate authenticated access.

## Connect once, after review

1. Merge the reviewed changes into `main` when ready. Confirm the target Cloudflare account and [Workers Paid pricing](https://developers.cloudflare.com/containers/platform/pricing/). The subscription starts at US$5 per month and usage over the included allowances costs extra.
2. Under **Workers & Pages → Create application → GitHub**, grant Cloudflare access to the intended repository. Select `Wattsy2020/vertical_writing`. Use a new Worker, or connect the existing project with the same name from its Build settings. Check that the name is available and belongs to this project.
3. Use the settings below before starting the build. The [deployment commands](https://developers.cloudflare.com/containers/guides/deploy/#deploy-with-workers-builds) compile the site and deploy the Worker and container together. The project pins Node and pnpm. Keep automatic dependency installation enabled.
4. Check the [build token](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#api-token) has Workers Scripts Edit and [Containers Edit](https://developers.cloudflare.com/fundamentals/api/reference/permissions/) on the target account. The generated token may need the container permission added. Keep the token in Cloudflare. Never put a credential in Git, browser code or a build log.

| Setting | Value |
| --- | --- |
| Worker name | `vertical-writing` |
| Root | Repository root |
| Production branch | `main` |
| Build command | `pnpm run verify` |
| First deploy command | `pnpm run deploy:private` |
| Non-production builds | Off. The container needs a full deployment and does not support Worker previews. |
| Deploy command after release | `pnpm run deploy:public` |

[cloudflare.config.ts](cloudflare.config.ts) defines static asset routing, the Worker, rate limiter, Durable Object and named image. [Dockerfile](Dockerfile) builds the Linux AMD64 service from locked dependencies. It verifies the pinned Sudachi dictionary and runs the service as an unprivileged user. The Durable Object starts one Basic instance, disables outbound internet access and allows it to sleep after ten minutes of inactivity.

**Account subdomain.** Reuse the account's `workers.dev` subdomain. If Cloudflare prompts for one during setup, choose an available name there. For automated provisioning, [tools/subdomain.mjs](tools/subdomain.mjs) accepts an optional `WORKERS_SUBDOMAIN` label with `CLOUDFLARE_ACCOUNT_ID` and a scoped `CLOUDFLARE_API_TOKEN` from a secure environment. It checks the [account subdomain](https://developers.cloudflare.com/api/workers/subdomains/methods/get/) and creates one only on an explicit missing-subdomain response. It keeps any existing name. Both deploy scripts reject non-main Workers Builds runs.

## Verify before opening access

Check the first deployment has no public route or preview address. Record the deployed Worker version, source commit and image digest. The container can take several minutes to become available on the first deploy.

**Local comparison.** Build the service with `uv run --locked python build_native.py`. Run `./target/release/server`, then run `pnpm run benchmark` in another terminal. To test a local Docker image instead, run the following with a Docker engine that supports Linux AMD64.

```sh
docker build --platform linux/amd64 -t vertical-writing:local .
docker run --rm --platform linux/amd64 --memory=1g --cpus=0.25 -p 127.0.0.1:18080:8080 vertical-writing:local
# In another terminal
LOCAL_API=http://127.0.0.1:18080 pnpm run benchmark
```

**Cloudflare measurement.** Use a trusted environment with the project dependencies and credentials for the intended account. Wrangler can use a scoped API token and account ID supplied by a secret manager. Run `pnpm run benchmark:private` from the repo root. This uses a [remote service binding](https://developers.cloudflare.com/workers/local-development/#using-remote-resources-with-durable-objects-and-workflows) to the deployed Worker. The test client stays local. If access fails, check the account and remote binding permissions before continuing.

The hosted run sends synthetic text and is paced for the public rate limit. Allow about 40 minutes. Run it separately from the [time-limited Workers Build](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/). It exercises five cases, with 100 conversions per case at each of two concurrency levels. The service reports only elapsed conversion time through `Server-Timing`. Startup, queuing and transport are outside the **100 ms** target.

Require all measured conversions to succeed in under 100 ms. Record median, p99, maximum, failures and first-request latency. If any case fails, investigate, lower [the limits](web/limits.json) if needed, rebuild privately and repeat. A measured maximum is specific to the test run.

## Publish and recover

1. After the private checks pass, enable the tested Worker's `workers.dev` address under **Settings → Domains & Routes**. Keep version previews off. Set the production deploy command to `pnpm run deploy:public` for later changes on `main`. The default private command would disable the public address again.
2. Visit `https://vertical-writing.<account-subdomain>.workers.dev` while signed out. Check the page, example, manual input and clipboard on desktop and mobile. At height 2, enter 犬 and 東京都 on consecutive lines. Expect adjacent columns. At height 4, separate 東京 and 大阪 by a blank line. Expect one empty column. Repeat after the container sleeps.
3. Check the deployment version, running image, response headers and usage in Cloudflare. Verify resource names remain stable on updates. The rate limit is approximate and local to each Cloudflare location. It allows 30 requests per minute per source IP. The Rust service accepts two concurrent conversions. Monitor costs and 429/503 rates.
4. If the first release fails, disable the public address and revert the deploy command to private until fixed. For later failures, pause automatic deployments and [restore the last working Worker](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/). Confirm route settings separately. Keep its image available. The Durable Object checks for a changed [image reference](https://developers.cloudflare.com/containers/guides/image-management/#roll-out-a-named-image-update) and restarts the service when needed. Verify the active image and a real conversion before resuming deployments.
