import { afterEach, describe, expect, it, vi } from "vitest";
import {
  safeLocalGet,
  safeLocalRemove,
  safeLocalSet,
  safeSessionClearByPrefixes,
  safeSessionGet,
  safeSessionRemove,
  safeSessionSet,
} from "./safe-storage";

describe("safe-storage", () => {
  const originalSessionDescriptor = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const originalLocalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalSessionDescriptor) {
      Object.defineProperty(globalThis, "sessionStorage", originalSessionDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>)["sessionStorage"];
    }
    if (originalLocalDescriptor) {
      Object.defineProperty(globalThis, "localStorage", originalLocalDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>)["localStorage"];
    }
  });

  it("never throws and falls back to in-memory storage when sessionStorage getter throws SecurityError", () => {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("Failed to read the 'sessionStorage' property from 'Window': Access is denied for this document.");
      },
    });

    expect(() => safeSessionClearByPrefixes(["sadan.portalMode:", "sadan.tenantFlat:"])).not.toThrow();
    safeSessionSet("sadan.portalMode:u1", "owner");
    expect(safeSessionGet("sadan.portalMode:u1")).toBe("owner");
    safeSessionClearByPrefixes(["sadan.portalMode:"]);
    expect(safeSessionGet("sadan.portalMode:u1")).toBeNull();
    safeSessionSet("sadan.keep", "yes");
    safeSessionRemove("sadan.keep");
    expect(safeSessionGet("sadan.keep")).toBeNull();
  });

  it("never throws and falls back to in-memory storage when localStorage getter throws SecurityError", () => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("Failed to read the 'localStorage' property from 'Window': Access is denied for this document.");
      },
    });

    safeLocalSet("nil.society", "hill-view");
    expect(safeLocalGet("nil.society")).toBe("hill-view");
    safeLocalRemove("nil.society");
    expect(safeLocalGet("nil.society")).toBeNull();
  });
});
