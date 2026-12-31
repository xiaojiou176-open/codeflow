"use client";

import { detectPreferredUiLocale } from "@codeflow/frontend-shared/uiLocale";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { sanitizeUiError, uiErrorDetail } from "../lib/uiError";

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  const locale = detectPreferredUiLocale();
  const copy =
    locale === "zh-CN"
      ? {
          fallback: "这个页面没有加载成功",
          title: "这个页面没有加载成功",
          description: "请重新加载。如果还是失败，请确认 CodeFlow API 正在运行，并且 Dashboard 用的是同一个 API token。",
          retry: "重新加载",
        }
      : {
          fallback: "This page did not load",
          title: "This page did not load",
          description: "Reload the page. If it still fails, check that the CodeFlow API is running and that the dashboard uses the same API token.",
          retry: "Reload",
        };
  const safeMessage = sanitizeUiError(error, copy.fallback);
  console.error(`[dashboard-error-boundary] ${uiErrorDetail(error)}`);

  return (
    <main className="grid" aria-labelledby="dashboard-error-title">
      <header className="app-section">
        <div className="section-header">
          <div>
            <h1 id="dashboard-error-title">{copy.title}</h1>
            <p>{copy.description}</p>
          </div>
        </div>
      </header>
      <section className="app-section" aria-label="Error state">
        <Card className="alert alert-danger" role="alert">
          <p className="mono">{safeMessage}</p>
          <div className="toolbar mt-2">
            <Button type="button" variant="default" onClick={reset}>
              {copy.retry}
            </Button>
          </div>
        </Card>
      </section>
    </main>
  );
}
