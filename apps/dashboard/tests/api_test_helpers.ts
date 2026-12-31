import { BROWSER_API_PROXY_PATH } from "../lib/apiProxyPath";

// These suites run in jsdom, so lib/api behaves as in the browser: it calls the
// same-origin proxy, which adds the API token on the server.
export const API_BASE = `${window.location.origin}${BROWSER_API_PROXY_PATH}`;

type MockResponse = {
  ok: boolean;
  status: number;
  headers?: { get: (name: string) => string };
  json?: () => Promise<unknown>;
  text?: () => Promise<string>;
};

export function jsonResponse(payload: unknown, status = 200): MockResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => payload,
  };
}

export function extractCall(calls: unknown[][], index: number): { url: string; init: RequestInit } {
  const rawCall = calls[index];
  if (!Array.isArray(rawCall) || rawCall.length < 1) {
    throw new Error(`missing fetch call #${index}`);
  }

  const url = String(rawCall?.[0] ?? "");
  const init = ((rawCall?.[1] ?? {}) as RequestInit) ?? {};
  return { url, init };
}
