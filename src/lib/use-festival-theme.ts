import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import {
  DEFAULT_FESTIVAL_CONFIG,
  normalizeFestivalConfig,
  resolveActiveFestival,
  type ActiveFestivalTheme,
  type FestivalConfig,
} from "@/lib/festival-theme";
import { useSessionRole } from "@/lib/session";

export const FESTIVAL_THEME_EVENT = "festival-theme-changed";

export function useFestivalTheme(): {
  config: FestivalConfig;
  activeFestival: ActiveFestivalTheme | null;
  loading: boolean;
} {
  const { userId, loading: sessionLoading } = useSessionRole();
  const [config, setConfig] = useState<FestivalConfig>(DEFAULT_FESTIVAL_CONFIG);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (sessionLoading) return;
    if (!userId) {
      setConfig(DEFAULT_FESTIVAL_CONFIG);
      setLoading(false);
      return;
    }

    let active = true;
    const load = () => {
      const db = getFirebaseFirestore();
      getDoc(doc(db, "society_license", "festival"))
        .then((snap) => {
          if (!active) return;
          setConfig(
            snap.exists()
              ? normalizeFestivalConfig(snap.data() as Record<string, unknown>)
              : { ...DEFAULT_FESTIVAL_CONFIG },
          );
        })
        .catch(() => {
          if (active) setConfig({ ...DEFAULT_FESTIVAL_CONFIG });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    load();
    window.addEventListener(FESTIVAL_THEME_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(FESTIVAL_THEME_EVENT, load);
    };
  }, [sessionLoading, userId]);

  const activeFestival = loading ? null : resolveActiveFestival(config);
  return { config, activeFestival, loading };
}
