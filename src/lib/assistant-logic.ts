import type { Role } from "@/lib/permissions";
import type { complaintCategories } from "@/lib/complaint-rules";
import { societyDate } from "@/lib/accounting-date";
import {
  PERSONAL_EXPENSE_CATEGORIES,
  type PersonalExpenseCategory,
  type PersonalExpenseMode,
} from "@/lib/personal-expenses";
import { societyPath } from "@/lib/society-url";

export type AssistantLang = "en-IN" | "te-IN" | "hi-IN";

export type AssistantSection = {
  path: string;
  label: string;
  about: string;
};

export type AssistantExpenseDraft = {
  amount: number;
  category: PersonalExpenseCategory;
  expenseDate: string;
  method: PersonalExpenseMode;
  note: string;
  isRecurring: boolean;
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
  expense?: AssistantExpenseDraft | null;
};

export type FlatStatementSummary = {
  id: string;
  flat_number: string;
  resident_name?: string;
  occupancy?: string;
  tenant_name?: string | null;
  floor?: string | null;
  parking_slot?: string | null;
  vehicle_type?: string | null;
  vehicle_numbers?: string | null;
  monthly_bill?: number;
  outstanding?: number;
  previous_outstanding?: number;
  current_outstanding?: number;
  advance_credit?: number;
  due_date?: string;
  status?: string;
  house_tax_number?: string | null;
  house_tax_amount?: number | null;
  house_tax_due_date?: string | null;
  house_tax_state?: string;
};

export type SocietyFinanceSummary = {
  paid_flats_count: number;
  unpaid_flats_count: number;
  unpaid_flat_numbers: string[];
  total_outstanding: number;
  total_collected_month: number;
  month_expenses_total: number;
  corpus_fund_balance: number;
  corpus_opening: number;
  recurring_active_count: number;
  house_tax_paid_count?: number;
  house_tax_unpaid_flats?: string[];
  pending_registrations_count?: number;
};

