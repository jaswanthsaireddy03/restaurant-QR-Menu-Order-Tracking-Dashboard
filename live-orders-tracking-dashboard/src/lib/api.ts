export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "http://127.0.0.1:8787";

const DASHBOARD_TOKEN_KEY = "qreats_dashboard_jwt";

export function getDashboardToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(DASHBOARD_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setDashboardToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(DASHBOARD_TOKEN_KEY, token);
  } catch {
    // ignore
  }
}

export function clearDashboardToken(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(DASHBOARD_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function getWebSocketUrl(token: string): string {
  const wsBase = API_BASE_URL.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  return `${wsBase}/ws/orders?token=${encodeURIComponent(token)}`;
}

export async function dashboardFetch(
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  const token = getDashboardToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });
}
