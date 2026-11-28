import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Building2, LifeBuoy, BadgeCheck } from "lucide-react";
import { collection, doc, getCountFromServer, getDoc, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useSessionRole } from "@/lib/session";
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
    { label: "Societies", value: sum ? String(sum.societies) : "…", note: "Apartments using the app", icon: Building2, to: "/societies" as const },
    { label: "Technical Support", value: sum ? String(sum.open) : "…", note: "Open requests", icon: LifeBuoy, to: "/support" as const },
    { label: "Website Renewal", value: !licLoaded ? "…" : days === null ? "Not set" : days < 0 ? "Expired" : `${days} days`, note: expires ? `Valid till ${expires}` : "Click to set renewal date", icon: BadgeCheck, to: "/license" as const },
  ];
  return <main className="mx-auto max-w-6xl px-4 py-8 md:px-10">
    <p className="text-sm text-muted-foreground">Admin home</p>
    <h1 className="font-display text-2xl font-semibold sm:text-3xl">Welcome, {name ?? "Admin"}</h1>
    <div className="mt-6 grid gap-4 sm:grid-cols-3">
      {cards.map(({ label, value, note, icon: Icon, to }) => <Link key={label} to={to} className="rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:border-primary">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><Icon className="h-4 w-4 text-primary" />{label}</div>
        <p className="mt-2 text-3xl font-bold">{value}</p>
        <p className="text-sm text-muted-foreground">{note}</p>
      </Link>)}
    </div>
    <AdminFinancials />
    <SocietiesPage embedded />
  </main>;
}
