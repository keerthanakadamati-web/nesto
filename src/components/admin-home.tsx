import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Building2, LifeBuoy, BadgeCheck, ShieldCheck } from "lucide-react";
import { collection, doc, getCountFromServer, getDoc, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useSessionRole } from "@/lib/session";
import { PageHero } from "@/components/app-ui";
import { AdminFestivalPanel } from "@/components/admin-festival-panel";
import { SocietiesPage } from "@/components/societies-panel";
import { AdminFinancials } from "@/components/admin-financials";

export function AdminHome() {
  const { name } = useSessionRole();
  const [sum, setSum] = useState<{ societies: number; open: number } | null>(null);
  const [expires, setExpires] = useState<string | null>(null);
  const [licLoaded, setLicLoaded] = useState(false);
  useEffect(() => {
    const db = getFirebaseFirestore();
    Promise.all([
      getCountFromServer(collection(db, "societies")).then((s) => s.data().count).catch(() => 0),
      getCountFromServer(query(collection(db, "support_tickets"), where("status", "==", "open"))).then((s) => s.data().count).catch(() => 0),
    ]).then(([societies, open]) => setSum({ societies, open }));
    getDoc(doc(db, "society_license", "current"))
      .then((snap) => {
        const val = snap.exists() ? snap.data()["expires_on"] : null;
        setExpires(typeof val === "string" ? val : null);
      })
      .catch(() => setExpires(null))
      .finally(() => setLicLoaded(true));
  }, []);
  const days = expires ? Math.ceil((new Date(expires).getTime() - Date.now()) / 86400000) : null;
  const cards = [
    {
      label: "Societies",
      value: sum ? String(sum.societies) : "…",
      note: "Apartments using the app",
      icon: Building2,
      to: "/societies" as const,
      accent: "border-t-sky-500",
      iconClass: "bg-sky-50 text-sky-700",
    },
    {
      label: "Technical Support",
      value: sum ? String(sum.open) : "…",
      note: "Open requests",
      icon: LifeBuoy,
      to: "/support" as const,
      accent: "border-t-indigo-500",
      iconClass: "bg-indigo-50 text-indigo-700",
    },
    {
      label: "Website Renewal",
      value: !licLoaded ? "…" : days === null ? "Not set" : days < 0 ? "Expired" : `${days} days`,
      note: expires ? `Valid till ${expires}` : "Click to set renewal date",
      icon: BadgeCheck,
      to: "/license" as const,
      accent: days !== null && days <= 30 ? "border-t-amber-500" : "border-t-emerald-500",
      iconClass:
        days !== null && days <= 30
          ? "bg-amber-50 text-amber-700"
          : "bg-emerald-50 text-emerald-700",
    },
    {
      label: "24/7 Security",
      value: "Monitor",
      note: "Logins, uptime & AES encryption",
      icon: ShieldCheck,
      to: "/security" as const,
      accent: "border-t-rose-500",
      iconClass: "bg-rose-50 text-rose-700",
    },
  ];
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-3 py-4 sm:px-4 md:px-10 md:py-8">
      <PageHero
        eyebrow="PLATFORM ADMIN"
        title={`Admin Overview · ${name ?? "Admin"}`}
        subtitle="Manage client societies, app billing receipts, expenses, and website subscription renewals."
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 md:gap-4">
        {cards.map(({ label, value, note, icon: Icon, to, accent, iconClass }) => (
          <Link
            key={label}
            to={to}
            className={`rounded-2xl border border-slate-200/90 border-t-4 ${accent} bg-white p-4 shadow-sm transition-all hover:border-sky-300 hover:shadow-md sm:p-5`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
              <span className={`flex size-8 items-center justify-center rounded-xl ${iconClass}`}>
                <Icon className="size-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#13234a] sm:text-3xl">{value}</p>
            <p className="mt-0.5 text-xs text-slate-500">{note}</p>
          </Link>
        ))}
      </div>
      <AdminFestivalPanel />
      <AdminFinancials />
      <SocietiesPage embedded />
    </main>
  );
}
