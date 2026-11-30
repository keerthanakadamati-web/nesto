import { describe, expect, it } from "vitest";
import {
  isAffirmative,
  localAssistantReply,
  resolveAssistantDestination,
  sectionsForRole,
  type AssistantFacts,
  type AssistantLang,
} from "@/lib/assistant-logic";
import type { Role } from "@/lib/permissions";

function makeFacts(role: Exclude<Role, null>, opts?: { portalMode?: "owner" | "tenant"; hasOwnFlat?: boolean; inSocietyContext?: boolean }): AssistantFacts {
  const hasOwnFlat = opts?.hasOwnFlat ?? role === "resident";
  const portalMode = opts?.portalMode ?? "owner";
  const inSocietyContext = opts?.inSocietyContext ?? role !== "admin";
  const sections = sectionsForRole({ role, portalMode, hasOwnFlat, inSocietyContext });
  return {
    society_name: "Hill View Residency",
    user_name: "Ramesh",
    role,
    portal_mode: portalMode,
    app_sections: sections,
    ...(role === "admin" ? { societies_count: 3, open_support_tickets_count: 2 } : {}),
    documents_on_documents_page: [{ id: "d1", title: "By-laws" }],
    financial_reports_on_reports_page: [{ id: "r1", title: "March Report" }],
    own_flats: hasOwnFlat ? [{ id: "f1", flat_number: "101" }] : [],
    flat_accounts: [{ id: "f1", flat_number: "101" }, { id: "f2", flat_number: "102" }],
    my_payments_summary: { confirmed_total: 4500, pending_count: 1, last_paid_on: "2026-11-05" },
    pending_payments_count: 3,
    complaints: [{ id: "c1", title: "Lift light out", status: "Open" }],
    announcements: [{ id: "a1", title: "AGM on Sunday", published: true }],
    pending_approvals: [{ id: "p1", module: "expenses", status: "pending" }],
    emergency_directory: [{ id: "e1", role: "Watchman", name: "Raju", phone: "9876543210", notes: "Main gate" }],
  };
}

describe("resolveAssistantDestination", () => {
  it("prefixes society slug in the correct argument order", () => {
    expect(resolveAssistantDestination("/dashboard", "hill-view")).toBe("/hill-view/dashboard");
    expect(resolveAssistantDestination("/my-maintenance", "hill-view")).toBe("/hill-view/my-maintenance");
    expect(resolveAssistantDestination("/payments", "hill-view")).toBe("/hill-view/payments");
  });

  it("keeps root-only admin paths unprefixed", () => {
    expect(resolveAssistantDestination("/societies", "hill-view")).toBe("/societies");
    expect(resolveAssistantDestination("/license", "hill-view")).toBe("/license");
    expect(resolveAssistantDestination("/dashboard", null)).toBe("/dashboard");
  });
});

