import { describe, expect, it } from "vitest";
import {
  isAffirmative,
  localAssistantReply,
  normalizeVoiceTranscript,
  parseExpenseDraftFromText,
  pickBestRecognitionAlternative,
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

describe("Naina flat-specific, committee-specific, and full app Q&A", () => {
  function richFacts(role: Exclude<Role, null>, portalMode: "owner" | "tenant" = "owner"): AssistantFacts {
    const ownFlats = [
      {
        id: "f105",
        flat_number: "105",
        resident_name: "Vikram Rao",
        occupancy: "rented",
        tenant_name: "Karthik Verma",
        parking_slot: "P-105",
        monthly_bill: 1500,
        outstanding: 0,
        status: "paid",
        house_tax_number: "PTIN-105",
        house_tax_state: "due",
      },
      {
        id: "f202",
        flat_number: "202",
        resident_name: "Vikram Rao",
        occupancy: "rented",
        tenant_name: "Sneha Gupta",
        parking_slot: "P-202",
        monthly_bill: 1500,
        outstanding: 1500,
        status: "outstanding",
        house_tax_number: "PTIN-202",
        house_tax_state: "overdue",
      },
    ];
    const base = makeFacts(role, { portalMode, hasOwnFlat: true, inSocietyContext: true });
    return {
      ...base,
      maintenance_rate: { monthly_amount: 1500, due_day: 10, upi_id: "sadan@upi", payee_name: "Hill View" },
      committee_board: {
        members: [
          { name: "Santhosh Sharma", designation: "President" },
          { name: "Priya Nair", designation: "Secretary" },
          { name: "Suresh Reddy", designation: "Treasurer" },
        ],
      },
      society_finance_summary: {
        paid_flats_count: 6,
        unpaid_flats_count: 4,
        unpaid_flat_numbers: ["202", "203", "204", "205"],
        total_outstanding: 6000,
        total_collected_month: 9000,
        month_expenses_total: 22500,
        corpus_opening: 100000,
        corpus_fund_balance: 86500,
        recurring_active_count: 2,
        house_tax_paid_count: 1,
        house_tax_unpaid_flats: ["101", "105", "202"],
        pending_registrations_count: 1,
      },
      recent_expenses: [{ date: "2026-12-03", category: "Security", description: "Guards", amount: 18000 }],
      personal_expenses_summary: { month: "2026-12", month_total: 12000, budget: 20000, budget_remaining: 8000 },
      own_flats: role === "resident" && portalMode === "tenant" ? [ownFlats[0]!] : ownFlats,
      flat_accounts: [
        ...ownFlats,
        { id: "f203", flat_number: "203", resident_name: "Meena Iyer", occupancy: "owner", monthly_bill: 1500, outstanding: 1500, status: "outstanding" },
      ],
    };
  }

  it("answers multi-flat owner questions accurately and isolates other flats", () => {
    const facts = richFacts("resident", "owner");
    const s = facts.app_sections;

    const dueAns = localAssistantReply("How much is my maintenance due?", "en-IN", facts, s, facts.own_flats);
    expect(dueAns.answer).toContain("Flat 105: Paid");
    expect(dueAns.answer).toContain("Flat 202: ₹1,500 due");

    const f202Ans = localAssistantReply("What about flat 202?", "en-IN", facts, s, facts.own_flats);
    expect(f202Ans.answer).toContain("Flat 202");
    expect(f202Ans.answer).toContain("Sneha Gupta");
    expect(f202Ans.answer).toContain("P-202");

    const foreignAns = localAssistantReply("Has flat 203 paid?", "en-IN", facts, s, facts.own_flats);
    expect(foreignAns.answer).toMatch(/privacy|only view your own/i);
    expect(foreignAns.answer).not.toContain("Meena Iyer");

    const dailyAns = localAssistantReply("How much did I spend in daily expenses budget?", "en-IN", facts, s, facts.own_flats);
    expect(dailyAns.answer).toContain("12,000");
    expect(dailyAns.answer).toContain("20,000");
  });

  it("enforces tenant isolation for house tax, complaints, and non-rented flats", () => {
    const facts = richFacts("resident", "tenant");
    const s = facts.app_sections;

    const htAns = localAssistantReply("What is my house tax status?", "en-IN", facts, s, facts.own_flats);
    expect(htAns.answer).toMatch(/Tenant Mode/i);

    const otherFlat = localAssistantReply("Show flat 202 details", "en-IN", facts, s, facts.own_flats);
    expect(otherFlat.answer).not.toContain("Sneha Gupta");
    expect(otherFlat.answer).toMatch(/only view your own/i);
  });

  it("answers committee-specific finance, unpaid flats, house tax, onboarding, and board questions", () => {
    const facts = richFacts("president");
    const s = facts.app_sections;

    const unpaid = localAssistantReply("Who hasn't paid maintenance?", "en-IN", facts, s, facts.own_flats);
    expect(unpaid.answer).toContain("6 flats have paid and 4 flats are unpaid");
    expect(unpaid.answer).toContain("202, 203, 204, 205");
    expect(unpaid.link).toBe("/maintenance");

    const fund = localAssistantReply("What is our corpus fund balance?", "en-IN", facts, s, facts.own_flats);
    expect(fund.answer).toContain("86,500");
    expect(fund.link).toBe("/fund");

    const board = localAssistantReply("Who is the President and Treasurer?", "en-IN", facts, s, facts.own_flats);
    expect(board.answer).toContain("Santhosh Sharma (President)");
    expect(board.answer).toContain("Suresh Reddy (Treasurer)");

    const ht = localAssistantReply("Who hasn't paid house tax?", "en-IN", facts, s, facts.own_flats);
    expect(ht.answer).toContain("1 flat(s) marked paid; 3 unpaid");

    const howPay = localAssistantReply("How do I pay maintenance via UPI?", "en-IN", facts, s, facts.own_flats);
    expect(howPay.answer).toContain("sadan@upi");
  });

  it("never repeats the introduction greeting when given unrecognized questions or polite declines", () => {
    const facts = richFacts("resident", "owner");
    const s = facts.app_sections;
    const unknown = localAssistantReply("blabla random xyz", "en-IN", facts, s, facts.own_flats);
    expect(unknown.answer).not.toMatch(/Hi Ramesh! I'm Naina/i);
    expect(unknown.answer).toContain("blabla random xyz");

    const declined = localAssistantReply("No.", "en-IN", facts, s, facts.own_flats);
    expect(declined.answer).toMatch(/no problem/i);
    expect(declined.link).toBeNull();
  });

  it("lists all flat numbers and owner names cleanly instead of misrouting to emergency directory", () => {
    const facts = richFacts("president");
    const s = facts.app_sections;
    const listFlats = localAssistantReply("List the number of flats and the owner names.", "en-IN", facts, s, facts.own_flats);
    expect(listFlats.link).toBe("/flats");
    expect(listFlats.answer).toContain("3 flats");
    expect(listFlats.answer).toContain("105 (Vikram Rao)");
    expect(listFlats.answer).toContain("203 (Meena Iyer)");

    const rentedList = localAssistantReply("Which flats are rented?", "en-IN", facts, s, facts.own_flats);
    expect(rentedList.answer).toContain("2 rented flats");
    expect(rentedList.answer).toContain("Karthik Verma");
    expect(rentedList.answer).toContain("Sneha Gupta");
  });

  it("excludes retired gallery/storage routes, avoids false auto-navigate, routes utility/food bills accurately, and infers complaint category", () => {
    const adminFacts = makeFacts("admin", { hasOwnFlat: false, inSocietyContext: true });
    expect(adminFacts.app_sections.some((x) => x.path === "/gallery" || x.path === "/storage")).toBe(false);

    const facts = richFacts("president");
    const s = facts.app_sections;
    expect(s.some((x) => x.path === "/gallery")).toBe(false);

    // Informational "show" or "visit" should NOT trigger autoNavigate
    const infoShow = localAssistantReply("Does the dashboard show corpus fund balance?", "en-IN", facts, s, facts.own_flats);
    expect(infoShow.autoNavigate).toBe(false);

    const plumberVisit = localAssistantReply("When is the plumber visiting?", "en-IN", facts, s, facts.own_flats);
    expect(plumberVisit.autoNavigate).toBe(false);

    // Utility bill routes to Society Expenses, not Flat Maintenance
    const elecBill = localAssistantReply("How much was the electricity bill this month?", "en-IN", facts, s, facts.own_flats);
    expect(elecBill.link).toBe("/expenses");

    // Food expenses route to personal My Daily Expenses
    const foodExp = localAssistantReply("What are my food expenses this month?", "en-IN", facts, s, facts.own_flats);
    expect(foodExp.link).toBe("/daily-expenses");
    expect(foodExp.answer).toContain("12,000");

    // Voice language request guides to chat dropdown instead of Settings
    const langHelp = localAssistantReply("Can you speak in Telugu?", "en-IN", facts, s, facts.own_flats);
    expect(langHelp.link).toBeNull();
    expect(langHelp.answer).toMatch(/dropdown/i);

    // Gallery query safely directs to Documents instead of redirecting /gallery -> Dashboard
    const galleryAsk = localAssistantReply("Open photo gallery", "en-IN", facts, s, facts.own_flats);
    expect(galleryAsk.link).toBe("/documents");
    expect(galleryAsk.answer).toMatch(/not active/i);

    // Bare flat privacy guard catches "for 203" without the word "flat"
    const resFacts = richFacts("resident", "owner");
    const bareForeign = localAssistantReply("Has 203 paid maintenance?", "en-IN", resFacts, resFacts.app_sections, resFacts.own_flats);
    expect(bareForeign.answer).toMatch(/privacy|only view your own/i);

    // Complaint draft infers Water category cleanly
    const cmpDraft = localAssistantReply("File a complaint about water leak in bathroom pipe", "en-IN", resFacts, resFacts.app_sections, resFacts.own_flats);
    expect(cmpDraft.complaint).toMatchObject({ flatId: "f105", category: "Water" });
    expect(cmpDraft.complaint?.title).toMatch(/^Water leak/i);

    // Real Telugu & Hindi STT variants (including exact screenshot queries & non-ASCII pronoun boundary)
    const teHt1 = localAssistantReply("నాకు హౌస్ టాక్స్ ఎంతమంది కట్టారో చెప్పండి", "te-IN", facts, s, facts.own_flats);
    expect(teHt1.link).toBe("/house-tax");
    expect(teHt1.answer).toContain("1 ఫ్లాట్లు కట్టాయి, 3 ఫ్లాట్లు ఇంకా కట్టలేదు");

    const teHt2 = localAssistantReply("హౌస్ టాక్స్ ఎంతమంది కట్టారు", "te-IN", facts, s, facts.own_flats);
    expect(teHt2.link).toBe("/house-tax");
    expect(teHt2.answer).toContain("1 ఫ్లాట్లు కట్టాయి");

    const teMyMaint = localAssistantReply("నా మెయింటెనెన్స్", "te-IN", facts, s, facts.own_flats);
    expect(teMyMaint.link).toBe("/my-maintenance");
    expect(teMyMaint.answer).toContain("105");

    const teFund = localAssistantReply("కార్పస్ ఫండ్ బ్యాలెన్స్ ఎంత", "te-IN", facts, s, facts.own_flats);
    expect(teFund.link).toBe("/fund");
    expect(teFund.answer).toContain("86,500");

    const hiHt = localAssistantReply("हाउस टेक्स कितने लोगों ने भरा", "hi-IN", facts, s, facts.own_flats);
    expect(hiHt.link).toBe("/house-tax");
    expect(hiHt.answer).toContain("1 फ्लैट्स का टैक्स भरा गया है");

    const hiMyMaint = localAssistantReply("मेरा मेंटेनेंस", "hi-IN", facts, s, facts.own_flats);
    expect(hiMyMaint.link).toBe("/my-maintenance");
    expect(hiMyMaint.answer).toContain("105");

    const hiMaint = localAssistantReply("किसने मेंटेनेंस नहीं भरा", "hi-IN", facts, s, facts.own_flats);
    expect(hiMaint.link).toBe("/maintenance");
    expect(hiMaint.answer).toContain("202, 203, 204, 205");

    // Additional Telugu edge cases (directory alias lookup, monthly rate word order, personal due phrasing, UPI guide, equipment, Treasurer house-tax fallback)
    const teWatchman = localAssistantReply("వాచ్‌మన్ ఫోన్ నంబర్ చెప్పండి", "te-IN", facts, s, facts.own_flats);
    expect(teWatchman.link).toBe("/directory");
    expect(teWatchman.answer).toContain("Raju: 9876543210");

    const teRate = localAssistantReply("ఈ నెల మెయింటెనెన్స్ ఎంత", "te-IN", facts, s, facts.own_flats);
    expect(teRate.link).toBe("/maintenance");
    expect(teRate.answer).toContain("1,500");

    const tePersonalDue = localAssistantReply("నాకు ఎంత బకాయి ఉంది", "te-IN", facts, s, facts.own_flats);
    expect(tePersonalDue.link).toBe("/my-maintenance");
    expect(tePersonalDue.answer).toContain("Flat 105: Paid");

    const teUpiGuide = localAssistantReply("యూపీఐ తో ఎలా పే చేయాలి", "te-IN", facts, s, facts.own_flats);
    expect(teUpiGuide.link).toBe("/payments");
    expect(teUpiGuide.answer).toContain("sadan@upi");

    const teEquip = localAssistantReply("లిఫ్ట్ ఎక్విప్‌మెంట్ సర్వీస్", "te-IN", facts, s, facts.own_flats);
    expect(teEquip.link).toBe("/equipment");

    const treasFacts = makeFacts("treasurer", { hasOwnFlat: false });
    const teTreasHt = localAssistantReply("హౌస్ టాక్స్ ఎంతమంది కట్టారు", "te-IN", treasFacts, treasFacts.app_sections, []);
    expect(teTreasHt.link).toBe("/dashboard");
    expect(teTreasHt.answer).toContain("హౌస్ ట్యాక్స్");

    // Natural Tenglish & Hinglish queries
    const tenglishRate = localAssistantReply("Ee month maintenance entha?", "te-IN", facts, s, facts.own_flats);
    expect(tenglishRate.link).toBe("/maintenance");
    expect(tenglishRate.answer).toContain("1,500");

    const hinglishHt = localAssistantReply("House tax kitne logon ne bhara?", "hi-IN", facts, s, facts.own_flats);
    expect(hinglishHt.link).toBe("/house-tax");
    expect(hinglishHt.answer).toContain("1 फ्लैट्स का टैक्स");

    const tenglishFund = localAssistantReply("Corpus fund entha undi?", "te-IN", facts, s, facts.own_flats);
    expect(tenglishFund.link).toBe("/fund");
    expect(tenglishFund.answer).toContain("86,500");

    const tenglishCmp = localAssistantReply("Water problem undi complaint pettali", "en-IN", resFacts, resFacts.app_sections, resFacts.own_flats);
    expect(tenglishCmp.complaint).toMatchObject({ flatId: "f105", category: "Water" });
  });

  it("parses Voice-to-Log daily household expenses cleanly and excludes society maintenance/tenant mode", () => {
    const resFacts = richFacts("resident", "owner");
    const s = resFacts.app_sections;
    const today = "2026-12-11";

    const groc = localAssistantReply("Add ₹350 for groceries", "en-IN", resFacts, s, resFacts.own_flats, today);
    expect(groc.expense).toMatchObject({ amount: 350, category: "Groceries", expenseDate: today, method: "upi" });
    expect(groc.link).toBe("/daily-expenses");
    expect(groc.autoNavigate).toBe(false);

    const maid = localAssistantReply("Paid 1500 to maid in cash yesterday", "en-IN", resFacts, s, resFacts.own_flats, today);
    expect(maid.expense).toMatchObject({ amount: 1500, category: "Maid & Cook", expenseDate: "2026-12-10", method: "cash" });

    const teMilk = localAssistantReply("₹200 పాలు ఖర్చు వేయ్", "te-IN", resFacts, s, resFacts.own_flats, today);
    expect(teMilk.expense).toMatchObject({ amount: 200, category: "Milk & Veg", expenseDate: today });

    // Telugu dative suffixes (సరుకులకు / పాలకు) & free Naina QA regressions
    const teGrocDative = localAssistantReply("సరుకులకు ₹350 ఖర్చు వేయి", "te-IN", resFacts, s, resFacts.own_flats, today);
    expect(teGrocDative.expense).toMatchObject({ amount: 350, category: "Groceries", expenseDate: today });

    const teMilkDative = localAssistantReply("పాలకు ₹200 ఖర్చు వేయి", "te-IN", resFacts, s, resFacts.own_flats, today);
    expect(teMilkDative.expense).toMatchObject({ amount: 200, category: "Milk & Veg", expenseDate: today });

    const enCmpCount = localAssistantReply("How many open complaints are there?", "en-IN", resFacts, s, resFacts.own_flats, today);
    expect(enCmpCount.autoNavigate).toBe(false);
    expect(enCmpCount.link).toBe("/complaints");

    const teCmpCount = localAssistantReply("ఎన్ని ఓపెన్ ఫిర్యాదులు ఉన్నాయి?", "te-IN", resFacts, s, resFacts.own_flats, today);
    expect(teCmpCount.autoNavigate).toBe(false);
    expect(teCmpCount.link).toBe("/complaints");

    const enUpiResidents = localAssistantReply("How do residents pay maintenance via UPI?", "en-IN", richFacts("president"), makeFacts("president", { hasOwnFlat: true }).app_sections, richFacts("president").own_flats, today);
    expect(enUpiResidents.answer).toContain("sadan@upi");
    expect(enUpiResidents.link).toBe("/payments");

    const presFacts = richFacts("president");
    expect(localAssistantReply("Open House Tax Tracker", "en-IN", presFacts, presFacts.app_sections, presFacts.own_flats, today)).toMatchObject({
      link: "/house-tax",
      autoNavigate: true,
    });
    expect(localAssistantReply("Check my own house tax details", "en-IN", presFacts, presFacts.app_sections, presFacts.own_flats, today).link).toBe("/my-house-tax");
    expect(localAssistantReply("कौन से फ्लैट किराए पर हैं?", "hi-IN", presFacts, presFacts.app_sections, presFacts.own_flats, today).answer).toContain("2 किराए के फ्लैट");

    // Society maintenance payment must NOT turn into a personal expense draft
    expect(parseExpenseDraftFromText("Paid 1500 for monthly maintenance", today)).toBeNull();

    // Tenant Mode must not allow personal expense logging
    const tenantFacts = richFacts("resident", "tenant");
    const tenantTry = localAssistantReply("Add ₹350 for groceries", "en-IN", tenantFacts, tenantFacts.app_sections, tenantFacts.own_flats, today);
    expect(tenantTry.expense ?? null).toBeNull();

    // Committee members without a linked flat AND Admin in society context (s0) can also log personal expenses
    for (const committeeRole of ["president", "secretary", "treasurer"] as const) {
      const cf = makeFacts(committeeRole, { hasOwnFlat: false });
      const res = localAssistantReply("Add ₹350 for groceries", "en-IN", cf, cf.app_sections, [], today);
      expect(res.expense).toMatchObject({ amount: 350, category: "Groceries", expenseDate: today });
    }
    const adminSocFacts = makeFacts("admin", { hasOwnFlat: false, inSocietyContext: true });
    const adminTry = localAssistantReply("Add ₹350 for groceries", "en-IN", adminSocFacts, adminSocFacts.app_sections, [], today);
    expect(adminTry.expense).toMatchObject({ amount: 350, category: "Groceries", expenseDate: today });

    // Natural spoken & multilingual phrases without symbols or verbs
    expect(parseExpenseDraftFromText("Groceries 350 rupees", today)).toMatchObject({ amount: 350, category: "Groceries" });
    expect(parseExpenseDraftFromText("Milk 60", today)).toMatchObject({ amount: 60, category: "Milk & Veg" });
    expect(parseExpenseDraftFromText("Paid 250 for lunch", today)).toMatchObject({ amount: 250, category: "Other" });
    expect(parseExpenseDraftFromText("250 for lunch", today)).toMatchObject({ amount: 250, category: "Other" });
    expect(parseExpenseDraftFromText("పాలు 100 వేయి", today)).toMatchObject({ amount: 100, category: "Milk & Veg" });
    expect(parseExpenseDraftFromText("sabzi 200 kharcha", today)).toMatchObject({ amount: 200, category: "Milk & Veg" });

    // Questions about daily expenses must NOT create an expense draft
    const askTotal = localAssistantReply("How much is my daily expense?", "en-IN", resFacts, s, resFacts.own_flats, today);
    expect(askTotal.expense ?? null).toBeNull();
  });

  it("recovers from common Chrome te-IN / hi-IN voice-to-text mishearings and picks domain alternatives", () => {
    const facts = richFacts("president", "owner");
    const s = facts.app_sections;
    const today = "2026-12-14";

    expect(normalizeVoiceTranscript("హౌస్ టెక్స్ట్ ఎంతమంది కట్టారు")).toContain("హౌస్ టాక్స్");
    expect(localAssistantReply("హౌస్ టెక్స్ట్ ఎంతమంది కట్టారు", "te-IN", facts, s, facts.own_flats, today).link).toBe("/house-tax");
    expect(localAssistantReply("మైంటెనెన్స్ ఎంత", "te-IN", facts, s, facts.own_flats, today).answer).toContain("1,500");
    expect(localAssistantReply("కార్పస్ ఫోన్ బ్యాలెన్స్ ఎంత", "te-IN", facts, s, facts.own_flats, today).answer).toContain("86,500");
    expect(localAssistantReply("ప్లాట్ 105 డ్యూ ఎంత", "te-IN", facts, s, facts.own_flats, today).answer).toContain("105");
    expect(localAssistantReply("350 గ్రోసరీస్ వేయండి", "te-IN", facts, s, facts.own_flats, today).expense).toMatchObject({
      amount: 350,
      category: "Groceries",
    });
    expect(localAssistantReply("हाउस टेक्स्ट कितने लोगों ने भरा", "hi-IN", facts, s, facts.own_flats, today).link).toBe("/house-tax");

    expect(pickBestRecognitionAlternative(["హౌజ్ టక్", "house tax ఎంతమంది కట్టారు"])).toBe("house tax ఎంతమంది కట్టారు");
    expect(pickBestRecognitionAlternative(["good morning", "hello"])).toBe("good morning");
  });

  it("recovers from common Indian English and Hindi voice-to-text mishearings", () => {
    const facts = richFacts("president", "owner");
    const s = facts.app_sections;
    const today = "2026-12-14";

    // English STT mishearings
    expect(localAssistantReply("How much is corpse fund balance?", "en-IN", facts, s, facts.own_flats, today).answer).toContain("86,500");
    expect(localAssistantReply("How many paid how stacks?", "en-IN", facts, s, facts.own_flats, today).link).toBe("/house-tax");
    expect(localAssistantReply("What is monthly maintanence?", "en-IN", facts, s, facts.own_flats, today).answer).toContain("1,500");
    expect(localAssistantReply("Check plot 105 due", "en-IN", facts, s, facts.own_flats, today).answer).toContain("105");
    expect(localAssistantReply("Add 350 for gross series", "en-IN", facts, s, facts.own_flats, today).expense).toMatchObject({
      amount: 350,
      category: "Groceries",
    });

    // Hindi STT & nukta mishearings
    expect(localAssistantReply("कॉर्पस फोन बैलेंस कितना है", "hi-IN", facts, s, facts.own_flats, today).answer).toContain("86,500");
    expect(localAssistantReply("मैंटेनेंस कितना है", "hi-IN", facts, s, facts.own_flats, today).answer).toContain("1,500");
    expect(localAssistantReply("प्लॉट 105 का स्टेटस", "hi-IN", facts, s, facts.own_flats, today).answer).toContain("105");
    expect(localAssistantReply("सब्ज़ी 200 जोड़ो", "hi-IN", facts, s, facts.own_flats, today).expense).toMatchObject({
      amount: 200,
      category: "Milk & Veg",
    });

    // Exact screenshot regressions: spoken confirmations & Telugu/Hindi transliterated page names
    expect(isAffirmative("చేయూ.")).toBe(true);
    expect(isAffirmative("చెయ్యి")).toBe(true);
    expect(isAffirmative("ఓపెన్ చెయ్యి.")).toBe(true);
    expect(isAffirmative("करो।")).toBe(true);
    expect(isAffirmative("खोलिए")).toBe(true);

    expect(localAssistantReply("ఎక్స్పెన్సెస్ ఓపెన్ చెయ్యి.", "te-IN", facts, s, facts.own_flats, today)).toMatchObject({
      link: "/expenses",
      autoNavigate: true,
    });
    expect(localAssistantReply("డాష్ బోర్డు ఓపెన్ చెయ్యి", "te-IN", facts, s, facts.own_flats, today)).toMatchObject({
      link: "/dashboard",
      autoNavigate: true,
    });
    expect(localAssistantReply("एक्सपेंसेस खोलो", "hi-IN", facts, s, facts.own_flats, today)).toMatchObject({
      link: "/expenses",
      autoNavigate: true,
    });
  });
});
