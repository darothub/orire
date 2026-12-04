import { createPrivateKey, sign } from "node:crypto";
import { checkName } from "./trusted-controller.mjs";

const origin = "https://api.github.com";
const repository = "/repos/darothub/orire";
const sha = /^[a-f0-9]{40}$/;
const integer = value => Number.isSafeInteger(value) && value > 0;
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");

// Controller only. App credentials must never be injected into candidate
// environments. Installation tokens are restricted to this repository.
export function createAppReporter({ appId, installationId, repositoryId, appPrivateKey, fetchImpl = fetch, now = Date.now }) {
  if (![appId, installationId, repositoryId].every(integer)) throw new Error("Invalid GitHub App configuration");
  const key = appPrivateKey?.type === "private" ? appPrivateKey : createPrivateKey(appPrivateKey);
  if (key.asymmetricKeyType !== "rsa") throw new Error("GitHub App requires an RSA private key");
  async function request(path, token, method = "GET", body) {
    const response = await fetchImpl(origin + path, {
      method, redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error("GitHub reporter HTTP " + response.status);
    return response.json();
  }
  let cached;
  async function token() {
    if (cached && Date.parse(cached.expires_at) > now() + 120000) return cached.token;
    const t = Math.floor(now() / 1000);
    const unsigned = encode({ alg: "RS256", typ: "JWT" }) + "." + encode({ iat: t - 60, exp: t + 540, iss: String(appId) });
    const jwt = unsigned + "." + sign("RSA-SHA256", Buffer.from(unsigned), key).toString("base64url");
    const installation = await request("/app/installations/" + installationId, jwt);
    if (installation.app_id !== appId) throw new Error("Unexpected GitHub App installation");
    const issued = await request("/app/installations/" + installationId + "/access_tokens", jwt, "POST", {
      repository_ids: [repositoryId], permissions: { checks: "write", contents: "read" },
    });
    if (typeof issued.token !== "string" || !issued.token || !Number.isFinite(Date.parse(issued.expires_at))) throw new Error("Invalid installation token");
    cached = issued;
    return cached.token;
  }
  async function api(path, method, body) { return request(repository + path, await token(), method, body); }
  async function list(head) {
    const matches = [];
    for (let page = 1; page <= 20; page++) {
      const result = await api("/commits/" + head + "/check-runs?filter=all&per_page=100&page=" + page);
      if (!Array.isArray(result.check_runs) || !Number.isSafeInteger(result.total_count)) throw new Error("Invalid check listing");
      matches.push(...result.check_runs.filter(c => c.name === checkName && c.app?.id === appId));
      if (page * 100 >= result.total_count) return matches;
    }
    throw new Error("Incomplete check pagination");
  }
  function validateCheck(check, head) {
    if (!integer(check?.id) || check.head_sha !== head || check.app?.id !== appId || check.name !== checkName) throw new Error("Unexpected check identity");
    return Object.freeze({ id: check.id, head });
  }
  async function patch(check, body) {
    if (!integer(check?.id) || !sha.test(check.head ?? "")) throw new Error("Invalid check handle");
    const result = await api("/check-runs/" + check.id, "PATCH", body);
    validateCheck(result, check.head);
    if (result.status !== body.status || (body.conclusion && result.conclusion !== body.conclusion)) throw new Error("Unexpected check state");
    return result;
  }
  return Object.freeze({
    async begin(head) {
      if (!sha.test(head ?? "")) throw new Error("Invalid check head");
      const existing = await list(head);
      if (existing.length > 1) throw new Error("Ambiguous trusted check history");
      // A completed check is immutable for our protocol. Reusing an old
      // successful check for a retry would risk accepting stale success.
      // Until retry revocation is implemented, refuse duplicate attempts.
      if (existing.length) throw new Error("Existing trusted check; retry requires a new candidate");
      const result = await api("/check-runs", "POST", {
        name: checkName, head_sha: head, status: "in_progress", started_at: new Date(now()).toISOString(),
        output: { title: "Trusted validation running", summary: "Independent isolated execution in progress." },
      });
      const handle = validateCheck(result, head);
      if (result.status !== "in_progress") throw new Error("Check not in progress");
      return handle;
    },
    async success(check, envelope) {
      const text = JSON.stringify(envelope);
      if (Buffer.byteLength(text) > 60000) throw new Error("Attestation exceeds check output limit");
      return patch(check, { status: "completed", conclusion: "success", completed_at: new Date(now()).toISOString(),
        output: { title: "Trusted validation passed", summary: "Signed complete isolated validation.", text } });
    },
    async failure(check) {
      return patch(check, { status: "completed", conclusion: "failure", completed_at: new Date(now()).toISOString(),
        output: { title: "Trusted validation failed", summary: "Independent hosted validation required.", text: "" } });
    },
  });
}
