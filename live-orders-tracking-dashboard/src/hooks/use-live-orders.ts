"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  dashboardFetch,
  getDashboardToken,
  getWebSocketUrl,
} from "@/lib/api";
import {
  mapBackendOrder,
  type BackendOrderDto,
  type Order,
  type OrderCounts,
  type OrderStatus,
  type OrderType,
  type PaymentStatus,
  type UpdateOrderPayload,
} from "@/types/order";

export type ConnectionMode = "websocket" | "polling" | "disconnected";

interface UseLiveOrdersOptions {
  authenticated: boolean;
  onNewOrder?: (order: Order) => void;
}

const POLL_FALLBACK_MS = 5000;
const NEW_BADGE_DURATION_MS = 10000;

function computeCounts(orders: Order[]): OrderCounts {
  const byStatus: Record<string, number> = {
    New: 0,
    Accepted: 0,
    Preparing: 0,
    Ready: 0,
    "Out for Delivery": 0,
    Completed: 0,
    Cancelled: 0,
  };
  const activeByType: Record<OrderType, number> = {
    delivery: 0,
    dine_in: 0,
    take_away: 0,
  };

  for (const o of orders) {
    byStatus[o.orderStatus] = (byStatus[o.orderStatus] ?? 0) + 1;
    if (o.orderStatus !== "Completed" && o.orderStatus !== "Cancelled") {
      activeByType[o.orderType] = (activeByType[o.orderType] ?? 0) + 1;
    }
  }

  return {
    total: orders.length,
    byStatus,
    activeByType,
  };
}

