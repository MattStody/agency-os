import "server-only";
import { cookies } from "next/headers";
import { logActivity } from "@/lib/activity";
import { getDb } from "@/lib/db/client";
import { withAccess } from "@/lib/db/scoped";
import { loadAccess } from "./access";
import { SESSION_COOKIE } from "./constants";
import { createSessionToken, SESSION_MAX_AGE_MS } from "./session-token";

/** Sets the signed session cookie after a successful email-link sign-in. */
export async function startSession(userId: string, opts: { firstSignIn?: boolean } = {}) {
  cookies().set(SESSION_COOKIE, createSessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS / 1000,
  });
  if (opts.firstSignIn) {
    const db = getDb();
    const access = await loadAccess(db, userId);
    if (access?.isInternal) {
      await withAccess(db, access, (tx) =>
        logActivity(tx, access, {
          clientId: null,
          module: "core",
          action: "team.joined",
          entityType: "user",
          entityId: userId,
          summary: `${access.name ?? access.email} signed in for the first time`,
        })
      );
    }
  }
}
