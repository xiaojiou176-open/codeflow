import { resolveServerApiBase } from "./env";

/**
 * Server-only. Forwards browser requests made to BROWSER_API_PROXY_PATH
 * (see apiProxyPath.ts) to the orchestrator API and adds the bearer token from
 * the server environment, so the token never reaches the browser bundle.
 *
 * The API trusts whoever holds the token and takes the operator role from the
 * x-codeflow-role header. So the proxy sets that header itself, from
 * CODEFLOW_DASHBOARD_OPERATOR_ROLE, and never from the browser. Without that
 * setting it forwards only the reads that show run records.
 */

const FORWARDED_REQUEST_HEADERS = ["accept", "accept-language", "content-type", "last-event-id", "user-agent"];

const DROPPED_RESPONSE_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "set-cookie",
  "transfer-encoding",
]);

const READ_METHODS = new Set(["GET", "HEAD"]);
const ALLOWED_METHODS = new Set([...READ_METHODS, "POST"]);

/** What the run list, run detail and compare pages read from the browser. */
const RUN_RECORD_PATHS = [
  /^api\/runs$/,
  /^api\/runs\/[^/]+$/,
  /^api\/runs\/[^/]+\/(events|diff|reports)$/,
  /^api\/agents\/status$/,
];

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function resolveProxyToken(env: Record<string, string | undefined> = process.env): string {
  return String(env.CODEFLOW_API_TOKEN || env.CODEFLOW_E2E_API_TOKEN || "").trim();
}

/** The role this dashboard may act as, or "" for a read-only dashboard. */
export function resolveProxyOperatorRole(env: Record<string, string | undefined> = process.env): string {
  return String(env.CODEFLOW_DASHBOARD_OPERATOR_ROLE || "").trim().toUpperCase();
}

/**
 * The proxy lends out the server's API token, so it only answers a browser that
 * reached the dashboard by a local name. This stops DNS-rebinding pages, which
 * reach 127.0.0.1 under their own host name. Add other names with
 * CODEFLOW_DASHBOARD_ALLOWED_HOSTS (comma separated).
 */
function allowedHost(request: Request, env: Record<string, string | undefined>): string | null {
  const host = request.headers.get("host") || new URL(request.url).host;
  const extra = String(env.CODEFLOW_DASHBOARD_ALLOWED_HOSTS || "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  try {
    const { hostname } = new URL(`http://${host}`);
    return LOOPBACK_HOSTNAMES.has(hostname) || extra.includes(hostname) ? host : null;
  } catch {
    return null;
  }
}

/** Browsers set Sec-Fetch-Site and Origin themselves; page scripts cannot forge them. */
function fromThisDashboard(request: Request, host: string, method: string): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    // Browsers send Origin with every POST, including same-origin ones.
    return READ_METHODS.has(method);
  }
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** One path segment as the API will see it: no empty, dot or slash-carrying parts. */
function isPlainSegment(part: string): boolean {
  return part !== "" && part !== "." && part !== ".." && !/[/\\]/.test(part);
}

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ detail: message }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export async function proxyToOrchestrator(
  request: Request,
  pathSegments: string[],
  options: { fetchImpl?: typeof fetch; env?: Record<string, string | undefined> } = {},
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    return jsonError(405, "method not allowed");
  }
  if (pathSegments[0] !== "api" || !pathSegments.every(isPlainSegment)) {
    return jsonError(404, "not found");
  }
  const env = options.env ?? process.env;
  const host = allowedHost(request, env);
  if (!host || !fromThisDashboard(request, host, method)) {
    return jsonError(403, "request refused: not from this dashboard");
  }
  const role = resolveProxyOperatorRole(env);
  const path = pathSegments.join("/");
  if (!role && !(READ_METHODS.has(method) && RUN_RECORD_PATHS.some((pattern) => pattern.test(path)))) {
    return jsonError(403, "this dashboard is read-only: set CODEFLOW_DASHBOARD_OPERATOR_ROLE on the dashboard server");
  }

  const incoming = new URL(request.url);
  const target = `${resolveServerApiBase(env)}/${pathSegments.map(encodeURIComponent).join("/")}${incoming.search}`;

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  const token = resolveProxyToken(env);
  if (token) {
    headers.set("authorization", `Bearer ${token}`);
  }
  if (role && !READ_METHODS.has(method)) {
    headers.set("x-codeflow-role", role);
  }

  const init: RequestInit & { duplex?: "half" } = {
    method,
    headers,
    cache: "no-store",
    redirect: "manual",
    signal: request.signal,
  };
  if (method === "POST") {
    init.body = await request.arrayBuffer();
  }

  let upstream: Response;
  try {
    upstream = await (options.fetchImpl ?? fetch)(target, init);
  } catch {
    return jsonError(502, "orchestrator API unreachable");
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
      responseHeaders.set(key, value);
    }
  });
  responseHeaders.set("cache-control", "no-store");
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
