/** Evaluates whether daily maintenance auto-reminders are currently active in the society's timezone. */
export function evaluateMaintenanceReminderWindow(
  settings: Record<string, unknown> | null | undefined,
  now = new Date(),
): {
  enabled: boolean;
  today: string;
  month: string;
  dayOfMonth: number;
  hhmm: string;
  startDay: number;
  reminderTime: string;
  isActive: boolean;
} {
  const enabled = settings ? settings["reminders_enabled"] !== false : true;
  const startDay = Math.max(1, Math.min(31, Number(settings?.["reminder_start_day"] ?? 10) || 10));
  const rawTime = typeof settings?.["reminder_time"] === "string" ? settings["reminder_time"].trim() : "09:00";
  const reminderTime = /^\d{2}:\d{2}/.test(rawTime) ? rawTime.slice(0, 5) : "09:00";
  const rawTz = typeof settings?.["reminder_timezone"] === "string" && settings["reminder_timezone"].trim()
    ? settings["reminder_timezone"].trim()
    : "Asia/Kolkata";

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: rawTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  }

  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const year = pick("year") || "2026";
  const monthNum = pick("month") || "01";
  const day = pick("day") || "01";
  const rawHour = pick("hour") || "00";
  const hour = rawHour === "24" ? "00" : rawHour.padStart(2, "0");
  const minute = (pick("minute") || "00").padStart(2, "0");

  const today = `${year}-${monthNum}-${day}`;
  const month = `${year}-${monthNum}`;
  const dayOfMonth = Number(day);
  const hhmm = `${hour}:${minute}`;
  const isActive = enabled && dayOfMonth >= startDay && hhmm >= reminderTime;

  return { enabled, today, month, dayOfMonth, hhmm, startDay, reminderTime, isActive };
}
