import { useCallback, useEffect, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useSessionRole } from "@/lib/session";

export type PortalMode = "owner" | "tenant";

export type RentedFlatOption = {
  id: string;
  flatNumber: string;
  tenantName: string | null;
  isDefaultTenantFlat: boolean;
};

const STORAGE_PREFIX = "sadan.portalMode:";
const FLAT_STORAGE_PREFIX = "sadan.tenantFlat:";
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

export function getStoredTenantFlatId(userId: string | null | undefined): string | null {
  if (!userId || typeof window === "undefined") return null;
  const val = window.sessionStorage.getItem(`${FLAT_STORAGE_PREFIX}${userId}`);
  return val && val.trim() ? val.trim() : null;
}

export function setStoredTenantFlatId(userId: string | null | undefined, flatId: string | null) {
  if (!userId || typeof window === "undefined") return;
  if (flatId) window.sessionStorage.setItem(`${FLAT_STORAGE_PREFIX}${userId}`, flatId);
  else window.sessionStorage.removeItem(`${FLAT_STORAGE_PREFIX}${userId}`);
  window.dispatchEvent(new Event(MODE_EVENT));
}

export type PortalFlatsInfo = {
  hasRentedFlat: boolean;
  isTenantAccount: boolean;
  ownerPin: string | null;
  flatIds: string[];
  rentedFlats: RentedFlatOption[];
  defaultTenantFlatId: string | null;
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
    const rentedFlats: RentedFlatOption[] = [];

    const sortedOwnerDocs = [...ownerSnap.docs].sort((a, b) =>
      String(a.data()["flat_number"] ?? "").localeCompare(String(b.data()["flat_number"] ?? ""), undefined, { numeric: true }),
    );
    sortedOwnerDocs.forEach((d) => {
      ids.push(d.id);
      const data = d.data();
      if (data["occupancy"] === "rented") {
        rented = true;
        rentedFlats.push({
          id: d.id,
          flatNumber: String(data["flat_number"] ?? ""),
          tenantName: typeof data["tenant_name"] === "string" && data["tenant_name"].trim() ? data["tenant_name"].trim() : null,
          isDefaultTenantFlat: data["tenant_mode_default"] === true,
        });
      }
      const p = typeof data["owner_pin"] === "string" ? data["owner_pin"].trim() : "";
      if (!pin && isValidOwnerPin(p)) pin = p;
    });
    if (tenantOnlyAccount && tenantSnap) {
      tenantSnap.docs.forEach((d) => ids.push(d.id));
    }
    const defaultTenantFlatId =
      rentedFlats.find((f) => f.isDefaultTenantFlat)?.id ?? rentedFlats[0]?.id ?? null;

    return {
      hasRentedFlat: rented,
      isTenantAccount: tenantOnlyAccount,
      ownerPin: pin,
      flatIds: ids,
      rentedFlats,
      defaultTenantFlatId,
    };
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
    if (k && (k.startsWith(STORAGE_PREFIX) || k.startsWith(FLAT_STORAGE_PREFIX))) keys.push(k);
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
  const [rentedFlats, setRentedFlats] = useState<RentedFlatOption[]>([]);
  const [defaultTenantFlatId, setDefaultTenantFlatId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [, setTick] = useState(0);

  const load = useCallback(async (forceRefresh = false) => {
    if (sessionLoading) return;
    if (!userId || role !== "resident") {
      setHasRentedFlat(false);
      setIsTenantAccount(false);
      setOwnerPin(null);
      setFlatIds([]);
      setRentedFlats([]);
      setDefaultTenantFlatId(null);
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
      setRentedFlats(res.rentedFlats);
      setDefaultTenantFlatId(res.defaultTenantFlatId);
    } catch {
      setHasRentedFlat(false);
      setIsTenantAccount(false);
      setOwnerPin(null);
      setFlatIds([]);
      setRentedFlats([]);
      setDefaultTenantFlatId(null);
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
  const storedFlatId = getStoredTenantFlatId(userId);
  const activeTenantFlatId = isTenantAccount
    ? (flatIds[0] ?? null)
    : storedFlatId && rentedFlats.some((f) => f.id === storedFlatId)
      ? storedFlatId
      : defaultTenantFlatId;

  const switchToTenant = useCallback((flatId?: string) => {
    if (!userId || !isTenantEligible) return;
    if (flatId) setStoredTenantFlatId(userId, flatId);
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
    rentedFlats,
    defaultTenantFlatId,
    activeTenantFlatId,
    mode,
    isTenantEligible,
    switchToTenant,
    verifyAndSwitchToOwner,
    reload: load,
  };
}
