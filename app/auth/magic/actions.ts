"use server";

import { redirect } from "next/navigation";
import { provisionConfigFromEnv } from "@/lib/auth/access";
import { consumeToken } from "@/lib/auth/magic-link";
import { startSession } from "@/lib/auth/start-session";
import { getDb } from "@/lib/db/client";

const safeNext = (n: string) => (n.startsWith("/") && !n.startsWith("//") ? n : "/");

export async function redeemLinkAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const next = safeNext(String(formData.get("next") ?? "/"));
  const result = await consumeToken(getDb(), token, provisionConfigFromEnv());
  if (!result.ok) redirect(`/login?error=${encodeURIComponent(result.reason)}`);
  await startSession(result.userId, { firstSignIn: result.created });
  redirect(next);
}
