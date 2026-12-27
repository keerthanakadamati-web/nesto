import { societyDate } from "@/lib/accounting-date";
import { safeSessionGet, safeSessionSet } from "@/lib/safe-storage";

export type FestivalPresetId =
  | "christmas"
  | "newyear"
  | "sankranti"
  | "republic"
  | "ugadi"
  | "holi"
  | "eid"
  | "independence"
  | "ganesh"
  | "dussehra"
  | "diwali"
  | "custom";

export type FestivalMode = "auto" | "manual" | "off";

export type FestivalPreset = {
  id: FestivalPresetId;
  label: string;
  emoji: string;
  badgeText: string;
  title: string;
  defaultMessage: string;
  /** Fixed annual MM-DD for calendar-locked festivals; null for lunar festivals scheduled by Super Admin. */
  fixedMonthDay: string | null;
  defaultDurationDays: number;
  headerGradient: string;
  accentGradient: string;
  pillClass: string;
  decorEmojis: [string, string, string];
};

export const FESTIVAL_PRESETS: Record<FestivalPresetId, FestivalPreset> = {
  diwali: {
    id: "diwali",
    label: "Diwali",
    emoji: "🪔",
    badgeText: "Happy Diwali ✨",
    title: "Happy Diwali!",
    defaultMessage: "Wishing your family a bright, safe, and prosperous Diwali from SadanCloud!",
    fixedMonthDay: null,
    defaultDurationDays: 2,
    headerGradient: "linear-gradient(135deg, #3b1354 0%, #7c2d12 52%, #b45309 100%)",
    accentGradient: "linear-gradient(135deg, #b45309 0%, #ea580c 100%)",
    pillClass: "border-amber-300/40 bg-amber-400/20 text-amber-100",
    decorEmojis: ["🪔", "✨", "🎇"],
  },
  sankranti: {
    id: "sankranti",
    label: "Makar Sankranti / Pongal",
    emoji: "🪁",
    badgeText: "Happy Sankranti 🌾",
    title: "Happy Makar Sankranti!",
    defaultMessage: "May this harvest festival bring joy, warmth, and abundance to every home in your society!",
    fixedMonthDay: "01-14",
    defaultDurationDays: 2,
    headerGradient: "linear-gradient(135deg, #0c4a6e 0%, #0284c7 55%, #d97706 100%)",
    accentGradient: "linear-gradient(135deg, #0284c7 0%, #d97706 100%)",
    pillClass: "border-amber-200/40 bg-amber-400/20 text-amber-100",
    decorEmojis: ["🪁", "🌞", "🌾"],
  },
  ugadi: {
    id: "ugadi",
    label: "Ugadi / Gudi Padwa",
    emoji: "🌼",
    badgeText: "Happy Ugadi 🌸",
    title: "Happy Ugadi!",
    defaultMessage: "Wishing all residents a joyful, healthy, and auspicious New Year ahead!",
    fixedMonthDay: null,
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #14532d 0%, #15803d 52%, #ca8a04 100%)",
    accentGradient: "linear-gradient(135deg, #15803d 0%, #ca8a04 100%)",
    pillClass: "border-lime-200/40 bg-lime-400/20 text-lime-100",
    decorEmojis: ["🌼", "🥭", "✨"],
  },
  holi: {
    id: "holi",
    label: "Holi",
    emoji: "🎨",
    badgeText: "Happy Holi 🌈",
    title: "Happy Holi!",
    defaultMessage: "Wishing every family in your society a colorful, cheerful, and safe Holi!",
    fixedMonthDay: null,
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #701a75 0%, #db2777 50%, #ea580c 100%)",
    accentGradient: "linear-gradient(135deg, #db2777 0%, #ea580c 100%)",
    pillClass: "border-pink-200/40 bg-pink-400/25 text-pink-50",
    decorEmojis: ["🎨", "🌈", "✨"],
  },
  eid: {
    id: "eid",
    label: "Eid Mubarak",
    emoji: "🌙",
    badgeText: "Eid Mubarak ✨",
    title: "Eid Mubarak!",
    defaultMessage: "May peace, harmony, and blessings fill every home in your society!",
    fixedMonthDay: null,
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #064e3b 0%, #0f766e 55%, #b45309 100%)",
    accentGradient: "linear-gradient(135deg, #0f766e 0%, #b45309 100%)",
    pillClass: "border-emerald-200/40 bg-emerald-400/20 text-emerald-100",
    decorEmojis: ["🌙", "✨", "🏮"],
  },
  ganesh: {
    id: "ganesh",
    label: "Ganesh Chaturthi",
    emoji: "🙏",
    badgeText: "Ganpati Bappa Morya ✨",
    title: "Happy Ganesh Chaturthi!",
    defaultMessage: "May Lord Ganesha bless every flat in your society with wisdom and prosperity!",
    fixedMonthDay: null,
    defaultDurationDays: 2,
    headerGradient: "linear-gradient(135deg, #7c2d12 0%, #dc2626 52%, #d97706 100%)",
    accentGradient: "linear-gradient(135deg, #dc2626 0%, #d97706 100%)",
    pillClass: "border-amber-200/40 bg-amber-400/20 text-amber-100",
    decorEmojis: ["🙏", "🌺", "✨"],
  },
  dussehra: {
    id: "dussehra",
    label: "Dussehra / Vijayadashami",
    emoji: "🏹",
    badgeText: "Happy Dussehra ✨",
    title: "Happy Dussehra!",
    defaultMessage: "Wishing peace, victory, and good fortune to all residents and families!",
    fixedMonthDay: null,
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #4c1d95 0%, #be185d 52%, #d97706 100%)",
    accentGradient: "linear-gradient(135deg, #be185d 0%, #d97706 100%)",
    pillClass: "border-amber-200/40 bg-amber-400/20 text-amber-100",
    decorEmojis: ["🏹", "🌺", "✨"],
  },
  christmas: {
    id: "christmas",
    label: "Christmas",
    emoji: "🎄",
    badgeText: "Merry Christmas ❄️",
    title: "Merry Christmas!",
    defaultMessage: "Warm festive wishes, peace, and happiness to every family in your society!",
    fixedMonthDay: "12-25",
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #064e3b 0%, #047857 52%, #b91c1c 100%)",
    accentGradient: "linear-gradient(135deg, #047857 0%, #b91c1c 100%)",
    pillClass: "border-emerald-200/40 bg-emerald-400/20 text-emerald-50",
    decorEmojis: ["🎄", "❄️", "🎁"],
  },
  newyear: {
    id: "newyear",
    label: "New Year",
    emoji: "🎉",
    badgeText: "Happy New Year ✨",
    title: "Happy New Year!",
    defaultMessage: "Wishing your entire society a healthy, happy, and wonderful year ahead!",
    fixedMonthDay: "01-01",
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #1e1b4b 0%, #3730a3 55%, #0284c7 100%)",
    accentGradient: "linear-gradient(135deg, #3730a3 0%, #0284c7 100%)",
    pillClass: "border-sky-200/40 bg-sky-400/20 text-sky-100",
    decorEmojis: ["🎉", "✨", "🥂"],
  },
  republic: {
    id: "republic",
    label: "Republic Day",
    emoji: "🇮🇳",
    badgeText: "Jai Hind 🇮🇳",
    title: "Happy Republic Day!",
    defaultMessage: "Warm patriotic wishes from SadanCloud to your apartment community!",
    fixedMonthDay: "01-26",
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #c2410c 0%, #1e3a8a 52%, #15803d 100%)",
    accentGradient: "linear-gradient(135deg, #c2410c 0%, #1e3a8a 100%)",
    pillClass: "border-orange-200/40 bg-white/15 text-white",
    decorEmojis: ["🇮🇳", "✨", "🏛️"],
  },
  independence: {
    id: "independence",
    label: "Independence Day",
    emoji: "🇮🇳",
    badgeText: "Jai Hind 🇮🇳",
    title: "Happy Independence Day!",
    defaultMessage: "Wishing all residents a proud and joyful Independence Day!",
    fixedMonthDay: "08-15",
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #c2410c 0%, #1e3a8a 52%, #15803d 100%)",
    accentGradient: "linear-gradient(135deg, #c2410c 0%, #1e3a8a 100%)",
    pillClass: "border-orange-200/40 bg-white/15 text-white",
    decorEmojis: ["🇮🇳", "✨", "🕊️"],
  },
  custom: {
    id: "custom",
    label: "Custom Greeting",
    emoji: "🎊",
    badgeText: "Celebration ✨",
    title: "Season's Greetings!",
    defaultMessage: "Warm wishes to every resident and family from SadanCloud!",
    fixedMonthDay: null,
    defaultDurationDays: 1,
    headerGradient: "linear-gradient(135deg, #13234a 0%, #2563eb 55%, #0ea5e9 100%)",
    accentGradient: "linear-gradient(135deg, #1d4ed8 0%, #0ea5e9 100%)",
    pillClass: "border-sky-200/40 bg-sky-400/20 text-sky-100",
    decorEmojis: ["🎊", "✨", "🌟"],
  },
};

