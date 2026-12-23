import type { z } from "zod";

/** Error with a stable machine-readable code, turned into JSON by the router. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export const unauthorized = (msg = "Chiave mancante o non valida") => new ApiError(401, "unauthorized", msg);
export const forbidden = (msg = "Accesso negato") => new ApiError(403, "forbidden", msg);
export const notFound = (msg = "Non trovato") => new ApiError(404, "not_found", msg);
export const badRequest = (msg: string) => new ApiError(400, "bad_request", msg);

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

const RPC_STATUS: Record<string, number> = {
  not_found: 404, bad_request: 400, forbidden: 403, character_required: 403, seat_taken: 409, already_seated: 409, stale: 409,
  turn_in_progress: 409, character_dead: 409, entry_pending: 409, not_your_turn: 409, roll_not_requested: 409,
  game_not_ready: 409, wrong_game: 409,
};

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) return json({ error: err.code, message: err.message }, err.status);
  // Durable Object RPC errors cross the boundary as plain Errors: "<code>: <message>".
  const msg = err instanceof Error ? err.message : "";
  const m = /^(not_found|bad_request|forbidden|character_required|seat_taken|already_seated|stale|turn_in_progress|character_dead|entry_pending|not_your_turn|roll_not_requested|game_not_ready|wrong_game): (.*)$/s.exec(msg);
  if (m) {
    const status = RPC_STATUS[m[1]!]!;
    const text = m[1] === "not_found" ? `Non trovato: ${m[2]}` : m[2]!;
    return json({ error: m[1], message: text }, status);
  }
  console.error("unhandled", err);
  return json({ error: "internal", message: "Errore interno del server" }, 500);
}

export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw badRequest("Corpo JSON non valido");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw badRequest(result.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  }
  return result.data;
}

// ---------- CORS ----------

export function allowedOrigin(request: Request, allowed: string): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const list = allowed.split(",").map((o) => o.trim()).filter(Boolean);
  return list.includes(origin) ? origin : null;
}

export function withCors(response: Response, origin: string | null): Response {
  if (!origin) return response;
  // WebSocket upgrade responses (101) are immutable and need no CORS headers.
  if (response.status === 101) return response;
  const res = new Response(response.body, response);
  res.headers.set("access-control-allow-origin", origin);
  res.headers.set("vary", "origin");
  return res;
}

export function preflight(origin: string | null): Response {
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": "content-type, x-admin-key, x-player-key",
      "access-control-max-age": "86400",
      vary: "origin",
    },
  });
}
