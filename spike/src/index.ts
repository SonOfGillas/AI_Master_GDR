import { PAGE } from "./page";
import type { Env } from "./spike-do";

export { SpikeDO } from "./spike-do";

/** Constant-time comparison: hash both sides so lengths always match. */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  if (!expected) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
    }

    if (url.pathname.startsWith("/spike/")) {
      // Browsers cannot set headers on WebSocket upgrades, so the key may also come as ?key=.
      const key = request.headers.get("x-admin-key") ?? url.searchParams.get("key") ?? "";
      if (!(await sameSecret(key, env.ADMIN_KEY))) {
        return new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      const stub = env.SPIKE.get(env.SPIKE.idFromName("spike"));
      return stub.fetch(request);
    }

    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
