import { addDoc, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole } from "@/lib/session";
import { societyCol, societyDocRef } from "@/lib/society-db";

export type DeletedRecord = {
  id: string;
  society_id: string;
  collection_name: string;
  doc_id: string;
  use_society_subcol: boolean;
  label: string;
  data: Record<string, unknown>;
  deleted_by: string | null;
  deleted_by_email: string | null;
  deleted_at: string;
  restored_at: string | null;
  restore_reason?: string | null;
  restored_by_email?: string | null;
};

export async function backupAndDelete(opts: {
  societyId?: string | null;
  collectionName: string;
  docId: string;
  useSocietySubcol: boolean;
  label: string;
}): Promise<void> {
  const db = getFirebaseFirestore();
  const user = await getFirebaseUser().catch(() => null);
  let resolvedSocietyId = typeof opts.societyId === "string" && opts.societyId.trim() ? opts.societyId.trim() : "";
  if (!resolvedSocietyId && user) {
    const roleInfo = await fetchUserRole(user.uid).catch(() => ({ role: null, societyId: null }));
    resolvedSocietyId = roleInfo.societyId ?? "";
  }
  let ref = opts.useSocietySubcol
    ? societyDocRef(opts.collectionName, opts.docId, resolvedSocietyId || null)
    : doc(db, opts.collectionName, opts.docId);
  let snap = await getDoc(ref).catch(() => null);
  let usedSubcol = opts.useSocietySubcol;
  if (opts.useSocietySubcol && !snap?.exists()) {
    const rootRef = doc(db, opts.collectionName, opts.docId);
    const rootSnap = await getDoc(rootRef).catch(() => null);
    if (rootSnap?.exists()) {
      ref = rootRef;
      snap = rootSnap;
      usedSubcol = false;
    }
  }
  if (snap?.exists()) {
    const rawData = snap.data();
    const docSociety = typeof rawData["society_id"] === "string" && rawData["society_id"].trim()
      ? rawData["society_id"].trim()
      : resolvedSocietyId || "s1";
    await addDoc(societyCol("deleted_records", docSociety), {
      society_id: docSociety,
      collection_name: opts.collectionName,
      doc_id: opts.docId,
      use_society_subcol: usedSubcol,
      label: opts.label,
      data: rawData,
      deleted_by: user?.uid ?? null,
      deleted_by_email: user?.email ?? null,
      deleted_at: new Date().toISOString(),
      restored_at: null,
    });
  }
  await deleteDoc(ref);
}

export async function loadDeletedRecords(societyId: string): Promise<DeletedRecord[]> {
  const snap = await getDocs(societyCol("deleted_records", societyId));
  return snap.docs
    .map((d) => {
      const x = d.data();
      return {
        id: d.id,
        society_id: String(x["society_id"] ?? societyId),
        collection_name: String(x["collection_name"] ?? ""),
        doc_id: String(x["doc_id"] ?? ""),
        use_society_subcol: Boolean(x["use_society_subcol"]),
        label: String(x["label"] ?? x["doc_id"] ?? "Record"),
        data: (x["data"] && typeof x["data"] === "object" ? x["data"] : {}) as Record<string, unknown>,
        deleted_by: typeof x["deleted_by"] === "string" ? x["deleted_by"] : null,
        deleted_by_email: typeof x["deleted_by_email"] === "string" ? x["deleted_by_email"] : null,
        deleted_at: String(x["deleted_at"] ?? ""),
        restored_at: typeof x["restored_at"] === "string" ? x["restored_at"] : null,
        restore_reason: typeof x["restore_reason"] === "string" ? x["restore_reason"] : null,
        restored_by_email: typeof x["restored_by_email"] === "string" ? x["restored_by_email"] : null,
      };
    })
    .sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}

export async function restoreDeletedRecord(record: DeletedRecord, justification?: string): Promise<void> {
  const db = getFirebaseFirestore();
  const user = await getFirebaseUser().catch(() => null);
  const targetRef = record.use_society_subcol
    ? societyDocRef(record.collection_name, record.doc_id, record.society_id)
    : doc(db, record.collection_name, record.doc_id);
  const payload = {
    ...record.data,
    ...(record.society_id ? { society_id: record.society_id } : {}),
    updated_at: new Date().toISOString(),
  };
  await setDoc(targetRef, payload, { merge: true });
  await updateDoc(societyDocRef("deleted_records", record.id, record.society_id), {
    restored_at: new Date().toISOString(),
    restore_reason: justification?.trim() || null,
    restored_by: user?.uid ?? null,
    restored_by_email: user?.email ?? null,
  });
}
