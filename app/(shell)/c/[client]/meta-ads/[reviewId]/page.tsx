import * as files from "@/modules/files/actions";
import { canImportFromDrive } from "@/modules/files/service";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/forms/action-button";
import { ClientReview } from "@/components/meta-ads/client-review";
import { MetaAdEditor } from "@/components/meta-ads/editor";
import { Badge } from "@/components/ui/badge";
import { getDb } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { requireClient } from "@/lib/shell";
import * as act from "@/modules/meta-ads/actions";
import { getClientView, getEditorData, type DecisionView } from "@/modules/meta-ads/service";

export const metadata = { title: "Meta ad review" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const serialize = (ds: DecisionView[]) => ds.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }));
const notFoundOn = (e: Error): never => {
  if (e.name === "NotFoundError" || e.name === "ForbiddenError") notFound();
  throw e;
};

export default async function MetaReviewPage({ params, searchParams }: { params: { client: string; reviewId: string }; searchParams: { view?: string } }) {
  const { access, client } = await requireClient(params.client);
  if (!can(access, "approvals.view") || !UUID.test(params.reviewId)) notFound();
  const db = getDb();
  const back = (
    <Link href={`/c/${client.slug}/meta-ads`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Meta ad approvals
    </Link>
  );

  // Clients (and staff choosing "Published version") get the published, client-facing view.
  if (!access.isInternal || searchParams.view === "published") {
    const d = await getClientView(db, access, client.id, params.reviewId).catch(notFoundOn);
    return (
      <>
        {back}
        {access.isInternal && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-4 py-2.5 text-sm">
            <span>This is exactly what {client.name} sees. Record decisions you received by email or phone here.</span>
            <Link href={`/c/${client.slug}/meta-ads/${params.reviewId}`} className="font-medium text-foreground underline">
              Back to editing
            </Link>
          </div>
        )}
        <ClientReview
          title={d.title}
          pageName={d.pageName}
          intro={d.intro}
          logoUrl={d.logoUrl}
          variants={d.variants}
          decisions={serialize(d.decisions)}
          updatedAt={d.publishedAt.toISOString()}
          mode={access.isInternal ? "staff" : "client"}
          approvers={d.approvers}
          decide={act.decideAction.bind(null, client.id, client.slug, params.reviewId)}
        />
      </>
    );
  }

  if (!can(access, "approvals.manage")) notFound();
  const d = await getEditorData(db, access, client.id, params.reviewId).catch(notFoundOn);
  const r = d.review;
  const b = <A extends unknown[], R>(fn: (cid: string, rid: string, ...a: A) => R) => fn.bind(null, client.id, r.id) as (...a: A) => R;
  const bs = <A extends unknown[], R>(fn: (cid: string, slug: string, rid: string, ...a: A) => R) =>
    fn.bind(null, client.id, client.slug, r.id) as (...a: A) => R;

  return (
    <>
      {back}
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-2 text-[13px] font-semibold text-primary">{client.name} · Meta ad approvals</p>
          <h1 className="text-[34px] font-bold leading-[1.15] tracking-[-0.02em] text-ink">{r.title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={r.status === "published" ? "pending" : "muted"}>
            {r.status === "published" ? "Published" : r.status === "archived" ? "Archived" : "Draft"}
          </Badge>
          <ActionButton
            variant="ghost"
            size="sm"
            action={act.archiveAction.bind(null, client.id, client.slug, r.id, r.status !== "archived")}
            confirm={r.status !== "archived" ? "Archive this review? The client will no longer see it." : undefined}
          >
            {r.status === "archived" ? "Restore" : "Archive"}
          </ActionButton>
        </div>
      </div>

      <MetaAdEditor
        clientName={client.name}
        reviewId={r.id}
        drive={
          (await canImportFromDrive(db, access, client.id))
            ? { browse: files.browseForImportAction.bind(null, client.id), stage: files.stageForAdVariantAction.bind(null, client.id, r.id) }
            : null
        }
        publishedHref={r.status === "published" ? `/c/${client.slug}/meta-ads/${r.id}?view=published` : null}
        initial={{
          title: r.title,
          pageName: r.pageName,
          intro: r.intro ?? "",
          logoUrl: d.logoUrl,
          status: r.status,
          publishedAt: r.publishedAt?.toISOString() ?? null,
          unpublished: d.unpublished,
          variants: d.variants,
          decisions: serialize(d.decisions),
          exportSettings: d.exportSettings,
        }}
        actions={{
          saveReview: b(act.saveReviewAction),
          saveVariant: b(act.saveVariantAction),
          addVariant: bs(act.addVariantAction),
          deleteVariant: bs(act.deleteVariantAction),
          createUpload: b(act.createUploadAction),
          setVariantMedia: bs(act.setVariantMediaAction),
          setLogo: bs(act.setLogoAction),
          publish: bs(act.publishAction),
          saveExportSettings: b(act.saveExportSettingsAction),
          exportBundle: b(act.exportBundleAction),
        }}
      />
    </>
  );
}
