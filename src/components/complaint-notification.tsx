import { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { ActionNotificationCard } from "@/components/approval-notification";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useSessionRole } from "@/lib/session";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";

export function ComplaintNotification() {
  const { role, userId } = useSessionRole();
  const activeSlug = useActiveSocietySlug();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!userId || role === "treasurer") return;
    let active = true;
    const refresh = async () => {
      try {
        const db = getFirebaseFirestore();
        const snap = await getDocs(query(collection(db, "complaint_notifications"), where("user_id", "==", userId)));
        const unread = snap.docs.filter((d) => !d.data()["read_at"]).length;
        if (active) setCount(unread);
      } catch {
        if (active) setCount(0);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("complaints-changed", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("complaints-changed", refresh); };
  }, [role, userId]);
  if (!count || role === "treasurer") return null;
  return (
    <div className="mx-auto w-full max-w-6xl px-3 pt-3 md:px-10 md:pt-4">
      <ActionNotificationCard
        to={societyPath("/complaints", activeSlug)}
        title="Complaint Update"
        detail={`${count} new complaint ${count === 1 ? "update" : "updates"}`}
        ctaLabel="View →"
        count={count}
        icon={MessageSquare}
        accentClass="border-l-sky-500"
      />
    </div>
  );
}