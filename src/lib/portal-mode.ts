import { useCallback, useEffect, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useSessionRole } from "@/lib/session";

export type PortalMode = "owner" | "tenant";

const STORAGE_PREFIX = "sadan.portalMode:";
const MODE_EVENT = "portal-mode-changed";

export function getStoredPortalMode(userId: string | null | undefined): PortalMode | null {
  if (!userId || typeof window === "undefined") return null;
  const val = window.sessionStorage.getItem(`${STORAGE_PREFIX}${userId}`);
  return val === "owner" || val === "tenant" ? val : null;
}

export function setStoredPortalMode(userId: string | null | undefined, mode: PortalMode | null) {
  if (!userId || typeof window === "undefined") return;
  if (mode) window.sessionStorage.setItem(`${STORAGE_PREFIX}${userId}`, mode);
  else window.sessionStorage.removeItem(`${STORAGE_PREFIX}${userId}`);
  window.dispatchEvent(new Event(MODE_EVENT));
}

export type PortalFlatsInfo = {
  hasRentedFlat: boolean;
  isTenantAccount: boolean;
  ownerPin: string | null;
  flatIds: string[];
};

const portalFlatsCache = new Map<string, Promise<PortalFlatsInfo>>();

function loadPortalFlatsInfo(userId: string): Promise<PortalFlatsInfo> {
  const existing = portalFlatsCache.get(userId);
  if (existing) return existing;
  const promise = (async () => {
    const db = getFirebaseFirestore();
    const [ownerSnap, tenantSnap] = await Promise.all([
      getDocs(query(collection(db, "flats"), where("resident_user_id", "==", userId))),
      getDocs(query(collection(db, "flats"), where("tenant_user_id", "==", userId))).catch(() => null),
    ]);
    const tenantOnlyAccount = ownerSnap.empty && Boolean(tenantSnap && !tenantSnap.empty);
    let rented = false;
    let pin: string | null = null;
    const ids: string[] = [];
    ownerSnap.docs.forEach((d) => {
      ids.push(d.id);
      const data = d.data();
      if (data["occupancy"] === "rented") rented = true;
      const p = typeof data["owner_pin"] === "string" ? data["owner_pin"].trim() : "";
      if (!pin && isValidOwnerPin(p)) pin = p;
    });
    if (tenantOnlyAccount && tenantSnap) {
      tenantSnap.docs.forEach((d) => ids.push(d.id));
    }
    return { hasRentedFlat: rented, isTenantAccount: tenantOnlyAccount, ownerPin: pin, flatIds: ids };
  })();
  portalFlatsCache.set(userId, promise);
  promise.catch(() => { portalFlatsCache.delete(userId); });
  return promise;
}

export function clearPortalModeStorage() {
  portalFlatsCache.clear();
  if (typeof window === "undefined") return;
  const keys: string[] = [];
  for (let i = 0; i < window.sessionStorage.length; i++) {
    const k = window.sessionStorage.key(i);
    if (k && k.startsWith(STORAGE_PREFIX)) keys.push(k);
  }
  keys.forEach((k) => window.sessionStorage.removeItem(k));
  window.dispatchEvent(new Event(MODE_EVENT));
}

export function isValidOwnerPin(pin: string): boolean {
  return /^\d{4}$/.test(pin.trim());
}

export function usePortalMode() {
  const { role, userId, loading: sessionLoading } = useSessionRole();
  const [hasRentedFlat, setHasRentedFlat] = useState(false);
  const [isTenantAccount, setIsTenantAccount] = useState(false);
  const [ownerPin, setOwnerPin] = useState<string | null>(null);
  const [flatIds, setFlatIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [, setTick] = useState(0);

  const load = useCallback(async (forceRefresh = false) => {
    if (sessionLoading) return;
    if (!userId || role !== "resident") {
      setHasRentedFlat(false);
      setIsTenantAccount(false);
      setOwnerPin(null);
      setFlatIds([]);
      setLoaded(true);
      return;
    }
    try {
      if (forceRefresh) portalFlatsCache.delete(userId);
      const res = await loadPortalFlatsInfo(userId);
      setHasRentedFlat(res.hasRentedFlat);
      setIsTenantAccount(res.isTenantAccount);
      setOwnerPin(res.ownerPin);
      setFlatIds(res.flatIds);
    } catch {
      setHasRentedFlat(false);
      setIsTenantAccount(false);
      setOwnerPin(null);
      setFlatIds([]);
    } finally {
      setLoaded(true);
    }
  }, [sessionLoading, userId, role]);

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    const onMode = () => setTick((t) => t + 1);
    const onReload = () => void load(true);
    window.addEventListener(MODE_EVENT, onMode);
    window.addEventListener("portal-pin-updated", onReload);
    return () => {
      window.removeEventListener(MODE_EVENT, onMode);
      window.removeEventListener("portal-pin-updated", onReload);
    };
  }, [load]);

  const hasPin = Boolean(ownerPin);
  const isTenantEligible = role === "resident" && hasRentedFlat && hasPin && !isTenantAccount;
  const stored = getStoredPortalMode(userId);
  const mode: PortalMode = isTenantAccount ? "tenant" : isTenantEligible ? (stored ?? "tenant") : "owner";

  const switchToTenant = useCallback(() => {
    if (!userId || !isTenantEligible) return;
    setStoredPortalMode(userId, "tenant");
  }, [userId, isTenantEligible]);

  const verifyAndSwitchToOwner = useCallback(
    (enteredPin: string): boolean => {
      if (!userId || !ownerPin) return false;
      if (enteredPin.trim() !== ownerPin) return false;
      setStoredPortalMode(userId, "owner");
      return true;
    },
    [userId, ownerPin],
  );

  return {
    loading: sessionLoading || !loaded,
    hasRentedFlat,
    isTenantAccount,
    hasPin,
    flatIds,
    mode,
    isTenantEligible,
    switchToTenant,
    verifyAndSwitchToOwner,
    reload: load,
  };
}
