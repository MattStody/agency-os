"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionState } from "@/lib/actions";
import { requireAccess } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { inviteClientUser, removeClientUser } from "./service";

function revalidate() {
  revalidatePath("/admin/portal");
  revalidatePath("/c/[client]/settings", "page");
}

export async function inviteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const access = await requireAccess();
    const email = String(fd.get("email") ?? "");
    const res = await inviteClientUser(getDb(), access, String(fd.get("clientId") ?? ""), {
      email,
      name: String(fd.get("name") ?? "") || undefined,
      title: String(fd.get("title") ?? "") || undefined,
    });
    revalidate();
    return { success: res.alreadyHadAccess ? `Invite re-sent to ${email.trim().toLowerCase()}.` : `Invite sent to ${email.trim().toLowerCase()}.` };
  } catch (e) {
    return toActionError(e);
  }
}

/** One-click invite for an existing client contact (client settings). */
export async function inviteContactAction(clientId: string, email: string, name: string, title: string | null): Promise<ActionState> {
  try {
    const access = await requireAccess();
    const res = await inviteClientUser(getDb(), access, clientId, { email, name, title: title ?? undefined });
    revalidate();
    return { success: res.alreadyHadAccess ? "Invite re-sent." : "Invite sent." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function resendInviteAction(clientId: string, email: string): Promise<ActionState> {
  try {
    const access = await requireAccess();
    await inviteClientUser(getDb(), access, clientId, { email });
    revalidate();
    return { success: "Invite re-sent." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function removeAccessAction(clientId: string, userId: string): Promise<ActionState> {
  try {
    const access = await requireAccess();
    await removeClientUser(getDb(), access, clientId, userId);
    revalidate();
    return {};
  } catch (e) {
    return toActionError(e);
  }
}
