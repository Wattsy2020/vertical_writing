// Workers Builds normally inherits an account subdomain from dashboard setup.
// Only bootstrap it when the account owner supplies a requested name explicitly.
export async function ensureSubdomain(env, send = fetch) {
  const { WORKERS_SUBDOMAIN: name, CLOUDFLARE_ACCOUNT_ID: id, CLOUDFLARE_API_TOKEN: token } = env;
  if (env.WORKERS_CI && env.WORKERS_CI_BRANCH !== "main") {
    throw new Error("Only main may deploy from Workers Builds.");
  }
  if (!name) return;
  if (
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) ||
    !/^[a-f0-9]{32}$/i.test(id) ||
    !token
  ) {
    throw new Error("Check WORKERS_SUBDOMAIN and the scoped Cloudflare credentials.");
  }
  const url = "https://api.cloudflare.com/client/v4/accounts/" + id + "/workers/subdomain";
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const response = await send(url, { headers });
  const account = await response.json();
  if (response.ok && account.success && account.result?.subdomain) return;
  // Cloudflare error 10007 is the missing-subdomain case handled by Wrangler.
  if (account.errors?.[0]?.code !== 10007 || response.status !== 404) {
    throw new Error("Subdomain lookup failed. No changes were made.");
  }
  const created = await send(url, {
    method: "PUT",
    headers,
    body: JSON.stringify({ subdomain: name }),
  });
  if (!created.ok || (await created.json()).result?.subdomain !== name) {
    throw new Error("Could not confirm workers.dev registration. Check the Cloudflare dashboard.");
  }
}

if (import.meta.main) await ensureSubdomain(process.env);