export function useLiveOrders({ authenticated, onNewOrder }: UseLiveOrdersOptions) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState<OrderCounts>({
    total: 0,
    byStatus: {
      New: 0,
      Accepted: 0,
      Preparing: 0,
      Ready: 0,
      "Out for Delivery": 0,
      Completed: 0,
      Cancelled: 0,
    },
    activeByType: { delivery: 0, dine_in: 0, take_away: 0 },
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connectionMode, setConnectionMode] =
    useState<ConnectionMode>("disconnected");
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  const onNewOrderRef = useRef(onNewOrder);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef(false);
  const completingIdsRef = useRef<Set<string>>(new Set());
  const newTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  useEffect(() => {
    onNewOrderRef.current = onNewOrder;
  }, [onNewOrder]);

  const markNewTemporarily = useCallback((orderId: string) => {
    const existingTimer = newTimersRef.current.get(orderId);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, isNew: false } : o))
      );
      newTimersRef.current.delete(orderId);
    }, NEW_BADGE_DURATION_MS);

    newTimersRef.current.set(orderId, timer);
  }, []);

  const fetchOrdersSnapshot = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await dashboardFetch("/api/admin/orders?limit=5000");
      if (res.status === 401) {
        setAuthExpired(true);
        setIsLoading(false);
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        orders: BackendOrderDto[];
      };

      const mapped = (data.orders ?? []).map((dto) => {
        const alreadyKnown = knownIdsRef.current.has(dto.id);
        const isNewlyArrived = initialLoadDoneRef.current && !alreadyKnown;
        const order = mapBackendOrder(dto, isNewlyArrived);
        if (isNewlyArrived) {
          markNewTemporarily(order.id);
          onNewOrderRef.current?.(order);
        }
        return order;
      });

      knownIdsRef.current = new Set(mapped.map((o) => o.id));
      initialLoadDoneRef.current = true;
      setOrders(mapped);
      setCounts(computeCounts(mapped));
      setError(null);
      setAuthExpired(false);
      setLastSyncTime(new Date());
      setIsLoading(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      setError(`Connection issue (${msg}) — retrying…`);
      setIsLoading(false);
    }
  }, [authenticated, markNewTemporarily]);

  // WebSocket + automatic lightweight polling fallback
  useEffect(() => {
    if (!authenticated) {
      setIsLoading(false);
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const startPollingFallback = () => {
      if (pollTimer) return;
      setConnectionMode((prev) => (prev === "websocket" ? prev : "polling"));
      pollTimer = setInterval(() => {
        fetchOrdersSnapshot();
      }, POLL_FALLBACK_MS);
    };

    const stopPollingFallback = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const connectWs = () => {
      if (disposed) return;
      const token = getDashboardToken();
      if (!token) {
        startPollingFallback();
        return;
      }

      try {
        ws = new WebSocket(getWebSocketUrl(token));
      } catch {
        startPollingFallback();
        return;
      }

      ws.onopen = () => {
        if (disposed) return;
        setConnectionMode("websocket");
        setError(null);
        stopPollingFallback();
        // Refresh snapshot on reconnect to never miss events
        fetchOrdersSnapshot();
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send("ping");
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        if (disposed || typeof evt.data !== "string" || evt.data === "pong") {
          return;
        }
        try {
          const msg = JSON.parse(evt.data) as {
            type: string;
            order?: BackendOrderDto;
          };
          if (!msg.order) return;

          if (msg.type === "order:created") {
            const incoming = mapBackendOrder(msg.order, true);
            const isDuplicate = knownIdsRef.current.has(incoming.id);
            knownIdsRef.current.add(incoming.id);

            setOrders((prev) => {
              const filtered = prev.filter((o) => o.id !== incoming.id);
              const next = [incoming, ...filtered];
              setCounts(computeCounts(next));
              return next;
            });
            setLastSyncTime(new Date());

            if (!isDuplicate) {
              markNewTemporarily(incoming.id);
              onNewOrderRef.current?.(incoming);
            }
          } else if (
            msg.type === "order:updated" ||
            msg.type === "order:synced"
          ) {
            const updated = mapBackendOrder(msg.order, false);
            setOrders((prev) => {
              const exists = prev.some((o) => o.id === updated.id);
              const next = exists
                ? prev.map((o) =>
                    o.id === updated.id
                      ? { ...updated, isNew: o.isNew }
                      : o
                  )
                : [updated, ...prev];
              setCounts(computeCounts(next));
              return next;
            });
            setLastSyncTime(new Date());
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      ws.onerror = () => {
        if (disposed) return;
        startPollingFallback();
      };

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (disposed) return;
        startPollingFallback();
        reconnectTimer = setTimeout(connectWs, 5000);
      };
    };

    // Initial load immediately, then establish WebSocket
    fetchOrdersSnapshot();
    connectWs();

    return () => {
      disposed = true;
      stopPollingFallback();
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
      for (const timer of newTimersRef.current.values()) {
        clearTimeout(timer);
      }
      newTimersRef.current.clear();
    };
  }, [authenticated, fetchOrdersSnapshot, markNewTemporarily]);

  const updateOrderStatus = useCallback(
    async (
      orderId: string,
      orderStatus: OrderStatus,
      paymentStatus?: PaymentStatus
    ): Promise<{ ok: boolean; alreadyCompleted?: boolean; error?: string }> => {
      if (orderStatus === "Completed") {
        if (completingIdsRef.current.has(orderId)) {
          return { ok: false, error: "Completion already in progress" };
        }
        completingIdsRef.current.add(orderId);
      }

      const nowIso = new Date().toISOString();
      const istParts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).formatToParts(new Date());
      const gp = (t: string) => istParts.find((p) => p.type === t)?.value ?? "00";
      const optDate = `${gp("year")}-${gp("month")}-${gp("day")}`;
      const optTime = `${gp("hour") === "24" ? "00" : gp("hour")}:${gp("minute")}:${gp("second")}`;

      // Optimistic update
      setOrders((prev) => {
        const next = prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                orderStatus,
                paymentStatus: paymentStatus ?? o.paymentStatus,
                completedAt:
                  orderStatus === "Completed"
                    ? o.completedAt || nowIso
                    : null,
                completedDate:
                  orderStatus === "Completed"
                    ? o.completedDate || optDate
                    : "",
                completedTime:
                  orderStatus === "Completed"
                    ? o.completedTime || optTime
                    : "",
                sheetsSyncStatus: "pending" as const,
                isNew: false,
              }
            : o
        );
        setCounts(computeCounts(next));
        return next;
      });

      try {
        const res = await dashboardFetch(
          `/api/admin/orders/${encodeURIComponent(orderId)}/status`,
          {
            method: "PATCH",
            body: JSON.stringify({
              order_status: orderStatus,
              ...(paymentStatus ? { payment_status: paymentStatus } : {}),
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.order) {
          await fetchOrdersSnapshot();
          return { ok: false, error: data.error || "Status update failed" };
        }
        const updated = mapBackendOrder(data.order, false);
        setOrders((prev) => {
          const next = prev.map((o) => (o.id === updated.id ? updated : o));
          setCounts(computeCounts(next));
          return next;
        });
        return { ok: true, alreadyCompleted: Boolean(data.alreadyCompleted) };
      } catch (err) {
        await fetchOrdersSnapshot();
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Network error",
        };
      } finally {
        if (orderStatus === "Completed") {
          completingIdsRef.current.delete(orderId);
        }
      }
    },
    [fetchOrdersSnapshot]
  );

  const resyncOrder = useCallback(
    async (orderId: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await dashboardFetch(
          `/api/admin/orders/${encodeURIComponent(orderId)}/resync`,
          { method: "POST" }
        );
        const data = await res.json().catch(() => ({}));
        if (data.order) {
          const updated = mapBackendOrder(data.order, false);
          setOrders((prev) => {
            const next = prev.map((o) => (o.id === updated.id ? updated : o));
            setCounts(computeCounts(next));
            return next;
          });
        }
        return { ok: Boolean(data.success), error: data.error };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Resync failed",
        };
      }
    },
    []
  );

  const editOrder = useCallback(
    async (
      orderId: string,
      payload: UpdateOrderPayload
    ): Promise<{ ok: boolean; order?: Order; error?: string }> => {
      try {
        const res = await dashboardFetch(
          `/api/admin/orders/${encodeURIComponent(orderId)}`,
          {
            method: "PUT",
            body: JSON.stringify(payload),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.order) {
          return { ok: false, error: data.error || "Failed to update order" };
        }
        const updated = mapBackendOrder(data.order, false);
        setOrders((prev) => {
          const next = prev.map((o) => (o.id === updated.id ? updated : o));
          setCounts(computeCounts(next));
          return next;
        });
        return { ok: true, order: updated };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Network error",
        };
      }
    },
    []
  );

  const reopenOrder = useCallback(
    async (
      orderId: string,
      targetStatus: "New" | "Accepted" | "Preparing" | "Ready" | "Out for Delivery" = "Preparing",
      reason = ""
    ): Promise<{ ok: boolean; order?: Order; error?: string }> => {
      try {
        const res = await dashboardFetch(
          `/api/admin/orders/${encodeURIComponent(orderId)}/reopen`,
          {
            method: "POST",
            body: JSON.stringify({ target_status: targetStatus, reason }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.order) {
          return { ok: false, error: data.error || "Failed to reopen order" };
        }
        const updated = mapBackendOrder(data.order, false);
        setOrders((prev) => {
          const next = prev.map((o) => (o.id === updated.id ? updated : o));
          setCounts(computeCounts(next));
          return next;
        });
        return { ok: true, order: updated };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Network error",
        };
      }
    },
    []
  );

  return {
    orders,
    counts,
    isLoading,
    error,
    connectionMode,
    lastSyncTime,
    authExpired,
    refresh: fetchOrdersSnapshot,
    updateOrderStatus,
    resyncOrder,
    editOrder,
    reopenOrder,
  };
}