describe("Naina role-based routing across all roles", () => {
  it("routes Admin at root to Societies, License, Support, and Admin Dashboard without society-only routes", () => {
    const facts = makeFacts("admin", { hasOwnFlat: false, inSocietyContext: false });
    const s = facts.app_sections;
    expect(localAssistantReply("Open Societies", "en-IN", facts, s, [])).toMatchObject({ link: "/societies", autoNavigate: true });
    expect(localAssistantReply("Open Website Renewal license", "en-IN", facts, s, [])).toMatchObject({ link: "/license", autoNavigate: true });
    expect(localAssistantReply("Show technical support tickets", "en-IN", facts, s, [])).toMatchObject({ link: "/support", autoNavigate: true });
    expect(localAssistantReply("Open my dashboard", "en-IN", facts, s, [])).toMatchObject({ link: "/dashboard", autoNavigate: true });
    expect(s.some((x) => x.path === "/my-maintenance")).toBe(false);
  });

  it("routes Admin inside an opened society to both Admin and Society committee pages", () => {
    const facts = makeFacts("admin", { hasOwnFlat: false, inSocietyContext: true });
    const s = facts.app_sections;
    expect(localAssistantReply("Open payments", "en-IN", facts, s, [])).toMatchObject({ link: "/payments", autoNavigate: true });
    expect(localAssistantReply("Open maintenance", "en-IN", facts, s, [])).toMatchObject({ link: "/maintenance", autoNavigate: true });
    expect(localAssistantReply("Open flats", "en-IN", facts, s, [])).toMatchObject({ link: "/flats", autoNavigate: true });
    expect(localAssistantReply("Open societies", "en-IN", facts, s, [])).toMatchObject({ link: "/societies", autoNavigate: true });
  });

  it("routes President and Secretary to society-wide Maintenance/Payments unless asking for their own flat", () => {
    for (const role of ["president", "secretary"] as const) {
      const facts = makeFacts(role, { hasOwnFlat: true });
      const s = facts.app_sections;
      expect(localAssistantReply("Open maintenance", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/maintenance", autoNavigate: true });
      expect(localAssistantReply("Open payments", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/payments", autoNavigate: true });
      expect(localAssistantReply("Open my maintenance", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/my-maintenance", autoNavigate: true });
      expect(localAssistantReply("Check pending approvals", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/approvals", autoNavigate: false });
      expect(localAssistantReply("Open technical support", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/support", autoNavigate: true });
    }
  });

  it("restricts Treasurer to finance & committee sections without Admin or Support routes", () => {
    const facts = makeFacts("treasurer", { hasOwnFlat: false });
    const s = facts.app_sections;
    expect(s.some((x) => x.path === "/societies" || x.path === "/license" || x.path === "/support")).toBe(false);
    expect(localAssistantReply("Open corpus fund", "en-IN", facts, s, [])).toMatchObject({ link: "/fund", autoNavigate: true });
    expect(localAssistantReply("Open expenses", "en-IN", facts, s, [])).toMatchObject({ link: "/expenses", autoNavigate: true });
    expect(localAssistantReply("Open payments", "en-IN", facts, s, [])).toMatchObject({ link: "/payments", autoNavigate: true });
  });

  it("routes Resident Owner to resident-only pages and blocks committee pages", () => {
    const facts = makeFacts("resident", { portalMode: "owner", hasOwnFlat: true });
    const s = facts.app_sections;
    expect(s.some((x) => x.path === "/flats" || x.path === "/approvals" || x.path === "/societies")).toBe(false);
    expect(localAssistantReply("Open my dashboard", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/my-flat", autoNavigate: true });
    expect(localAssistantReply("Open my maintenance dues", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/my-maintenance", autoNavigate: true });
    expect(localAssistantReply("Open my payments", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/my-payments", autoNavigate: true });
    expect(localAssistantReply("Watchman phone number", "en-IN", facts, s, facts.own_flats)).toMatchObject({ link: "/directory", autoNavigate: false });
  });

  it("restricts Resident in Tenant Mode strictly to Maintenance, Payments, and Announcements", () => {
    const facts = makeFacts("resident", { portalMode: "tenant", hasOwnFlat: true });
    const s = facts.app_sections;
    expect(s.map((x) => x.path)).toEqual(["/my-maintenance", "/my-payments", "/announcements"]);
    const blocked = localAssistantReply("Open complaints", "en-IN", facts, s, facts.own_flats);
    expect(blocked.link).toBe("/my-maintenance");
    expect(blocked.answer).toMatch(/Tenant Mode/i);
  });
});

describe("Naina multilingual replies & navigation (EN / TE / HI)", () => {
  const langs: AssistantLang[] = ["en-IN", "te-IN", "hi-IN"];

  it("responds in the exact selected language with feminine Hindi grammar and correct links", () => {
    const queries: Record<AssistantLang, { dash: string; maint: string; soc: string; yes: string }> = {
      "en-IN": { dash: "Open Dashboard", maint: "My maintenance dues", soc: "Open Societies", yes: "Yes" },
      "te-IN": { dash: "డాష్‌బోర్డ్ ఓపెన్ చేయి", maint: "నా మెయింటెనెన్స్", soc: "సొసైటీలు ఓపెన్ చేయి", yes: "అవును" },
      "hi-IN": { dash: "डैशबोर्ड खोलो", maint: "मेरा मेंटेनेंस", soc: "सोसायटीज़ खोलो", yes: "हाँ" },
    };

    for (const lang of langs) {
      const resFacts = makeFacts("resident", { hasOwnFlat: true });
      const dashReply = localAssistantReply(queries[lang].dash, lang, resFacts, resFacts.app_sections, resFacts.own_flats);
      expect(dashReply.link).toBe("/my-flat");
      expect(dashReply.autoNavigate).toBe(true);

      const maintReply = localAssistantReply(queries[lang].maint, lang, resFacts, resFacts.app_sections, resFacts.own_flats);
      expect(maintReply.link).toBe("/my-maintenance");

      const adminFacts = makeFacts("admin", { hasOwnFlat: false, inSocietyContext: false });
      const socReply = localAssistantReply(queries[lang].soc, lang, adminFacts, adminFacts.app_sections, []);
      expect(socReply.link).toBe("/societies");
      expect(socReply.autoNavigate).toBe(true);

      expect(isAffirmative(queries[lang].yes)).toBe(true);

      if (lang === "te-IN") {
        expect(dashReply.answer).toMatch(/[\u0C00-\u0C7F]/);
        expect(maintReply.answer).toMatch(/[\u0C00-\u0C7F]/);
        expect(socReply.answer).toMatch(/[\u0C00-\u0C7F]/);
      } else if (lang === "hi-IN") {
        expect(dashReply.answer).toMatch(/[\u0900-\u097F]/);
        expect(maintReply.answer).toMatch(/[\u0900-\u097F]/);
        expect(socReply.answer).toMatch(/[\u0900-\u097F]/);
        expect(dashReply.answer).not.toMatch(/रहा हूँ|सकता हूँ/);
      }
    }
  });
});
