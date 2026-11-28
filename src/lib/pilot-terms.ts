import type { User } from "firebase/auth";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import type { Role } from "@/lib/permissions";

export type PilotTerms = { version: string; title: string; text: string; accepted_at: string | null };
export type Acknowledgment = {
  user_id: string; email: string; society_code: string | null; society_name: string | null;
  terms_version: string; terms_text: string; terms_hash: string; accepted_at: string;
};

const DEFAULT_PILOT_TERMS = {
  version: "pilot-v1",
  title: "SadanCloud Pilot Testing Terms & Conditions",
  text: [
    "SadanCloud is currently operating in pilot mode for apartment society testing and evaluation.",
    "By signing in, you acknowledge that features may be updated during the pilot period and that you are authorized by your society to access or manage its records.",
    "All financial and resident data is restricted to authorized society accounts.",
  ].join("\n\n"),
};

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

let cachedPublicTerms: Promise<PilotTerms> | null = null;
const cachedUserTerms = new Map<string, Promise<PilotTerms>>();

export function clearPilotTermsCache() {
  cachedPublicTerms = null;
  cachedUserTerms.clear();
}

export async function fetchPublicPilotTerms(): Promise<PilotTerms> {
  if (!cachedPublicTerms) {
    cachedPublicTerms = (async () => {
      try {
        const db = getFirebaseFirestore();
        const snap = await getDoc(doc(db, "pilot_terms_config", "current"));
        if (snap.exists()) {
          const data = snap.data();
          if (typeof data["version"] === "string" && typeof data["title"] === "string" && typeof data["text"] === "string") {
            return { version: data["version"], title: data["title"], text: data["text"], accepted_at: null };
          }
        }
      } catch {
        // Fall back to bundled pilot terms if Firestore config is not seeded yet.
      }
      return { ...DEFAULT_PILOT_TERMS, accepted_at: null };
    })();
  }
  return cachedPublicTerms;
}

export async function fetchUserPilotTermsStatus(userId: string): Promise<PilotTerms> {
  const existing = cachedUserTerms.get(userId);
  if (existing) return existing;
  const promise = (async () => {
    const terms = await fetchPublicPilotTerms();
    const db = getFirebaseFirestore();
    const ackSnap = await getDoc(doc(db, "pilot_acknowledgments", userId));
    const ack = ackSnap.exists() ? ackSnap.data() : null;
    const acceptedAt =
      ack && ack["terms_version"] === terms.version && typeof ack["accepted_at"] === "string"
        ? ack["accepted_at"]
        : null;
    return { ...terms, accepted_at: acceptedAt };
  })();
  cachedUserTerms.set(userId, promise);
  promise.catch(() => { cachedUserTerms.delete(userId); });
  return promise;
}

export async function acceptUserPilotTerms(user: User, terms: Pick<PilotTerms, "version" | "text">): Promise<void> {
  const db = getFirebaseFirestore();
  const acceptedAt = new Date().toISOString();
  const termsHash = await sha256Hex(terms.text);
  let societyCode: string | null = null;
  let societyName: string | null = null;

  try {
    const roleSnap = await getDoc(doc(db, "user_roles", user.uid));
    const societyId = roleSnap.exists() && typeof roleSnap.data()["society_id"] === "string" ? roleSnap.data()["society_id"] : null;
    if (societyId) {
      const socSnap = await getDoc(doc(db, "societies", societyId));
      if (socSnap.exists()) {
        const soc = socSnap.data();
        societyCode = typeof soc["code"] === "string" ? soc["code"] : null;
        societyName = typeof soc["name"] === "string" ? soc["name"] : null;
      }
    }
  } catch {
    // Society metadata is optional for platform-level accounts.
  }

  await setDoc(doc(db, "pilot_acknowledgments", user.uid), {
    user_id: user.uid,
    email: user.email ?? "",
    society_code: societyCode,
    society_name: societyName,
    terms_version: terms.version,
    terms_text: terms.text,
    terms_hash: termsHash,
    accepted_at: acceptedAt,
  });
  cachedUserTerms.delete(user.uid);
}

export async function exportPilotAcknowledgments(): Promise<Acknowledgment[]> {
  const db = getFirebaseFirestore();
  const snap = await getDocs(collection(db, "pilot_acknowledgments"));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      user_id: String(data["user_id"] ?? d.id),
      email: String(data["email"] ?? ""),
      society_code: typeof data["society_code"] === "string" ? data["society_code"] : null,
      society_name: typeof data["society_name"] === "string" ? data["society_name"] : null,
      terms_version: String(data["terms_version"] ?? ""),
      terms_text: String(data["terms_text"] ?? ""),
      terms_hash: String(data["terms_hash"] ?? ""),
      accepted_at: String(data["accepted_at"] ?? ""),
    };
  });
}
export function parsePilotTerms(value: unknown): PilotTerms {
  if (!value || typeof value !== "object" || !("version" in value) || !("title" in value) || !("text" in value) || !("accepted_at" in value)
    || typeof value.version !== "string" || typeof value.title !== "string" || typeof value.text !== "string"
    || (value.accepted_at !== null && typeof value.accepted_at !== "string")) throw new Error("Could not load pilot terms. Please try again.");
  return { version: value.version, title: value.title, text: value.text, accepted_at: value.accepted_at };
}
export function requiresPilotAcceptance(terms: PilotTerms) { return terms.accepted_at === null; }
export async function signInWithPilotAcceptance<T>(options: {
  acknowledged: boolean;
  version: string;
  signIn: () => Promise<T>;
  accept: (version: string) => Promise<void>;
  signOut: () => Promise<void>;
}): Promise<T> {
  if (!options.acknowledged || !options.version) throw new Error("Please read and accept the pilot terms before signing in.");
  const account = await options.signIn();
  try {
    await options.accept(options.version);
  } catch (error) {
    await options.signOut();
    throw error;
  }
  return account;
}
export function canDownloadAcknowledgments(role: Role) { return role === "admin"; }
export function acknowledgmentCsv(rows: Acknowledgment[]) {
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    return `"${(/^[=+@\-\t\r]/.test(text) ? "'" : "") + text.replace(/"/g, '""')}"`;
  };
  return [["Account ID", "Email", "Society code", "Society", "Terms version", "Accepted at (UTC)", "Terms SHA-256", "Exact accepted terms"],
    ...rows.map(row => [row.user_id, row.email, row.society_code, row.society_name, row.terms_version, row.accepted_at, row.terms_hash, row.terms_text])]
    .map(row => row.map(cell).join(",")).join("\r\n");
}