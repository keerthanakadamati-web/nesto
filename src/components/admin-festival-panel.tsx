import { useEffect, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { Eye, Sparkles } from "lucide-react";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { societyDate } from "@/lib/accounting-date";
import {
  DEFAULT_FESTIVAL_CONFIG,
  FESTIVAL_PRESETS,
  getNextAutoFestival,
  normalizeFestivalConfig,
  resolveActiveFestival,
  type FestivalConfig,
  type FestivalMode,
  type FestivalPresetId,
} from "@/lib/festival-theme";
import { FESTIVAL_THEME_EVENT } from "@/lib/use-festival-theme";
import type { ReactNode, SelectHTMLAttributes } from "react";
import { Field, Notice, Panel, PrimaryButton, QuietButton } from "@/components/app-ui";
import { FestivalCelebrationModal } from "@/components/festival-celebration-modal";

function SelectField({
  label,
  children,
  ...rest
}: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      <select
        {...rest}
        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
      >
        {children}
      </select>
    </label>
  );
}

export function AdminFestivalPanel() {
  const today = societyDate();
  const [config, setConfig] = useState<FestivalConfig>(DEFAULT_FESTIVAL_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    const db = getFirebaseFirestore();
    getDoc(doc(db, "society_license", "festival"))
      .then((snap) => {
        if (snap.exists()) {
          setConfig(normalizeFestivalConfig(snap.data() as Record<string, unknown>));
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const activeToday = resolveActiveFestival(config, today);
  const nextAuto = getNextAutoFestival(config.daysBefore, today);
  const selectedPreset = FESTIVAL_PRESETS[config.presetId] ?? FESTIVAL_PRESETS.custom;

  const previewFestival =
    activeToday ??
    resolveActiveFestival(
      {
        ...config,
        mode: "manual",
        festivalDate: config.festivalDate || today,
      },
      config.festivalDate || today,
    );

  async function persist(next: FestivalConfig, feedbackText: string) {
    setSaving(true);
    setStatusMsg(null);
    try {
      const db = getFirebaseFirestore();
      const payload: FestivalConfig = {
        ...next,
        updated_at: new Date().toISOString(),
      };
      await setDoc(doc(db, "society_license", "festival"), payload, { merge: true });
      setConfig(payload);
      window.dispatchEvent(new Event(FESTIVAL_THEME_EVENT));
      setStatusMsg({ tone: "ok", text: feedbackText });
    } catch (err) {
      setStatusMsg({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not save festival theme.",
      });
    } finally {
      setSaving(false);
    }
  }

  function handlePresetChange(nextId: FestivalPresetId) {
    const preset = FESTIVAL_PRESETS[nextId];
    const year = Number(today.slice(0, 4));
    const autoDate = preset.fixedMonthDay
      ? `${year}-${preset.fixedMonthDay}` >= today
        ? `${year}-${preset.fixedMonthDay}`
        : `${year + 1}-${preset.fixedMonthDay}`
      : config.festivalDate || today;

    setConfig((prev) => ({
      ...prev,
      presetId: nextId,
      festivalDate: prev.mode === "manual" ? autoDate : prev.festivalDate,
      durationDays: preset.defaultDurationDays,
      customTitle: null,
      customMessage: null,
      customEmoji: null,
    }));
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex size-8 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                Platform-Wide Style 3
              </p>
              <h2 className="font-display text-xl font-bold tracking-tight">
                Festival Wishes &amp; UI Studio
              </h2>
            </div>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Automatically turns on festive headers and a once-per-login celebration wish across all societies{" "}
            <strong>{config.daysBefore} days before</strong> each festival and resets automatically when it ends.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
            config.mode === "off"
              ? "border-slate-200 bg-slate-100 text-slate-600"
              : activeToday
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-sky-200 bg-sky-50 text-sky-700"
          }`}
        >
          {config.mode === "off"
            ? "Turned Off"
            : activeToday
              ? `Live Now: ${activeToday.badgeText} (${activeToday.startDate} → ${activeToday.endDate})`
              : nextAuto
                ? `Scheduled: ${nextAuto.emoji} ${nextAuto.title} (starts ${nextAuto.startDate})`
                : "Waiting for next festival"}
        </span>
      </div>

      {statusMsg ? (
        <div className="mt-4">
          <Notice tone={statusMsg.tone}>{statusMsg.text}</Notice>
        </div>
      ) : null}

      {!loading && (
        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void persist(
              config,
              config.mode === "off"
                ? "Festival themes turned off across all societies."
                : "Festival schedule saved! All signed-in societies will see the active celebration automatically.",
            );
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SelectField
              label="Schedule Mode"
              value={config.mode}
              onChange={(e) => {
                const mode = e.target.value as FestivalMode;
                setConfig((prev) => ({
                  ...prev,
                  mode,
                  festivalDate:
                    mode === "manual" && !prev.festivalDate ? today : prev.festivalDate,
                }));
              }}
            >
              <option value="auto">Automatic Calendar + Scheduled Override</option>
              <option value="manual">Schedule One Specific Festival</option>
              <option value="off">Off (Standard SadanCloud Navy)</option>
            </SelectField>

            <SelectField
              label="Festival Preset"
              disabled={config.mode === "off"}
              value={config.presetId}
              onChange={(e) => handlePresetChange(e.target.value as FestivalPresetId)}
            >
              {Object.values(FESTIVAL_PRESETS).map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.emoji} {preset.label}
                </option>
              ))}
            </SelectField>

            <Field
              label="Festival Date (IST)"
              type="date"
              disabled={config.mode === "off"}
              value={config.festivalDate ?? ""}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  festivalDate: e.target.value || null,
                }))
              }
            />

            <Field
              label="Start Days Before (Default 4)"
              type="number"
              min={0}
              max={14}
              disabled={config.mode === "off"}
              value={String(config.daysBefore)}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  daysBefore: Math.max(0, Math.min(14, Number(e.target.value) || 0)),
                }))
              }
            />
          </div>

          {config.mode !== "off" && (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                label="Festival Duration (Days)"
                type="number"
                min={1}
                max={10}
                value={String(config.durationDays)}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    durationDays: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                  }))
                }
              />
              <Field
                label="Keep Extra Days After"
                type="number"
                min={0}
                max={7}
                value={String(config.daysAfter)}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    daysAfter: Math.max(0, Math.min(7, Number(e.target.value) || 0)),
                  }))
                }
              />
              <Field
                label="Custom Wish Title (Optional)"
                placeholder={selectedPreset.title}
                value={config.customTitle ?? ""}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    customTitle: e.target.value || null,
                  }))
                }
              />
            </div>
          )}

          {config.mode !== "off" && (
            <Field
              label="Greeting Message for All Societies (Optional override)"
              placeholder={selectedPreset.defaultMessage}
              value={config.customMessage ?? ""}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  customMessage: e.target.value || null,
                }))
              }
            />
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save Festival Settings"}
            </PrimaryButton>

            {config.mode !== "off" && previewFestival && (
              <QuietButton
                type="button"
                onClick={() => setPreviewOpen(true)}
                disabled={saving}
              >
                <Eye className="mr-1.5 inline size-4" />
                Preview Style 3 Popup
              </QuietButton>
            )}

            {config.mode !== "off" && (
              <QuietButton
                type="button"
                disabled={saving}
                onClick={() => {
                  const offCfg: FestivalConfig = { ...config, mode: "off" };
                  void persist(offCfg, "Festival themes turned off immediately.");
                }}
              >
                Turn Off Now
              </QuietButton>
            )}
          </div>
        </form>
      )}

      {previewOpen && previewFestival ? (
        <FestivalCelebrationModal
          festival={previewFestival}
          societyName="SadanCloud Demo"
          onClose={() => setPreviewOpen(false)}
        />
      ) : null}
    </Panel>
  );
}
