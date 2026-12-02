import type { Role } from "@/lib/permissions";
import type { complaintCategories } from "@/lib/complaint-rules";
import { societyPath } from "@/lib/society-url";

export type AssistantLang = "en-IN" | "te-IN" | "hi-IN";

export type AssistantSection = {
  path: string;
  label: string;
  about: string;
};

export type AssistantReply = {
  answer: string;
  link: string | null;
  linkLabel?: string | null;
  autoNavigate?: boolean;
  complaint: {
    flatId: string;
    title: string;
    description: string;
    category: (typeof complaintCategories)[number];
  } | null;
};

export type AssistantFacts = {
  society_name: string;
  user_name: string;
  role: Exclude<Role, null>;
  portal_mode: "owner" | "tenant";
  app_sections: AssistantSection[];
  societies_count?: number;
  open_support_tickets_count?: number;
  documents_on_documents_page: Array<Record<string, unknown>>;
  financial_reports_on_reports_page: Array<Record<string, unknown>>;
  own_flats: { id: string; flat_number: string }[];
  flat_accounts: Array<Record<string, unknown>>;
  my_payments_summary: { confirmed_total: number; pending_count: number; last_paid_on: string | null };
  pending_payments_count: number;
  complaints: Array<Record<string, unknown>>;
  announcements: Array<Record<string, unknown>>;
  pending_approvals: Array<Record<string, unknown>>;
  emergency_directory: Array<Record<string, unknown>>;
};

