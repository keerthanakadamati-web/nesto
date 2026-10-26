import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { primaryRole, type Role } from "@/lib/permissions";
export type { Role } from "@/lib/permissions";

export function useSessionRole() {
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [role, setRole] = useState<Role>(null);
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      if (!active) return;
      setUserId(session?.user?.id ?? null);
      setEmail(session?.user?.email ?? null);
      if (session?.user) {
        const { data: roles } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", session.user.id);
        if (!active) return;
        setRole(primaryRole(roles ?? []));
      } else {
        setRole(null);
      }
      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, []);

  return { loading, userId, email, role };
}

export async function signOutEverything() {
  await supabase.auth.signOut();
}
