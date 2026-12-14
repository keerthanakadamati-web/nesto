import { useEffect, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Field, Notice } from "@/components/app-ui";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { saveAdministrativeChange } from "@/lib/approval";
import { type SocietyConfiguration, saveSocietySettings, upsertMaintenanceRate } from "@/lib/configuration";
import { fetchUserRole } from "@/lib/session";
import { useActiveSocietySlug } from "@/lib/society-url";
import { type MaintenanceRate } from "@/lib/billing-config";
import { monthName, rupees } from "@/lib/format";

const months = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, name: new Date(2026, i, 1).toLocaleString("en-IN", { month: "long" }) }));
function normalizeSettings(settings: SocietyConfiguration, fallbackMonth: string): SocietyConfiguration {
  return {
    ...settings,
    society_name: settings.society_name ?? "",
    monthly_amount: Number.isFinite(Number(settings.monthly_amount)) && Number(settings.monthly_amount) > 0 ? Number(settings.monthly_amount) : 1500,
    effective_month: typeof settings.effective_month === "string" && settings.effective_month.length >= 7 ? settings.effective_month : `${fallbackMonth}-01`,
    due_day: Number.isFinite(Number(settings.due_day)) && Number(settings.due_day) >= 1 ? Number(settings.due_day) : 10,
    fy_start_month: Number.isFinite(Number(settings.fy_start_month)) && Number(settings.fy_start_month) >= 1 ? Number(settings.fy_start_month) : 4,
    reminders_enabled: Boolean(settings.reminders_enabled),
    reminder_start_day: Number.isFinite(Number(settings.reminder_start_day)) && Number(settings.reminder_start_day) >= 1 ? Number(settings.reminder_start_day) : 10,
    reminder_time: typeof settings.reminder_time === "string" && settings.reminder_time.length >= 5 ? settings.reminder_time : "09:00:00",
    reminder_timezone: typeof settings.reminder_timezone === "string" && settings.reminder_timezone ? settings.reminder_timezone : "Asia/Kolkata",
    payment_notifications: Boolean(settings.payment_notifications),
  };
}
export function MaintenanceSettings({ settings, rates, writable, onSaved }: { settings: SocietyConfiguration; rates: MaintenanceRate[]; writable: boolean; onSaved: () => Promise<void> }) {
  const activeSlug = useActiveSocietySlug();
  const currentMonth = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).slice(0, 7);
  const minMonth = currentMonth;
  const safeSettings = normalizeSettings(settings, minMonth);
  const [draft, setDraft] = useState(safeSettings);
  const [numInput, setNumInput] = useState({
    monthly_amount: String(safeSettings.monthly_amount),
    due_day: String(safeSettings.due_day),
    reminder_start_day: String(safeSettings.reminder_start_day),
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const normalized = normalizeSettings(settings, minMonth);
    setDraft(normalized);
    setNumInput({
      monthly_amount: String(normalized.monthly_amount),
      due_day: String(normalized.due_day),
      reminder_start_day: String(normalized.reminder_start_day),
    });
  }, [settings, minMonth]);
  const applicable = rates
    .filter((r) => r.effective_month.slice(0, 7) <= currentMonth)
    .sort((a, b) => b.effective_month.localeCompare(a.effective_month))[0];
  const current = applicable
    ?? [...rates].sort((a, b) => a.effective_month.localeCompare(b.effective_month))[0]
    ?? {
      effective_month: safeSettings.effective_month,
      monthly_amount: safeSettings.monthly_amount,
      due_day: safeSettings.due_day,
      fy_start_month: safeSettings.fy_start_month,
    };
  const change = <K extends keyof SocietyConfiguration>(key: K, value: SocietyConfiguration[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const changeNum = (key: "monthly_amount" | "due_day" | "reminder_start_day", raw: string) => {
    const cleaned = raw.replace(/^0+(?=\d)/, "");
    setNumInput((prev) => ({ ...prev, [key]: cleaned }));
    change(key, cleaned === "" ? 0 : Number(cleaned));
  };
  async function save(section: "maintenance" | "reminder") {
    setError(""); setMessage("");
    const keys: (keyof SocietyConfiguration)[] = section === "maintenance" ? ["monthly_amount", "effective_month", "due_day", "fy_start_month"] : ["reminders_enabled", "reminder_start_day", "reminder_time", "reminder_timezone"];
    const values: Partial<SocietyConfiguration> = Object.fromEntries(keys.filter((key) => draft[key] !== settings[key]).map((key) => [key, draft[key]]));
    const effYm = draft.effective_month.slice(0, 7);
    const existingRate = rates.find((r) => r.effective_month.slice(0, 7) === effYm);
    const rateNeedsSave = section === "maintenance" && (!existingRate || existingRate.monthly_amount !== draft.monthly_amount || existingRate.due_day !== draft.due_day || existingRate.fy_start_month !== draft.fy_start_month);
    if (!Object.keys(values).length && !rateNeedsSave) { setMessage("No changes to save."); return; }
    if (section === "maintenance") {
      if (!Number.isFinite(draft.monthly_amount) || draft.monthly_amount <= 0 || draft.monthly_amount > 100000000) { setError("Enter a positive maintenance amount."); return; }
      if (!Number.isInteger(draft.due_day) || draft.due_day < 1 || draft.due_day > 31) { setError("Enter a due day between 1 and 31."); return; }
      if (effYm < minMonth) { setError("Choose the current month or a future effective month."); return; }
      // Always include the chosen effective month and rate fields when proposing a billing change.
      values.monthly_amount = draft.monthly_amount;
      values.effective_month = draft.effective_month;
      values.due_day = draft.due_day;
      values.fy_start_month = draft.fy_start_month;
    } else if (!Number.isInteger(draft.reminder_start_day) || draft.reminder_start_day < 1 || draft.reminder_start_day > 31) {
      setError("Enter a reminder start day between 1 and 31."); return;
    }
    setBusy(true);
    try {
      const result = await saveAdministrativeChange(
        { module: "society_settings", action: "update", key: "true", values },
        async () => {
          const user = await getFirebaseUser();
          const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
          let effectiveSocietyId = societyId;
          if (!effectiveSocietyId && activeSlug) {
            const socSnap = await getDocs(query(collection(getFirebaseFirestore(), "societies"), where("slug", "==", activeSlug))).catch(() => null);
            effectiveSocietyId = socSnap?.docs[0]?.id ?? null;
          }
          await saveSocietySettings(values, effectiveSocietyId);
          if (section === "maintenance") {
            await upsertMaintenanceRate(
              draft.effective_month,
              {
                monthly_amount: draft.monthly_amount,
                due_day: draft.due_day,
                fy_start_month: draft.fy_start_month,
              },
              effectiveSocietyId,
            );
          }
          return { error: null };
        },
      );
      if (result.error) { setError(result.error.message); return; }
      if (typeof window !== "undefined") window.dispatchEvent(new Event("reminders-settings-changed"));
      await onSaved(); setMessage(result.pending ? "Submitted for President approval. Saved settings remain unchanged until approval." : "Settings saved.");
    } catch { setError("Could not save these settings. Please try again."); }
    finally { setBusy(false); }
  }
  function cancel() {
    setDraft(safeSettings);
    setNumInput({
      monthly_amount: String(safeSettings.monthly_amount),
      due_day: String(safeSettings.due_day),
      reminder_start_day: String(safeSettings.reminder_start_day),
    });
    setMessage(""); setError("");
  }
  return <>
    <section className="mt-8 border-t border-border pt-6"><h2 className="text-xl font-semibold">Maintenance configuration</h2>
      <p className="mt-3 text-sm text-muted-foreground">Currently applicable: {rupees(current.monthly_amount)} per flat · Due day {current.due_day} · Financial year starts in {months.find((m) => m.value === current.fy_start_month)?.name}</p>
      <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save("maintenance"); }}>
        <Field label="Monthly maintenance per flat (₹)" type="number" min="0.01" max="100000000" step="0.01" required disabled={!writable || busy} value={numInput.monthly_amount} onChange={(e) => changeNum("monthly_amount", e.target.value)} />
        <Field label="Effective month" type="month" min={minMonth} required disabled={!writable || busy} value={draft.effective_month.slice(0, 7)} onChange={(e) => change("effective_month", `${e.target.value}-01`)} />
        <Field label="Monthly due day" type="number" min="1" max="31" step="1" required disabled={!writable || busy} value={numInput.due_day} onChange={(e) => changeNum("due_day", e.target.value)} />
        <label className="block text-sm font-medium text-muted-foreground">Financial year start month<select aria-label="Financial year start month" disabled={!writable || busy} className="mt-1.5 w-full rounded-xl border border-input bg-muted px-4 py-3 text-foreground" value={draft.fy_start_month} onChange={(e) => change("fy_start_month", Number(e.target.value))}>{months.map((m) => <option key={m.value} value={m.value}>{m.name}</option>)}</select></label>
        {writable && <div className="flex gap-3 md:col-span-2"><Button disabled={busy} type="submit">Save maintenance</Button><Button disabled={busy} variant="outline" type="button" onClick={cancel}>Cancel</Button></div>}
      </form>
      <h3 className="mt-5 font-semibold">Approved maintenance rates</h3><ul className="mt-2 divide-y divide-border text-sm">{rates.map((r) => <li key={r.effective_month} className="flex flex-wrap justify-between gap-2 py-2"><span>{r.effective_month === "1900-01-01" ? "Historical rate" : `From ${monthName(r.effective_month.slice(0, 7))}`}</span><span>{rupees(r.monthly_amount)} · Due day {r.due_day}</span></li>)}</ul>
    </section>
    <section className="mt-8 border-t border-border pt-6"><h2 className="text-xl font-semibold">Maintenance reminder settings</h2>
      <p className="mt-3 text-sm text-muted-foreground">Saved: {safeSettings.reminders_enabled ? "Enabled" : "Disabled"} · From day {safeSettings.reminder_start_day} · {safeSettings.reminder_time.slice(0, 5)} {safeSettings.reminder_timezone} · Daily · SadanCloud app</p>
      <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save("reminder"); }}>
        <label className="flex items-center justify-between gap-3">Automatic reminders<Switch aria-label="Automatic reminders" checked={draft.reminders_enabled} disabled={!writable || busy} onCheckedChange={(v) => change("reminders_enabled", v)} /></label>
        <Field label="Reminder start day" type="number" min="1" max="31" step="1" required disabled={!writable || busy} value={numInput.reminder_start_day} onChange={(e) => changeNum("reminder_start_day", e.target.value)} />
        <Field label="Reminder time" type="time" required disabled={!writable || busy} value={draft.reminder_time.slice(0, 5)} onChange={(e) => change("reminder_time", `${e.target.value}:00`)} />
        <Field label="Time zone" required maxLength={100} disabled={!writable || busy} value={draft.reminder_timezone} onChange={(e) => change("reminder_timezone", e.target.value.trim())} />
        <div className="text-sm"><p>Frequency: Daily while dues remain unpaid</p><p className="mt-2">Delivery: SadanCloud app &amp; push notifications</p></div>
        {writable && <div className="flex gap-3 md:col-span-2"><Button disabled={busy} type="submit">Save reminders</Button><Button disabled={busy} variant="outline" type="button" onClick={cancel}>Cancel</Button></div>}
      </form>
      {safeSettings.reminder_timezone !== "Asia/Kolkata" && <div className="mt-4"><Notice tone="error">Time zones with seasonal clock changes need their saved time confirmed again after a clock change. Asia/Kolkata has no seasonal changes.</Notice></div>}
    </section>
    {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}{message && <div className="mt-4"><Notice tone="ok">{message}</Notice></div>}
  </>;
}