export type FestivalConfig = {
  mode: FestivalMode;
  presetId: FestivalPresetId;
  festivalDate: string | null;
  daysBefore: number;
  daysAfter: number;
  durationDays: number;
  customTitle: string | null;
  customMessage: string | null;
  customEmoji: string | null;
  updated_at?: string;
};

export type ActiveFestivalTheme = {
  key: string;
  presetId: FestivalPresetId;
  emoji: string;
  badgeText: string;
  title: string;
  message: string;
  festivalDate: string;
  startDate: string;
  endDate: string;
  headerGradient: string;
  accentGradient: string;
  pillClass: string;
  decorEmojis: [string, string, string];
};

export const DEFAULT_FESTIVAL_CONFIG: FestivalConfig = {
  mode: "auto",
  presetId: "diwali",
  festivalDate: null,
  daysBefore: 4,
  daysAfter: 0,
  durationDays: 1,
  customTitle: null,
  customMessage: null,
  customEmoji: null,
};

function isValidIsoDate(val: unknown): val is string {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

/** Adds whole calendar days to a YYYY-MM-DD date in UTC to avoid local DST shifts. */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y = 2026, m = 1, d = 1] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeFestivalConfig(raw: Record<string, unknown> | null | undefined): FestivalConfig {
  if (!raw) return { ...DEFAULT_FESTIVAL_CONFIG };
  const mode: FestivalMode =
    raw["mode"] === "manual" || raw["mode"] === "off" || raw["mode"] === "auto"
      ? raw["mode"]
      : "auto";
  const rawPreset = typeof raw["presetId"] === "string" ? raw["presetId"] : "diwali";
  const presetId: FestivalPresetId =
    rawPreset in FESTIVAL_PRESETS ? (rawPreset as FestivalPresetId) : "diwali";

  return {
    mode,
    presetId,
    festivalDate: isValidIsoDate(raw["festivalDate"]) ? raw["festivalDate"].trim() : null,
    daysBefore: clampInt(raw["daysBefore"], 4, 0, 14),
    daysAfter: clampInt(raw["daysAfter"], 0, 0, 7),
    durationDays: clampInt(raw["durationDays"], FESTIVAL_PRESETS[presetId].defaultDurationDays, 1, 10),
    customTitle:
      typeof raw["customTitle"] === "string" && raw["customTitle"].trim()
        ? raw["customTitle"].trim()
        : null,
    customMessage:
      typeof raw["customMessage"] === "string" && raw["customMessage"].trim()
        ? raw["customMessage"].trim()
        : null,
    customEmoji:
      typeof raw["customEmoji"] === "string" && raw["customEmoji"].trim()
        ? raw["customEmoji"].trim()
        : null,
    ...(typeof raw["updated_at"] === "string" ? { updated_at: raw["updated_at"] } : {}),
  };
}

