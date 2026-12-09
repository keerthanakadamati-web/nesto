import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { onAuthStateChanged, signOut } from "firebase/auth";

import { getDocWithFreshAuth, getFirebaseAuth, getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { societyDateFromTimestamp } from "@/lib/accounting-date";
import { primaryRole, type Role } from "@/lib/permissions";
import { clearPilotTermsCache } from "@/lib/pilot-terms";
import { clearPortalModeStorage } from "@/lib/portal-mode";
export type { Role } from "@/lib/permissions";

type SessionInfo = { userId: string | null; email: string | null; role: Role; name: string | null; societyId: string | null; societyName: string | null; societySlug: string | null; joinedDate: string | null };

// One shared lookup per signed-in user, reused across page switches.
let cached: { key: string | null; promise: Promise<SessionInfo> } | null = null;
let last: SessionInfo | null = null;
let lastAuthUid: string | null | undefined = undefined;
let suppressSessionEvent = false;
const cachedRoles = new Map<string, Promise<{ role: Role; societyId: string | null; firstLoginDate: string | null }>>();
const cachedSocieties = new Map<string, Promise<{ name: string | null; slug: string | null }>>();

function extractRoles(data: Record<string, unknown> | undefined): { role: string }[] {
  if (!data) return [];
  const list: { role: string }[] = [];
  if (typeof data["role"] === "string") list.push({ role: data["role"] });
  if (Array.isArray(data["roles"])) {
    for (const r of data["roles"]) {
      if (typeof r === "string") list.push({ role: r });
    }
  }
  return list;
}

export async function fetchUserRole(userId: string): Promise<{ role: Role; societyId: string | null; firstLoginDate: string | null }> {
  const existing = cachedRoles.get(userId);
  if (existing) return existing;
  const promise = (async () => {
    const db = getFirebaseFirestore();
    const roleSnap = await getDocWithFreshAuth(doc(db, "user_roles", userId), userId);
    const data = roleSnap.exists() ? roleSnap.data() : undefined;
    return {
      role: primaryRole(extractRoles(data)),
      societyId: typeof data?.["society_id"] === "string" ? data["society_id"] : null,
      firstLoginDate: societyDateFromTimestamp(typeof data?.["first_login_date"] === "string" ? data["first_login_date"] : null),
    };
  })();
  cachedRoles.set(userId, promise);
  promise.catch(() => { cachedRoles.delete(userId); });
  return promise;
}

/** Lists UIDs in a society whose active role is treasurer, for payment approval routing. */
export async function loadTreasurerUserIds(societyId?: string | null): Promise<Set<string>> {
  const sid = typeof societyId === "string" ? societyId.trim() : "";
  if (!sid) return new Set();
  try {
    const db = getFirebaseFirestore();
    const snap = await getDocs(query(collection(db, "user_roles"), where("society_id", "==", sid)));
    const ids = new Set<string>();
    snap.docs.forEach((d) => {
      const data = d.data();
      if (primaryRole(extractRoles(data)) === "treasurer") {
        ids.add(d.id);
        if (typeof data["user_id"] === "string" && data["user_id"]) ids.add(data["user_id"]);
      }
    });
    return ids;
  } catch {
    return new Set();
  }
}

async function fetchInfo(): Promise<SessionInfo> {
  const user = await getFirebaseUser();
  if (!user) return { userId: null, email: null, role: null, name: null, societyId: null, societyName: null, societySlug: null, joinedDate: null };
  const db = getFirebaseFirestore();
  const [{ role, societyId, firstLoginDate }, profileSnap] = await Promise.all([
    fetchUserRole(user.uid),
    getDoc(doc(db, "profiles", user.uid)),
  ]);
  const joinedDate = firstLoginDate ?? societyDateFromTimestamp(user.metadata?.creationTime ?? null);
  let societyName: string | null = null;
  let societySlug: string | null = null;
  if (societyId) {
    let socPromise = cachedSocieties.get(societyId);
    if (!socPromise) {
      socPromise = getDoc(doc(db, "societies", societyId)).then((societySnap) => {
        const rawName = societySnap.exists() ? societySnap.data()["name"] : null;
        const rawSlug = societySnap.exists() ? societySnap.data()["slug"] : null;
        return {
          name: typeof rawName === "string" && rawName.trim() ? rawName.trim() : null,
          slug: typeof rawSlug === "string" && rawSlug.trim() ? rawSlug.trim() : null,
        };
      });
      cachedSocieties.set(societyId, socPromise);
      socPromise.catch(() => { cachedSocieties.delete(societyId); });
    }
    const soc = await socPromise;
    societyName = soc.name;
    societySlug = soc.slug;
  }
  const fullName = profileSnap.exists() ? profileSnap.data()["full_name"] : null;
  return {
    userId: user.uid,
    email: user.email ?? null,
    role,
    name: typeof fullName === "string" && fullName.trim() ? fullName.trim() : null,
    societyId,
    societyName,
    societySlug,
    joinedDate,
  };
}

export function loadSessionInfo(): Promise<SessionInfo> {
  if (!cached) {
    const promise = fetchInfo().then((info) => { last = info; return info; });
    cached = { key: null, promise };
    promise.catch(() => { cached = null; });
  }
  return cached.promise;
}

export function clearSessionCache() { cached = null; last = null; cachedRoles.clear(); cachedSocieties.clear(); clearPilotTermsCache(); clearPortalModeStorage(); }

export function refreshSessionInfo() {
  clearSessionCache();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("session-changed"));
}

if (typeof window !== "undefined") {
  onAuthStateChanged(getFirebaseAuth(), (user) => {
    const nextUid = user?.uid ?? null;
    if (lastAuthUid !== undefined && lastAuthUid !== nextUid) {
      clearSessionCache();
      if (!suppressSessionEvent) window.dispatchEvent(new Event("session-changed"));
    }
    lastAuthUid = nextUid;
  });
}

export function useSessionRole() {
  const [info, setInfo] = useState<SessionInfo | null>(last);

  useEffect(() => {
    let active = true;
    const sync = () => { loadSessionInfo().then((i) => { if (active) setInfo(i); }); };
    sync();
    window.addEventListener("session-changed", sync);
    return () => { active = false; window.removeEventListener("session-changed", sync); };
  }, []);

  return {
    loading: info === null,
    userId: info?.userId ?? null,
    email: info?.email ?? null,
    role: info?.role ?? null,
    name: info?.name ?? null,
    societyId: info?.societyId ?? null,
    societyName: info?.societyName ?? null,
    societySlug: info?.societySlug ?? null,
    joinedDate: info?.joinedDate ?? null,
  };
}

export async function signOutEverything(options?: { skipSessionEvent?: boolean }) {
  suppressSessionEvent = Boolean(options?.skipSessionEvent);
  const disable =
    typeof Notification !== "undefined" && Notification.permission === "granted"
      ? import("@/lib/push-client")
          .then(({ disableThisDevice }) => disableThisDevice())
          .catch(() => undefined)
      : Promise.resolve();
  await Promise.race([disable, new Promise<void>((resolve) => setTimeout(resolve, 400))]);
  clearSessionCache();
  await signOut(getFirebaseAuth());
  if (!options?.skipSessionEvent && typeof window !== "undefined") {
    window.dispatchEvent(new Event("session-changed"));
  }
}
