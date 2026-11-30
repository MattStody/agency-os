import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewList } from "@/components/meta-ads/review-list";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { requireClient } from "@/lib/shell";
import { listReviews } from "@/modules/meta-ads/service";

export const metadata = { title: "Meta ad approvals" };

export default async function ClientMetaAdsPage({ params, searchParams }: { params: { client: string }; searchParams: { archived?: string } }) {
  const { access, client } = await requireClient(params.client);
  if (!can(access, "approvals.view")) notFound();
  const showArchived = access.isInternal && searchParams.archived === "1";
  const rows = await listReviews(getDb(), access, { clientId: client.id, includeArchived: showArchived });
  return (
    <>
      <PageHeader
        eyebrow={client.name}
        title="Meta ad approvals"
        description={
          access.isInternal
            ? "Ad variants with live Facebook, Instagram and Stories previews, signed off by the client variant by variant."
            : "Review the ads Boldly has prepared. Approve each variant, or tell us what to change."
        }
        actions={
          access.isInternal && (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href={showArchived ? "?" : "?archived=1"}>{showArchived ? "Hide archived" : "Show archived"}</Link>
              </Button>
              {can(access, "approvals.manage") && (
                <Button asChild>
                  <Link href={`/c/${client.slug}/meta-ads/new`}>New review</Link>
                </Button>
              )}
            </>
          )
        }
      />
      <ReviewList rows={rows} showClient={false} clientView={!access.isInternal} />
    </>
  );
}
