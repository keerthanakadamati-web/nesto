import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createRemoteJWKSet, jwtVerify } from "jose";

const FIREBASE_PROJECT_ID = import.meta.env["VITE_FIREBASE_PROJECT_ID"] || process.env["VITE_FIREBASE_PROJECT_ID"] || "nestin-dc3c1";
const FIREBASE_ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

export const requireFirebaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const request = getRequest();
    if (!request?.headers) {
      throw new Error("Unauthorized: No request headers available");
    }

    const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
    if (!match?.[1]) throw new Error("Unauthorized: A bearer token is required");
    const token = match[1];

    let claims;
    try {
      ({ payload: claims } = await jwtVerify(token, FIREBASE_JWKS, {
        audience: FIREBASE_PROJECT_ID,
        issuer: FIREBASE_ISSUER,
      }));
    } catch {
      throw new Error("Unauthorized: Invalid Firebase token");
    }

    if (typeof claims.sub !== "string" || !claims.sub) {
      throw new Error("Unauthorized: Invalid Firebase user ID");
    }

    return next({
      context: {
        userId: claims.sub,
        claims,
        firebaseToken: token,
      },
    });
  },
);
