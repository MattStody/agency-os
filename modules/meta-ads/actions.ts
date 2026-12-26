"use server";

// Thin server actions for Meta Ad Approvals.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { toActionError, type ActionState } from "@/lib/actions";
import { requireAccess } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { flushEmailsSoon } from "@/lib/notifications/deliver";
import { flushDeliveriesSoon } from "@/modules/files/delivery";
import type { UploadTarget } from "@/lib/storage/types";
import type { MetaExportSettings } from "./meta";
import * as svc from "./service";
import type { DecisionInput, RegisterMediaInput, UploadInput, VariantPatch } from "./validation";

type Result<T = undefined> = ({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return { ok: false, error: toActionError(e).error ?? "Something went wrong." };
  }
}

function revalidate(slug: string, reviewId?: string) {
  revalidatePath(`/c/${slug}/meta-ads`);
  if (reviewId) revalidatePath(`/c/${slug}/meta-ads/${reviewId}`);
  revalidatePath("/tools/meta-ads");
}

export async function createReviewAction(clientId: string, slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  let id: string;
  try {
    const access = await requireAccess();
    const r = await svc.createReview(getDb(), access, clientId, {
      title: String(fd.get("title") ?? ""),
      pageName: String(fd.get("pageName") ?? ""),
    });
    id = r.id;
  } catch (e) {
    return toActionError(e);
  }
  revalidate(slug);
  redirect(`/c/${slug}/meta-ads/${id}`);
}

export async function saveReviewAction(clientId: string, reviewId: string, input: { title: string; pageName: string; intro: string }) {
  return run(async () => svc.updateReview(getDb(), await requireAccess(), clientId, reviewId, input));
}

export async function saveVariantAction(clientId: string, reviewId: string, variantId: string, patch: VariantPatch) {
  return run(async () => {
    await svc.updateVariant(getDb(), await requireAccess(), clientId, reviewId, variantId, patch);
  });
}

export async function addVariantAction(clientId: string, slug: string, reviewId: string, duplicateOf?: string) {
  const res = await run(async () => (await svc.addVariant(getDb(), await requireAccess(), clientId, reviewId, { duplicateOf })).id);
  revalidate(slug, reviewId);
  return res;
}

export async function deleteVariantAction(clientId: string, slug: string, reviewId: string, variantId: string) {
  const res = await run(async () => svc.deleteVariant(getDb(), await requireAccess(), clientId, reviewId, variantId));
  revalidate(slug, reviewId);
  return res;
}

export async function createUploadAction(
  clientId: string,
  reviewId: string,
  slot: string,
  file: UploadInput
): Promise<{ ok: true; data: { key: string; target: UploadTarget } } | { ok: false; error: string }> {
  return run(async () => svc.createMediaUpload(getDb(), await requireAccess(), clientId, reviewId, slot, file));
}

export async function setVariantMediaAction(clientId: string, slug: string, reviewId: string, variantId: string, input: RegisterMediaInput) {
  const res = await run(async () => {
    await svc.setVariantMedia(getDb(), await requireAccess(), clientId, reviewId, variantId, input);
  });
  revalidate(slug, reviewId);
  return res;
}

export async function setLogoAction(clientId: string, slug: string, reviewId: string, input: RegisterMediaInput) {
  const res = await run(async () => svc.setLogo(getDb(), await requireAccess(), clientId, reviewId, input));
  revalidate(slug, reviewId);
  return res;
}

export async function publishAction(clientId: string, slug: string, reviewId: string) {
  const res = await run(async () => svc.publishReview(getDb(), await requireAccess(), clientId, reviewId));
  if (res.ok) await flushEmailsSoon(getDb());
  revalidate(slug, reviewId);
  return res;
}

export async function archiveAction(clientId: string, slug: string, reviewId: string, archived: boolean): Promise<ActionState> {
  const res = await run(async () => svc.setReviewArchived(getDb(), await requireAccess(), clientId, reviewId, archived));
  revalidate(slug, reviewId);
  return res.ok ? {} : { error: res.error };
}

export async function decideAction(clientId: string, slug: string, reviewId: string, variantId: string, input: DecisionInput) {
  const res = await run(async () => svc.decideVariant(getDb(), await requireAccess(), clientId, reviewId, variantId, input));
  if (res.ok) {
    await flushEmailsSoon(getDb());
    await flushDeliveriesSoon(getDb());
  }
  revalidate(slug, reviewId);
  return res;
}

export async function saveExportSettingsAction(clientId: string, reviewId: string, input: Partial<MetaExportSettings>) {
  return run(async () => svc.updateExportSettings(getDb(), await requireAccess(), clientId, reviewId, input));
}

export async function exportBundleAction(clientId: string, reviewId: string) {
  return run(async () => svc.getExportBundle(getDb(), await requireAccess(), clientId, reviewId));
}

export type { Result };