export type AssistantFacts = {
  society_name: string;
  user_name: string;
  role: Exclude<Role, null>;
  portal_mode: "owner" | "tenant";
  app_sections: AssistantSection[];
  current_month?: string;
  societies_count?: number;
  open_support_tickets_count?: number;
  maintenance_rate?: {
    monthly_amount: number;
    due_day: number;
    upi_id?: string | null;
    payee_name?: string | null;
  };
  society_finance_summary?: SocietyFinanceSummary;
  recent_expenses?: Array<{ date: string; category: string; description: string; amount: number }>;
  polls?: Array<{ title: string; status: string; expires_at?: string | null }>;
  equipment?: Array<{ name: string; category?: string; next_service?: string | null }>;
  committee_board?: {
    members: Array<{ name: string; designation: string }>;
    office_address?: string;
    term?: string;
  };
  personal_expenses_summary?: {
    month: string;
    month_total: number;
    budget: number | null;
    budget_remaining: number | null;
  };
  documents_on_documents_page: Array<Record<string, unknown>>;
  financial_reports_on_reports_page: Array<Record<string, unknown>>;
  own_flats: FlatStatementSummary[];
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
      { path: "/pilot-terms", label: "Pilot Terms", about: "pilot program terms and acknowledgments" },
      { path: "/settings", label: "Settings", about: "platform and society settings" },
    ];
    if (!inSocietyContext) return adminBase;
    return [
      ...adminBase,
      { path: "/daily-expenses", label: "My Daily Expenses", about: "your private monthly household daily expense tracker and budget" },
      { path: "/house-tax", label: "House Tax Tracker", about: "municipal house tax status across all flats" },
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
    ];
  }

  if (role === "treasurer") {
    return [
      { path: "/dashboard", label: "Dashboard", about: "overview of dues, collections, fund balance, and reports" },
      { path: "/daily-expenses", label: "My Daily Expenses", about: "your private monthly household daily expense tracker and budget" },
      ...(hasOwnFlat
        ? [
            { path: "/my-flat", label: "My Flat", about: "your own flat details and house tax reminders" },
            { path: "/my-house-tax", label: "My House Tax", about: "your own flat municipal house tax PTIN, reminders, and receipts" },
            { path: "/my-maintenance", label: "My Maintenance", about: "your own flat monthly dues" },
            { path: "/my-payments", label: "My Payments", about: "your own payments and receipts" },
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
      { path: "/daily-expenses", label: "My Daily Expenses", about: "your private monthly household daily expense tracker and budget" },
      ...(hasOwnFlat
        ? [
            { path: "/my-flat", label: "My Flat", about: "your own flat details and house tax reminders" },
            { path: "/my-house-tax", label: "My House Tax", about: "your own flat municipal house tax PTIN, reminders, and receipts" },
            { path: "/my-maintenance", label: "My Maintenance", about: "your own flat monthly dues" },
            { path: "/my-payments", label: "My Payments", about: "your own payments and receipts" },
            { path: "/my-tenants", label: "My Tenants", about: "your own tenant details" },
          ]
        : []),
      { path: "/house-tax", label: "House Tax Tracker", about: "municipal house tax compliance across all flats in the society" },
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
      { path: "/support", label: "Technical Support", about: "raise or track technical support tickets" },
      { path: "/settings", label: "Settings", about: "maintenance rate, reminders, committee roles, and profile" },
    ];
  }

  // Resident (Owner Mode)
  return [
    { path: "/my-flat", label: "Dashboard & My Flat", about: "your flat overview, house tax reminders, announcements, and committee board" },
    { path: "/my-house-tax", label: "My House Tax", about: "your municipal house tax PTIN, reminders, and receipts" },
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
    { path: "/profile", label: "Profile & Settings", about: "your name, password, Owner PIN, and notifications" },
  ];
}

/** Resolves the final router destination for Naina, preserving the active society slug when applicable. */
export function resolveAssistantDestination(link: string, slug?: string | null): string {
  return societyPath(link, slug);
}

export function isAffirmative(q: string): boolean {
  const s = q.trim().toLowerCase().replace(/[.!?,।]/g, "").replace(/\s+/g, " ");
  return /^(yes|yeah|yep|yup|sure|ok|okay|please|yes please|go ahead|open|open it|take me|take me there|do it|haan|ha|han|ji|ji haan|theek hai|thik hai|kholo|khol do|karo|kar do|dikhao|हाँ|हां|जी|जी हाँ|ठीक है|ठीक|खोलो|खोल दो|खोलें|खोलिए|करो|कर दो|करें|करिए|दिखाओ|दिखाएं|అవును|సరే|ఓకే|యస్|ఎస్|ఓపెన్|ఓపెన్ చేయ్|ఓపెన్ చేయి|ఓపెన్ చెయ్యి|ఓపెన్ చేయూ|ఓపెన్ చేయండి|చేయ్|చేయి|చెయ్యి|చేయూ|చేయండి|చూపించు|చూపించండి|తప్పకుండా|avunu|sare|chey|cheyi|cheyyi|cheyandi|open chey|open cheyi|open cheyyi|open cheyandi|chupinchu)$/.test(
    s,
  );
}

export function isDirectNavigateIntent(q: string): boolean {
  const s = q.trim();
  const isInfoQuestion =
    /^(does|do|did|is|are|was|were|will|would|what|why|when|where|which|who|how|any)\b/i.test(s) ||
    /(?:ఎన్ని|ఎంత|ఏమిటి|ఉన్నాయా|ఎవరు|कितनी|कितने|क्या|कौन)/.test(s) ||
    /\b(?:any|many|several|existing|pending|unresolved)\s+open\s+(?:complaints?|issues?|tickets?|approvals?|requests?|polls?)\b/i.test(s);
  const navShow =
    !isInfoQuestion &&
    /\bshow\s+(me\s+)?(the\s+)?(my\s+)?(admin\s+)?(dashboard|societies|flats|house tax|my house tax|house tax tracker|maintenance|payments|expenses|corpus|fund|approvals|proposals|complaints|announcements|polls|directory|documents|equipment|settings|profile|technical support|support|website renewal|license|daily expenses|tenants)\b/i.test(
      s,
    );
  const explicitOpen =
    !isInfoQuestion &&
    /(?:\bopen\b|ఓపెన్)/i.test(s);
  return (
    navShow ||
    explicitOpen ||
    /(\b(go to|take me( to)?|navigate( to)?|launch|switch to)\b|చూపించు|వెళ్ళు|తీసుకెళ్ళు|खोलो|खोलें|खोलिए|दिखाओ|दिखाएं|ले चलो|जाओ|kholo|dikhao|open chey|open cheyi|open cheyyi|chupinchu)/i.test(
      s,
    )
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

function hasPersonalPronoun(q: string): boolean {
  if (/\b(my|naa|mera|meri|mere|apna)\b|(?:^|[\s,?!.])(నా|నాదైన|మే|मेरा|मेरी|मेरे|अपना|अपनी|अपने)(?=$|[\s,?!.।])/u.test(q)) {
    return true;
  }
  // Telugu "నాకు ఎంత బకాయి/డ్యూ/కట్టాలి" means personal due unless asking about society/multiple people ("ఎంతమంది", "ఎవరు", "ఫ్లాట్లు").
  return (
    /(?:^|[\s,?!.])నాకు(?=$|[\s,?!.।])/u.test(q) &&
    /(బకాయి|డ్యూ|కట్టాలి|బాకీ|మెయింటెనెన్స్|హౌస్)/.test(q) &&
    !/(ఎంతమంది|ఎవరు|చెప్పండి|ఫ్లాట్|సొసైటీ|మొత్తం)/.test(q)
  );
}

function shiftIsoDate(ymd: string, deltaDays: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

const DOMAIN_TERM_HINT_RE =
  /(house\s*tax|maintenance|corpus|fund|flat|expense|daily\s*expense|groceries|complaint|approval|payment|receipt|announcement|watchman|plumber|electrician|president|secretary|treasurer|upi|ptin|హౌస్|హాస్|మెయింటెనెన్స్|మైంటెనెన్స్|కార్పస్|ఫ్లాట్|ఖర్చు|ఎక్స్‌?పెన్సెస్?|డాష్‌?బోర్డ్|పేమెంట్స్?|అనౌన్స్‌?మెంట్స్?|కంప్లైంట్స్?|ఫిర్యాదు|అప్రూవల్|ప్రకటన|हाउस|मेंटेनेंस|कॉर्पस|फ्लैट|शिकायत|अप्रूवल|दैनिक\s*खर्च|राशन|सब्जी|पेमेंट|रसीद|ट्रेज़रर|सेक्रेटरी|प्रेसिडेंट|एक्सपेंसेस?|डैशबोर्ड|अनाउंसमेंट)/i;

/** Picks the speech recognition alternative most likely to match an apartment/society domain query. */
export function pickBestRecognitionAlternative(alternatives: readonly string[]): string {
  for (const alt of alternatives) {
    const trimmed = alt.trim();
    if (trimmed && DOMAIN_TERM_HINT_RE.test(trimmed)) return trimmed;
  }
  return (alternatives[0] ?? "").trim();
}

/** Normalizes common English, Hindi, and Telugu Speech-to-Text phonetic mishearings of apartment terms before intent matching. */
export function normalizeVoiceTranscript(raw: string): string {
  return raw
    .trim()
    // Normalize common Devanagari nukta variations so STT outputs match standard keywords cleanly
    .replace(/क़/g, "क")
    .replace(/ख़/g, "ख")
    .replace(/ग़/g, "ग")
    .replace(/ज़/g, "ज")
    .replace(/फ़/g, "फ")
    // Indian English STT mishearings
    .replace(/\b(?:how\s*stack|how\s*stacks|house\s*stacks|house\s*tack|house\s*tag|house\s*tags|how['’]?s\s*tax|house\s*text|house\s*tech|property\s*text)\b/gi, "house tax")
    .replace(/\b(?:maintanence|maintainance|maintance|maintaince|maintenence|main\s+tenance)\b/gi, "maintenance")
    .replace(/\b(?:corpse\s*fund|carpus\s*fund|corps\s*fund|car\s*bus\s*fund|campus\s*fund|copus\s*fund|car\s*pass\s*fund|carpets\s*fund|core\s*pass\s*fund|corpus\s*found|corpus\s*phone)\b/gi, "corpus fund")
    .replace(/\b(?:p\s*tin|p\.t\.i\.n|peat\s*in)\b/gi, "ptin")
    .replace(/\b(?:gross\s*series|gross\s*list)\b/gi, "groceries")
    .replace(/\b(?:daily\s*expensive|daily\s*expanse)\b/gi, "daily expense")
    .replace(/\b(?:personal\s*expensive|personal\s*expanse)\b/gi, "personal expense")
    .replace(/\b(?:secretory|secratory)\b/gi, "secretary")
    .replace(/\b(?:who\s+is\s+treasure|society\s+treasure)\b/gi, (m) => m.replace(/treasure$/i, "treasurer"))
    .replace(/\b(?:u\s*p\s*i|you\s*pe\s*eye)\b/gi, "upi")
    .replace(/\b(?:pl[ao]t|flatt)(\s*#?\s*[a-z]?\d{2,4}[a-z]?)\b/gi, "flat$1")
    // Telugu STT mishearings
    .replace(
      /(?:హౌస్\s*టెక్స్ట్|హౌజ్\s*టెక్స్ట్|హౌజ్\s*ట్యాక్స్|హౌజ్\s*టాక్స్|హౌస్\s*తాక్స్|హౌస్టాక్స్|హౌజ్\s*టాక్|హోస్ట్\s*టాక్స్|హోస్ట్\s*యాక్స్|హోస్\s*టాక్స్|అవస్\s*టాక్స్|అవస్థాక్స్)/g,
      "హౌస్ టాక్స్",
    )
    .replace(
      /(?:మెయింటెనన్స్|మైంటెనెన్స్|మైంటెనన్స్|మెయింటనెన్స్|మెయిన్టెనెన్స్|మేంటెనెన్స్|మెంటెనెన్స్|మెయింట్\s*నెస్|మెయింట్నెన్స్|మైంటైన్\s*నెస్)/g,
      "మెయింటెనెన్స్",
    )
    .replace(
      /(?:కార్పస్\s*ఫోన్|కార్పస్\s*పాండ్|కార్పస్\s*ఫాండ్|కార్పస్\s*పండ్|కార్పస్\s*ఫండ్స్|కార్పొరేట్\s*ఫండ్)/g,
      "కార్పస్ ఫండ్",
    )
    .replace(/ప్లాట్(\s*(?:#?\d+|నంబర్|డ్యూ|బకాయి|ఓనర్|వివరాలు))/g, "ఫ్లాట్$1")
    .replace(/ప్లాట్లు/g, "ఫ్లాట్లు")
    .replace(/(?:డైలీ\s*ఎక్స్‌?పెన్సెస్?|రోజువారి\s*ఖర్చు)/g, "రోజువారీ ఖర్చు")
    .replace(/(?:గ్రోసరీస్|గ్రోసరీ|గ్రోసరి)/g, "groceries")
    .replace(/(?:మిల్క్)/g, "milk")
    .replace(/(?:యూపీయై|యూపిఐ)/g, "యూపీఐ")
    // Telugu-script transliterations of SadanCloud page names
    .replace(/(?:ఎక్స్‌?పెన్సెస్?|ఎక్సపెన్సెస్?|ఎక్స్‌?పెన్స్)/g, "expenses")
    .replace(/(?:డాష్‌?\s*బోర్డ్|డ్యాష్‌?\s*బోర్డ్|డాష్‌?\s*బోర్డు)/g, "dashboard")
    .replace(/(?:అనౌన్స్‌?\s*మెంట్స్?|అనౌన్స్‌?\s*మెంట్)/g, "announcements")
    .replace(/(?:కంప్లైంట్స్?|కంప్లయింట్స్?|కంప్లేంట్స్?)/g, "complaints")
    .replace(/(?:పేమెంట్స్?|పేమెంట్సు?|పేమెంట్)/g, "payments")
    .replace(/(?:అప్రూవల్స్?|అప్రువల్స్?|అప్రూవల్|ప్రపోజల్స్?)/g, "approvals")
    .replace(/(?:డాక్యుమెంట్స్?|డాక్యుమెంట్లు|డాక్యుమెంట్)/g, "documents")
    .replace(/(?:ఎక్విప్‌?\s*మెంట్)/g, "equipment")
    .replace(/(?:డైరెక్టరీ)/g, "directory")
    .replace(/(?:సొసైటీస్)/g, "societies")
    .replace(/(?:సపోర్ట్)/g, "support")
    .replace(/(?:ప్రొఫైల్)/g, "profile")
    .replace(/(?:సెట్టింగ్స్?|సెట్టింగ్)/g, "settings")
    .replace(/(?:టెనెంట్స్?)/g, "tenants")
    // Hindi STT mishearings
    .replace(/(?:हाऊस\s*टेक्स|हाऊस\s*टैक्स|हॉउस\s*टैक्स|होस्ट\s*टैक्स|हाउस\s*टेक्स्ट|हाउस\s*टैग|हाउस\s*टेक|हाउस\s*टैक्स|हाउस\s*टेक्स)/g, "हाउस टैक्स")
    .replace(/(?:मेंनटेनेंस|मेंटिनेंस|मैन्टेनेंस|मैंटेनेंस|मेनटेनेंस|मेंटेनेन्स|मेंनटेंनेस|मेंटीनेंस|मैन्टेनेन्स|मेन्टेनेंस)/g, "मेंटेनेंस")
    .replace(/(?:कॉर्पस\s*फोन|कॉर्पस\s*फण्ड|कार्पस\s*फंड|कार्पस\s*फोन|कॉपस\s*फंड|कॉर्पोरेट\s*फंड|कॉर्पस\s*पांड)/g, "कॉर्पस फंड")
    .replace(/(?:प्लाट|प्लॉट|फ्लॉट|फ्लेट)(\s*(?:#?\d+|नंबर|का|की|में|कितने|ड्यू))/g, "फ्लैट$1")
    .replace(/(?:डेली\s*एक्सपेंसेस?|डेली\s*खर्च|रोजाना\s*खर्च|रोज\s*का\s*खर्चा)/g, "दैनिक खर्च")
    .replace(/(?:ग्रॉसरी|ग्रोसरीज|ग्रोसरी)/g, "राशन")
    .replace(/(?:कम्प्लेंट|कमप्लेन|कंप्लेन)/g, "शिकायत")
    .replace(/(?:अपरूवल|अप्रूवल्स)/g, "अप्रूवल")
    .replace(/(?:पेमेन्ट|पेमेंट्स)/g, "पेमेंट")
    .replace(/(?:ट्रेजरर|ट्रेज़रर|खजांची)/g, "ट्रेज़रर")
    .replace(/(?:सैक्रेटरी|सेकरेटरी)/g, "सेक्रेटरी")
    .replace(/(?:प्रेजिडेंट|प्रेसीडेंट)/g, "प्रेसिडेंट")
    // Hindi-script transliterations of SadanCloud page names
    .replace(/(?:एक्सपेंसेस?|एक्सपेंस)/g, "expenses")
    .replace(/(?:डैश\s*बोर्ड|देशबोर्ड)/g, "dashboard")
    .replace(/(?:अनाउंसमेंट्स?|अनाउंसमेंट)/g, "announcements")
    .replace(/(?:डॉक्यूमेंट्स?|डॉक्यूमेंट)/g, "documents")
    .replace(/(?:इक्विपमेंट)/g, "equipment")
    .replace(/(?:डायरेक्टरी)/g, "directory")
    .replace(/(?:सोसायटीज|सोसायटीज़)/g, "societies")
    .replace(/(?:सपोर्ट)/g, "support")
    .replace(/(?:प्रोफाइल)/g, "profile")
    .replace(/(?:सेटिंग्स?|सेटिंग)/g, "settings")
    .replace(/(?:टेनेंट्स?)/g, "tenants");
}

function inferPersonalExpenseCategory(q: string): PersonalExpenseCategory {
  if (/(milk|curd|paneer|butter|ghee|eggs?|bread|veg|vegetable|tomato|onion|fruit|doodh|sabzi|palu|paalu|kooragaya|పాలు|పాల(?:కు|ను|కి|కోసం)?|కూరగాయ(?:లు|లకు|ల)?|పండ్ల?(?:ు|కు|ల)?|दूध|सब्जी|फल)/.test(q)) {
    return "Milk & Veg";
  }
  if (/(grocer|rice|dal|ration|supermarket|dmart|bigbasket|blinkit|zepto|kirana|provision|sugar|salt|flour|atta|oil|tea|coffee|snack|biscuit|samaan|sarukulu|సరుకు(?:లు|లకు|ల)?|కిరాణ(?:ా|కు)?|రాషన్(?:కు|లు)?|राशन|किराना)/.test(q)) {
    return "Groceries";
  }
  if (/(maid|cook|servant|helper|househelp|panimanishi|vanta|bai|kamwali|పనిమనిషి(?:కి)?|వంట|बाई|मेड|रसोइया)/.test(q)) {
    return "Maid & Cook";
  }
  if (/(electricity|power|gas|cylinder|water bill|current|bescom|bijli|కరెంట్|గ్యాస్|బిల్|बिजली|गैस)/.test(q)) {
    return "Utilities & Bills";
  }
  if (/(wifi|broadband|internet|mobile|recharge|jio|airtel|act|రీఛార్జ్|వైఫై|रीचार्ज|इंटरनेट|मोबाइल)/.test(q)) {
    return "Internet & Mobile";
  }
  if (/(petrol|diesel|fuel|auto|cab|uber|ola|metro|bus|rickshaw|పెట్రోల్(?:కు)?|ఆటో(?:కు)?|క్యాబ్|पेट्रोल|ऑटो|कैब)/.test(q)) {
    return "Transport";
  }
  if (/(medicine|pharmacy|doctor|clinic|hospital|tablet|medical|dabba|dawai|మందు(?:లు|లకు)?|డాక్టర్(?:కు)?|ఆసుపత్రి|दवाई|डॉक्टर)/.test(q)) {
    return "Medical";
  }
  if (/(plumber|electrician|repair|carpenter|bulb|paint|sink|tap|రిపేర్|मरम्मत)/.test(q)) {
    return "Flat Repairs";
  }
  return "Other";
}

function cleanExpenseNote(raw: string, category: PersonalExpenseCategory): string {
  const cleaned = raw
    .trim()
    .replace(/^(please\s+)?(can you\s+|could you\s+)?(add|log|record|save|note|enter)\s+/i, "")
    .replace(/(?:₹|rs\.?|inr)\s*[0-9,]+(?:\.[0-9]{1,2})?/gi, " ")
    .replace(/\b[0-9,]+(?:\.[0-9]{1,2})?\s*(?:rupees?|rs\.?|inr|bucks|రూపాయ(?:లు)?|रुपये|रुपया|रुपए)?\b/gi, " ")
    .replace(/\b(today|yesterday|for|to|on|via|by|in|cash|upi|card|paid|spent|bought|added|logged|saved|expense|daily|monthly|veyyi|veyyandi|vesa|vesanu|kharcha|kharch|kharche|karchu|diye|diya|bhara|jodo|likho|daalo)\b/gi, " ")
    .replace(/(వేయ్|వేయి|వేయండి|యాడ్|జోడించండి|జోడించు|కొన్నా|ఖర్చు|చెల్లించా|రాసుకో|పెట్టా|రూపాయలు|రూపాయ|निजी|राशि|जोड़ो|जोड़ें|लिखो|डालो|खर्च|खर्चा|दिया|खरीदा|रुपये)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length >= 2) {
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1, 70);
  }
  return category;
}

/** Parses natural voice commands like "Add ₹350 for groceries", "Paid 1500 to maid", or "Groceries 350 rupees" into a Personal Expense draft. */
export function parseExpenseDraftFromText(question: string, today = societyDate()): AssistantExpenseDraft | null {
  const normalized = normalizeVoiceTranscript(question);
  const q = normalized.trim().toLowerCase();
  if (!q) return null;
  if (/(maintenance|house\s*tax|property\s*tax|ptin|corpus|society\s+expense|flat\s*[0-9]|మెయింటెనెన్స్|హౌస్\s*టాక్స్|హౌస్\s*ట్యాక్స్|కార్పస్|मेंटेनेंस|हाउस\s*टैक्स|कॉर्पस)/.test(q)) {
    return null;
  }

  const isQuestion =
    /(\?|^(what|how|when|where|which|who|why|did|do|does|is|are|was|were)\b|\b(how much|how many|total|budget|remaining|summary|list|entha|kitn[ae])\b|ఎంత|ఎవరు|ఏంటి|कितन|क्या|कब|कौन)/.test(
      q,
    ) && !/^(please\s+|can you\s+|could you\s+)?(add|log|record|save)\b/.test(q);
  if (isQuestion) return null;

  const hasAction =
    /\b(add|log|record|save|note|enter|spent|spend|paid|pay|bought|buy|deduct|kharch[aeu]?|karchu|diy[ae]|bhara|ves[ai](?:nu)?|veyy(?:i|andi)?|pett(?:u|a|anu)?|konna(?:nu)?|jod[eo]|likh[eo]?|daal[eo]?|lag[ae](?:ya)?)\b|(వేయ్|వేయి|వేయండి|యాడ్|జోడించ|రాసుకో|కొన్నా|పెట్ట|కట్ట|ఖర్చు|నమోదు|సేవ్|చెల్లించా|राशि|जोड़|लिख|डाल|खर्च|दिया|दिए|खरीद|लगा|लगे|भरा|सेव|एड)/.test(
      q,
    );

  const category = inferPersonalExpenseCategory(q);
  if (!(PERSONAL_EXPENSE_CATEGORIES as readonly string[]).includes(category)) return null;

  const hasCurrency = /(?:₹|rs\.?|inr|rupees?|\bpaisa\b|\bbucks\b|రూపాయ|रुपये|रुपया|रुपए)/.test(q);
  const hasDailyOrHouseholdWord =
    /(daily|household|personal|expense|kharch|kharche|kharcha|karchu|food|lunch|dinner|breakfast|tiffin|biryani|hotel|restaurant|swiggy|zomato|laundry|ironing|shopping|clothes|gift|water can|రోజువారీ|ఇంటి ఖర్చు|భోజనం|టిఫిన్|दैनिक|नाश्ता|खाना|कपड़े)/.test(
      q,
    );

  // Require either currency marker OR explicit household/category word so plain numbers aren't misread
  const hasCurrencyOrHousehold = hasCurrency || category !== "Other" || hasDailyOrHouseholdWord;
  if (!hasCurrencyOrHousehold) return null;

  // Allow either explicit verb ("Add 350 groceries") or clear currency/category/household entry even if the opening verb was clipped ("350 for groceries", "250 lunch")
  if (!hasAction && !hasCurrency && category === "Other" && !hasDailyOrHouseholdWord) return null;

  const strippedFlats = q.replace(/\bflat\s*#?\s*[a-z0-9-]+\b/gi, " ");
  const currMatch = strippedFlats.match(/(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const numMatch = currMatch ?? strippedFlats.match(/\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/);
  if (!numMatch?.[1]) return null;
  const amount = Number(numMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return null;

  const method: PersonalExpenseMode = /(cash|నగదు|कैश|नकद)/.test(q)
    ? "cash"
    : /(card|క్రెడిట్|డెబిట్|कार्ड)/.test(q)
      ? "card"
      : "upi";
  const expenseDate = /(yesterday|నిన్న|कल)/.test(q) ? shiftIsoDate(today, -1) : today;
  const isRecurring = /(every month|monthly|recurring|prati nela|ప్రతి నెల|हर महीने)/.test(q);
  const note = cleanExpenseNote(question, category);

  return {
    amount,
    category,
    expenseDate,
    method,
    note,
    isRecurring,
  };
}

const DIRECTORY_ALIAS_MAP: ReadonlyArray<readonly [RegExp, string[]]> = [
  [/(వాచ్‌మన్|వాచ్‌మెన్|సెక్యూరిటీ|గార్డ్|वॉचमैन|सिक्योरिटी|गार्ड)/, ["watchman", "security", "guard"]],
  [/(ప్లంబర్|నీళ్ళ|పైప్|प्लंबर)/, ["plumber", "plumbing"]],
  [/(ఎలక్ట్రీషియన్|కరెంట్|లైట్|इलेक्ट्रीशियन|बिजली)/, ["electrician", "electrical"]],
  [/(ఆసుపత్రి|హాస్పిటల్|డాక్టర్|अस्पताल|डॉक्टर)/, ["hospital", "clinic", "doctor", "ambulance"]],
  [/(పోలీస్|पुलिस)/, ["police"]],
  [/(కార్పెంటర్|बढ़ई)/, ["carpenter"]],
  [/(లిఫ్ట్|लिफ्ट)/, ["lift", "elevator"]],
];

function directorySearchTerms(q: string): string[] {
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  for (const [re, aliases] of DIRECTORY_ALIAS_MAP) {
    if (re.test(q)) words.push(...aliases);
  }
  return words;
}

function isClosedComplaint(status: unknown): boolean {
  const s = String(status ?? "").trim().toLowerCase();
  return s === "resolved" || s === "closed";
}

function inferComplaintCategory(q: string): (typeof complaintCategories)[number] {
  if (/(water|leak|pipe|tap|plumb|tank|drain|borewell|sewage|నీరు|పైప్|पानी|लीक|नल)/.test(q)) return "Water";
  if (/(electric|power|light|bulb|wire|switch|fuse|voltage|short circuit|కరెంట్|లైట్|बिजली|लाइट)/.test(q)) return "Electricity";
  if (/(clean|garbage|sweeping|dust|smell|waste|corridor|trash|చెత్త|శుభ్రం|सफाई|कचरा)/.test(q)) return "Cleanliness";
  if (/(security|gate|watchman|cctv|guard|intercom|stranger|సెక్యూరిటీ|గేటు|सुरक्षा|गेट)/.test(q)) return "Security";
  if (/(lift|elevator|motor|pump|repair|broken|crack|door|paint|gym|మెట్లు|లిఫ్ట్|రిపేర్|लिफ्ट|मरम्मत)/.test(q)) return "Maintenance & Repairs";
  return "Other";
}

function cleanComplaintTitle(raw: string): string {
  const stripped = raw
    .trim()
    .replace(/^(please\s+)?(raise|file|submit|create|report|log|lodge)\s+(a\s+)?(new\s+)?(complaint|issue|problem)\s*(about|for|regarding|that)?\s*/i, "")
    .trim();
  const title = stripped || raw.trim();
  return title.charAt(0).toUpperCase() + title.slice(1, 80);
}

function fmtRupees(val: unknown): string {
  const n = Number(val ?? 0);
  return `₹${(Number.isFinite(n) ? n : 0).toLocaleString("en-IN")}`;
}

function normalizeFlatRow(raw: Record<string, unknown>): FlatStatementSummary {
  return {
    id: String(raw["id"] ?? ""),
    flat_number: String(raw["flat_number"] ?? ""),
    ...(typeof raw["resident_name"] === "string" ? { resident_name: raw["resident_name"] } : {}),
    ...(typeof raw["occupancy"] === "string" ? { occupancy: raw["occupancy"] } : {}),
    ...(raw["tenant_name"] !== undefined ? { tenant_name: typeof raw["tenant_name"] === "string" ? raw["tenant_name"] : null } : {}),
    ...(raw["floor"] !== undefined ? { floor: typeof raw["floor"] === "string" ? raw["floor"] : null } : {}),
    ...(raw["parking_slot"] !== undefined ? { parking_slot: typeof raw["parking_slot"] === "string" ? raw["parking_slot"] : null } : {}),
    ...(raw["vehicle_type"] !== undefined ? { vehicle_type: typeof raw["vehicle_type"] === "string" ? raw["vehicle_type"] : null } : {}),
    ...(raw["vehicle_numbers"] !== undefined ? { vehicle_numbers: typeof raw["vehicle_numbers"] === "string" ? raw["vehicle_numbers"] : null } : {}),
    ...(raw["monthly_bill"] !== undefined ? { monthly_bill: Number(raw["monthly_bill"] ?? 0) } : {}),
    ...(raw["outstanding"] !== undefined ? { outstanding: Number(raw["outstanding"] ?? 0) } : {}),
    ...(raw["status"] !== undefined ? { status: String(raw["status"] ?? "") } : {}),
    ...(raw["due_date"] !== undefined ? { due_date: String(raw["due_date"] ?? "") } : {}),
    ...(raw["house_tax_number"] !== undefined ? { house_tax_number: typeof raw["house_tax_number"] === "string" ? raw["house_tax_number"] : null } : {}),
    ...(raw["house_tax_state"] !== undefined ? { house_tax_state: String(raw["house_tax_state"] ?? "") } : {}),
  };
}

function findMentionedFlat(question: string, pool: FlatStatementSummary[]): FlatStatementSummary | null {
  const qLower = normalizeVoiceTranscript(question).toLowerCase();
  const explicitMatch = qLower.match(/\bflat\s*#?\s*([a-z0-9-]{1,10})\b/);
  if (explicitMatch?.[1]) {
    const token = explicitMatch[1].trim();
    const hit = pool.find((f) => f.flat_number.toLowerCase() === token);
    if (hit) return hit;
  }
  for (const f of pool) {
    const num = f.flat_number.trim().toLowerCase();
    if (!num) continue;
    const escaped = num.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(qLower)) {
      return f;
    }
  }
  return null;
}

export function localAssistantReply(
  question: string,
  lang: AssistantLang,
  facts: AssistantFacts,
  sections: AssistantSection[],
  myFlats: FlatStatementSummary[],
  today = societyDate(),
): AssistantReply {
  const normalizedQuestion = normalizeVoiceTranscript(question);
  const q = normalizedQuestion.trim().toLowerCase();
  const autoNav = isDirectNavigateIntent(q);
  const pick = (path: string) => sections.find((s) => s.path === path) ?? null;
  const isCommitteeRole = facts.role !== "resident";
  const isTenant = facts.role === "resident" && facts.portal_mode === "tenant";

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
      expense: null,
    };
  };

  // 1. Tenant Mode strict guard
  if (isTenant) {
    if (/(complaint|poll|vote|tenant|profile|setting|document|equipment|directory|house tax|property tax|ptin|daily expense|budget|fund|expense|approval|committee|president|secretary|ఫిర్యాదు|కంప్లైంట్|పోల్|ప్రొఫైల్|హౌస్ ట్యాక్స్|హౌస్ టాక్స్|హాస్ టాక్స్|ఇంటి పన్ను|शिकायत|कंप्लेंट|पोल|प्रोफ़ाइल|हाउस टैक्स|हाउस टेक्स|मकान कर)/.test(q)) {
      return reply(
        "In Tenant Mode, you can view Maintenance & Receipts, My Payments, and Announcements for your rented flat. Ask your flat owner for the 4-digit Owner PIN (if enabled) or contact the owner for owner-only details.",
        "టెనెంట్ మోడ్‌లో మీరు మీ అద్దె ఫ్లాట్ మెయింటెనెన్స్, రసీదులు మరియు ప్రకటనలు మాత్రమే చూడగలరు. ఇతర వివరాల కోసం మీ ఫ్లాట్ ఓనర్‌ను సంప్రదించండి.",
        "टेनेंट मोड में आप केवल अपने किराए के फ्लैट का मेंटेनेंस, रसीदें और घोषणाएँ देख सकती हैं। अन्य विवरणों के लिए अपने फ्लैट ओनर से संपर्क करें।",
        "/my-maintenance",
      );
    }
  }

  // 2. Pure greeting ("hi", "hello", "namaste", "good morning") — answer warmly without spamming on real questions
  if (/^(hi+|hello+|hey+|namaste|namaskaram|good morning|good evening|good afternoon|hii+|హాయ్|హలో|నమస్కారం|नमस्ते|हैलो|हेलो)[!.\s]*$/.test(q)) {
    if (facts.role === "admin") {
      return reply(
        `Hi ${facts.user_name}! You're on SadanCloud Admin (${facts.societies_count ?? 0} societies). Ask me about societies, support tickets, licenses, or open any page.`,
        `నమస్కారం ${facts.user_name}! మీరు SadanCloud అడ్మిన్ పోర్టల్‌లో ఉన్నారు. సొసైటీలు, సపోర్ట్ టికెట్లు లేదా లైసెన్స్ గురించి అడగండి.`,
        `नमस्ते ${facts.user_name}! मैं नैना हूँ। आप SadanCloud एडमिन पोर्टल पर हैं — सोसायटीज़, सपोर्ट टिकट या लाइसेंस के बारे में पूछें।`,
        null,
      );
    }
    if (isTenant) {
      const fLabel = myFlats.map((f) => f.flat_number).join(", ");
      return reply(
        `Hi ${facts.user_name}! You're viewing ${facts.society_name}${fLabel ? ` (Flat ${fLabel})` : ""} in Tenant view. Ask me about your maintenance dues, receipts, how to pay via UPI, or latest society announcements.`,
        `నమస్కారం ${facts.user_name}! మీరు ${facts.society_name}${fLabel ? ` (ఫ్లాట్ ${fLabel})` : ""} టెనెంట్ వ్యూలో ఉన్నారు. మీ మెయింటెనెన్స్, రసీదులు లేదా ప్రకటనల గురించి అడగండి.`,
        `नमस्ते ${facts.user_name}! आप ${facts.society_name}${fLabel ? ` (फ्लैट ${fLabel})` : ""} के टेनेंट व्यू में हैं। आप अपने मेंटेनेंस, रसीदों या घोषणाओं के बारे में पूछ सकती हैं।`,
        null,
      );
    }
    return reply(
      `Hi ${facts.user_name}! How can I help you with ${facts.society_name} today? You can ask about dues, payments, specific flats, expenses, approvals, house tax, complaints, or any app feature.`,
      `నమస్కారం ${facts.user_name}! ${facts.society_name} గురించి మీకు ఎలా సహాయం చేయగలను? డ్యూస్, చెల్లింపులు, ఫ్లాట్లు, ఖర్చులు, ఫిర్యాదులు లేదా యాప్ ఫీచర్ల గురించి అడగండి.`,
      `नमस्ते ${facts.user_name}! मैं ${facts.society_name} में आपकी कैसे मदद कर सकती हूँ? आप बकाया, भुगतान, फ्लैट्स, खर्च, शिकायतों या ऐप के किसी भी फ़ीचर के बारे में पूछ सकते हैं।`,
      null,
    );
  }

  // 2b. Polite decline ("no", "no thanks", "nope", "cancel")
  if (/^(no+|nope|nah|no thanks|no thank you|cancel|not now|never mind|leave it|don't open|dont open|వద్దు|కాదు|అక్కర్లేదు|नहीं|मत खोलो|रहने दो)[!.\s]*$/.test(q)) {
    return reply(
      "Okay, no problem! Let me know what else you'd like to check.",
      "సరే, పర్వాలేదు! ఇంకా ఏమైనా తెలుసుకోవాలా?",
      "ठीक है, कोई बात नहीं! बताइए, और क्या जानना चाहती हैं?",
      null,
    );
  }

  // 2c. Voice-to-Log Personal Daily Expense ("Add ₹350 for groceries", "Paid ₹1,500 to maid")
  if (!isTenant && pick("/daily-expenses")) {
    const expenseDraft = parseExpenseDraftFromText(normalizedQuestion, today);
    if (expenseDraft) {
      const amt = fmtRupees(expenseDraft.amount);
      const ans =
        lang === "te-IN"
          ? `${expenseDraft.expenseDate} తేదీకి ${amt} (${expenseDraft.category}) వ్యక్తిగత ఖర్చును సిద్ధం చేశాను. సేవ్ చేయడానికి క్రింద నొక్కండి.`
          : lang === "hi-IN"
            ? `मैंने ${expenseDraft.expenseDate} के लिए ${amt} (${expenseDraft.category}) का निजी खर्च तैयार कर दिया है। सेव करने के लिए नीचे बटन दबाएं।`
            : `I've prepared a ${amt} ${expenseDraft.category} expense entry for ${expenseDraft.expenseDate}. Review and tap Save Expense below.`;
      return {
        answer: ans,
        link: "/daily-expenses",
        linkLabel: "My Daily Expenses",
        autoNavigate: false,
        complaint: null,
        expense: expenseDraft,
      };
    }
  }

  // 3. Help / What can you do / Who are you / App overview
  if (/(what can you do|how can you help|who are you|about sadancloud|about this app|what is sadancloud|features|help me|మీరు ఏం చేయగలరు|సహాయం|तुम क्या कर सकती हो|ऐप के बारे में)/.test(q)) {
    if (isTenant) {
      return reply(
        "I can check your rented flat's monthly maintenance dues, payment receipts, explain how to pay via UPI, and read society announcements or open pages for you.",
        "మీ అద్దె ఫ్లాట్ మెయింటెనెన్స్ డ్యూస్, రసీదులు, UPI చెల్లింపు విధానం మరియు సొసైటీ ప్రకటనల గురించి చెప్పగలను.",
        "मैं आपके किराए के फ्लैट का मेंटेनेंस बकाया, रसीदें, UPI से भुगतान करने का तरीका और सोसायटी की घोषणाएँ बता सकती हूँ।",
        "/my-maintenance",
      );
    }
    if (isCommitteeRole) {
      return reply(
        `As your ${facts.role} assistant, I can tell you who has or hasn't paid maintenance, look up any flat or tenant, check Corpus Fund balance and monthly expenses, list pending approvals, track House Tax status, and open any management page.`,
        `కమిటీ సహాయకురాలిగా నేను ఎవరు మెయింటెనెన్స్ కట్టారు/కట్టలేదు, ఏ ఫ్లాట్ లేదా టెనెంట్ వివరాలైనా, కార్పస్ ఫండ్, నెలవారీ ఖర్చులు, పెండింగ్ అప్రూవల్స్ మరియు హౌస్ ట్యాక్స్ వివరాలు చెప్పగలను.`,
        `आपकी कमेटी असिस्टेंट के रूप में मैं बता सकती हूँ कि किस फ्लैट ने मेंटेनेंस भरा है या नहीं, किसी भी फ्लैट/किराएदार की जानकारी, कॉर्पस फंड बैलेंस, मासिक खर्च, पेंडिंग अप्रूवल और हाउस टैक्स की स्थिति क्या है।`,
        "/dashboard",
      );
    }
    return reply(
      "I can check your flat dues, payment history, parking/vehicle details, House Tax due dates, your Daily Expenses budget, open complaints, announcements, emergency contacts, or guide you on any SadanCloud feature.",
      "మీ ఫ్లాట్ డ్యూస్, చెల్లింపుల చరిత్ర, పార్కింగ్/వాహన వివరాలు, హౌస్ ట్యాక్స్, డైలీ ఖర్చులు, ఫిర్యాదులు, ప్రకటనలు మరియు ఎమర్జెన్సీ నంబర్ల గురించి చెప్పగలను.",
      "मैं आपके फ्लैट का बकाया, भुगतान इतिहास, पार्किंग/वाहन विवरण, हाउस टैक्स, दैनिक खर्च बजट, शिकायतें, घोषणाएँ और इमरजेंसी नंबर बता सकती हूँ।",
      "/my-flat",
    );
  }

  // 4. How SadanCloud features work (Application Q&A)
  if (
    /((how (to|do i|do residents|do owners|can i|can residents|does)|steps to|guide|explain).*(pay|upi|receipt|ocr)|(ఎలా\s*(చెల్లించ|కట్ట|పే)|(చెల్లించ|కట్ట|పే|యూపీఐ).*ఎలా)|कैसे.*(भुगतान|पे|भर))/.test(q) &&
    !/(house\s*tax|property\s*tax|ptin|హౌస్\s*ట్యాక్స్|హౌస్\s*టాక్స్|హాస్\s*టాక్స్|ఇంటి\s*పన్ను|हाउस\s*टैक्स|हाउस\s*टेक्स|मकान\s*कर)/.test(q)
  ) {
    const upi = facts.maintenance_rate?.upi_id;
    const target = isCommitteeRole && !hasPersonalPronoun(q) ? "/payments" : "/my-payments";
    return reply(
      `To pay maintenance: open Maintenance & Payments, tap Pay Maintenance, send via UPI${upi ? ` to ${upi}` : ""}, enter the UPI transaction reference (or scan your receipt screenshot), and submit. Once the Treasurer confirms it, your PDF receipt is generated automatically.`,
      `మెయింటెనెన్స్ చెల్లించడానికి: My Maintenance లేదా My Payments లో Pay Maintenance నొక్కి${upi ? ` ${upi} కు` : ""} UPI ద్వారా చెల్లించి రిఫరెన్స్ నంబర్ (లేదా స్క్రీన్‌షాట్) సబ్మిట్ చేయండి. ట్రెజరర్ నిర్ధారించిన వెంటనే PDF రసీదు వస్తుంది.`,
      `मेंटेनेंस भरने के लिए: My Maintenance या My Payments में Pay Maintenance पर क्लिक करें, ${upi ? `${upi} पर ` : ""}UPI से भुगतान करके रेफरेंस नंबर (या स्क्रीनशॉट) सबमिट करें। ट्रेज़रर के कन्फर्म करते ही PDF रसीद मिल जाएगी।`,
      target,
    );
  }

  if (/(owner pin|tenant login|isolated tenant|rented flat|multiple flat|two flat|2 flat|add tenant|remove tenant|టెనెంట్ లాగిన్|ఓనర్ పిన్|किराएदार लॉगिन|ओनर पिन)/.test(q) && !isTenant) {
    const target = isCommitteeRole ? "/flats" : pick("/my-tenants") ? "/my-tenants" : "/profile";
    return reply(
      isCommitteeRole
        ? "Owners with multiple flats keep one login linking all their flats. For rented flats, you can either use Owner PIN Tenant Mode or assign an Isolated Tenant Login in Flats & Residents → Manage login (so each tenant sees only their own flat)."
        : "If your flat is rented, you can update tenant details in Tenants, set a 4-digit Owner PIN under Profile to lock Tenant Mode, or ask the President/Admin to create an Isolated Tenant Login for that flat so tenants only see their flat's maintenance.",
      isCommitteeRole
        ? "రెండు ఫ్లాట్లు ఉన్న ఓనర్లకు ఒకే లాగిన్ ఉంటుంది. అద్దె ఫ్లాట్ల కోసం Owner PIN వాడవచ్చు లేదా Flats & Residents → Manage login లో ప్రతి టెనెంట్‌కు ప్రత్యేకమైన Isolated Tenant Login ఇవ్వవచ్చు."
        : "మీ ఫ్లాట్ అద్దెకు ఇస్తే Tenants లో వివరాలు జోడించవచ్చు, Profile లో 4-అంకెల Owner PIN పెట్టుకోవచ్చు లేదా ప్రెసిడెంట్ ద్వారా ప్రత్యేకమైన Tenant Login ఇప్పించవచ్చు.",
      isCommitteeRole
        ? "एक से अधिक फ्लैट वाले ओनर्स एक ही लॉगिन से सभी फ्लैट्स देख सकते हैं। किराए के फ्लैट के लिए आप Owner PIN मोड उपयोग कर सकते हैं या Flats & Residents → Manage login से हर किराएदार को अलग Isolated Tenant Login दे सकते हैं।"
        : "किराए के फ्लैट के लिए आप Tenants पेज पर जानकारी अपडेट कर सकती हैं, Profile में 4-अंकों का Owner PIN सेट कर सकती हैं, या प्रेसिडेंट से अलग Isolated Tenant Login बनवा सकती हैं।",
      target,
    );
  }

  if (/(whatsapp|onboard|excel|import|upload flat|add flat|registration|వాట్సాప్|ఎక్సెల్|व्हाट्सऐप|एक्सेल|रजिस्ट्रेशन)/.test(q) && isCommitteeRole) {
    const regCnt = facts.society_finance_summary?.pending_registrations_count ?? 0;
    return reply(
      `You can onboard residents by sharing the WhatsApp Onboarding link from Flats & Residents (residents submit flat, vehicle & Aadhaar details from their phone; currently ${regCnt} pending review), or bulk import an Excel/CSV sheet from Societies / Flats.`,
      `Flats & Residents లోని WhatsApp ఆన్‌బోర్డింగ్ లింక్ షేర్ చేసి ఫ్లాట్ వివరాలను సేకరించవచ్చు (ప్రస్తుతం ${regCnt} పెండింగ్‌లో ఉన్నాయి), లేదా Excel ఫైల్ ద్వారా ఒకేసారి ఫ్లాట్లు అప్‌లోడ్ చేయవచ్చు.`,
      `आप Flats & Residents से WhatsApp ऑनबोर्डिंग लिंक शेयर करके निवासियों की जानकारी मंगा सकते हैं (अभी ${regCnt} रिव्यू के लिए पेंडिंग हैं), या Excel/CSV से सभी फ्लैट्स एक साथ इम्पोर्ट कर सकते हैं।`,
      "/flats",
    );
  }

  if (/(maker.?checker|how.*approval|audit|why.*pending|సెక్రటరీ.*అప్రూవల్|अप्रूवल कैसे)/.test(q) && isCommitteeRole) {
    return reply(
      `SadanCloud uses maker-checker controls: Secretary edits go to Approvals for President review (Treasurer decides payment confirmations and Corpus Fund), and every decision creates an immutable audit trail.`,
      `SadanCloud లో సేఫ్టీ కోసం Maker-Checker విధానం ఉంది: సెక్రటరీ చేసే మార్పులు ప్రెసిడెంట్ ఆమోదానికి వెళ్తాయి, చెల్లింపులు ట్రెజరర్ నిర్ధారిస్తారు.`,
      `SadanCloud में मेकर-चेकर नियंत्रण है: सेक्रेटरी के बदलाव प्रेसिडेंट की मंजूरी के लिए Proposals/History में जाते हैं और भुगतान ट्रेज़रर कन्फर्म करते हैं।`,
      "/approvals",
    );
  }

  if (/(pdf|csv|export|download report|financial report|రిపోర్ట్|पीडीएफ|रिपोर्ट)/.test(q) && !isTenant) {
    const repCnt = facts.financial_reports_on_reports_page.length;
    const target = isCommitteeRole ? "/dashboard" : "/documents";
    return reply(
      `There ${repCnt === 1 ? "is 1 financial report" : `are ${repCnt} financial reports`} available. Treasurers generate monthly/annual report snapshots reviewed and locked by the President, and authorized users can download PDF or CSV reports locally.`,
      `ప్రస్తుతం ${repCnt} ఆర్థిక నివేదికలు (Financial Reports) అందుబాటులో ఉన్నాయి. ప్రెసిడెంట్ ఆమోదించిన తర్వాత వాటిని PDF లేదా CSV గా డౌన్‌లోడ్ చేసుకోవచ్చు.`,
      `अभी ${repCnt} वित्तीय रिपोर्ट उपलब्ध हैं। प्रेसिडेंट द्वारा अनुमोदन के बाद आप इन्हें PDF या CSV के रूप में डाउनलोड कर सकते हैं।`,
      target,
    );
  }

  // 5. Admin-specific intents
  if (facts.role === "admin") {
    if (/(societ|apartment|onboard|excel|recycle|reset|సొసైటీ|అపార్ట్|सोसायटी|अपार्टमेंट)/.test(q) && pick("/societies")) {
      const cnt = facts.societies_count ?? 0;
      return reply(
        `You are managing ${cnt} ${cnt === 1 ? "society" : "societies"} on SadanCloud. You can add societies, upload Excel flats, manage committees, or open any apartment from Societies.`,
        `మీరు SadanCloud లో ${cnt} సొసైటీలను నిర్వహిస్తున్నారు. సొసైటీస్ పేజీలో కొత్త సొసైటీ జోడించవచ్చు లేదా ఏ అపార్ట్‌మెంట్ అయినా ఓపెన్ చేయవచ్చు.`,
        `आप SadanCloud पर ${cnt} सोसायटी प्रबंधित कर रहे हैं। आप सोसायटीज़ पेज से नई सोसायटी जोड़ सकते हैं या किसी भी अपार्टमेंट को खोल सकते हैं।`,
        "/societies",
      );
    }
    if (/(license|renew|subscription|లైసెన్స్|రెన్యూ|लाइसेंस|रिन्यू|नवीनीकरण)/.test(q) && pick("/license")) {
      return reply(
        "You can track society license renewals and billing on Website Renewal.",
        "సొసైటీ లైసెన్స్ మరియు రెన్యూవల్ వివరాలను Website Renewal లో చూడవచ్చు.",
        "आप Website Renewal पेज पर सोसायटी लाइसेंस और नवीनीकरण देख सकते हैं।",
        "/license",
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

  // 6. Specific flat lookup (when user mentions a flat number like "105", "202", "Flat 204")
  const allFlatPool = (isCommitteeRole
    ? facts.flat_accounts.map(normalizeFlatRow)
    : myFlats.map((f) => ({ ...f }))
  );
  const mentionedFlat = findMentionedFlat(question, allFlatPool);
  if (mentionedFlat) {
    const f = mentionedFlat;
    const ownerPart = !isCommitteeRole || facts.role === "treasurer" || !f.resident_name ? "" : ` · Owner: ${f.resident_name}`;
    const occPart =
      !isTenant && f.occupancy === "rented"
        ? ` (Rented${f.tenant_name ? ` to ${f.tenant_name}` : ""})`
        : f.occupancy === "owner"
          ? " (Owner occupied)"
          : "";
    const duePart =
      f.outstanding !== undefined
        ? f.outstanding > 0
          ? `Outstanding due: ${fmtRupees(f.outstanding)} (monthly bill ${fmtRupees(f.monthly_bill ?? 0)}).`
          : `All maintenance dues are paid (${fmtRupees(f.monthly_bill ?? 0)}/month).`
        : "";
    const parkingPart = f.parking_slot ? ` Parking: ${f.parking_slot}.` : "";
    const target = isCommitteeRole ? (pick("/maintenance") ? "/maintenance" : "/flats") : pick("/my-maintenance") ? "/my-maintenance" : "/my-flat";
    return reply(
      `Flat ${f.flat_number}${ownerPart}${occPart}. ${duePart}${parkingPart}`.trim(),
      `ఫ్లాట్ ${f.flat_number}${f.resident_name && facts.role !== "treasurer" && isCommitteeRole ? ` (${f.resident_name})` : ""}: ${
        f.outstanding !== undefined
          ? f.outstanding > 0
            ? `బకాయి ${fmtRupees(f.outstanding)} ఉంది.`
            : "మెయింటెనెన్స్ పూర్తిగా చెల్లించబడింది."
          : "వివరాలు సిద్ధంగా ఉన్నాయి."
      }${f.parking_slot ? ` పార్కింగ్: ${f.parking_slot}.` : ""}`,
      `फ्लैट ${f.flat_number}${f.resident_name && facts.role !== "treasurer" && isCommitteeRole ? ` (${f.resident_name})` : ""}: ${
        f.outstanding !== undefined
          ? f.outstanding > 0
            ? `${fmtRupees(f.outstanding)} बकाया है।`
            : "मेंटेनेंस पूरी तरह भरा हुआ है।"
          : "विवरण उपलब्ध है।"
      }${f.parking_slot ? ` पार्किंग: ${f.parking_slot}।` : ""}`,
      target,
    );
  }

  // If Resident asks about a flat number they do NOT own (strict privacy isolation)
  const explicitFlatMatch = q.match(/(?:\bflat|ఫ్లాట్|फ्लैट)\s*#?\s*([a-z]?\d{2,4}[a-z]?)\b/i)?.[1];
  const bareFlatMatch = !explicitFlatMatch
    ? q.match(/\b(?:for|of|in|about|has|is)\s+([a-z]?\d{2,4}[a-z]?)\b/)?.[1]
    : undefined;
  const foreignFlatToken =
    explicitFlatMatch ?? (bareFlatMatch && !/^20[23]\d$/.test(bareFlatMatch) ? bareFlatMatch : undefined);
  if (facts.role === "resident" && foreignFlatToken && !myFlats.some((f) => f.flat_number.toLowerCase() === foreignFlatToken)) {
    const ownedList = myFlats.map((f) => f.flat_number).join(", ");
    return reply(
      `For privacy, you can only view your own linked flat${myFlats.length > 1 ? "s" : ""}${ownedList ? ` (${ownedList})` : ""}. Details of Flat ${foreignFlatToken.toUpperCase()} are private to its owner and committee.`,
      `గోప్యత కోసం మీరు మీ సొంత ఫ్లాట్${ownedList ? ` (${ownedList})` : ""} వివరాలు మాత్రమే చూడగలరు. ఫ్లాట్ ${foreignFlatToken.toUpperCase()} వివరాలు చూపించలేను.`,
      `गोपनीयता के लिए आप केवल अपने लिंक किए गए फ्लैट${ownedList ? ` (${ownedList})` : ""} का विवरण देख सकती हैं। फ्लैट ${foreignFlatToken.toUpperCase()} की जानकारी अन्य निवासियों के लिए निजी है।`,
      myFlats.length ? "/my-maintenance" : null,
    );
  }

  // 7. Committee Board / Who is President, Secretary, Treasurer (includes Tenglish/Hinglish)
  if (/(who is|committee member|president|secretary|treasurer|office bearer|evaru president|kaun hai president|ప్రెసిడెంట్|సెక్రటరీ|ట్రెజరర్|అధ్యక్షు|కమిటీ|प्रेसिडेंट|सेक्रेटरी|ट्रेज़रर|अध्यक्ष|सचिव|कोषाध्यक्ष|कमेटी)/.test(q) && !isTenant) {
    const members = facts.committee_board?.members ?? [];
    const target = pick("/my-flat") ? "/my-flat" : pick("/settings") ? "/settings" : "/dashboard";
    if (members.length > 0) {
      const list = members.map((m) => `${m.name} (${m.designation})`).join(", ");
      return reply(
        `Your ${facts.society_name} committee members are: ${list}.`,
        `${facts.society_name} కమిటీ సభ్యులు: ${list}.`,
        `${facts.society_name} की कमेटी के सदस्य हैं: ${list}।`,
        target,
      );
    }
    return reply(
      `Committee board member details for ${facts.society_name} have not been added yet.`,
      `${facts.society_name} కమిటీ బోర్డు సభ్యుల వివరాలు ఇంకా నమోదు చేయబడలేదు.`,
      `${facts.society_name} की कमेटी बोर्ड के सदस्यों की जानकारी अभी जोड़ी नहीं गई है।`,
      target,
    );
  }

  // 8. Technical Support (Admin, President, Secretary)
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

  // 9. Dashboard / Home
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
    const openCmp = facts.complaints.filter((c) => !isClosedComplaint(c["status"])).length;
    const fin = facts.society_finance_summary;
    if (isCommitteeRole && fin) {
      return reply(
        `${facts.society_name} summary: ${fin.paid_flats_count} paid and ${fin.unpaid_flats_count} unpaid flats this month (${fmtRupees(fin.total_outstanding)} outstanding), Corpus Fund balance is ${fmtRupees(fin.corpus_fund_balance)}, and ${openCmp} open complaints.`,
        `${facts.society_name} సారాంశం: ఈ నెల ${fin.paid_flats_count} ఫ్లాట్లు కట్టాయి, ${fin.unpaid_flats_count} ఫ్లాట్లు ఇంకా కట్టలేదు (${fmtRupees(fin.total_outstanding)} బకాయి), కార్పస్ ఫండ్ ${fmtRupees(fin.corpus_fund_balance)} మరియు ${openCmp} ఓపెన్ ఫిర్యాదులు ఉన్నాయి.`,
        `${facts.society_name} सारांश: इस महीने ${fin.paid_flats_count} फ्लैट्स ने भुगतान किया और ${fin.unpaid_flats_count} बाकी हैं (कुल बकाया ${fmtRupees(fin.total_outstanding)}), कॉर्पस फंड ${fmtRupees(fin.corpus_fund_balance)} है और ${openCmp} खुली शिकायतें हैं।`,
        dashPath,
      );
    }
    const myDue = myFlats.reduce((s, f) => s + Number(f.outstanding ?? 0), 0);
    return reply(
      `Summary for ${facts.society_name}: your total due is ${fmtRupees(myDue)}, ${facts.announcements.length} announcements are posted${!isTenant ? `, and ${openCmp} open complaints` : ""}.`,
      `${facts.society_name} సారాంశం: మీ మొత్తం బకాయి ${fmtRupees(myDue)}, ${facts.announcements.length} ప్రకటనలు ఉన్నాయి.`,
      `${facts.society_name} सारांश: आपका कुल बकाया ${fmtRupees(myDue)} है और ${facts.announcements.length} घोषणाएँ प्रकाशित हैं।`,
      dashPath,
    );
  }

  // 10. Emergency directory (supports Tenglish/Hinglish like "watchman number cheppandi", "plumber ka number")
  if (
    /(\bphone\b|phone number|contact number|mobile number|emergency number|\bnumbers\b|\bnumber\b|\bcontact|\bwatchman|\bsecurity\b|\bplumber|\belectrician|\bhospital|\bpolice|\bcarpenter|\bdirectory|\bemergency|ఫోన్|మొబైల్|కాంటాక్ట్|నంబర్|వాచ్‌మన్|సెక్యూరిటీ|ప్లంబర్|ఎలక్ట్రీషియన్|ఆసుపత్రి|ఎమర్జెన్సీ|फोन|मोबाइल|कॉन्टैक्ट|नंबर|वॉचमैन|सिक्योरिटी|प्लंबर|इलेक्ट्रीशियन|अस्पताल|पुलिस|इमरजेंसी)/.test(q) &&
    !/(flat number|number of flat|number of owner|number of resident|number of tenant|house tax number|vehicle number|receipt number|reference number|upi number)/.test(q) &&
    pick("/directory")
  ) {
    const dirTerms = directorySearchTerms(q);
    const match = facts.emergency_directory.find((d) => {
      const hay = `${String(d["role"] ?? "")} ${String(d["name"] ?? "")} ${String(d["notes"] ?? "")}`.toLowerCase();
      return dirTerms.some((w) => hay.includes(w));
    });
    if (match) {
      const contact = `${String(match["name"] ?? match["role"] ?? "Contact")}: ${String(match["phone"] ?? "—")}${match["notes"] ? ` (${String(match["notes"])})` : ""}`;
      return reply(`${contact}.`, `${contact}.`, `${contact}।`, "/directory");
    }
    const cnt = facts.emergency_directory.length;
    const preview = facts.emergency_directory.slice(0, 3).map((d) => `${String(d["role"] ?? d["name"] ?? "")}: ${String(d["phone"] ?? "")}`).join(", ");
    return reply(
      cnt ? `There are ${cnt} emergency contacts${preview ? ` (${preview})` : ""}.` : "No emergency contacts have been added yet.",
      cnt ? `ఎమర్జెన్సీ డైరెక్టరీలో ${cnt} నంబర్లు ఉన్నాయి${preview ? ` (${preview})` : ""}.` : "ఇంకా ఎమర్జెన్సీ నంబర్లు జోడించబడలేదు.",
      cnt ? `इमरजेंसी डायरेक्टरी में ${cnt} नंबर हैं${preview ? ` (${preview})` : ""}।` : "अभी तक कोई इमरजेंसी नंबर नहीं जोड़ा गया है।",
      "/directory",
    );
  }

  // 11. Approvals
  if (/(approval|approve|proposal|pending.*request|pending.*change|అప్రూవల్|పెండింగ్|ఆమోద|ప్రతిపాదన|अनुमोदन|अप्रूवल|मंजूरी|पेंडिंग|प्रस्ताव)/.test(q) && pick("/approvals")) {
    const count = facts.pending_approvals.length;
    return reply(
      count ? `There ${count === 1 ? "is 1 pending approval" : `are ${count} pending approvals`} waiting for review.` : "There are no pending approvals right now.",
      count ? `సమీక్ష కోసం ${count} పెండింగ్ అప్రూవల్స్ ఉన్నాయి.` : "ప్రస్తుతం పెండింగ్ అప్రూవల్స్ ఏవీ లేవు.",
      count ? `समीक्षा के लिए ${count} पेंडिंग अप्रूवल हैं।` : "अभी कोई पेंडिंग अप्रूवल नहीं है।",
      "/approvals",
    );
  }

  // 12. Complaints (includes Tenglish/Hinglish: "water problem undi", "paani nahi aa raha", "complaint pettali")
  if (/(complaint|issue|problem|leak|broken|repair|water problem|flickering|paani nahi|pani nahi|bijli nahi|lift band|ఫిర్యాదు|కంప్లైంట్|కంప్లయింట్|సమస్య|ప్రాబ్లం|లీక్|రిపేర్|शिकायत|कंप्लेंट|समस्या|दिक्कत|परेशानी|लीक|खराब|टूटा|मरम्मत)/.test(q) && pick("/complaints")) {
    const open = facts.complaints.filter((c) => !isClosedComplaint(c["status"])).length;
    if (/(report|raise|new|submit|file|create|lodge|pettali|pettu|rayali|daalni|karna hai|karani hai|undi|nahi aa|band hai|నమోదు|కొత్త|చేయాలి|పెట్టాలి|రాయాలి|ఇవ్వాలి|दर्ज|नई|करनी|लिखनी|डालनी|लगानी)/.test(q) && myFlats[0]) {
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
          title: cleanComplaintTitle(question),
          description: question.trim(),
          category: inferComplaintCategory(q),
        },
      };
    }
    const latest = facts.complaints[0];
    const latestTitle = latest ? String(latest["title"] ?? "Complaint") : "";
    return reply(
      `There ${open === 1 ? "is 1 open complaint" : `are ${open} open complaints`}${latestTitle ? `. Latest: "${latestTitle}" (${String(latest?.["status"] ?? "Submitted")})` : ""}.`,
      `ప్రస్తుతం ${open} ఓపెన్ ఫిర్యాదులు ఉన్నాయి${latestTitle ? `. తాజా ఫిర్యాదు: "${latestTitle}"` : ""}.`,
      `अभी ${open} खुली शिकायतें हैं${latestTitle ? `। नवीनतम: "${latestTitle}"` : ""}।`,
      "/complaints",
    );
  }

  // 13. Announcements
  if (/(announce|notice|meeting|event|circular|ప్రకటన|అనౌన్స్|నోటీస్|మీటింగ్|సమావేశం|घोषणा|सूचना|नोटिस|मीटिंग|बैठक)/.test(q) && pick("/announcements")) {
    const latest = facts.announcements[0];
    const title = latest ? String(latest["title"] ?? "Notice") : "";
    const count = facts.announcements.length;
    return reply(
      title ? `There ${count === 1 ? "is 1 announcement" : `are ${count} announcements`}. Latest: "${title}".` : "There are no published announcements right now.",
      title ? `ప్రస్తుతం ${count} ప్రకటనలు ఉన్నాయి. తాజాది: "${title}".` : "ప్రస్తుతం కొత్త ప్రకటనలు ఏవీ లేవు.",
      title ? `अभी ${count} घोषणाएँ हैं। नवीनतम: "${title}"।` : "अभी कोई प्रकाशित घोषणा नहीं है।",
      "/announcements",
    );
  }

  // 14. Polls
  if (/(poll|vote|election|పోల్|ఓట|ఎన్నిక|पोल|वोट|चुनाव)/.test(q) && pick("/polls")) {
    const activePolls = (facts.polls ?? []).filter((p) => p.status === "active");
    const firstTitle = activePolls[0]?.title;
    return reply(
      activePolls.length
        ? `There ${activePolls.length === 1 ? "is 1 active poll" : `are ${activePolls.length} active polls`}${firstTitle ? ` ("${firstTitle}")` : ""}.`
        : "There are no active polls right now, or you can view past poll results in Polls & Voting.",
      activePolls.length
        ? `ప్రస్తుతం ${activePolls.length} యాక్టివ్ పోల్స్ ఉన్నాయి${firstTitle ? ` ("${firstTitle}")` : ""}.`
        : "ప్రస్తుతం యాక్టివ్ పోల్స్ లేవు. పాత ఫలితాలను Polls & Voting లో చూడవచ్చు.",
      activePolls.length
        ? `अभी ${activePolls.length} सक्रिय पोल चल रहे हैं${firstTitle ? ` ("${firstTitle}")` : ""}।`
        : "अभी कोई सक्रिय पोल नहीं है, आप पुराने परिणाम Polls & Voting में देख सकते हैं।",
      "/polls",
    );
  }

  // 15. House tax reminders (must run before Maintenance so "Who hasn't paid house tax?" matches House Tax)
  if (/(house\s*tax|property\s*tax|ptin|municipal\s*tax|intipannu|inti\s*pannu|మున్సిపల్|మునిసిపల్|హౌస్\s*ట్యాక్స్|హౌస్\s*టాక్స్|హాస్\s*టాక్స్|హౌజ్\s*టాక్స్|ఇంటి\s*పన్ను|हाउस\s*टैक्स|हाउस\s*टेक्स|प्रॉपर्टी\s*टैक्स|मकान\s*(कर|टैक्स)|संपत्ति\s*कर|नगर\s*निगम)/.test(q)) {
    const wantsPersonal = hasPersonalPronoun(q) && myFlats.length > 0;
    const fin = facts.society_finance_summary;
    const htTrackerTarget = pick("/house-tax") ? "/house-tax" : "/dashboard";
    if ((facts.role === "president" || facts.role === "secretary" || facts.role === "admin") && !wantsPersonal && fin?.house_tax_unpaid_flats) {
      const paidCnt = fin.house_tax_paid_count ?? 0;
      const unpaid = fin.house_tax_unpaid_flats;
      return reply(
        `House tax status: ${paidCnt} flat(s) marked paid; ${unpaid.length} unpaid${unpaid.length ? ` (${unpaid.slice(0, 12).join(", ")})` : ""}. You can send reminders or export CSV from House Tax Tracker.`,
        `హౌస్ ట్యాక్స్: ${paidCnt} ఫ్లాట్లు కట్టాయి, ${unpaid.length} ఫ్లాట్లు ఇంకా కట్టలేదు${unpaid.length ? ` (${unpaid.slice(0, 12).join(", ")})` : ""}. హౌస్ ట్యాక్స్ ట్రాకర్ నుండి రిమైండర్ పంపవచ్చు.`,
        `हाउस टैक्स स्थिति: ${paidCnt} फ्लैट्स का टैक्स भरा गया है और ${unpaid.length} बाकी हैं${unpaid.length ? ` (${unpaid.slice(0, 12).join(", ")})` : ""}। आप हाउस टैक्स ट्रैकर से रिमाइंडर भेज सकते हैं।`,
        htTrackerTarget,
      );
    }
    const htTarget = pick("/my-house-tax") ? "/my-house-tax" : pick("/my-flat") ? "/my-flat" : pick("/my-maintenance") ? "/my-maintenance" : null;
    if (htTarget) {
      const htSummary = myFlats
        .filter((f) => f.house_tax_number || f.house_tax_state)
        .map((f) => `Flat ${f.flat_number}${f.house_tax_number ? ` (${f.house_tax_number})` : ""}: ${f.house_tax_state ?? "check card"}`)
        .join("; ");
      return reply(
        htSummary
          ? `Your House Tax details — ${htSummary}. You can update PTIN or mark paid on your House Tax card.`
          : "You can view your PTIN number, set due-date reminders, and mark house tax paid on your flat card.",
        htSummary
          ? `మీ హౌస్ ట్యాక్స్ వివరాలు — ${htSummary}. మీ ఫ్లాట్ కార్డులో అప్‌డేట్ చేయవచ్చు.`
          : "మీ ఫ్లాట్ కార్డులో హౌస్ ట్యాక్స్ / PTIN నంబర్, గడువు రిమైండర్ మరియు చెల్లింపు వివరాలను చూడవచ్చు.",
        htSummary
          ? `आपका हाउस टैक्स विवरण — ${htSummary}। आप अपने फ्लैट कार्ड पर अपडेट कर सकती हैं।`
          : "आप अपने फ्लैट कार्ड पर हाउस टैक्स / PTIN नंबर, रिमाइंडर और भुगतान स्थिति देख सकते हैं।",
        htTarget,
      );
    }
    return reply(
      "House Tax status is tracked per society on the Dashboard (for President and Secretary) or on each owner's flat card.",
      "హౌస్ ట్యాక్స్ వివరాలను ప్రెసిడెంట్ లేదా సెక్రటరీ డాష్‌బోర్డ్‌లో, మరియు ఓనర్లు తమ ఫ్లాట్ కార్డులో చూడవచ్చు.",
      "हाउस टैक्स की स्थिति प्रेसिडेंट/सेक्रेटरी के डैशबोर्ड या प्रत्येक ओनर के फ्लैट कार्ड पर देखी जा सकती है।",
      pick("/dashboard") ? "/dashboard" : null,
    );
  }

  // 16. Unpaid / Paid Maintenance list, Monthly Rate, Dues, Payments, Receipts (includes Tenglish/Hinglish)
  if (
    /(pay|upi|receipt|maintenance|mentenance|mentanance|due|dues|bill|unpaid|paid|arrears|collection|kattaru|kattaledu|entha.*month|ee month|bhara|kitna.*hai|baaki|baki|monthly.*amount|monthly.*rate|బిల్|మెయింటెనెన్స్|మెయింటనెన్స్|మెయింటెనెన్సు|మేంటెనెన్స్|చెల్లిం|రసీదు|డ్యూ|కట్ట|డబ్బు|బకాయి|రుసుము|యూపీఐ|भुगतान|पेमेंट|रसीद|मेंटेनेंस|मेंटेनन्स|मेंटीनेंस|बकाया|बिल|बाकी|भर|पैस|यूपीआई)/.test(q) &&
    !(/\b(electricity|power|water|vendor|security|cleaning|utility|internet|diesel)\s+bill\b/.test(q) && !/maintenance/.test(q))
  ) {
    const wantsPersonal = hasPersonalPronoun(q) && myFlats.length > 0;
    const wantsRate =
      (/(rate|monthly amount|how much is monthly|monthly\s+(?:maintenance|fee|charge)|fee|ee month.*entha|month.*maintenance.*entha|kitna hai|kinta|రేటు|నెలవారీ|ఎంత.*నెల|నెల.*ఎంత|మెయింటెనెన్స్\s*ఎంత|కింత|किराया|मासिक शुल्क|कितना है|कितना लगता)/.test(
        q,
      ) &&
        !/(unpaid|paid|who|list|pending|outstanding)/.test(q)) &&
      !wantsPersonal;
    const wantsMaint = /(maintenance|mentenance|mentanance|due|dues|statement|unpaid|paid|arrears|rate|kattaru|kattaledu|bhara|baaki|baki|మెయింటెనెన్స్|మెయింటనెన్స్|మెయింటెనెన్సు|మేంటెనెన్స్|బకాయి|డ్యూ|కట్ట|मेंटीनेंस|मेंटेनेंस|मेंटेनन्स|बकाया|बाकी|भर)/.test(q);
    const target = isCommitteeRole && !wantsPersonal
      ? (wantsMaint ? (pick("/maintenance") ? "/maintenance" : "/dashboard") : (pick("/payments") ? "/payments" : "/dashboard"))
      : (wantsMaint ? (pick("/my-maintenance") ? "/my-maintenance" : "/maintenance") : (pick("/my-payments") ? "/my-payments" : "/payments"));

    if (wantsRate && facts.maintenance_rate) {
      const r = facts.maintenance_rate;
      return reply(
        `Monthly maintenance for ${facts.society_name} is ${fmtRupees(r.monthly_amount)} per flat, due on day ${r.due_day} of each month.`,
        `${facts.society_name} లో నెలవారీ మెయింటెనెన్స్ ఫ్లాట్‌కు ${fmtRupees(r.monthly_amount)} (ప్రతి నెల ${r.due_day}వ తేదీ లోపు చెల్లించాలి).`,
        `${facts.society_name} का मासिक मेंटेनेंस ${fmtRupees(r.monthly_amount)} प्रति फ्लैट है, जिसकी नियत तारीख हर महीने की ${r.due_day} तारीख है।`,
        target,
      );
    }

    const fin = facts.society_finance_summary;
    if (isCommitteeRole && !wantsPersonal) {
      if (fin) {
        const unpaidList = fin.unpaid_flat_numbers.length ? fin.unpaid_flat_numbers.slice(0, 12).join(", ") : "none";
        return reply(
          `${fin.paid_flats_count} flats have paid and ${fin.unpaid_flats_count} flats are unpaid (${unpaidList}), with ${fmtRupees(fin.total_outstanding)} total dues and ${facts.pending_payments_count} pending payment confirmation(s).`,
          `${fin.paid_flats_count} ఫ్లాట్లు కట్టాయి, ${fin.unpaid_flats_count} ఫ్లాట్లు కట్టలేదు (${unpaidList}). మొత్తం బకాయి ${fmtRupees(fin.total_outstanding)}, ${facts.pending_payments_count} చెల్లింపులు కన్ఫర్మేషన్ కోసం ఉన్నాయి.`,
          `${fin.paid_flats_count} फ्लैट्स ने भुगतान किया है और ${fin.unpaid_flats_count} फ्लैट्स बाकी हैं (${unpaidList})। कुल बकाया ${fmtRupees(fin.total_outstanding)} है और ${facts.pending_payments_count} भुगतान पुष्टि के लिए पेंडिंग हैं।`,
          target,
        );
      }
      return reply(
        `${facts.society_name} has ${facts.flat_accounts.length} flats${facts.pending_payments_count ? ` and ${facts.pending_payments_count} payments waiting for confirmation` : ""}.`,
        `${facts.society_name} లో ${facts.flat_accounts.length} ఫ్లాట్లు ఉన్నాయి${facts.pending_payments_count ? ` మరియు ${facts.pending_payments_count} చెల్లింపులు పెండింగ్‌లో ఉన్నాయి` : ""}.`,
        `${facts.society_name} में ${facts.flat_accounts.length} फ्लैट हैं${facts.pending_payments_count ? ` और ${facts.pending_payments_count} भुगतान पुष्टि के लिए पेंडिंग हैं` : ""}।`,
        target,
      );
    }

    const flatList = myFlats.map((f) => f.flat_number).join(", ");
    const paid = facts.my_payments_summary.confirmed_total;
    const pend = facts.my_payments_summary.pending_count;
    const hasCalculated = myFlats.some((f) => f.outstanding !== undefined);

    if (flatList && hasCalculated) {
      const perFlat = myFlats
        .map((f) =>
          (f.outstanding ?? 0) > 0
            ? `Flat ${f.flat_number}: ${fmtRupees(f.outstanding)} due`
            : `Flat ${f.flat_number}: Paid`,
        )
        .join("; ");
      return reply(
        `${perFlat}. Confirmed payments recorded: ${fmtRupees(paid)}${pend ? ` (${pend} pending confirmation)` : ""}.`,
        `${perFlat}. మీ మొత్తం చెల్లింపులు: ${fmtRupees(paid)}${pend ? ` (${pend} పెండింగ్‌లో ఉన్నాయి)` : ""}.`,
        `${perFlat}। दर्ज किए गए कन्फर्म भुगतान: ${fmtRupees(paid)}${pend ? ` (${pend} पुष्टि के लिए पेंडिंग)` : ""}।`,
        target,
      );
    }

    return reply(
      flatList
        ? `For your flat (${flatList}), confirmed payments recorded total ${fmtRupees(paid)}${pend ? ` with ${pend} pending confirmation` : ""}.`
        : "You can view maintenance dues and payment receipts here.",
      flatList
        ? `మీ ఫ్లాట్ (${flatList}) కోసం ${fmtRupees(paid)} చెల్లింపులు నమోదయ్యాయి${pend ? ` (${pend} పెండింగ్‌లో ఉన్నాయి)` : ""}.`
        : "మీ మెయింటెనెన్స్ మరియు చెల్లింపు వివరాలను ఇక్కడ చూడవచ్చు.",
      flatList
        ? `आपके फ्लैट (${flatList}) के लिए ${fmtRupees(paid)} का भुगतान दर्ज है${pend ? ` और ${pend} पुष्टि के लिए पेंडिंग हैं` : ""}।`
        : "आप यहाँ अपने मेंटेनेंस और भुगतान का विवरण देख सकते हैं।",
      target,
    );
  }

  // 17. Personal Daily Expenses
  if (/(daily expense|personal expense|personal spend|food expense|my food|household|budget|grocer|maid|రోజువారీ|డైలీ\s*ఖర్చు|ఇంటి\s*ఖర్చు|నా\s*ఖర్చు|బడ్జెట్|दैनिक खर्च|घर का खर्च|मेरा खर्च|रोज़ का खर्च|घरेलू खर्च|बजट)/.test(q) && pick("/daily-expenses")) {
    const pe = facts.personal_expenses_summary;
    if (pe) {
      const budText = pe.budget
        ? ` against a ${fmtRupees(pe.budget)} budget (${fmtRupees(Math.max(pe.budget_remaining ?? 0, 0))} remaining)`
        : "";
      return reply(
        `Your private daily expenses for ${pe.month} total ${fmtRupees(pe.month_total)}${budText}.`,
        `${pe.month} నెలలో మీ వ్యక్తిగత రోజువారీ ఖర్చులు ${fmtRupees(pe.month_total)}${pe.budget ? ` (బడ్జెట్: ${fmtRupees(pe.budget)})` : ""}.`,
        `${pe.month} में आपका निजी दैनिक खर्च ${fmtRupees(pe.month_total)} है${pe.budget ? ` (बजट: ${fmtRupees(pe.budget)})` : ""}।`,
        "/daily-expenses",
      );
    }
    return reply(
      "You can log daily household expenses, track your monthly budget with the interactive pie chart, and export CSV in My Daily Expenses (private to you).",
      "My Daily Expenses లో మీ రోజువారీ ఇంటి ఖర్చులు మరియు నెలవారీ బడ్జెట్‌ను ట్రాక్ చేయవచ్చు.",
      "आप My Daily Expenses में अपने दैनिक घरेलू खर्च और मासिक बजट ट्रैक कर सकते हैं।",
      "/daily-expenses",
    );
  }

  // 18. Society Expenses / Recurring Bills / Corpus Fund (includes Tenglish/Hinglish)
  if (/(expense|spend|fund|corpus|recurring|kharch|kharchulu|kharcha|(electricity|power|water|vendor|security|cleaning|utility|internet|diesel)\s*bill|balance|entha undi|ఖర్చు|ఖర్చ|నిధ|ఫండ్|కార్పస్|బ్యాలెన్స్|కరెంట్ బిల్|నీళ్ళ బిల్|खर्च|फंड|कॉर्पस|बैलेंस|पूंजी|राशि|बिजली.*बिल|पानी.*बिल)/.test(q)) {
    const wantsFund = /(fund|corpus|balance|నిధ|ఫండ్|కార్పస్|బ్యాలెన్స్|फंड|कॉर्पस|बैलेंस|पूंजी)/.test(q);
    const target = wantsFund && pick("/fund") ? "/fund" : pick("/expenses") ? "/expenses" : pick("/dashboard") ? "/dashboard" : pick("/documents") ? "/documents" : null;
    const fin = facts.society_finance_summary;
    if (isCommitteeRole && fin) {
      if (wantsFund) {
        return reply(
          `${facts.society_name} Corpus Fund balance is ${fmtRupees(fin.corpus_fund_balance)} (opening balance ${fmtRupees(fin.corpus_opening)}).`,
          `${facts.society_name} కార్పస్ ఫండ్ బ్యాలెన్స్ ${fmtRupees(fin.corpus_fund_balance)} (ప్రారంభ బ్యాలెన్స్ ${fmtRupees(fin.corpus_opening)}).`,
          `${facts.society_name} का कॉर्पस फंड बैलेंस ${fmtRupees(fin.corpus_fund_balance)} है (ओपनिंग बैलेंस ${fmtRupees(fin.corpus_opening)})।`,
          target,
        );
      }
      const recent = (facts.recent_expenses ?? [])
        .slice(0, 3)
        .map((e) => `${e.category}: ${fmtRupees(e.amount)}`)
        .join(", ");
      return reply(
        `This month's society expenses total ${fmtRupees(fin.month_expenses_total)}${recent ? ` (recent: ${recent})` : ""}, with ${fin.recurring_active_count} active recurring schedule(s).`,
        `ఈ నెల సొసైటీ ఖర్చులు మొత్తం ${fmtRupees(fin.month_expenses_total)}${recent ? ` (${recent})` : ""}.`,
        `इस महीने सोसायटी का कुल खर्च ${fmtRupees(fin.month_expenses_total)} है${recent ? ` (${recent})` : ""}।`,
        target,
      );
    }
    return reply(
      "You can check society expenses, approved financial reports, and Corpus Fund summaries from your portal.",
      "సొసైటీ ఖర్చులు మరియు కార్పస్ ఫండ్ వివరాలను ఇక్కడ చూడవచ్చు.",
      "आप सोसायटी के खर्च और कॉर्पस फंड का विवरण यहाँ देख सकते हैं।",
      target,
    );
  }

  // 19. Documents / Equipment
  if (/(document|file|report|amc|equipment|lift|generator|pump|gallery|photo|album|డాక్యుమెంట్|ఫైల్|పత్రాలు|రిపోర్ట్|నివేదిక|ఎక్విప్|లిఫ్ట్|జనరేటర్|మోటార్|పంప్|సర్వీస్|ఏఎంసీ|గ్యాలరీ|ఫోటో|दस्तावेज़|रिपोर्ट|उपकरण|लिफ्ट|जनरेटर|मोटर|पंप|गैलरी|फोटो)/.test(q)) {
    if (/(gallery|photo|album|గ్యాలరీ|ఫోటో|गैलरी|फोटो)/.test(q)) {
      return reply(
        "The society photo gallery tab is not active in this portal. You can check shared society files on Documents or notices on Announcements.",
        "సొసైటీ ఫోటో గ్యాలరీ ప్రస్తుతం అందుబాటులో లేదు. మీరు Documents లేదా Announcements లో వివరాలు చూడవచ్చు.",
        "सोसायटी फोटो गैलरी अभी सक्रिय नहीं है। आप Documents या Announcements देख सकते हैं।",
        pick("/documents") ? "/documents" : pick("/announcements") ? "/announcements" : null,
      );
    }
    if (/(amc|equipment|generator|motor|lift|pump|ఎక్విప్|లిఫ్ట్|జనరేటర్|మోటార్|పంప్|సర్వీస్|ఏఎంసీ|उपकरण|लिफ्ट|जनरेटर|मोटर|पंप)/.test(q) && pick("/equipment")) {
      const eq = facts.equipment ?? [];
      const firstEq = eq[0];
      return reply(
        eq.length
          ? `${eq.length} equipment item(s) tracked in Equipment & AMC${firstEq ? ` (e.g., ${firstEq.name}${firstEq.next_service ? `, next service ${firstEq.next_service}` : ""})` : ""}.`
          : "Equipment & AMC tracks lift, motor, and generator service dates.",
        eq.length
          ? `Equipment & AMC లో ${eq.length} పరికరాలు నమోదు చేయబడ్డాయి.`
          : "లిఫ్ట్, మోటార్ మరియు జనరేటర్ సర్వీస్ వివరాలను ఇక్కడ చూడవచ్చు.",
        eq.length
          ? `Equipment & AMC में ${eq.length} उपकरण दर्ज हैं।`
          : "लिफ्ट, मोटर और जनरेटर के सर्विस व AMC विवरण यहाँ उपलब्ध हैं।",
        "/equipment",
      );
    }
    if (pick("/documents")) {
      return reply(
        `There are ${facts.documents_on_documents_page.length} society files and ${facts.financial_reports_on_reports_page.length} financial reports available.`,
        `${facts.documents_on_documents_page.length} సొసైటీ ఫైళ్ళు మరియు ${facts.financial_reports_on_reports_page.length} ఆర్థిక నివేదికలు అందుబాటులో ఉన్నాయి.`,
        `${facts.documents_on_documents_page.length} सोसायटी दस्तावेज़ और ${facts.financial_reports_on_reports_page.length} वित्तीय रिपोर्ट उपलब्ध हैं।`,
        "/documents",
      );
    }
  }

  // 20. Flats / Tenants / Owners / Parking / Vehicles / Floor
  if (/(flat|resident|tenant|owner|parking|vehicle|car|bike|floor|ఫ్లాట్|నివాస|యజమాని|ఓనర్|అద్దె|కిరాయి|టెనెంట్|పార్కింగ్|వాహనం|బైక్|కారు|ओनर|फ्लैट|निवासी|मकान मालिक|किराएदार|किरायेदार|पार्किंग|गाड़ी|बाइक|कार)/.test(q)) {
    const wantsTenants = /(tenant|rented|\brent\b|అద్దె|కిరాయి|టెనెంట్|किराएदार|किरायेदार|किराया|किराए|किराये)/.test(q);
    const wantsPersonal = hasPersonalPronoun(q) && myFlats.length > 0;
    const target =
      wantsTenants && pick("/my-tenants")
        ? "/my-tenants"
        : wantsPersonal && pick("/my-flat")
          ? "/my-flat"
          : pick("/flats")
            ? "/flats"
            : "/my-flat";
    if (myFlats.length > 0 && (facts.role === "resident" || wantsPersonal)) {
      const details = myFlats
        .map((f) => {
          const parts = [`Flat ${f.flat_number}`];
          if (f.occupancy === "rented") parts.push(`Rented${f.tenant_name ? ` (${f.tenant_name})` : ""}`);
          if (f.parking_slot) parts.push(`Parking ${f.parking_slot}`);
          if (f.vehicle_numbers) parts.push(`Vehicle ${f.vehicle_numbers}`);
          return parts.join(" · ");
        })
        .join("; ");
      return reply(
        `Your linked flat${myFlats.length > 1 ? "s" : ""}: ${details}.`,
        `మీ ఫ్లాట్ వివరాలు: ${details}.`,
        `आपके लिंक किए गए फ्लैट का विवरण: ${details}।`,
        target,
      );
    }

    const allSummaries = facts.flat_accounts.map(normalizeFlatRow);
    const wantsListOrNames = /(list|all|name|who|how many|count|number of|rented|occupied|చూపించు|పేర్లు|పేరు|ఎవరు|ఎన్ని|ఎంతమంది|లిస్ట్|మొత్తం|लिस्ट|नाम|कितने|कौन|सभी)/.test(q);

    if (isCommitteeRole && wantsTenants) {
      const rented = allSummaries.filter((f) => f.occupancy === "rented");
      if (facts.role !== "treasurer") {
        const rentedDetails = rented
          .slice(0, 15)
          .map((f) => `Flat ${f.flat_number} (${f.tenant_name ? `Tenant: ${f.tenant_name}` : "Rented"}${f.resident_name ? `, Owner: ${f.resident_name}` : ""})`)
          .join(", ");
        return reply(
          rented.length
            ? `There ${rented.length === 1 ? "is 1 rented flat" : `are ${rented.length} rented flats`} in ${facts.society_name}: ${rentedDetails}.`
            : `All ${allSummaries.length} flats in ${facts.society_name} are currently owner-occupied.`,
          rented.length
            ? `${facts.society_name} లో ${rented.length} అద్దె ఫ్లాట్లు ఉన్నాయి: ${rentedDetails}.`
            : `${facts.society_name} లోని ఫ్లాట్లన్నీ ఓనర్లే ఉంటున్నారు.`,
          rented.length
            ? `${facts.society_name} में ${rented.length} किराए के फ्लैट हैं: ${rentedDetails}।`
            : `${facts.society_name} के सभी फ्लैट ओनर-ऑक्यूपाइड हैं।`,
          target,
        );
      }
    }

    if (isCommitteeRole && wantsListOrNames && facts.role !== "treasurer" && allSummaries.length > 0) {
      const flatNames = allSummaries
        .slice(0, 25)
        .map((f) => `${f.flat_number}${f.resident_name ? ` (${f.resident_name})` : ""}`)
        .join(", ");
      const extra = allSummaries.length > 25 ? `, and ${allSummaries.length - 25} more` : "";
      return reply(
        `${facts.society_name} has ${allSummaries.length} flats: ${flatNames}${extra}.`,
        `${facts.society_name} లో ${allSummaries.length} ఫ్లాట్లు ఉన్నాయి: ${flatNames}${extra}.`,
        `${facts.society_name} में कुल ${allSummaries.length} फ्लैट हैं: ${flatNames}${extra}।`,
        target,
      );
    }

    return reply(
      `${facts.society_name} has ${facts.flat_accounts.length} flats registered.`,
      `${facts.society_name} లో ${facts.flat_accounts.length} ఫ్లాట్లు నమోదై ఉన్నాయి.`,
      `${facts.society_name} में ${facts.flat_accounts.length} फ्लैट पंजीकृत हैं।`,
      target,
    );
  }

  // 21. Voice Language vs Profile / Settings / Password / PIN / Notifications
  if (/((speak|talk|reply|switch|change|use).*(language|telugu|hindi|english)|తెలుగులో|हिन्दी में|हिंदी में)/.test(q)) {
    return reply(
      "You can switch my voice and reply language anytime using the English / తెలుగు / हिन्दी dropdown at the top right of this Naina chat window.",
      "మీరు ఈ నైనా చాట్ పైభాగంలో ఉన్న English / తెలుగు / हिन्दी మెనూ ద్వారా భాషను ఎప్పుడైనా మార్చుకోవచ్చు.",
      "आप इस नैना चैट विंडो के ऊपर दाईं ओर दिए English / తెలుగు / हिन्दी मेनू से कभी भी मेरी भाषा बदल सकती हैं।",
      null,
    );
  }
  if (/(setting|reminder|profile|password|pin|account|push|notification|install|pwa|language|సెట్టింగ్|ప్రొఫైల్|పాస్‌వర్డ్|అకౌంట్|పిన్|నోటిఫికేషన్|పుష్|सेटिंग|प्रोफ़ाइल|पासवर्ड|अकाउंट|पिन|नोटिफिकेशन|पुश)/.test(q)) {
    const target = pick("/settings") ? "/settings" : pick("/profile") ? "/profile" : null;
    if (/(push|notification|alert|నోటిఫికేషన్|పుష్|नोटिफिकेशन|पुश)/.test(q)) {
      return reply(
        "You can enable or test browser Web Push notifications for dues, approvals, and announcements from your Profile / Settings page.",
        "మీ ప్రొఫైల్ లేదా సెట్టింగ్స్ పేజీలో వెబ్ పుష్ నోటిఫికేషన్‌లను ఆన్ చేయవచ్చు.",
        "आप अपनी प्रोफ़ाइल या सेटिंग्स पेज से वेब पुश नोटिफिकेशन चालू कर सकती हैं।",
        target,
      );
    }
    return reply(
      "You can manage your profile name, password, Owner PIN, and notification preferences in Settings / Profile.",
      "మీ పేరు, పాస్‌వర్డ్, ఓనర్ పిన్ మరియు నోటిఫికేషన్ సెట్టింగ్స్ ఇక్కడ మార్చుకోవచ్చు.",
      "आप यहाँ से अपना नाम, पासवर्ड, ओनर पिन और नोटिफिकेशन सेटिंग्स बदल सकती हैं।",
      target,
    );
  }

  // 22. Smart topic/section keyword matcher (prevents repeating the intro when wording differs!)
  const words = q
    .replace(/[^a-z0-9\u0900-\u097F\u0C00-\u0C7F\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^(the|and|for|with|from|what|how|can|you|are|this|that|does|tell|about|show|give|check|please|have|has|had|want|need)$/.test(w));

  if (words.length > 0) {
    // Search committee flat owners / tenants by name
    if (isCommitteeRole && facts.role !== "treasurer") {
      const matchedFlats = facts.flat_accounts
        .map(normalizeFlatRow)
        .filter((f) =>
          words.some((w) =>
            `${f.flat_number} ${f.resident_name ?? ""} ${f.tenant_name ?? ""}`.toLowerCase().includes(w),
          ),
        );
      if (matchedFlats.length > 0) {
        const list = matchedFlats
          .slice(0, 6)
          .map(
            (f) =>
              `Flat ${f.flat_number}${f.resident_name ? ` (Owner: ${f.resident_name}` : ""}${f.tenant_name ? `, Tenant: ${f.tenant_name}` : ""}${f.resident_name ? ")" : ""}${
                f.outstanding !== undefined ? (f.outstanding > 0 ? ` — ${fmtRupees(f.outstanding)} due` : " — Paid") : ""
              }`,
          )
          .join("; ");
        return reply(
          `Matching flat records: ${list}.`,
          `సరిపోలిన ఫ్లాట్ వివరాలు: ${list}.`,
          `मिलते-जुलते फ्लैट विवरण: ${list}।`,
          pick("/flats") ? "/flats" : null,
        );
      }
    }

    // Search announcements/complaints/directory/documents first
    const matchedAnn = facts.announcements.find((a) =>
      words.some((w) => `${String(a["title"] ?? "")} ${String(a["body"] ?? "")} ${String(a["description"] ?? "")}`.toLowerCase().includes(w)),
    );
    if (matchedAnn && pick("/announcements")) {
      const title = String(matchedAnn["title"] ?? "Announcement");
      return reply(
        `I found an announcement matching that: "${title}".`,
        `దానికి సంబంధించిన ప్రకటన: "${title}".`,
        `इससे जुड़ी एक घोषणा मिली: "${title}"।`,
        "/announcements",
      );
    }
    const matchedDir = facts.emergency_directory.find((d) =>
      words.some((w) => `${String(d["role"] ?? "")} ${String(d["name"] ?? "")} ${String(d["notes"] ?? "")}`.toLowerCase().includes(w)),
    );
    if (matchedDir && pick("/directory")) {
      const c = `${String(matchedDir["name"] ?? matchedDir["role"] ?? "")}: ${String(matchedDir["phone"] ?? "")}`;
      return reply(`Contact found — ${c}.`, `నంబర్ దొరికింది — ${c}.`, `संपर्क नंबर — ${c}।`, "/directory");
    }

    // Score available sections by label + about keywords
    let bestSec: AssistantSection | null = null;
    let bestScore = 0;
    for (const s of sections) {
      const hay = `${s.label} ${s.about}`.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (hay.includes(w)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSec = s;
      }
    }
    if (bestSec && bestScore > 0) {
      return reply(
        `You can find that under ${bestSec.label} (${bestSec.about}).`,
        `${bestSec.label} విభాగంలో దీనికి సంబంధించిన వివరాలు ఉన్నాయి.`,
        `यह जानकारी ${bestSec.label} सेक्शन में उपलब्ध है।`,
        bestSec.path,
      );
    }
  }

  // 23. Concise non-repeating contextual fallback (never repeats the initial greeting)
  if (facts.role === "admin") {
    return reply(
      `I couldn't match "${question.trim().slice(0, 60)}" to an Admin action. Try asking for societies count, open support tickets, website renewals, or say "Open Societies".`,
      `"${question.trim().slice(0, 60)}" కు సరిపోయే సమాచారం దొరకలేదు. సొసైటీలు, సపోర్ట్ టికెట్లు లేదా లైసెన్స్ గురించి అడగండి.`,
      `मुझे "${question.trim().slice(0, 60)}" के लिए सटीक जानकारी नहीं मिली। कृपया सोसायटीज़, सपोर्ट टिकट या लाइसेंस के बारे में पूछें।`,
      null,
    );
  }

  const sectionNames = sections
    .slice(0, 5)
    .map((s) => s.label)
    .join(", ");
  return reply(
    `I didn't quite catch "${question.trim().slice(0, 60)}". For ${facts.society_name}, try asking about ${isTenant ? "your dues, receipts, or announcements" : isCommitteeRole ? "unpaid flats, a flat number (like 202), Corpus Fund, expenses, or pending approvals" : "your flat dues, house tax, daily expenses, complaints, or emergency contacts"} — or open ${sectionNames}.`,
    `"${question.trim().slice(0, 60)}" సరిగ్గా అర్థం కాలేదు. దయచేసి ${isTenant ? "మెయింటెనెన్స్ డ్యూస్, రసీదులు లేదా ప్రకటనల" : isCommitteeRole ? "బకాయి ఫ్లాట్లు, ఫ్లాట్ నంబర్, కార్పస్ ఫండ్, ఖర్చులు లేదా పెండింగ్ అప్రూవల్స్" : "మీ ఫ్లాట్ డ్యూస్, హౌస్ ట్యాక్స్, డైలీ ఖర్చులు లేదా ఎమర్జెన్సీ నంబర్ల"} గురించి స్పష్టంగా అడగండి.`,
    `मुझे "${question.trim().slice(0, 60)}" पूरी तरह समझ नहीं आया। कृपया ${isTenant ? "मेंटेनेंस बकाया, रसीदों या घोषणाओं" : isCommitteeRole ? "बाकी फ्लैट्स, किसी फ्लैट नंबर, कॉर्पस फंड, खर्च या पेंडिंग अप्रूवल" : "अपने फ्लैट के बकाया, हाउस टैक्स, दैनिक खर्च या शिकायतों"} के बारे में स्पष्ट रूप से पूछें।`,
    null,
  );
}
