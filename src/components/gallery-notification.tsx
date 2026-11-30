import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";

export function GalleryNotification() {
  const { role, societyId } = useSessionRole(); const [threshold, setThreshold] = useState(0);
  useEffect(() => {
    if ((role !== "president" && role !== "secretary") || !societyId) return;
    let active = true;
    const refresh = async () => {
      try {
        const snap = await getDocs(query(collection(getFirebaseFirestore(), "gallery_notifications"), where("society_id", "==", societyId)));
        const max = snap.docs
          .filter((d) => !d.data()["read_at"] && belongsToSociety(d.data()["society_id"], societyId))
          .reduce((m, d) => Math.max(m, Number(d.data()["threshold"] ?? 0)), 0);
        if (active) setThreshold(max);
      } catch {
        if (active) setThreshold(0);
      }
    };
    void refresh(); const timer = window.setInterval(refresh, 30000); window.addEventListener("gallery-changed", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("gallery-changed", refresh); };
  }, [role, societyId]);
  if (!threshold || (role !== "president" && role !== "secretary")) return null;
  return <Link to="/storage" className="flex items-center gap-3 border-b border-border bg-accent px-5 py-3 text-sm text-accent-foreground"><Bell className="size-4 shrink-0" /><span>Gallery storage has reached {threshold}% of the application budget.</span></Link>;
}