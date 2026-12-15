export const IST_TIMEZONE = "Asia/Kolkata";

export function getTodayIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const gp = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${gp("year")}-${gp("month")}-${gp("day")}`;
}

export function getYesterdayIST(now: Date = new Date()): string {
  const todayStr = getTodayIST(now);
  const todayUtc = new Date(`${todayStr}T00:00:00Z`);
  return new Date(todayUtc.getTime() - 86400000).toISOString().slice(0, 10);
}

export function getCurrentMonthIST(now: Date = new Date()): string {
  return getTodayIST(now).slice(0, 7);
}

export function formatCurrentSystemDateIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
}

function parseISTDateAndTimeToDate(
  date?: string | null,
  time?: string | null
): Date | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const cleanTime =
    time && /^\d{2}:\d{2}(:\d{2})?$/.test(time.trim())
      ? time.trim().length === 5
        ? `${time.trim()}:00`
        : time.trim()
      : "00:00:00";
  const d = new Date(`${date}T${cleanTime}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseIsoOrSQLiteUtc(raw?: string | null): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Normalize SQLite 'YYYY-MM-DD HH:MM:SS' as UTC if encountered
  const normalized =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed.replace(" ", "T")}Z`
      : trimmed;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a Date object in Asia/Kolkata (IST) as "15 Dec 2026, 03:02 PM".
 */
export function formatDateInIST(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);

  const gp = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = gp("day").padStart(2, "0");
  const month = gp("month");
  const year = gp("year");
  let hour = gp("hour").padStart(2, "0");
  if (hour === "00") hour = "12";
  const minute = gp("minute").padStart(2, "0");
  const dayPeriod = gp("dayPeriod").toUpperCase() || "AM";

  return `${day} ${month} ${year}, ${hour}:${minute} ${dayPeriod}`;
}

/**
 * Formats an IST date string ("YYYY-MM-DD") as "15 Dec 2026".
 * Never fabricates a date if the input is missing.
 */
export function formatISTDateShort(dateStr?: string | null): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "—";
  const d = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).formatToParts(d);
  const gp = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${gp("day").padStart(2, "0")} ${gp("month")} ${gp("year")}`;
}

/**
 * Formats an order creation or completion timestamp reliably in Asia/Kolkata as "15 Dec 2026, 03:02 PM".
 * Prefers explicit IST date+time when available, or converts ISO UTC timestamp to IST.
 */
export function formatOrderTimestampIST(options: {
  iso?: string | null;
  date?: string | null;
  time?: string | null;
}): string {
  const fromIso = parseIsoOrSQLiteUtc(options.iso);
  if (fromIso && !options.date) {
    return formatDateInIST(fromIso);
  }
  const fromDateAndTime = parseISTDateAndTimeToDate(options.date, options.time);
  if (fromDateAndTime) {
    // If time was missing but ISO exists, prefer ISO for accurate time
    if (!options.time && fromIso) {
      return formatDateInIST(fromIso);
    }
    return formatDateInIST(fromDateAndTime);
  }
  if (fromIso) {
    return formatDateInIST(fromIso);
  }
  return "—";
}
