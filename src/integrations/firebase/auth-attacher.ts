import { createMiddleware } from "@tanstack/react-start";
import { getFirebaseIdToken } from "@/integrations/firebase/client";

export const attachFirebaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const token = await getFirebaseIdToken();
    return next({
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
);
