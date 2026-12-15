import type { Order, OrderType } from "@/types/order";

export interface ScopedCounters {
  New: number;
  Preparing: number;
  Ready: number;
  "Out for Delivery": number;
  Completed: number;
  Cancelled: number;
}

export interface NavCounts {
  activeByType: Record<OrderType, number>;
  completed: number;
}

export function matchesOrderDate(order: Order, dateFilter: string): boolean {
  if (!dateFilter) return true;
  if (order.orderStatus === "Completed") {
    return (order.completedDate || order.orderDate) === dateFilter;
  }
  return order.orderDate === dateFilter;
}

export function getTabScopedOrders(
  orders: Order[],
  orderType?: OrderType,
  dateFilter = ""
): Order[] {
  return orders.filter((o) => {
    if (orderType && o.orderType !== orderType) return false;
    return matchesOrderDate(o, dateFilter);
  });
}

export function computeNavCounts(orders: Order[], dateFilter = ""): NavCounts {
  const activeByType: Record<OrderType, number> = {
    delivery: 0,
    dine_in: 0,
    take_away: 0,
  };
  let completed = 0;

  for (const o of orders) {
    if (!matchesOrderDate(o, dateFilter)) continue;
    if (o.orderStatus === "Completed") {
      completed++;
    } else if (o.orderStatus !== "Cancelled") {
      activeByType[o.orderType]++;
    }
  }

  return { activeByType, completed };
}

export function computeScopedCounters(orders: Order[]): ScopedCounters {
  const c: ScopedCounters = {
    New: 0,
    Preparing: 0,
    Ready: 0,
    "Out for Delivery": 0,
    Completed: 0,
    Cancelled: 0,
  };
  for (const o of orders) {
    if (o.orderStatus === "New") c.New++;
    else if (o.orderStatus === "Preparing") c.Preparing++;
    else if (o.orderStatus === "Ready") c.Ready++;
    else if (o.orderStatus === "Out for Delivery") c["Out for Delivery"]++;
    else if (o.orderStatus === "Completed") c.Completed++;
    else if (o.orderStatus === "Cancelled") c.Cancelled++;
  }
  return c;
}

export function matchesOrderSearch(order: Order, searchQuery: string): boolean {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;
  const qNoHash = q.startsWith("#") ? q.slice(1) : q;
  const prefixed = order.displayOrderNumber.toLowerCase();
  const rawDaily = order.dailyOrderNumber.toLowerCase();
  return (
    prefixed.includes(qNoHash) ||
    `#${prefixed}`.includes(q) ||
    rawDaily.includes(qNoHash) ||
    `#${rawDaily}`.includes(q) ||
    order.orderNumber.toLowerCase().includes(qNoHash) ||
    order.customerName.toLowerCase().includes(q) ||
    order.phoneNumber.toLowerCase().includes(q) ||
    order.tableNumber.toLowerCase().includes(q)
  );
}

export function filterOrdersForTab(
  tabScopedOrders: Order[],
  options: {
    statusFilter: string;
    dateFilter: string;
    searchQuery: string;
    sortOrder: "newest" | "oldest";
  }
): Order[] {
  const list = tabScopedOrders.filter((o) => {
    if (options.statusFilter === "active") {
      if (o.orderStatus === "Completed" || o.orderStatus === "Cancelled") {
        return false;
      }
    } else if (o.orderStatus !== options.statusFilter) {
      return false;
    }

    if (!matchesOrderDate(o, options.dateFilter)) {
      return false;
    }

    return matchesOrderSearch(o, options.searchQuery);
  });

  return list.sort((a, b) => {
    const cmp = a.createdAt.localeCompare(b.createdAt);
    return options.sortOrder === "newest" ? -cmp : cmp;
  });
}
