import { createAuthClient } from "better-auth/react";

/** Same-origin auth client: core serves better-auth at `/api/auth/*`. */
export const authClient = createAuthClient({
  baseURL: typeof window === "undefined" ? undefined : window.location.origin,
});
