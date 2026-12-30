import { resolveDashboardApiBase } from "./env";

/**
 * Server-only. Forwards browser requests made to BROWSER_API_PROXY_PATH
 * (see apiProxyPath.ts) to the orchestrator API and adds the bearer token from
 * the server environment, so the token never reaches the browser bundle.
 */

const DROPPED_REQUEST_HEADERS = new Set([
  "authorization",
  "connection",
  "content-length",
  "cookie",
  "host",
  "keep-alive",
  "origin",
  "referer",
  "transfer-encoding",
  "upgrade",
]);

const DROPPED_RESPONSE_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "set-cookie",
  "transfer-encoding",
]);

const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST"]);

export function resolveProxyTargetBase(env: Record<string, string | undefined> = process.env): string {
  const serverOnly = String(env.CODEFLOW_API_BASE || "").trim();
  return (serverOnly || resolveDashboardApiBase()).replace(/\/+$/, "");
}

export function resolveProxyToken(env: Record<string, string | undefined> = process.env): string {
  return String(env.CODEFLOW_API_TOKEN || env.CODEFLOW_E2E_API_TOKEN || "").trim();
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    // Browsers always send Origin on cross-origin POSTs; same-origin fetches may omit it.
    return true;
  }
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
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
  if (pathSegments.length === 0 || pathSegments[0] !== "api" || pathSegments.some((part) => part === ".." || part === "")) {
    return jsonError(404, "not found");
  }
  if (method !== "GET" && method !== "HEAD" && !sameOrigin(request)) {
    return jsonError(403, "cross-origin request refused");
  }

  const env = options.env ?? process.env;
  const incoming = new URL(request.url);
  const target = `${resolveProxyTargetBase(env)}/${pathSegments.map(encodeURIComponent).join("/")}${incoming.search}`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!DROPPED_REQUEST_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  const token = resolveProxyToken(env);
  if (token) {
    headers.set("authorization", `Bearer ${token}`);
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