/** Returns the exact set of navigable pages for a given role, portal mode, active society context, and whether the user owns a flat. */
export function sectionsForRole(opts: {
  role: Exclude<Role, null>;
  portalMode?: "owner" | "tenant";
  hasOwnFlat: boolean;
  inSocietyContext?: boolean;
}): AssistantSection[] {
  const { role, portalMode = "owner", hasOwnFlat, inSocietyContext = true } = opts;

  if (role === "resident" && portalMode === "tenant") {
    return [
      { path: "/my-maintenance", label: "Maintenance & Receipts", about: "your monthly maintenance dues and payment receipts" },
      { path: "/my-payments", label: "My Payments", about: "pay maintenance via UPI and download receipts" },
      { path: "/announcements", label: "Announcements", about: "society notices and updates" },
    ];
  }

  if (role === "admin") {
    const adminBase: AssistantSection[] = [
      { path: "/dashboard", label: "Admin Dashboard", about: "all societies overview, platform financials, and alerts" },
      { path: "/societies", label: "Societies", about: "add, edit, upload Excel flats, manage committee, Recycle Bin, and open societies" },
      { path: "/support", label: "Technical Support", about: "all society support tickets and replies" },
      { path: "/license", label: "Website Renewal", about: "society licenses, renewals, and billing" },
      { path: "/storage", label: "Gallery Storage", about: "application storage usage and budget" },
      { path: "/pilot-terms", label: "Pilot Terms", about: "pilot program terms and acknowledgments" },
      { path: "/settings", label: "Settings", about: "platform and society settings" },
    ];
    if (!inSocietyContext) return adminBase;
    return [
      ...adminBase,
      { path: "/flats", label: "Flats & Residents", about: "all flats, owners, tenants and logins in the active society" },
      { path: "/maintenance", label: "Maintenance", about: "maintenance billing and dues of all flats" },
      { path: "/payments", label: "Payments", about: "confirm payments and UPI setup" },
      { path: "/expenses", label: "Expenses", about: "society expenses and bills" },
      { path: "/fund", label: "Corpus Fund", about: "society fund balance and history" },
      { path: "/approvals", label: "Proposals / History", about: "pending approvals and audit history" },
      { path: "/complaints", label: "Complaints", about: "society complaints and resolution tracking" },
      { path: "/announcements", label: "Announcements", about: "notices, events and meetings" },
      { path: "/polls", label: "Polls & Voting", about: "society polls" },
      { path: "/directory", label: "Emergency Directory", about: "watchman, plumber, electrician, hospital phone numbers" },
      { path: "/documents", label: "Documents", about: "society files and financial reports" },
      { path: "/equipment", label: "Equipment & AMC", about: "lift, motor, generator service log and AMC dates" },
      { path: "/gallery", label: "Gallery", about: "society event photo albums" },
    ];
  }

  if (role === "treasurer") {
    return [
      { path: "/dashboard", label: "Dashboard", about: "overview of dues, collections, fund balance, and reports" },
      ...(hasOwnFlat
        ? [
            { path: "/my-flat", label: "My Flat", about: "your own flat details and house tax reminders" },
            { path: "/my-maintenance", label: "My Maintenance", about: "your own flat monthly dues" },
            { path: "/my-payments", label: "My Payments", about: "your own payments and receipts" },
            { path: "/daily-expenses", label: "My Daily Expenses", about: "your private monthly household expense tracker" },
          ]
        : []),
      { path: "/flats", label: "Flats & Residents", about: "society flats list" },
      { path: "/maintenance", label: "Maintenance", about: "maintenance of all flats" },
      { path: "/payments", label: "Payments", about: "confirm payments and UPI configuration" },
      { path: "/expenses", label: "Expenses", about: "society expenses and bills" },
      { path: "/fund", label: "Corpus Fund", about: "society fund balance and history" },
      { path: "/approvals", label: "Proposals / History", about: "pending payment confirmations and proposals" },
      { path: "/documents", label: "Documents", about: "society documents and financial reports" },
      { path: "/announcements", label: "Announcements", about: "notices, events and meetings" },
      { path: "/polls", label: "Polls & Voting", about: "vote in society polls" },
      { path: "/directory", label: "Emergency Directory", about: "watchman, plumber, electrician, hospital phone numbers" },
      { path: "/equipment", label: "Equipment & AMC", about: "lift, motor, generator service log" },
      { path: "/complaints", label: "Complaints", about: "view society complaints" },
      { path: "/settings", label: "Settings", about: "profile, recurring schedules, and notifications" },
    ];
  }

  if (role === "president" || role === "secretary") {
    return [
      { path: "/dashboard", label: "Dashboard", about: "overview of dues, collections, financial reports, and flat onboarding" },
      ...(hasOwnFlat
        ? [
            { path: "/my-flat", label: "My Flat", about: "your own flat details and house tax reminders" },
            { path: "/my-maintenance", label: "My Maintenance", about: "your own flat monthly dues" },
            { path: "/my-payments", label: "My Payments", about: "your own payments and receipts" },
            { path: "/daily-expenses", label: "My Daily Expenses", about: "your private monthly household expense tracker" },
            { path: "/my-tenants", label: "My Tenants", about: "your own tenant details" },
          ]
        : []),
      { path: "/flats", label: "Flats & Residents", about: "all flats, owners, tenants and logins" },
      { path: "/maintenance", label: "Maintenance", about: "maintenance of all flats" },
      { path: "/payments", label: "Payments", about: "record and confirm payments, UPI setup" },
      { path: "/expenses", label: "Expenses", about: "society expenses and bills" },
      { path: "/fund", label: "Corpus Fund", about: "society fund balance and history" },
      { path: "/approvals", label: "Proposals / History", about: "pending approvals and audit history" },
      { path: "/complaints", label: "Complaints", about: "raise and resolve society complaints" },
      { path: "/announcements", label: "Announcements", about: "notices, events and meetings" },
      { path: "/polls", label: "Polls & Voting", about: "create and vote in society polls" },
      { path: "/directory", label: "Emergency Directory", about: "watchman, plumber, electrician, hospital phone numbers" },
      { path: "/documents", label: "Documents", about: "society files, agreements, bills, and financial reports" },
      { path: "/equipment", label: "Equipment & AMC", about: "lift, motor, generator service log and AMC dates" },
      { path: "/gallery", label: "Gallery", about: "society event photos" },
      { path: "/support", label: "Technical Support", about: "raise or track technical support tickets" },
      { path: "/settings", label: "Settings", about: "maintenance rate, reminders, committee roles, and profile" },
    ];
  }

  // Resident (Owner Mode)
  return [
    { path: "/my-flat", label: "Dashboard & My Flat", about: "your flat overview, house tax reminders, announcements, and committee board" },
    { path: "/my-maintenance", label: "My Maintenance", about: "your monthly dues and statement" },
    { path: "/my-payments", label: "My Payments", about: "pay maintenance via UPI and download receipts" },
    { path: "/daily-expenses", label: "My Daily Expenses", about: "your private monthly household daily expense tracker and budget" },
    { path: "/my-tenants", label: "My Tenants", about: "your tenant details" },
    { path: "/complaints", label: "Complaints", about: "raise and track complaints" },
    { path: "/announcements", label: "Announcements", about: "notices, events and meetings" },
    { path: "/polls", label: "Polls & Voting", about: "vote in society polls" },
    { path: "/directory", label: "Emergency Directory", about: "watchman, plumber, electrician, hospital phone numbers" },
    { path: "/documents", label: "Documents", about: "society files and shared documents" },
    { path: "/equipment", label: "Equipment & AMC", about: "lift, motor, generator service log" },
    { path: "/gallery", label: "Gallery", about: "society event photo albums" },
    { path: "/profile", label: "Profile & Settings", about: "your name, password, Owner PIN, and notifications" },
  ];
}

