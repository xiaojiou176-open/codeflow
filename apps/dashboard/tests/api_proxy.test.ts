import { afterEach, describe, expect, it, vi } from "vitest";

import { proxyToOrchestrator } from "../lib/apiProxy";

const ENV = { CODEFLOW_API_BASE: "http://127.0.0.1:10000", CODEFLOW_API_TOKEN: "server-token" };
const ACTING = { ...ENV, CODEFLOW_DASHBOARD_OPERATOR_ROLE: "owner" };
const SAME_ORIGIN = { origin: "http://127.0.0.1:3100" };

// Every POST route of the orchestrator API (apps/orchestrator/src/codeflow_orch/api).
const API_WRITES = [
  "api/god-mode/approve",
  "api/runs/run-1/rollback",
  "api/runs/run-1/reject",
  "api/runs/run-1/replay",
  "api/runs/run-1/verify",
  "api/runs/run-1/reexec",
  "api/runs/run-1/evidence/promote",
  "api/runs/run-1/copilot-brief",
  "api/workflows/wf-1/copilot-brief",
  "api/queue/from-run/run-1",
  "api/queue/from-run/run-1/preview",
  "api/queue/run-next",
  "api/queue/q-1/cancel",
  "api/agents/roles/WORKER/config/preview",
  "api/agents/roles/WORKER/config/apply",
  "api/locks/release",
  "api/intake",
  "api/intake/preview",
  "api/intake/preview/copilot-brief",
  "api/intake/in-1/answers",
  "api/intake/in-1/run",
  "api/pm/intake",
  "api/pm/intake/preview",
  "api/pm/intake/preview/copilot-brief",
  "api/pm/intake/in-1/answer",
  "api/pm/intake/in-1/run",
  "api/pm/sessions/s-1/messages",
  "api/rum/web-vitals",
  // A write added to the API later is refused too.
  "api/anything/new",
  "api/runs",
  "api/runs/run-1",
];

function browserRequest(path: string, init: RequestInit & { headers?: Record<string, string> } = {}): Request {
  return new Request(`http://127.0.0.1:3100/codeflow-api/${path}`, {
    ...init,
    headers: { host: "127.0.0.1:3100", ...init.headers },
  });
}

function upstream() {
  return vi.fn(async (_url: unknown, _init?: RequestInit) => new Response("[]", { status: 200 }));
}

function segments(path: string): string[] {
  return path.split("?")[0].split("/");
}

async function send(path: string, env: Record<string, string>, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const fetchImpl = upstream();
  const response = await proxyToOrchestrator(browserRequest(path, init), segments(path), { env, fetchImpl });
  return { response, fetchImpl };
}

function forwardedHeaders(fetchImpl: ReturnType<typeof upstream>): Headers {
  return new Headers(fetchImpl.mock.calls[0][1]?.headers);
}

