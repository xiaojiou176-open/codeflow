import { afterEach, describe, expect, it, vi } from "vitest";

import { proxyToOrchestrator } from "../lib/apiProxy";

const ENV = { CODEFLOW_API_BASE: "http://127.0.0.1:10000", CODEFLOW_API_TOKEN: "server-token" };

function browserRequest(path: string, init: RequestInit & { headers?: Record<string, string> } = {}): Request {
  return new Request(`http://127.0.0.1:3100/codeflow-api/${path}`, {
    ...init,
    headers: { host: "127.0.0.1:3100", ...init.headers },
  });
}

function upstream() {
  return vi.fn(async (_url: unknown, _init?: RequestInit) => new Response("[]", { status: 200 }));
}

describe("dashboard API proxy", () => {
  it("adds the server token and drops what the browser sent", async () => {
    const fetchImpl = upstream();
    const request = browserRequest("api/runs?limit=5", {
      headers: { authorization: "Bearer from-browser", cookie: "a=b", "sec-fetch-site": "same-origin" },
    });

    const response = await proxyToOrchestrator(request, ["api", "runs"], { env: ENV, fetchImpl });

    expect(response.status).toBe(200);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:10000/api/runs?limit=5");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer server-token");
    expect(headers.get("cookie")).toBeNull();
  });

  it("forwards a POST that comes from the dashboard itself", async () => {
    const fetchImpl = upstream();
    const request = browserRequest("api/rum/web-vitals", {
      method: "POST",
      body: "{}",
      headers: { origin: "http://127.0.0.1:3100", "content-type": "application/json" },
    });

    const response = await proxyToOrchestrator(request, ["api", "rum", "web-vitals"], { env: ENV, fetchImpl });

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a POST from another site", { method: "POST", headers: { origin: "https://example.com" } }],
    ["a POST without an Origin", { method: "POST" }],
    ["a POST from another local port", { method: "POST", headers: { origin: "http://127.0.0.1:8080" } }],
    ["a GET the browser marks cross-site", { headers: { "sec-fetch-site": "cross-site" } }],
    ["a DNS-rebinding page", { headers: { host: "attacker.example:3100" } }],
  ])("refuses %s and never calls the API", async (_name, init) => {
    const fetchImpl = upstream();

    const response = await proxyToOrchestrator(browserRequest("api/runs", init), ["api", "runs"], {
      env: ENV,
      fetchImpl,
    });

    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts a host name listed in CODEFLOW_DASHBOARD_ALLOWED_HOSTS", async () => {
    const fetchImpl = upstream();
    const request = browserRequest("api/runs", { headers: { host: "dash.internal:3100" } });

    const response = await proxyToOrchestrator(request, ["api", "runs"], {
      env: { ...ENV, CODEFLOW_DASHBOARD_ALLOWED_HOSTS: "dash.internal" },
      fetchImpl,
    });

    expect(response.status).toBe(200);
  });

  it.each([[[]], [["health"]], [["api", "..", "health"]]])("only forwards paths under api/ (%j)", async (segments) => {
    const fetchImpl = upstream();

    const response = await proxyToOrchestrator(browserRequest("x"), segments as string[], { env: ENV, fetchImpl });

    expect(response.status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("answers 502 when the API is down", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("connect ECONNREFUSED");
    });

    const response = await proxyToOrchestrator(browserRequest("api/runs"), ["api", "runs"], { env: ENV, fetchImpl });

    expect(response.status).toBe(502);
  });
});

describe("dashboard API base", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("sends browser calls to the same-origin proxy", async () => {
    vi.resetModules();
    const { resolveApiBaseForRuntime } = await import("../lib/api");

    expect(resolveApiBaseForRuntime()).toBe(`${window.location.origin}/codeflow-api`);
  });

  it("calls the API directly from server code", async () => {
    vi.stubGlobal("window", undefined);
    vi.resetModules();
    const { resolveApiBaseForRuntime } = await import("../lib/api");

    expect(resolveApiBaseForRuntime()).toBe("http://127.0.0.1:10000");
  });

  it("sends web vitals through the proxy", async () => {
    const sendBeacon = vi.fn((_url: string, _body?: BodyInit | null) => true);
    vi.stubGlobal("navigator", { sendBeacon, userAgent: "test" });
    const { reportWebVitals } = await import("../app/reportWebVitals");

    reportWebVitals({ id: "v1", name: "LCP", value: 1, startTime: 0, label: "web-vital" });

    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(sendBeacon.mock.calls[0][0]).toBe(`${window.location.origin}/codeflow-api/api/rum/web-vitals`);
  });
});
