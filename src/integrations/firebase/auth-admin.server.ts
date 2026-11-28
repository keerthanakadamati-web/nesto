type FirebaseAccountOperation =
  | { action: "create"; uid: string; email: string; password: string }
  | { action: "update"; uid: string; email?: string; password?: string }
  | { action: "rollback"; uid: string }
  | { action: "lookup"; email: string }
  | { action: "lookup"; uid: string };

export type FirebaseLookupUser = {
  uid: string;
  email: string | null;
};

const ENDPOINT =
  "https://us-central1-nestin-dc3c1.cloudfunctions.net/manageFirebaseAuthUser";

export async function manageFirebaseAuthUser(
  token: string | undefined,
  operation: FirebaseAccountOperation,
): Promise<{ created?: boolean; user?: FirebaseLookupUser | null }> {
  if (!token) {
    throw new Error("A valid Firebase session token is required.");
  }
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(operation),
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 204) return {};
  const text = await response.text();
  let result: unknown = null;
  if (text) {
    try {
      result = JSON.parse(text);
    } catch {
      if (!response.ok) throw new Error(`Firebase account operation failed (${response.status}).`);
      throw new Error("Invalid response from Firebase account service.");
    }
  }
  if (!response.ok) {
    const message =
      result &&
      typeof result === "object" &&
      "error" in result &&
      typeof result.error === "string"
        ? result.error
        : "Firebase account operation failed.";
    throw new Error(message);
  }
  if (
    operation.action === "create" &&
    result &&
    typeof result === "object" &&
    "created" in result &&
    typeof result.created === "boolean"
  ) {
    return { created: result.created };
  }
  if (operation.action === "lookup" && result && typeof result === "object" && "user" in result) {
    const user = result.user;
    if (user === null) return { user: null };
    if (
      user &&
      typeof user === "object" &&
      "uid" in user &&
      typeof user.uid === "string"
    ) {
      return {
        user: {
          uid: user.uid,
          email: "email" in user && typeof user.email === "string" ? user.email : null,
        },
      };
    }
  }
  return {};
}

export async function lookupFirebaseAuthUser(
  token: string | undefined,
  query: { email: string } | { uid: string },
): Promise<FirebaseLookupUser | null> {
  const result = await manageFirebaseAuthUser(token, { action: "lookup", ...query });
  return result.user ?? null;
}
