import { Link, useLocation } from "@tanstack/react-router";
import { Landmark, CreditCard, Receipt } from "lucide-react";
import { societyPath, stripSocietySlug, useActiveSocietySlug } from "@/lib/society-url";

const TABS = [
  { to: "/fund", label: "Fund & Balance", hint: "How much money the society has", icon: Landmark },
  { to: "/payments", label: "Money In", hint: "Maintenance collected from flats", icon: CreditCard },
  { to: "/expenses", label: "Money Out", hint: "Bills and spending", icon: Receipt },
] as const;

export const FINANCE_PATHS: readonly string[] = TABS.map((t) => t.to);

export function FinanceTabs() {
  const activeSlug = useActiveSocietySlug();
  const { pathname: rawPathname } = useLocation();
  const pathname = stripSocietySlug(rawPathname, activeSlug);
  if (!FINANCE_PATHS.includes(pathname)) return null;
  return (
    <div className="mx-auto w-full max-w-6xl px-3 pt-4 md:px-10 md:pt-6">
      <nav aria-label="Finances" className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-sm">
        {TABS.map(({ to, label, hint, icon: Icon }) => {
          const active = pathname === to;
          return (
            <Link key={to} to={societyPath(to, activeSlug) as never} aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-center transition-colors sm:flex-row sm:gap-3 sm:px-3 sm:text-left ${active ? "bg-[#13234a] text-white shadow-sm" : "text-slate-600 hover:bg-slate-50 hover:text-[#13234a]"}`}>
              <Icon className={`size-4 shrink-0 sm:size-5 ${active ? "text-sky-300" : "text-slate-500"}`} />
              <span className="min-w-0"><span className="block text-xs font-bold sm:text-sm">{label}</span><span className={`hidden text-xs sm:block ${active ? "text-sky-100/80" : "text-slate-500"}`}>{hint}</span></span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
