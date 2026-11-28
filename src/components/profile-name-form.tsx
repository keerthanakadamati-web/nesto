import { useState, type FormEvent } from "react";

import { doc, setDoc } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getFirebaseFirestore } from "@/integrations/firebase/client";

export function ProfileNameForm({ userId, initialName }: { userId: string; initialName: string | null }) {
  const [name, setName] = useState(initialName ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, "profiles", userId),
        { user_id: userId, full_name: name.trim(), updated_at: new Date().toISOString() },
        { merge: true },
      );
      setMessage("Name saved.");
    } catch {
      setMessage("Could not save the name. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={save}>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">Display name</span>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name not set"
          aria-label="Display name"
          className="w-64"
        />
      </label>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save name"}</Button>
      {message && <p className="w-full text-sm">{message}</p>}
    </form>
  );
}
