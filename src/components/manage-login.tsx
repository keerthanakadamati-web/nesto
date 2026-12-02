import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Field, Modal, Notice } from "@/components/app-ui";
import { getResidentLogin, manageTenantLogin, updateResidentLogin } from "@/lib/residents.functions";

export function ManageLoginForm({ flat, onClose, onSaved }: { flat: { id: string; flat_number: string }; onClose: () => void; onSaved: () => Promise<void> }) {
  const get = useServerFn(getResidentLogin);
  const update = useServerFn(updateResidentLogin);
  const updateTenant = useServerFn(manageTenantLogin);
  const [current, setCurrent] = useState<string | null>(null);
  const [others, setOthers] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenantCurrent, setTenantCurrent] = useState<string | null>(null);
  const [tenantLinked, setTenantLinked] = useState(false);
  const [tenantEmail, setTenantEmail] = useState("");
  const [tenantPassword, setTenantPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  useEffect(() => {
    get({ data: { flatId: flat.id } })
      .then((r) => {
        setCurrent(r.email);
        setOthers(r.otherFlats);
        setEmail(r.email ?? "");
        setTenantLinked(Boolean(r.tenantUserId));
        setTenantCurrent(r.tenantEmail ?? null);
        setTenantEmail(r.tenantEmail ?? "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the login."));
  }, [flat.id, get]);

  async function run(action: "email" | "password" | "unlink") {
    if (action === "unlink" && !confirm(`Remove the owner login from flat ${flat.flat_number}? The owner will no longer see this flat.`)) return;
    setBusy(true); setError(""); setOk("");
    try {
      const r = await update({ data: { flatId: flat.id, action, ...(action === "email" ? { email } : {}), ...(action === "password" ? { password } : {}) } });
      if (!r.ok) { setError(r.error); return; }
      if (action === "unlink") { await onSaved(); return; }
      if (action === "email") setCurrent(email.trim().toLowerCase());
      setPassword("");
      setOk(action === "email" ? "Owner login email changed. The owner signs in with the new email now." : "New owner password saved. Share it with the owner.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(false); }
  }

  async function runTenant(action: "link" | "unlink") {
    if (action === "unlink" && !confirm(`Remove the isolated tenant login from flat ${flat.flat_number}? The tenant will lose access to this flat.`)) return;
    setBusy(true); setError(""); setOk("");
    try {
      const r = await updateTenant({
        data: {
          flatId: flat.id,
          action,
          ...(action === "link" ? { email: tenantEmail, password: tenantPassword } : {}),
        },
      });
      if (!r.ok) { setError(r.error ?? "Could not update tenant login."); return; }
      if (action === "unlink") {
        setTenantLinked(false);
        setTenantCurrent(null);
        setTenantPassword("");
        setOk("Tenant login unlinked from this flat.");
        await onSaved();
        return;
      }
      const cleanEmail = r.email ?? tenantEmail.trim().toLowerCase();
      setTenantLinked(true);
      setTenantCurrent(cleanEmail);
      setTenantEmail(cleanEmail);
      setTenantPassword("");
      setOk(
        r.linkedExisting
          ? `Linked existing tenant account (${cleanEmail}) to Flat ${flat.flat_number}.`
          : `Tenant login (${cleanEmail}) created and linked to Flat ${flat.flat_number}. Share the password with the tenant.`,
      );
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update tenant login.");
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={`Manage login · ${flat.flat_number}`} onClose={onClose}>
    <div className="space-y-5">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Owner login</p>
        <p className="mt-1 text-sm">Current owner email: <strong className="break-all">{current ?? "Not linked"}</strong></p>
        {others.length > 0 && <p className="mt-1 text-sm text-muted-foreground">This owner login also manages flats {others.join(", ")}. Email and password changes apply to all of them.</p>}
      </div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run("email"); }}>
        <Field label="New owner login email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" disabled={busy || !email.trim() || email.trim().toLowerCase() === current}>Change owner email</Button>
      </form>
      <form className="space-y-3 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); void run("password"); }}>
        <Field label="New temporary owner password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" disabled={busy || password.length < 6}>Set owner password</Button>
      </form>
      {current && (
        <div className="border-t border-border pt-4">
          <Button variant="outline" disabled={busy} onClick={() => void run("unlink")}>Remove owner login from this flat</Button>
        </div>
      )}

      <div className="border-t border-border pt-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Tenant login (isolated to this flat)</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Give a tenant their own login restricted strictly to Flat {flat.flat_number} (no access to other owner flats, house tax, daily expenses, or polls).
        </p>
        <p className="mt-2 text-sm">Current tenant login: <strong className="break-all">{tenantLinked ? (tenantCurrent ?? "Linked") : "None"}</strong></p>
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void runTenant("link"); }}>
          <Field label="Tenant login email" type="email" required value={tenantEmail} onChange={(e) => setTenantEmail(e.target.value)} />
          <Field label="Tenant temporary password (for new account)" minLength={6} required={!tenantLinked} value={tenantPassword} onChange={(e) => setTenantPassword(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !tenantEmail.trim()}>
              {tenantLinked ? "Update / link tenant login" : "Create / link tenant login"}
            </Button>
            {tenantLinked && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void runTenant("unlink")}>
                Unlink tenant login
              </Button>
            )}
          </div>
        </form>
      </div>

      {ok && <Notice tone="ok">{ok}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  </Modal>;
}