function buildActiveTheme(
  preset: FestivalPreset,
  festivalDate: string,
  daysBefore: number,
  durationDays: number,
  daysAfter: number,
  overrides?: { title?: string | null; message?: string | null; emoji?: string | null },
): ActiveFestivalTheme {
  const startDate = shiftIsoDate(festivalDate, -daysBefore);
  const endDate = shiftIsoDate(festivalDate, Math.max(0, durationDays - 1) + daysAfter);
  const emoji = overrides?.emoji?.trim() || preset.emoji;
  return {
    key: `${preset.id}:${festivalDate}`,
    presetId: preset.id,
    emoji,
    badgeText: overrides?.title?.trim() ? `${emoji} ${overrides.title.trim()}` : preset.badgeText,
    title: overrides?.title?.trim() || preset.title,
    message: overrides?.message?.trim() || preset.defaultMessage,
    festivalDate,
    startDate,
    endDate,
    headerGradient: preset.headerGradient,
    accentGradient: preset.accentGradient,
    pillClass: preset.pillClass,
    decorEmojis: preset.decorEmojis,
  };
}

/**
 * Resolves which festival UI (if any) is active on the given IST date (`YYYY-MM-DD`).
 * By default, festivals turn ON `daysBefore` (4 days) prior to `festivalDate` and stop after the end date.
 */
