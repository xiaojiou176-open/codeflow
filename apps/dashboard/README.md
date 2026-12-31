# CodeFlow Dashboard

The dashboard shows runs, changes, test results and logs. Start the API and dashboard with the [local setup instructions](../../README.md#dashboard).

## Review a run

1. Open `/runs` and filter by status. Select a task to open its run.
2. Check the branch name, allowed paths and test results. Read the patch and logs, then expand a report to see the saved JSON.
3. To compare runs, choose an earlier run and click **Compare**. This requires two runs and a dashboard server with permission to start a replay. Open **View run comparison** to read the result.

The list and detail pages use [CodeFlow terminology](../../docs/GLOSSARY.md). Edit their English and Chinese labels in `components/run-view/runViewCopy.ts`. A request error is shown separately from an empty patch, missing report or check that did not run.

## Local configuration

- Keep the API and dashboard on `127.0.0.1`. The dashboard has no individual sign-in. Anyone with access shares the server's permissions.
- Set `CODEFLOW_API_TOKEN` on both servers. Browser requests go to `app/codeflow-api/[...path]`. The proxy adds the token and ignores browser-supplied roles.
- By default the proxy only reads run records. To enable writes, set `CODEFLOW_DASHBOARD_OPERATOR_ROLE` on the dashboard server to a role the API accepts, such as `OWNER`. Restart the dashboard after changing it.
- Server rendering and the proxy use `CODEFLOW_API_BASE`, then `NEXT_PUBLIC_CODEFLOW_API_BASE`, then `NEXT_PUBLIC_API_BASE`. The default is `http://127.0.0.1:10000`.
- The orchestrator runs the task file. Workflow, session and agent pages read API data and reports. The task file remains the execution authority.

## Dependency maintenance

Keep the overrides in the root `package.json`, the root `pnpm-lock.yaml` and `apps/dashboard/pnpm-lock.yaml` in sync. Document security changes here in the same patch.

The overrides cover `yaml` through `cosmiconfig`, `picomatch`, `brace-expansion`, `lodash-es` through Lighthouse and `follow-redirects`. The dead-code check skips the optional `depcheck` package when it is absent.

## Common Troubleshooting

- Dependencies missing: `pnpm --dir apps/dashboard install`
- Test failure: `pnpm --dir apps/dashboard test`
- Typecheck: `pnpm --dir apps/dashboard exec tsc -p tsconfig.typecheck.json --noEmit`

## Regression checks

Run `pnpm --dir apps/dashboard run test:target` for component tests. With the Python toolchain and Playwright Chromium installed, run the following from the repository root to check the read-only and operator flows.

```bash
bash scripts/run_orchestrator_pytest.sh apps/orchestrator/tests/e2e/test_dashboard_e2e.py -m e2e
```
