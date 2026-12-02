import { addDoc, collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { societyDate } from "@/lib/accounting-date";

export const S0_DEMO_PASSWORD = "Demo@12345";
export const S0_DEMO_OWNER_PIN = "1234";

type DemoFlatSeed = {
  flat_number: string;
  floor: string;
  resident_name: string;
  mobile: string;
  owner_email: string;
  role: "president" | "secretary" | "treasurer" | "resident";
  occupancy: "owner" | "rented";
  tenant_name?: string;
  tenant_phone?: string;
  tenant_email?: string;
  tenant_login_email?: string;
  owner_pin?: string;
  parking_slot: string;
  vehicle_type: string;
  vehicle_numbers: string;
  aadhaar_number: string;
  paymentState: "confirmed" | "pending" | "unpaid";
};

export const S0_DEMO_FLATS: DemoFlatSeed[] = [
  { flat_number: "101", floor: "1st Floor", resident_name: "Santhosh Sharma", mobile: "9848010101", owner_email: "flat101@s0demo.sadan.cloud", role: "president", occupancy: "owner", parking_slot: "P-101", vehicle_type: "4-wheeler", vehicle_numbers: "TS09EA1001", aadhaar_number: "412345678901", paymentState: "confirmed" },
  { flat_number: "102", floor: "1st Floor", resident_name: "Priya Nair", mobile: "9848010102", owner_email: "flat102@s0demo.sadan.cloud", role: "secretary", occupancy: "owner", parking_slot: "P-102", vehicle_type: "both", vehicle_numbers: "TS09EA1002, TS09EB2002", aadhaar_number: "412345678902", paymentState: "confirmed" },
  { flat_number: "103", floor: "1st Floor", resident_name: "Suresh Reddy", mobile: "9848010103", owner_email: "flat103@s0demo.sadan.cloud", role: "treasurer", occupancy: "owner", parking_slot: "P-103", vehicle_type: "4-wheeler", vehicle_numbers: "TS09EA1003", aadhaar_number: "412345678903", paymentState: "confirmed" },
  { flat_number: "104", floor: "1st Floor", resident_name: "Anita Deshmukh", mobile: "9848010104", owner_email: "flat104@s0demo.sadan.cloud", role: "resident", occupancy: "owner", parking_slot: "P-104", vehicle_type: "2-wheeler", vehicle_numbers: "TS09EB1004", aadhaar_number: "412345678904", paymentState: "confirmed" },
  { flat_number: "105", floor: "1st Floor", resident_name: "Vikram Rao", mobile: "9848010105", owner_email: "flat105@s0demo.sadan.cloud", role: "resident", occupancy: "rented", tenant_name: "Karthik Verma", tenant_phone: "9848099105", tenant_email: "tenant105@s0demo.sadan.cloud", tenant_login_email: "tenant105@s0demo.sadan.cloud", parking_slot: "P-105", vehicle_type: "2-wheeler", vehicle_numbers: "TS09EB1005", aadhaar_number: "412345678905", paymentState: "confirmed" },
  { flat_number: "201", floor: "2nd Floor", resident_name: "Lakshmi Prasad", mobile: "9848010201", owner_email: "flat201@s0demo.sadan.cloud", role: "resident", occupancy: "owner", parking_slot: "P-201", vehicle_type: "4-wheeler", vehicle_numbers: "TS09EA2001", aadhaar_number: "412345678906", paymentState: "confirmed" },
  { flat_number: "202", floor: "2nd Floor", resident_name: "Vikram Rao", mobile: "9848010105", owner_email: "flat105@s0demo.sadan.cloud", role: "resident", occupancy: "rented", tenant_name: "Sneha Gupta", tenant_phone: "9848099202", tenant_email: "tenant202@s0demo.sadan.cloud", tenant_login_email: "tenant202@s0demo.sadan.cloud", parking_slot: "P-202", vehicle_type: "4-wheeler", vehicle_numbers: "TS09EA2002", aadhaar_number: "412345678905", paymentState: "pending" },
  { flat_number: "203", floor: "2nd Floor", resident_name: "Meena Iyer", mobile: "9848010203", owner_email: "flat203@s0demo.sadan.cloud", role: "resident", occupancy: "owner", parking_slot: "P-203", vehicle_type: "2-wheeler", vehicle_numbers: "TS09EB2003", aadhaar_number: "412345678908", paymentState: "pending" },
  { flat_number: "204", floor: "2nd Floor", resident_name: "Rajeshwari Devi", mobile: "9848010204", owner_email: "flat204@s0demo.sadan.cloud", role: "resident", occupancy: "rented", tenant_name: "Arjun Mehta", tenant_phone: "9848099204", tenant_email: "arjun.tenant@s0demo.sadan.cloud", owner_pin: S0_DEMO_OWNER_PIN, parking_slot: "P-204", vehicle_type: "both", vehicle_numbers: "TS09EA2004, TS09EB2004", aadhaar_number: "412345678909", paymentState: "unpaid" },
  { flat_number: "205", floor: "2nd Floor", resident_name: "Kiran Kumar", mobile: "9848010205", owner_email: "flat205@s0demo.sadan.cloud", role: "resident", occupancy: "owner", parking_slot: "P-205", vehicle_type: "none", vehicle_numbers: "", aadhaar_number: "412345678910", paymentState: "unpaid" },
];

type CreateLoginFn = (opts: {
  data: { flatId: string; email: string; password: string };
}) => Promise<{ ok: boolean; error?: string; linkedExisting?: boolean }>;

type ManageTenantFn = (opts: {
  data: { flatId: string; action: "link" | "unlink"; email?: string; password?: string; mustChangePassword?: boolean };
}) => Promise<{ ok: boolean; error?: string; email?: string | null; linkedExisting?: boolean }>;

export async function seedS0DemoSociety(
  adminUid: string,
  createLogin: CreateLoginFn,
  onProgress?: (step: string) => void,
  manageTenant?: ManageTenantFn,
): Promise<{ flatsReady: number; loginsReady: number; errors: string[] }> {
  const db = getFirebaseFirestore();
  const now = new Date().toISOString();
  const today = societyDate();
  const currentMonth = today.slice(0, 7);
  const soonDue = new Date(new Date(`${today}T00:00:00Z`).getTime() + 5 * 86_400_000).toISOString().slice(0, 10);
  const fyStart = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const fyShort = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, "0")}`;
  const currentTaxKey = `FY${fyShort}-${Number(today.slice(5, 7)) >= 4 && Number(today.slice(5, 7)) <= 9 ? "H1" : "H2"}`;
  const errors: string[] = [];

  onProgress?.("Creating S0 society, ₹1,500 maintenance rate, and ₹1,00,000 opening balance…");
  await Promise.all([
    setDoc(doc(db, "societies", "s0"), {
      code: "s0",
      name: "SadanCloud Demo",
      slug: "sadan-demo",
      city: "Demo & Testcase",
      total_flats: 30,
      president_name: "Santhosh Sharma",
      president_email: "flat101@s0demo.sadan.cloud",
      status: "active",
      created_at: now,
      updated_at: now,
    }, { merge: true }),
    setDoc(doc(db, "society_slugs", "sadan-demo"), {
      society_id: "s0",
      code: "s0",
      name: "SadanCloud Demo",
      updated_at: now,
    }, { merge: true }),
    setDoc(doc(db, "societies", "s0", "settings", "current"), {
      society_id: "s0",
      society_name: "SadanCloud Demo",
      monthly_amount: 1500,
      due_day: 10,
      fy_start_month: 4,
      upi_id: "sadancloud.demo@upi",
      payee_name: "SadanCloud Demo Association",
      reminders_enabled: false,
      reminder_start_day: 10,
      reminder_time: "09:00:00",
      reminder_timezone: "Asia/Kolkata",
      payment_notifications: true,
      updated_at: now,
    }, { merge: true }),
    setDoc(doc(db, "societies", "s0", "maintenance_rates", "1900-01"), {
      society_id: "s0",
      effective_month: "1900-01-01",
      monthly_amount: 1500,
      due_day: 10,
      fy_start_month: 4,
      updated_at: now,
    }, { merge: true }),
    setDoc(doc(db, "societies", "s0", "fund_years", "2026"), {
      society_id: "s0",
      fy_start: 2026,
      opening_balance: 100000,
      updated_at: now,
    }, { merge: true }),
  ]);

  onProgress?.("Creating 10 demo flats and owner/committee logins…");
  const existingSnap = await getDocs(query(collection(db, "flats"), where("society_id", "==", "s0")));
  const existingByNumber = new Map<string, { id: string; resident_user_id: string | null; owner_email: string | null }>();
  existingSnap.docs.forEach((d) => {
    const data = d.data();
    const key = String(data["flat_number"] ?? "").trim().toLowerCase();
    if (key) {
      existingByNumber.set(key, {
        id: d.id,
        resident_user_id: typeof data["resident_user_id"] === "string" ? data["resident_user_id"] : null,
        owner_email: typeof data["owner_email"] === "string" ? data["owner_email"] : null,
      });
    }
  });

  const flatIdByNumber = new Map<string, string>();
  const uidByNumber = new Map<string, string>();
  let loginsReady = 0;

  for (const f of S0_DEMO_FLATS) {
    const key = f.flat_number.toLowerCase();
    const existing = existingByNumber.get(key);
    const flatPayload = {
      society_id: "s0",
      flat_number: f.flat_number,
      floor: f.floor,
      resident_name: f.resident_name,
      mobile: f.mobile,
      owner_email: f.owner_email,
      occupancy: f.occupancy,
      tenant_name: f.tenant_name ?? null,
      tenant_phone: f.tenant_phone ?? null,
      tenant_email: f.tenant_email ?? null,
      owner_pin: f.owner_pin ?? null,
      ...(!f.tenant_login_email ? { tenant_user_id: null } : {}),
      parking_slot: f.parking_slot,
      vehicle_type: f.vehicle_type,
      vehicle_numbers: f.vehicle_numbers || null,
      aadhaar_number: f.aadhaar_number,
      house_tax_number: `PTIN-S0-${f.flat_number}`,
      house_tax_cycle: "half-yearly",
      house_tax_amount: 3200,
      house_tax_due_date: soonDue,
      house_tax_remind_days: 15,
      house_tax_portal_url: "https://www.ghmc.gov.in",
      ...(f.flat_number === "103"
        ? {
            house_tax_paid_cycles: {
              [currentTaxKey]: { paid_on: today, amount: 3200, reference: `GHMC-S0-${f.flat_number}` },
            },
          }
        : {}),
      billing_start: currentMonth,
      updated_at: now,
    };

    let flatId: string;
    let residentUid = existing?.resident_user_id ?? null;

    if (existing) {
      flatId = existing.id;
      await updateDoc(doc(db, "flats", flatId), flatPayload);
    } else {
      const ref = await addDoc(collection(db, "flats"), {
        ...flatPayload,
        resident_user_id: null,
        created_at: now,
      });
      flatId = ref.id;
    }
    flatIdByNumber.set(f.flat_number, flatId);

    const ownerChanged = Boolean(
      existing && (existing.owner_email ?? "").trim().toLowerCase() !== f.owner_email.toLowerCase(),
    );
    if (!residentUid || ownerChanged) {
      try {
        const res = await createLogin({
          data: { flatId, email: f.owner_email, password: S0_DEMO_PASSWORD },
        });
        if (res.ok) {
          const updatedFlat = await getDoc(doc(db, "flats", flatId));
          const linkedUid = updatedFlat.data()?.["resident_user_id"];
          if (typeof linkedUid === "string" && linkedUid) {
            residentUid = linkedUid;
          }
        } else {
          errors.push(`Flat ${f.flat_number}: ${res.error ?? "login failed"}`);
        }
      } catch (err) {
        errors.push(`Flat ${f.flat_number}: ${err instanceof Error ? err.message : "login failed"}`);
      }
    }

    if (residentUid) {
      uidByNumber.set(f.flat_number, residentUid);
      loginsReady++;
      await Promise.all([
        setDoc(doc(db, "user_roles", residentUid), {
          user_id: residentUid,
          role: f.role,
          roles: [f.role],
          society_id: "s0",
          must_change_password: false,
          updated_at: now,
        }, { merge: true }),
        setDoc(doc(db, "profiles", residentUid), {
          user_id: residentUid,
          full_name: f.resident_name,
          email: f.owner_email,
          updated_at: now,
        }, { merge: true }),
      ]);
    }

    if (f.tenant_login_email && manageTenant) {
      try {
        const tres = await manageTenant({
          data: {
            flatId,
            action: "link",
            email: f.tenant_login_email,
            password: S0_DEMO_PASSWORD,
            mustChangePassword: false,
          },
        });
        if (!tres.ok) {
          errors.push(`Flat ${f.flat_number} tenant: ${tres.error ?? "login failed"}`);
        }
      } catch (err) {
        errors.push(`Flat ${f.flat_number} tenant: ${err instanceof Error ? err.message : "login failed"}`);
      }
    }
  }

  onProgress?.("Adding sample payments, expenses, announcements, complaints, and documents…");
  const paidDate = `${currentMonth}-05`;
  const writes: Promise<unknown>[] = [];

  for (const f of S0_DEMO_FLATS) {
    const flatId = flatIdByNumber.get(f.flat_number);
    if (!flatId || f.paymentState === "unpaid") continue;
    writes.push(
      setDoc(doc(db, "payments", `s0_demo_pay_${f.flat_number}`), {
        society_id: "s0",
        flat_id: flatId,
        amount: 1500,
        method: f.flat_number === "104" ? "cash" : "upi",
        status: f.paymentState,
        paid_on: paidDate,
        month_covered: currentMonth,
        reference: `UPI-S0-${f.flat_number}`,
        receipt_no: `NL-${currentMonth.replace("-", "")}-S0${f.flat_number}`,
        recorded_by: uidByNumber.get(f.flat_number) ?? adminUid,
        created_at: now,
        updated_at: now,
      }, { merge: true }),
    );
  }

  // Sample expenses
  writes.push(
    setDoc(doc(db, "expenses", "s0_demo_exp_1"), {
      society_id: "s0",
      expense_date: `${currentMonth}-03`,
      expense_month: currentMonth,
      category: "Security",
      description: "Monthly Security & Watchman Services",
      amount: 18000,
      paid_by: "Treasurer",
      method: "online",
      notes: "Demo monthly security agency payment",
      recorded_by: uidByNumber.get("103") ?? adminUid,
      created_at: now,
    }, { merge: true }),
    setDoc(doc(db, "expenses", "s0_demo_exp_2"), {
      society_id: "s0",
      expense_date: `${currentMonth}-06`,
      expense_month: currentMonth,
      category: "Lift & Maintenance",
      description: "Lift Monthly AMC Service",
      amount: 4500,
      paid_by: "Treasurer",
      method: "online",
      notes: "Routine elevator inspection & lubrication",
      recorded_by: uidByNumber.get("103") ?? adminUid,
      created_at: now,
    }, { merge: true }),
  );

  // Sample announcements
  writes.push(
    setDoc(doc(db, "societies", "s0", "announcements", "s0_demo_ann_1"), {
      society_id: "s0",
      title: "Monthly General Body Meeting (AGM)",
      body: "All flat owners are invited to attend the monthly society meeting this Sunday at 10:30 AM in the community hall to review maintenance and upcoming improvements.",
      category: "Meeting",
      audience: "all",
      published: true,
      created_by: uidByNumber.get("101") ?? adminUid,
      created_at: now,
      updated_at: now,
    }, { merge: true }),
    setDoc(doc(db, "societies", "s0", "announcements", "s0_demo_ann_2"), {
      society_id: "s0",
      title: "Overhead Water Tank Cleaning Schedule",
      body: "Water tank sanitization is scheduled for Saturday between 10:00 AM and 1:00 PM. Please store sufficient water in advance.",
      category: "Maintenance",
      audience: "all",
      published: true,
      created_by: uidByNumber.get("102") ?? adminUid,
      created_at: now,
      updated_at: now,
    }, { merge: true }),
    setDoc(doc(db, "societies", "s0", "announcements", "s0_demo_ann_3"), {
      society_id: "s0",
      title: "Welcome to SadanCloud Digital Portal",
      body: "You can now pay monthly maintenance, download instant receipts, track complaints, and view society notices directly from your phone.",
      category: "General",
      audience: "all",
      published: true,
      created_by: uidByNumber.get("101") ?? adminUid,
      created_at: now,
      updated_at: now,
    }, { merge: true }),
  );

  // Sample complaints & events
  const demoComplaints = [
    {
      id: "s0_demo_cmp_1",
      flat: "104",
      title: "Corridor LED light flickering on 1st Floor",
      description: "The corridor tube light outside Flat 104 has been flickering since last evening. Please ask the electrician to replace it.",
      category: "Electrical",
      status: "Submitted",
    },
    {
      id: "s0_demo_cmp_2",
      flat: "201",
      title: "Basement parking tap minor water leak",
      description: "Noticeable water dripping near parking slot P-201 tap. Needs a washer replacement to prevent water wastage.",
      category: "Plumbing",
      status: "In Progress",
    },
    {
      id: "s0_demo_cmp_3",
      flat: "203",
      title: "Lift door sensor slow to close",
      description: "Lift door on 2nd floor takes extra time to close. Reported to technician and adjusted cleanly.",
      category: "Lift",
      status: "Resolved",
    },
  ];
  for (const c of demoComplaints) {
    const flatId = flatIdByNumber.get(c.flat) ?? "";
    const ownerId = uidByNumber.get(c.flat) ?? adminUid;
    writes.push(
      setDoc(doc(db, "complaints", c.id), {
        society_id: "s0",
        flat_id: flatId,
        owner_id: ownerId,
        title: c.title,
        description: c.description,
        category: c.category,
        priority: "Normal",
        status: c.status,
        submitted_at: now,
        updated_at: now,
      }, { merge: true }),
      (async () => {
        const evRef = doc(db, "complaint_events", `${c.id}_ev`);
        const existingEv = await getDoc(evRef).catch(() => null);
        if (!existingEv?.exists()) {
          await setDoc(evRef, {
            society_id: "s0",
            complaint_id: c.id,
            event: "submitted",
            actor_id: ownerId,
            occurred_at: now,
            comment: null,
          });
        }
      })(),
    );
  }

  // Sample society documents
  const demoDocs = [
    { id: "s0_demo_doc_1", title: "SadanCloud Demo Society By-Laws", category: "Rules & By-Laws", vendor: "Managing Committee", file_name: "Society-By-Laws-2026.pdf" },
    { id: "s0_demo_doc_2", title: "Elevator Annual Maintenance Contract (AMC)", category: "AMC Contract", vendor: "Kone Elevators India", file_name: "Lift-AMC-2026-27.pdf" },
    { id: "s0_demo_doc_3", title: "Water Tank Sanitization & Quality Certificate", category: "Certificate", vendor: "AquaPure Services", file_name: "Water-Quality-Cert.pdf" },
  ];
  for (const d of demoDocs) {
    writes.push(
      setDoc(doc(db, "societies", "s0", "society_files", d.id), {
        society_id: "s0",
        title: d.title,
        category: d.category,
        vendor: d.vendor,
        valid_until: "2027-03-31",
        notes: "Sample demo document record",
        file_path: "https://sadan.cloud/sadancloud-logo.png",
        file_name: d.file_name,
        file_size: 48200,
        uploaded_by: uidByNumber.get("101") ?? adminUid,
        created_at: now,
      }, { merge: true }),
    );
  }

  // Sample emergency directory contacts
  const demoDirectory = [
    { id: "s0_demo_dir_1", role: "Watchman", name: "Raju (Main Gate)", phone: "9848000001", notes: "24/7 Main Gate Security" },
    { id: "s0_demo_dir_2", role: "Plumber", name: "Venkatesh Plumbing", phone: "9848000002", notes: "Available 8 AM – 8 PM" },
    { id: "s0_demo_dir_3", role: "Electrician", name: "Srinivas Electricals", phone: "9848000003", notes: "Emergency & routine repairs" },
  ];
  for (const e of demoDirectory) {
    writes.push(
      setDoc(doc(db, "societies", "s0", "society_directory", e.id), {
        society_id: "s0",
        role: e.role,
        name: e.name,
        phone: e.phone,
        notes: e.notes,
        created_at: now,
      }, { merge: true }),
    );
  }

  // Sample committee board (written to society_board/s0 which CommitteeBoard reads)
  writes.push(
    setDoc(doc(db, "society_board", "s0"), {
      society_id: "s0",
      association_name: "SadanCloud Demo Residents Welfare Association",
      registration_details: "Reg. No. S0-DEMO/2026",
      office_address: "Community Hall, Ground Floor, SadanCloud Demo",
      meeting_date: "2026-04-05",
      term: "2026–2028",
      members: [
        { name: "Santhosh Sharma", designation: "President", flat_id: flatIdByNumber.get("101") ?? "" },
        { name: "Priya Nair", designation: "Secretary", flat_id: flatIdByNumber.get("102") ?? "" },
        { name: "Suresh Reddy", designation: "Treasurer", flat_id: flatIdByNumber.get("103") ?? "" },
      ],
      updated_at: now,
    }, { merge: true }),
  );

  // Sample monthly financial report so View / PDF / CSV works immediately in S0
  const periodStart = `${currentMonth}-01`;
  const [ry = 2026, rm = 4] = currentMonth.split("-").map(Number);
  const nextMonthDate = new Date(Date.UTC(ry, rm, 1));
  const periodEnd = nextMonthDate.toISOString().slice(0, 10);
  const asOf = new Date(nextMonthDate.getTime() - 86_400_000).toISOString().slice(0, 10);
  writes.push(
    setDoc(doc(db, "societies", "s0", "financial_reports", "s0_demo_rep_monthly"), {
      society_id: "s0",
      period_type: "monthly",
      period_start: periodStart,
      period_end: periodEnd,
      status: "approved",
      prepared_by: uidByNumber.get("103") ?? adminUid,
      prepared_email: "flat103@s0demo.sadan.cloud",
      generated_at: now,
      submitted_at: now,
      secretary_reviewed_at: now,
      president_reviewed_at: now,
      approved_at: now,
      approved_by: uidByNumber.get("101") ?? adminUid,
      approved_email: "flat101@s0demo.sadan.cloud",
      snapshot: {
        periodStart,
        periodEnd,
        asOf,
        basis: "Cash receipts and approved expenses; maintenance dues tracked separately per flat.",
        openingOutstanding: 0,
        maintenanceBilled: 15000,
        maintenanceCollected: 9000,
        outstandingDues: 6000,
        otherReceipts: 0,
        totalIncome: 9000,
        totalExpenses: 22500,
        openingBalance: 100000,
        closingBalance: 86500,
        openingBalanceRecorded: true,
        openingAdvanceCredit: 0,
        closingAdvanceCredit: 0,
        expenseCategories: [
          { category: "Security", amount: 18000 },
          { category: "Lift & Maintenance", amount: 4500 },
        ],
        transactions: [
          { id: "s0_demo_pay_101", date: paidDate, kind: "Maintenance", flat: "101", amount: 1500, method: "upi", reference: "UPI-S0-101", description: "Maintenance — Flat 101 (Santhosh Sharma)", accounting_month: currentMonth },
          { id: "s0_demo_pay_102", date: paidDate, kind: "Maintenance", flat: "102", amount: 1500, method: "upi", reference: "UPI-S0-102", description: "Maintenance — Flat 102 (Priya Nair)", accounting_month: currentMonth },
          { id: "s0_demo_pay_103", date: paidDate, kind: "Maintenance", flat: "103", amount: 1500, method: "upi", reference: "UPI-S0-103", description: "Maintenance — Flat 103 (Suresh Reddy)", accounting_month: currentMonth },
          { id: "s0_demo_pay_104", date: paidDate, kind: "Maintenance", flat: "104", amount: 1500, method: "cash", reference: "UPI-S0-104", description: "Maintenance — Flat 104 (Anita Deshmukh)", accounting_month: currentMonth },
          { id: "s0_demo_pay_105", date: paidDate, kind: "Maintenance", flat: "105", amount: 1500, method: "upi", reference: "UPI-S0-105", description: "Maintenance — Flat 105 (Vikram Rao)", accounting_month: currentMonth },
          { id: "s0_demo_pay_201", date: paidDate, kind: "Maintenance", flat: "201", amount: 1500, method: "upi", reference: "UPI-S0-201", description: "Maintenance — Flat 201 (Lakshmi Prasad)", accounting_month: currentMonth },
          { id: "s0_demo_exp_1", date: `${currentMonth}-03`, kind: "Expense", flat: null, amount: 18000, method: "online", reference: null, description: "Monthly Security & Watchman Services (2 guards)", accounting_month: currentMonth },
          { id: "s0_demo_exp_2", date: `${currentMonth}-06`, kind: "Expense", flat: null, amount: 4500, method: "online", reference: null, description: "Lift Monthly AMC Service", accounting_month: currentMonth },
        ],
      },
    }, { merge: true }),
  );

  await Promise.all(writes);

  return { flatsReady: S0_DEMO_FLATS.length, loginsReady, errors };
}