describe("dashboard API proxy, read-only by default", () => {
  it.each([
    "api/runs",
    "api/runs/run-1",
    "api/runs/run-1/events?limit=5",
    "api/runs/run-1/diff",
    "api/runs/run-1/reports",
    "api/agents/status?run_id=run-1",
  ])("forwards the run record read %s", async (path) => {
    const { response, fetchImpl } = await send(path, ENV);

    expect(response.status).toBe(200);
    expect(fetchImpl.mock.calls[0][0]).toBe(`http://127.0.0.1:10000/${path}`);
    expect(forwardedHeaders(fetchImpl).get("authorization")).toBe("Bearer server-token");
  });

  it("drops the browser's role, credentials and anything it does not need", async () => {
    const { fetchImpl } = await send("api/runs", ENV, {
      headers: {
        accept: "application/json",
        authorization: "Bearer from-browser",
        cookie: "codeflow_api_token=a",
        "x-codeflow-role": "OWNER",
        "x-codeflow-lane": "canary",
        "sec-fetch-site": "same-origin",
      },
    });

    const headers = forwardedHeaders(fetchImpl);
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.get("authorization")).toBe("Bearer server-token");
    expect(headers.get("x-codeflow-role")).toBeNull();
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("x-codeflow-lane")).toBeNull();
  });

  it.each(API_WRITES)("never sends POST %s to the API, whatever role the browser claims", async (path) => {
    const { response, fetchImpl } = await send(path, ENV, {
      method: "POST",
      body: "{}",
      headers: { ...SAME_ORIGIN, "content-type": "application/json", "x-codeflow-role": "OWNER" },
    });

    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["PUT", "PATCH", "DELETE"])("never sends %s to the API", async (method) => {
    const { response, fetchImpl } = await send("api/runs/run-1", ACTING, { method, headers: SAME_ORIGIN });

    expect(response.status).toBe(405);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not let the browser-side role setting allow writes", async () => {
    const env = { ...ENV, NEXT_PUBLIC_CODEFLOW_OPERATOR_ROLE: "OWNER" };

    const { response, fetchImpl } = await send("api/god-mode/approve", env, {
      method: "POST",
      body: "{}",
      headers: SAME_ORIGIN,
    });

    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      detail: "this dashboard is read-only: set CODEFLOW_DASHBOARD_OPERATOR_ROLE on the dashboard server",
    });
  });

  it.each(["api/pm/sessions", "api/agents/roles/WORKER/config", "api/policies", "api/god-mode/pending", "api/locks"])(
    "does not forward %s, which no run record page reads",
    async (path) => {
      const { response, fetchImpl } = await send(path, ENV);

      expect(response.status).toBe(403);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["no path", []],
    ["a path outside api/", ["health"]],
    ["a parent segment", ["api", "runs", "..", "god-mode"]],
    ["a dot segment", ["api", "runs", ".", "diff"]],
    ["a slash inside a segment", ["api", "runs", "x/../../locks"]],
    ["a backslash inside a segment", ["api", "runs", "x\\..\\locks"]],
  ])("only forwards plain paths under api/, not %s", async (_name, parts) => {
    const fetchImpl = upstream();

    const response = await proxyToOrchestrator(browserRequest("x"), parts, { env: ACTING, fetchImpl });

    expect(response.status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("dashboard API proxy with CODEFLOW_DASHBOARD_OPERATOR_ROLE", () => {
  it("sends the server's role with a write, not the browser's", async () => {
    const { response, fetchImpl } = await send("api/god-mode/approve", ACTING, {
      method: "POST",
      body: '{"run_id":"run-1"}',
      headers: { ...SAME_ORIGIN, "content-type": "application/json", "x-codeflow-role": "TECH_LEAD" },
    });

    expect(response.status).toBe(200);
    expect(forwardedHeaders(fetchImpl).get("x-codeflow-role")).toBe("OWNER");
    const body = fetchImpl.mock.calls[0][1]?.body as ArrayBuffer;
    expect(new TextDecoder().decode(body)).toBe('{"run_id":"run-1"}');
  });

  it("also forwards the reads of the other dashboard pages", async () => {
    const { response } = await send("api/pm/sessions", ACTING);

    expect(response.status).toBe(200);
  });

  it.each([
    ["a POST from another site", { method: "POST", headers: { origin: "https://example.com" } }],
    ["a POST without an Origin", { method: "POST" }],
    ["a POST from another local port", { method: "POST", headers: { origin: "http://127.0.0.1:8080" } }],
    ["a GET the browser marks cross-site", { headers: { "sec-fetch-site": "cross-site" } }],
    ["a DNS-rebinding page", { headers: { host: "attacker.example:3100" } }],
  ])("refuses %s and never calls the API", async (_name, init) => {
    const { response, fetchImpl } = await send("api/runs", ACTING, init);

    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts a host name listed in CODEFLOW_DASHBOARD_ALLOWED_HOSTS", async () => {
    const env = { ...ENV, CODEFLOW_DASHBOARD_ALLOWED_HOSTS: "dash.internal" };

    const { response } = await send("api/runs", env, { headers: { host: "dash.internal:3100" } });

    expect(response.status).toBe(200);
  });

  it("answers 502 when the API is down", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("connect ECONNREFUSED");
    });

    const response = await proxyToOrchestrator(browserRequest("api/runs"), ["api", "runs"], { env: ENV, fetchImpl });

    expect(response.status).toBe(502);
  });
});

describe("dashboard API address", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("sends browser calls to the same-origin proxy", async () => {
    vi.resetModules();
    const { resolveApiBaseForRuntime } = await import("../lib/api");

    expect(resolveApiBaseForRuntime()).toBe(`${window.location.origin}/codeflow-api`);
  });

  it.each([
    ["nothing is set", {}, "http://127.0.0.1:10000"],
    ["only CODEFLOW_API_BASE is set", { CODEFLOW_API_BASE: "http://127.0.0.1:19001/" }, "http://127.0.0.1:19001"],
    ["only the public address is set", { NEXT_PUBLIC_CODEFLOW_API_BASE: "http://127.0.0.1:19002" }, "http://127.0.0.1:19002"],
    [
      "both are set",
      { CODEFLOW_API_BASE: "http://127.0.0.1:19001", NEXT_PUBLIC_CODEFLOW_API_BASE: "http://127.0.0.1:19002" },
      "http://127.0.0.1:19001",
    ],
  ])("uses one address for the first render and for later refreshes when %s", async (_name, settings, expected) => {
    for (const [key, value] of Object.entries(settings)) {
      vi.stubEnv(key, value as string);
    }
    vi.stubGlobal("window", undefined);
    vi.resetModules();
    const { resolveApiBaseForRuntime } = await import("../lib/api");
    const fetchImpl = upstream();

    await proxyToOrchestrator(browserRequest("api/runs"), ["api", "runs"], { fetchImpl });

    expect(resolveApiBaseForRuntime()).toBe(expected);
    expect(fetchImpl.mock.calls[0][0]).toBe(`${expected}/api/runs`);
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
