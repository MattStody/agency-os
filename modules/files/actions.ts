"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionState } from "@/lib/actions";
import { requireAccess } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { flushEmailsSoon } from "@/lib/notifications/deliver";
import * as svc from "./service";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const err = toActionError(e);
    return { ok: false, error: err.error ?? "Something went wrong." };
  }
}

export async function linkFolderAction(clientId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const res = await svc.linkFolder(getDb(), await requireAccess(), clientId, { folder: String(fd.get("folder") ?? "") });
    revalidatePath("/c/[client]", "layout");
    return { success: `Linked “${res.rootName}”. Its Shared with client, From client and Approved folders are ready.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function unlinkFolderAction(clientId: string): Promise<ActionState> {
  try {
    await svc.unlinkFolder(getDb(), await requireAccess(), clientId);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath("/c/[client]", "layout");
  return { success: "Unlinked." };
}

export async function downloadUrlAction(clientId: string, fileId: string) {
  return run(async () => svc.getDownloadUrl(getDb(), await requireAccess(), clientId, fileId));
}

export async function createUploadAction(clientId: string, file: svc.UploadRequest) {
  return run(async () => svc.createUpload(getDb(), await requireAccess(), clientId, file));
}

export async function finishUploadAction(clientId: string, input: svc.UploadRequest & { key: string }) {
  const res = await run(async () => svc.finishUpload(getDb(), await requireAccess(), clientId, input));
  if (res.ok) await flushEmailsSoon(getDb());
  revalidatePath("/c/[client]/files", "page");
  return res;
}

export async function browseForImportAction(clientId: string, folderId?: string) {
  return run(async () => svc.browseForImport(getDb(), await requireAccess(), clientId, folderId));
}

export async function stageForApprovalAction(clientId: string, itemId: string, fileId: string) {
  return run(async () => svc.stageForApproval(getDb(), await requireAccess(), clientId, itemId, fileId));
}

export async function stageForAdVariantAction(clientId: string, reviewId: string, variantId: string, fileId: string) {
  return run(async () => svc.stageForAdVariant(getDb(), await requireAccess(), clientId, reviewId, variantId, fileId));
}
