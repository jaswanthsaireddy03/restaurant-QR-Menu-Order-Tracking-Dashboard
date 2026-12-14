import { DurableObject } from "cloudflare:workers";
import type { Env } from "../types";

export interface BroadcastEvent {
  type: "order:created" | "order:updated" | "order:synced" | "connected";
  timestamp: string;
  order?: unknown;
  meta?: Record<string, unknown>;
}

/**
 * Hibernatable WebSocket Durable Object coordinating real-time updates
 * across all connected Live Orders Tracking Dashboards.
 */
export class OrdersHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Internal broadcast endpoint called by the Worker API
    if (request.method === "POST" && url.pathname === "/broadcast") {
      const event = (await request.json()) as BroadcastEvent;
      const payload = JSON.stringify(event);
      const sockets = this.ctx.getWebSockets();
      let delivered = 0;

      for (const ws of sockets) {
        try {
          ws.send(payload);
          delivered++;
        } catch {
          try {
            ws.close(1011, "Send failed");
          } catch {
            // ignore
          }
        }
      }

      return Response.json({ delivered, connected: sockets.length });
    }

    if (request.method === "GET" && url.pathname === "/stats") {
      return Response.json({ connected: this.ctx.getWebSockets().length });
    }

    // WebSocket upgrade endpoint
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server);
      server.send(
        JSON.stringify({
          type: "connected",
          timestamp: new Date().toISOString(),
          meta: { connectedClients: this.ctx.getWebSockets().length },
        } satisfies BroadcastEvent)
      );

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response("Not found", { status: 404 });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message === "string" && message === "ping") {
      try {
        ws.send("pong");
      } catch {
        // ignore
      }
    }
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
  }
}
