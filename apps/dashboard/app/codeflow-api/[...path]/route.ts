import { proxyToOrchestrator } from "../../../lib/apiProxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ path?: string[] }> };

async function handle(request: Request, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  return proxyToOrchestrator(request, path ?? []);
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