/** Resolves the final router destination for Naina, preserving the active society slug when applicable. */
export function resolveAssistantDestination(link: string, slug?: string | null): string {
  return societyPath(link, slug);
}

export function isAffirmative(q: string): boolean {
  const s = q.trim().toLowerCase().replace(/[.!?,।]/g, "");
  return /^(yes|yeah|yep|yup|sure|ok|okay|please|go ahead|open|open it|take me|take me there|do it|haan|ha|han|ji|ji haan|theek hai|thik hai|kholo|khol do|हाँ|हां|जी|जी हाँ|ठीक है|खोलो|खोल दो|అవును|సరే|ఓపెన్|ఓపెన్ చేయి|చూపించు|avunu|sare|open cheyi|yes please)$/.test(
    s,
  );
}

export function isDirectNavigateIntent(q: string): boolean {
  return /(open|go to|take me|navigate|\bshow\b|visit|launch|switch to|ఓపెన్|చూపించు|వెళ్ళు|తీసుకెళ్ళు|खोलो|खोलें|दिखाओ|दिखाएं|ले चलो|जाओ|kholo|dikhao|open cheyi|chupinchu)/i.test(
    q,
  );
}

export function localizedOpeningMessage(lang: AssistantLang, label: string): string {
  if (lang === "te-IN") return `తప్పకుండా! ఇప్పుడే ${label} పేజీని ఓపెన్ చేస్తున్నాను.`;
  if (lang === "hi-IN") return `बिल्कुल! मैं अभी ${label} पेज खोल रही हूँ।`;
  return `Sure! Opening ${label} for you right now.`;
}

function askOpenSuffix(lang: AssistantLang, label: string): string {
  if (lang === "te-IN") return ` నేను మీ కోసం ${label} పేజీని ఓపెన్ చేయాలా?`;
  if (lang === "hi-IN") return ` क्या मैं आपके लिए ${label} पेज खोल दूँ?`;
  return ` Would you like me to open ${label} for you?`;
}

