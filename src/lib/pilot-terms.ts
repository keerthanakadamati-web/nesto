import type { User } from "firebase/auth";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { getDocWithFreshAuth, getFirebaseFirestore } from "@/integrations/firebase/client";
import type { Role } from "@/lib/permissions";

export type PilotTerms = { version: string; title: string; text: string; accepted_at: string | null };
export type Acknowledgment = {
  user_id: string; email: string; society_code: string | null; society_name: string | null;
  terms_version: string; terms_text: string; terms_hash: string; accepted_at: string;
};

const DEFAULT_PILOT_TERMS = {
  version: "pilot-v2",
  title: "SadanCloud Pilot Evaluation Agreement & Privacy Notice",
  text: [
    "Last Updated: November 28, 2026\nEffective Date: Upon Electronic Acceptance",
    'This Pilot Evaluation Agreement and Privacy Notice ("Agreement") is a legally binding electronic contract between you, on behalf of your Resident Welfare Association, cooperative housing society, or managing committee (collectively, the "Society" or "Data Fiduciary"), and Aaryan CloudGrid Technologies, registered under MSME regulations in India (collectively, the "Operator", "we", "us", or "our").',
    'By selecting the checkbox and clicking "Accept & Continue", you represent and warrant that you are an authorized representative of the Society with the legal authority to bind the Society to this Agreement.',
    "1. Scope of Pilot Evaluation & Free Tenure\n• Free Pilot Evaluation: SadanCloud (operating under the domain https://sadan.cloud) is currently in a free pilot evaluation phase.\n• No Invoice Creation: There will be no charges, subscription fees, or invoice creation during this pilot tenure.\n• Beta Operational Realities: The Society acknowledges that the Platform is in a pilot phase. Features may be added, modified, or removed at any time. Software bugs, unexpected temporary downtime, or data processing errors may occur.",
    "2. Data Privacy & Compliance under the DPDP Act, 2023\n• Roles: The Society acts as the Data Fiduciary responsible for determining the purpose of processing and obtaining valid, explicit consent from residents, tenants, and staff (Data Principals) before uploading their records to the Platform. The Operator acts strictly as a Data Processor on behalf of the Society.\n• Data Restrictions: We collect account details (name, email, phone) and society ledger/operational records solely to run, support, and improve the pilot. We store all data on secure cloud infrastructure located within India and will never sell or share your society's records with third parties.\n• Technical Support Access: Platform developers and support staff will not access or inspect the Society's private records except:\n  - With explicit authorization from a Society administrator, or\n  - To troubleshoot, diagnose, and resolve technical bugs or service outages reported via your login portal.",
    "3. Aadhaar / UIDAI Compliance & Restricted Access\nIn the event that the Society collects Aadhaar numbers for resident, tenant, or staff verification, the processing of such data is governed by the Aadhaar Act, 2016 and UIDAI regulations:\n• No Image Uploads: The Platform does not support, request, or collect physical images or scans of Aadhaar cards. Only the alphanumeric Aadhaar number may be entered.\n• Mandatory Masking: SadanCloud employs automated masking. Raw 12-digit Aadhaar numbers are masked immediately upon entry. SadanCloud will only store and display masked Aadhaar numbers (showing only the last four [4] digits, e.g., XXXX-XXXX-1234) in standard user views and database logs.\n• Strict Access Controls (Society Authority Only): Unmasked Aadhaar data is treated as highly confidential. SadanCloud restricts access to this data through strict Role-Based Access Control (RBAC). Only designated, authorized Society administrators/authorities can trigger a decrypt-on-demand action to view the complete number or generate data exports containing this information, solely for official verification purposes.",
    "4. Data Deletion & Exit Policy\n• Rights of Data Principals: Residents (Data Principals) seeking to exercise their rights of access, correction, or erasure under the DPDP Act must contact the Society's managing committee directly.\n• Data Export Window: If the Society decides to terminate the pilot or chooses not to continue with SadanCloud after the pilot, we will provide a fifteen (15) calendar day window for you to export your records in standard formats.\n• Permanent Erasure: Within thirty (30) days of pilot termination, the Operator will permanently delete and erase all of the Society's operational records, ledger details, and resident personal data from its active production servers and databases.",
    "5. Intellectual Property & Confidentiality\n• Ownership: All software code, database structures, algorithms, proprietary workflows, user interfaces, branding, and designs associated with SadanCloud remain the exclusive intellectual property of the Operator.\n• Limited License: The Society is granted a temporary, non-exclusive, revocable, non-transferable, and non-sublicensable license to access and use the Platform solely for internal evaluation purposes during the pilot program.\n• Restricted Actions: You agree not to copy, reverse-engineer, decompile, or share non-public Platform screens, mockups, workflows, or login credentials with third parties or competing software providers.\n• Feedback: Any feedback, feature requests, or bug reports provided by the Society may be freely adopted by the Operator to improve the software without any financial obligation, royalty, or compensation to the Society.",
    '6. "As-Is" Disclaimer & Limitation of Liability\n• Independent Verification: Because SadanCloud is acting as an evaluation-stage accounting and society management tool during this pilot, the Society must independently cross-verify all automated calculations, ledgers, generated invoices, and payment records against official physical bank statements.\n• Compliance Responsibility: The Society remains solely responsible for its official books of account, statutory audits, tax filings (GST, income tax, etc.), and maintaining independent external backups of all data uploaded to the Platform.\n• Absolute Liability Cap: To the maximum extent permitted under applicable Indian law, SadanCloud is provided "as-is" without warranties of any kind. The Operator, its directors, and affiliates shall not be liable for any indirect, incidental, or financial damages arising from pilot usage. The total aggregate liability of the Operator is strictly capped at INR 0 (Zero).',
    '7. Governing Law, Jurisdiction & Electronic Record\n• Governing Law & Jurisdiction: This Agreement is governed by the laws of India, with exclusive jurisdiction vested in the courts of Visakhapatnam, Andhra Pradesh.\n• Electronic Contract Record: In accordance with the Information Technology Act, 2000, by selecting the checkbox below and clicking "Accept & Continue", you execute a legally binding electronic contract. We log your account identity, Society name, IP address, accepted terms version, exact text, and acceptance timestamp.\n• Material Updates: Material updates to these terms will require fresh electronic acceptance before you can continue accessing the Platform.',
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
          if (typeof data["version"] === "string" && data["version"] !== "pilot-v1" && typeof data["title"] === "string" && typeof data["text"] === "string") {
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
    const db = getFirebaseFirestore();
    const [terms, ackSnap] = await Promise.all([
      fetchPublicPilotTerms(),
      getDocWithFreshAuth(doc(db, "pilot_acknowledgments", userId), userId),
    ]);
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
  let role = "resident";

  try {
    const roleSnap = await getDoc(doc(db, "user_roles", user.uid));
    if (roleSnap.exists() && typeof roleSnap.data()["role"] === "string") {
      role = roleSnap.data()["role"];
    }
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

  const accountGroup = ["admin", "president", "secretary", "treasurer"].includes(role)
    ? "committee"
    : "resident";
  const safeVersion = terms.version.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const storagePath = `pilot-acknowledgments/${accountGroup}/${user.uid}/${safeVersion}.json`;
  const payload = {
    user_id: user.uid,
    email: user.email ?? "",
    role,
    account_group: accountGroup,
    society_code: societyCode,
    society_name: societyName,
    terms_version: terms.version,
    terms_text: terms.text,
    terms_hash: termsHash,
    accepted_at: acceptedAt,
    storage_path: storagePath,
  };

  await setDoc(doc(db, "pilot_acknowledgments", user.uid), payload);

  const { getStorage, ref, uploadString } = await import("firebase/storage");
  await uploadString(
    ref(getStorage(), storagePath),
    JSON.stringify(payload, null, 2),
    "raw",
    { contentType: "application/json" },
  );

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