export function resolveActiveFestival(
  config: FestivalConfig | null | undefined,
  todayIso: string = societyDate(),
): ActiveFestivalTheme | null {
  const cfg = config ?? DEFAULT_FESTIVAL_CONFIG;
  if (cfg.mode === "off") return null;

  // Manual scheduled festival (for lunar festivals like Diwali/Ugadi/Holi or custom campaigns)
  if (cfg.mode === "manual") {
    const preset = FESTIVAL_PRESETS[cfg.presetId] ?? FESTIVAL_PRESETS.custom;
    if (!cfg.festivalDate) return null;
    const candidate = buildActiveTheme(
      preset,
      cfg.festivalDate,
      cfg.daysBefore,
      cfg.durationDays,
      cfg.daysAfter,
      {
        title: cfg.customTitle,
        message: cfg.customMessage,
        emoji: cfg.customEmoji,
      },
    );
    return todayIso >= candidate.startDate && todayIso <= candidate.endDate ? candidate : null;
  }

  // Auto mode: check optional manual festival date first if scheduled alongside auto,
  // then evaluate all fixed-date Indian festivals for prev/current/next year.
  if (cfg.festivalDate) {
    const preset = FESTIVAL_PRESETS[cfg.presetId] ?? FESTIVAL_PRESETS.custom;
    const scheduled = buildActiveTheme(
      preset,
      cfg.festivalDate,
      cfg.daysBefore,
      cfg.durationDays,
      cfg.daysAfter,
      {
        title: cfg.customTitle,
        message: cfg.customMessage,
        emoji: cfg.customEmoji,
      },
    );
    if (todayIso >= scheduled.startDate && todayIso <= scheduled.endDate) {
      return scheduled;
    }
  }

  const year = Number(todayIso.slice(0, 4));
  const fixedPresets = Object.values(FESTIVAL_PRESETS).filter((p) => Boolean(p.fixedMonthDay));
  const matches: ActiveFestivalTheme[] = [];

  for (const y of [year - 1, year, year + 1]) {
    for (const preset of fixedPresets) {
      const fDate = `${y}-${preset.fixedMonthDay}`;
      const theme = buildActiveTheme(
        preset,
        fDate,
        cfg.daysBefore,
        preset.defaultDurationDays,
        cfg.daysAfter,
      );
      if (todayIso >= theme.startDate && todayIso <= theme.endDate) {
        matches.push(theme);
      }
    }
  }

  if (!matches.length) return null;
  // If two windows ever overlap (e.g. Dec 28 New Year vs late Dec), prefer the closer upcoming/current festival date.
  matches.sort((a, b) => Math.abs(dateDiffDays(todayIso, a.festivalDate)) - Math.abs(dateDiffDays(todayIso, b.festivalDate)));
  return matches[0] ?? null;
}

function dateDiffDays(fromIso: string, toIso: string): number {
  const [y1 = 2026, m1 = 1, d1 = 1] = fromIso.split("-").map(Number);
  const [y2 = 2026, m2 = 1, d2 = 1] = toIso.split("-").map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

/** Finds the next upcoming fixed-calendar festival when none is active today. */
export function getNextAutoFestival(
  daysBefore = 4,
  todayIso: string = societyDate(),
): ActiveFestivalTheme | null {
  const year = Number(todayIso.slice(0, 4));
  const fixedPresets = Object.values(FESTIVAL_PRESETS).filter((p) => Boolean(p.fixedMonthDay));
  const upcoming: ActiveFestivalTheme[] = [];

  for (const y of [year, year + 1]) {
    for (const preset of fixedPresets) {
      const fDate = `${y}-${preset.fixedMonthDay}`;
      if (fDate >= todayIso) {
        upcoming.push(buildActiveTheme(preset, fDate, daysBefore, preset.defaultDurationDays, 0));
      }
    }
  }
  upcoming.sort((a, b) => a.festivalDate.localeCompare(b.festivalDate));
  return upcoming[0] ?? null;
}

const DISMISS_PREFIX = "sadan.festivalDismissed:";

export function isFestivalModalDismissed(userId: string | null | undefined, festivalKey: string): boolean {
  if (!userId || typeof window === "undefined") return true;
  return safeSessionGet(`${DISMISS_PREFIX}${userId}:${festivalKey}`) === "1";
}

export function dismissFestivalModal(userId: string | null | undefined, festivalKey: string): void {
  if (!userId || typeof window === "undefined") return;
  safeSessionSet(`${DISMISS_PREFIX}${userId}:${festivalKey}`, "1");
}