export function localAssistantReply(
  question: string,
  lang: AssistantLang,
  facts: AssistantFacts,
  sections: AssistantSection[],
  myFlats: { id: string; flat_number: string }[],
): AssistantReply {
  const q = question.toLowerCase();
  const autoNav = isDirectNavigateIntent(q);
  const pick = (path: string) => sections.find((s) => s.path === path) ?? null;

  const reply = (en: string, te: string, hi: string, path: string | null): AssistantReply => {
    const sec = path ? pick(path) : null;
    const base = lang === "te-IN" ? te : lang === "hi-IN" ? hi : en;
    const answer = sec
      ? autoNav
        ? `${base} ${localizedOpeningMessage(lang, sec.label)}`
        : `${base}${askOpenSuffix(lang, sec.label)}`
      : base;
    return {
      answer,
      link: sec ? sec.path : null,
      linkLabel: sec ? sec.label : null,
      autoNavigate: Boolean(sec && autoNav),
      complaint: null,
    };
  };

  // Tenant Mode guard: if a tenant asks for owner-only pages, politely inform them.
  if (facts.role === "resident" && facts.portal_mode === "tenant") {
    if (/(complaint|poll|vote|tenant|profile|setting|document|equipment|directory|ఫిర్యాదు|పోల్|ప్రొఫైల్|शिकायत|पोल|प्रोफ़ाइल)/.test(q)) {
      return reply(
        "In Tenant Mode, you can view Maintenance & Receipts and Announcements. Ask your flat owner to unlock Owner Mode with the 4-digit Owner PIN for other sections.",
        "టెనెంట్ మోడ్‌లో మీరు మెయింటెనెన్స్, రసీదులు మరియు ప్రకటనలు మాత్రమే చూడగలరు. ఇతర విభాగాల కోసం ఓనర్ పిన్ అవసరం.",
        "टेनेंट मोड में आप केवल मेंटेनेंस, रसीदें और घोषणाएँ देख सकती हैं। अन्य सेक्शन के लिए ओनर पिन की आवश्यकता है।",
        "/my-maintenance",
      );
    }
  }

  // Admin-specific intents (Societies, License/Renewal, Technical Support, Storage, Pilot Terms)
  if (facts.role === "admin") {
    if (/(societ|apartment|onboard|excel|recycle|reset|సొసైటీ|అపార్ట్|सोसायटी|अपार्टमेंट)/.test(q) && pick("/societies")) {
      const cnt = facts.societies_count ?? 0;
      return reply(
        `You are managing ${cnt} ${cnt === 1 ? "society" : "societies"} on SadanCloud. You can add societies, upload Excel flats, or open any apartment from Societies.`,
        `మీరు SadanCloud లో ${cnt} సొసైటీలను నిర్వహిస్తున్నారు. సొసైటీస్ పేజీలో కొత్త సొసైటీ జోడించవచ్చు లేదా ఏ అపార్ట్‌మెంట్ అయినా ఓపెన్ చేయవచ్చు.`,
        `आप SadanCloud पर ${cnt} सोसायटी प्रबंधित कर रहे हैं। आप सोसायटीज़ पेज से नई सोसायटी जोड़ सकते हैं या किसी भी अपार्टमेंट को खोल सकते हैं।`,
        "/societies",
      );
    }
    if (/(license|renew|billing|subscription|లైసెన్స్|రెన్యూ|लाइसेंस|रिन्यू|नवीनीकरण)/.test(q) && pick("/license")) {
      return reply(
        "You can track society license renewals and billing on Website Renewal.",
        "సొసైటీ లైసెన్స్ మరియు రెన్యూవల్ వివరాలను Website Renewal లో చూడవచ్చు.",
        "आप Website Renewal पेज पर सोसायटी लाइसेंस और नवीनीकरण देख सकते हैं।",
        "/license",
      );
    }
    if (/(storage|quota|budget|స్టోరేజ్|स्टोरेज)/.test(q) && pick("/storage")) {
      return reply(
        "You can monitor gallery storage usage and limits on Gallery Storage.",
        "గ్యాలరీ స్టోరేజ్ వినియోగాన్ని Gallery Storage లో చూడవచ్చు.",
        "आप Gallery Storage पेज पर स्टोरेज उपयोग देख सकते हैं।",
        "/storage",
      );
    }
    if (/(pilot|terms|పైలట్|पायलट)/.test(q) && pick("/pilot-terms")) {
      return reply(
        "You can view and manage pilot program terms and acknowledgments on Pilot Terms.",
        "పైలట్ నిబంధనలను Pilot Terms లో చూడవచ్చు.",
        "आप Pilot Terms पेज पर पायलट नियम देख सकते हैं।",
        "/pilot-terms",
      );
    }
  }

  // Technical Support (Admin, President, Secretary)
  if (/(support|ticket|help desk|technical|సపోర్ట్|టికెట్|सपोर्ट|टिकट|तकनीकी)/.test(q) && pick("/support")) {
    const openT = facts.open_support_tickets_count;
    return reply(
      typeof openT === "number"
        ? `There ${openT === 1 ? "is 1 open technical support ticket" : `are ${openT} open technical support tickets`}.`
        : "You can raise or check technical support tickets on Technical Support.",
      typeof openT === "number"
        ? `ప్రస్తుతం ${openT} ఓపెన్ టెక్నికల్ సపోర్ట్ టికెట్లు ఉన్నాయి.`
        : "మీరు Technical Support పేజీలో టెక్నికల్ సహాయం పొందవచ్చు.",
      typeof openT === "number"
        ? `अभी ${openT} खुले टेक्निकल सपोर्ट टिकट हैं।`
        : "आप Technical Support पेज पर तकनीकी सहायता टिकट देख या दर्ज कर सकते हैं।",
      "/support",
    );
  }

  // Dashboard / Home
  if (/(dashboard|home|overview|summary|డాష్|హోమ్|डैशबोर्ड|होम)/.test(q)) {
    const dashPath = pick("/dashboard") ? "/dashboard" : pick("/my-flat") ? "/my-flat" : "/my-maintenance";
    if (facts.role === "admin") {
      const cnt = facts.societies_count ?? 0;
      const openT = facts.open_support_tickets_count ?? 0;
      return reply(
        `Your Admin Dashboard shows ${cnt} societies and ${openT} open support tickets.`,
        `మీ అడ్మిన్ డాష్‌బోర్డ్‌లో ${cnt} సొసైటీలు మరియు ${openT} ఓపెన్ సపోర్ట్ టికెట్లు ఉన్నాయి.`,
        `आपके एडमिन डैशबोर्ड पर ${cnt} सोसायटी और ${openT} खुले सपोर्ट टिकट हैं।`,
        dashPath,
      );
    }
    const openCmp = facts.complaints.filter((c) => c["status"] !== "resolved" && c["status"] !== "closed").length;
    return reply(
      `Here's a quick summary for ${facts.society_name}: ${facts.announcements.length} active announcements and ${openCmp} open complaints.`,
      `${facts.society_name} కోసం సారాంశం: ${facts.announcements.length} ప్రకటనలు మరియు ${openCmp} ఓపెన్ ఫిర్యాదులు ఉన్నాయి.`,
      `${facts.society_name} का सारांश: ${facts.announcements.length} घोषणाएँ और ${openCmp} खुली शिकायतें हैं।`,
      dashPath,
    );
  }

  // Emergency directory
  if (/(phone|number|contact|watchman|security|plumber|electrician|hospital|police|carpenter|directory|emergency|ఫోన్|నంబర్|వాచ్‌మన్|ప్లంబర్|ఎలక్ట్రీషియన్|फोन|नंबर|वॉचमैन|प्लंबर|इलेक्ट्रीशियन|इमरजेंसी)/.test(q) && pick("/directory")) {
    const match = facts.emergency_directory.find((d) => {
      const hay = `${String(d["role"] ?? "")} ${String(d["name"] ?? "")} ${String(d["notes"] ?? "")}`.toLowerCase();
      return q.split(/\s+/).some((w) => w.length > 2 && hay.includes(w));
    });
    if (match) {
      const contact = `${String(match["name"] ?? match["role"] ?? "Contact")}: ${String(match["phone"] ?? "—")}${match["notes"] ? ` (${String(match["notes"])})` : ""}`;
      return reply(`${contact}.`, `${contact}.`, `${contact}।`, "/directory");
    }
    const cnt = facts.emergency_directory.length;
    return reply(
      cnt ? `There are ${cnt} contacts in the Emergency Directory.` : "No emergency contacts have been added yet.",
      cnt ? `ఎమర్జెన్సీ డైరెక్టరీలో ${cnt} నంబర్లు ఉన్నాయి.` : "ఇంకా ఎమర్జెన్సీ నంబర్లు జోడించబడలేదు.",
      cnt ? `इमरजेंसी डायरेक्टरी में ${cnt} नंबर उपलब्ध हैं।` : "अभी तक कोई इमरजेंसी नंबर नहीं जोड़ा गया है।",
      "/directory",
    );
  }

  // Approvals
  if (/(approval|approve|proposal|pending|ఆమోద|పెండింగ్|अनुमोदन|अप्रूवल|प्रस्ताव)/.test(q) && pick("/approvals")) {
    const count = facts.pending_approvals.length;
    return reply(
      count ? `There ${count === 1 ? "is 1 pending approval" : `are ${count} pending approvals`} waiting for review.` : "There are no pending approvals right now.",
      count ? `సమీక్ష కోసం ${count} పెండింగ్ అప్రూవల్స్ ఉన్నాయి.` : "ప్రస్తుతం పెండింగ్ అప్రూవల్స్ ఏవీ లేవు.",
      count ? `समीक्षा के लिए ${count} पेंडिंग अप्रूवल हैं।` : "अभी कोई पेंडिंग अप्रूवल नहीं है।",
      "/approvals",
    );
  }

  // Complaints
  if (/(complaint|issue|problem|leak|broken|repair|ఫిర్యాదు|సమస్య|లీక్|రిపేర్|शिकायत|समस्या|लीक|मरम्मत)/.test(q) && pick("/complaints")) {
    const open = facts.complaints.filter((c) => c["status"] !== "resolved" && c["status"] !== "closed").length;
    if (/(report|raise|new|submit|file|నమోదు|కొత్త|दर्ज|नई)/.test(q) && myFlats[0]) {
      const ans =
        lang === "te-IN"
          ? `ఫ్లాట్ ${myFlats[0].flat_number} కోసం ఫిర్యాదు డ్రాఫ్ట్ సిద్ధం చేశాను. దయచేసి క్రింద తనిఖీ చేసి సబ్మిట్ చేయండి.`
          : lang === "hi-IN"
            ? `मैंने फ्लैट ${myFlats[0].flat_number} के लिए शिकायत का ड्राफ्ट तैयार कर दिया है। कृपया नीचे जांच कर सबमिट करें।`
            : `I've prepared a complaint draft for Flat ${myFlats[0].flat_number}. Please review and tap Submit below.`;
      return {
        answer: ans,
        link: "/complaints",
        linkLabel: "Complaints",
        autoNavigate: false,
        complaint: {
          flatId: myFlats[0].id,
          title: question.slice(0, 80),
          description: question,
          category: "Other",
        },
      };
    }
    const latest = facts.complaints[0];
    const latestTitle = latest ? String(latest["title"] ?? "Complaint") : "";
    return reply(
      `There ${open === 1 ? "is 1 open complaint" : `are ${open} open complaints`}${latestTitle ? `. Latest: "${latestTitle}"` : ""}.`,
      `ప్రస్తుతం ${open} ఓపెన్ ఫిర్యాదులు ఉన్నాయి${latestTitle ? `. తాజా ఫిర్యాదు: "${latestTitle}"` : ""}.`,
      `अभी ${open} खुली शिकायतें हैं${latestTitle ? `। नवीनतम: "${latestTitle}"` : ""}।`,
      "/complaints",
    );
  }

  // Announcements
  if (/(announce|notice|meeting|event|ప్రకటన|నోటీస్|మీటింగ్|घोषणा|नोटिस|मीटिंग)/.test(q) && pick("/announcements")) {
    const latest = facts.announcements[0];
    const title = latest ? String(latest["title"] ?? "Notice") : "";
    return reply(
      title ? `Latest announcement: "${title}".` : "There are no published announcements right now.",
      title ? `తాజా ప్రకటన: "${title}".` : "ప్రస్తుతం కొత్త ప్రకటనలు ఏవీ లేవు.",
      title ? `नवीनतम घोषणा: "${title}"।` : "अभी कोई प्रकाशित घोषणा नहीं है।",
      "/announcements",
    );
  }

  // Polls
  if (/(poll|vote|పోల్|ఓటు|पोल|वोट)/.test(q) && pick("/polls")) {
    return reply(
      "You can view and vote on society polls in Polls & Voting.",
      "సొసైటీ పోల్స్‌లో మీరు ఓటు వేయవచ్చు.",
      "आप पोल्स और वोटिंग में सोसायटी के वोट में भाग ले सकते हैं।",
      "/polls",
    );
  }

  // Maintenance / Payments / Dues / Receipts
  if (/(pay|upi|receipt|maintenance|due|bill|బిల్|మెయింటెనెన్స్|చెల్లింపు|రసీదు|డ్యూ|भुगतान|रसीद|मेंटेनेंस|बकाया|बिल)/.test(q)) {
    const wantsPersonal = /(^|\s)(my|నా|मेरा|मेरी|मेरे)\b/.test(q) && myFlats.length > 0;
    const wantsMaint = /(maintenance|due|statement|మెయింటెనెన్స్|డ్యూ|मेंटेनेंस|बकाया)/.test(q);
    const isCommitteeRole = facts.role !== "resident";
    const target = isCommitteeRole && !wantsPersonal
      ? (wantsMaint ? (pick("/maintenance") ? "/maintenance" : "/dashboard") : (pick("/payments") ? "/payments" : "/dashboard"))
      : (wantsMaint ? (pick("/my-maintenance") ? "/my-maintenance" : "/maintenance") : (pick("/my-payments") ? "/my-payments" : "/payments"));

    const flatList = myFlats.map((f) => f.flat_number).join(", ");
    const paid = facts.my_payments_summary.confirmed_total;
    const pend = facts.my_payments_summary.pending_count;

    if (isCommitteeRole && !wantsPersonal) {
      return reply(
        `${facts.society_name} has ${facts.flat_accounts.length} flats${facts.pending_payments_count ? ` and ${facts.pending_payments_count} payments waiting for confirmation` : ""}.`,
        `${facts.society_name} లో ${facts.flat_accounts.length} ఫ్లాట్లు ఉన్నాయి${facts.pending_payments_count ? ` మరియు ${facts.pending_payments_count} చెల్లింపులు పెండింగ్‌లో ఉన్నాయి` : ""}.`,
        `${facts.society_name} में ${facts.flat_accounts.length} फ्लैट हैं${facts.pending_payments_count ? ` और ${facts.pending_payments_count} भुगतान पुष्टि के लिए पेंडिंग हैं` : ""}।`,
        target,
      );
    }
    return reply(
      flatList
        ? `For your flat (${flatList}), confirmed payments recorded total ₹${paid.toLocaleString("en-IN")}${pend ? ` with ${pend} pending confirmation` : ""}.`
        : `You can view maintenance dues and payment receipts here.`,
      flatList
        ? `మీ ఫ్లాట్ (${flatList}) కోసం ₹${paid.toLocaleString("en-IN")} చెల్లింపులు నమోదయ్యాయి${pend ? ` (${pend} పెండింగ్‌లో ఉన్నాయి)` : ""}.`
        : `మీ మెయింటెనెన్స్ మరియు చెల్లింపు వివరాలను ఇక్కడ చూడవచ్చు.`,
      flatList
        ? `आपके फ्लैट (${flatList}) के लिए ₹${paid.toLocaleString("en-IN")} का भुगतान दर्ज है${pend ? ` और ${pend} पुष्टि के लिए पेंडिंग हैं` : ""}।`
        : `आप यहाँ अपने मेंटेनेंस और भुगतान का विवरण देख सकते हैं।`,
      target,
    );
  }

  // House tax reminders & Personal daily expenses (Owner / Committee personal tools)
  if (/(house tax|property tax|ptin|మున్సిపల్|హౌస్ ట్యాక్స్|हाउस टैक्स|प्रॉपर्टी टैक्स)/.test(q)) {
    const htTarget = pick("/my-flat") ? "/my-flat" : pick("/my-maintenance") ? "/my-maintenance" : null;
    if (htTarget) {
      return reply(
        "You can view your PTIN number, set due-date reminders, and mark house tax paid on your flat card.",
        "మీ ఫ్లాట్ కార్డులో హౌస్ ట్యాక్స్ / PTIN నంబర్, గడువు రిమైండర్ మరియు చెల్లింపు వివరాలను చూడవచ్చు.",
        "आप अपने फ्लैट कार्ड पर हाउस टैक्स / PTIN नंबर, रिमाइंडर और भुगतान स्थिति देख सकते हैं।",
        htTarget,
      );
    }
  }

  if (/(daily expense|personal expense|household|budget|groceries|రోజువారీ ఖర్చు|दैनिक खर्च|घरेलू खर्च)/.test(q) && pick("/daily-expenses")) {
    return reply(
      "You can log daily household expenses, track your monthly budget, and export CSV in My Daily Expenses (private to you).",
      "My Daily Expenses లో మీ రోజువారీ ఇంటి ఖర్చులు మరియు నెలవారీ బడ్జెట్‌ను ట్రాక్ చేయవచ్చు.",
      "आप My Daily Expenses में अपने दैनिक घरेलू खर्च और मासिक बजट ट्रैक कर सकते हैं।",
      "/daily-expenses",
    );
  }

  // Expenses / Corpus Fund
  if (/(expense|spend|fund|corpus|ఖర్చు|ఫండ్|खर्च|फंड|कॉर्पस)/.test(q)) {
    const target = /(fund|corpus|ఫండ్|फंड|कॉर्पस)/.test(q) && pick("/fund") ? "/fund" : pick("/expenses") ? "/expenses" : pick("/dashboard") ? "/dashboard" : null;
    return reply(
      "You can check society expenses and Corpus Fund history directly.",
      "సొసైటీ ఖర్చులు మరియు కార్పస్ ఫండ్ వివరాలను ఇక్కడ చూడవచ్చు.",
      "आप सोसायटी के खर्च और कॉर्पस फंड का पूरा विवरण यहाँ देख सकते हैं।",
      target,
    );
  }

  // Documents / Equipment / Gallery
  if (/(document|file|report|amc|equipment|lift|generator|gallery|photo|album|డాక్యుమెంట్|ఫైల్|రిపోర్ట్|లిఫ్ట్|గ్యాలరీ|ఫోటో|दस्तावेज़|रिपोर्ट|लिफ्ट|गैलरी|फोटो)/.test(q)) {
    if (/(gallery|photo|album|గ్యాలరీ|ఫోటో|गैलरी|फोटो)/.test(q) && pick("/gallery")) {
      return reply(
        "You can browse society event photo albums in Gallery.",
        "సొసైటీ ఈవెంట్ ఫోటోలను గ్యాలరీలో చూడవచ్చు.",
        "आप गैलरी में सोसायटी के इवेंट फोटो एल्बम देख सकते हैं।",
        "/gallery",
      );
    }
    if (/(amc|equipment|generator|motor|lift|లిఫ్ట్|लिफ्ट)/.test(q) && pick("/equipment")) {
      return reply(
        "Equipment & AMC tracks lift, motor, and generator service dates.",
        "లిఫ్ట్, మోటార్ మరియు జనరేటర్ సర్వీస్ వివరాలను ఇక్కడ చూడవచ్చు.",
        "लिफ्ट, मोटर और जनरेटर के सर्विस व AMC विवरण यहाँ उपलब्ध हैं।",
        "/equipment",
      );
    }
    return reply(
      `There are ${facts.documents_on_documents_page.length} society files and ${facts.financial_reports_on_reports_page.length} financial reports available.`,
      `${facts.documents_on_documents_page.length} సొసైటీ ఫైళ్ళు మరియు ${facts.financial_reports_on_reports_page.length} ఆర్థిక నివేదికలు అందుబాటులో ఉన్నాయి.`,
      `${facts.documents_on_documents_page.length} सोसायटी दस्तावेज़ और ${facts.financial_reports_on_reports_page.length} वित्तीय रिपोर्ट उपलब्ध हैं।`,
      "/documents",
    );
  }

  // Flats / Tenants / Owners
  if (/(flat|resident|tenant|owner|ఫ్లాట్|అద్దె|టెనెంట్|ओनर|फ्लैट|किराएदार)/.test(q)) {
    const wantsTenants = /(tenant|rent|అద్దె|టెనెంట్|किराएदार)/.test(q);
    const wantsPersonal = /(^|\s)(my|నా|मेरा|मेरी|मेरे)\b/.test(q) && myFlats.length > 0;
    const target =
      wantsTenants && pick("/my-tenants")
        ? "/my-tenants"
        : wantsPersonal && pick("/my-flat")
          ? "/my-flat"
          : pick("/flats")
            ? "/flats"
            : "/my-flat";
    const flatList = myFlats.map((f) => f.flat_number).join(", ");
    return reply(
      flatList && (facts.role === "resident" || wantsPersonal)
        ? `Your linked flat${myFlats.length > 1 ? "s are" : " is"} ${flatList}.`
        : `${facts.society_name} has ${facts.flat_accounts.length} flats.`,
      flatList && (facts.role === "resident" || wantsPersonal)
        ? `మీ ఫ్లాట్: ${flatList}.`
        : `${facts.society_name} లో ${facts.flat_accounts.length} ఫ్లాట్లు ఉన్నాయి.`,
      flatList && (facts.role === "resident" || wantsPersonal)
        ? `आपका फ्लैट: ${flatList}।`
        : `${facts.society_name} में ${facts.flat_accounts.length} फ्लैट हैं।`,
      target,
    );
  }

  // Profile / Settings / Password / PIN / Account
  if (/(setting|reminder|profile|password|pin|account|సెట్టింగ్|ప్రొఫైల్|పాస్‌వర్డ్|అకౌంట్|सेटिंग|प्रोफ़ाइल|पासवर्ड|अकाउंट)/.test(q)) {
    const target = pick("/settings") ? "/settings" : pick("/profile") ? "/profile" : null;
    return reply(
      "You can manage your account, password, and notification settings here.",
      "మీ అకౌంట్, పాస్‌వర్డ్ మరియు సెట్టింగ్స్ ఇక్కడ మార్చుకోవచ్చు.",
      "आप यहाँ से अपना अकाउंट, पासवर्ड और सेटिंग्स बदल सकते हैं।",
      target,
    );
  }

  // Fallback warm greeting / guide
  if (facts.role === "admin") {
    return reply(
      `Hi ${facts.user_name}! I'm Naina, your SadanCloud Admin assistant. Ask me to open Societies, Technical Support, Website Renewal, or your Admin Dashboard!`,
      `నమస్కారం ${facts.user_name}! నేను నైనా, మీ SadanCloud అడ్మిన్ అసిస్టెంట్. సొసైటీలు, టెక్నికల్ సపోర్ట్, లైసెన్స్ లేదా అడ్మిన్ డాష్‌బోర్డ్ గురించి అడగండి!`,
      `नमस्ते ${facts.user_name}! मैं नैना हूँ, आपकी SadanCloud एडमिन असिस्टेंट। आप मुझसे सोसायटीज़, टेक्निकल सपोर्ट, लाइसेंस या एडमिन डैशबोर्ड खोलने के लिए कह सकते हैं!`,
      null,
    );
  }

  return reply(
    `Hi ${facts.user_name}! I'm Naina, your ${facts.society_name} assistant. Ask me about your dashboard, maintenance dues, payments, complaints, announcements, or emergency contacts — I can open any page for you!`,
    `నమస్కారం ${facts.user_name}! నేను నైనా, మీ ${facts.society_name} అసిస్టెంట్. మీ డాష్‌బోర్డ్, మెయింటెనెన్స్, చెల్లింపులు, ఫిర్యాదులు లేదా ఎమర్జెన్సీ నంబర్ల గురించి అడగండి — నేను ఏ పేజీనైనా ఓపెన్ చేసి సహాయం చేయగలను!`,
    `नमस्ते ${facts.user_name}! मैं नैना हूँ, आपकी ${facts.society_name} असिस्टेंट। आप मुझसे डैशबोर्ड, मेंटेनेंस, भुगतान, शिकायतों या इमरजेंसी नंबरों के बारे में पूछ सकते हैं — मैं आपके लिए कोई भी पेज खोल सकती हूँ!`,
    null,
  );
}
