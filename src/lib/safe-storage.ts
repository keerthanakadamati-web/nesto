const memorySession = new Map<string, string>();
const memoryLocal = new Map<string, string>();

type StorageKind = "sessionStorage" | "localStorage";

function memoryFor(kind: StorageKind): Map<string, string> {
  return kind === "sessionStorage" ? memorySession : memoryLocal;
}

function readBrowserStorage(kind: StorageKind): Storage | null {
  try {
    const scope = globalThis as { sessionStorage?: Storage; localStorage?: Storage };
    const storage = scope[kind];
    if (!storage) return null;
    // Accessing .length validates that storage isn't blocked for this document.
    if (typeof storage.length === "number") return storage;
    return storage;
  } catch {
    return null;
  }
}

function safeGet(kind: StorageKind, key: string): string | null {
  const storage = readBrowserStorage(kind);
  if (storage) {
    try {
      return storage.getItem(key);
    } catch {
      // Fall back to in-memory store.
    }
  }
  return memoryFor(kind).get(key) ?? null;
}

function safeSet(kind: StorageKind, key: string, value: string): void {
  memoryFor(kind).set(key, value);
  const storage = readBrowserStorage(kind);
  if (storage) {
    try {
      storage.setItem(key, value);
    } catch {
      // Retained in memory for this page session.
    }
  }
}

function safeRemove(kind: StorageKind, key: string): void {
  memoryFor(kind).delete(key);
  const storage = readBrowserStorage(kind);
  if (storage) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore blocked browser storage.
    }
  }
}

export const safeSessionGet = (key: string) => safeGet("sessionStorage", key);
export const safeSessionSet = (key: string, value: string) => safeSet("sessionStorage", key, value);
export const safeSessionRemove = (key: string) => safeRemove("sessionStorage", key);

export function safeSessionClearByPrefixes(prefixes: string[]): void {
  for (const key of Array.from(memorySession.keys())) {
    if (prefixes.some((p) => key.startsWith(p))) memorySession.delete(key);
  }
  const storage = readBrowserStorage("sessionStorage");
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && prefixes.some((p) => k.startsWith(p))) keys.push(k);
    }
    keys.forEach((k) => storage.removeItem(k));
  } catch {
    // Ignore blocked browser storage.
  }
}

export const safeLocalGet = (key: string) => safeGet("localStorage", key);
export const safeLocalSet = (key: string, value: string) => safeSet("localStorage", key, value);
export const safeLocalRemove = (key: string) => safeRemove("localStorage", key);
