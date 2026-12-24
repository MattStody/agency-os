import Link from "next/link";
import { ReviewList } from "@/components/meta-ads/review-list";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { listReviews } from "@/modules/meta-ads/service";

export const metadata = { title: "Meta ad approvals" };

export default async function MetaAdsToolPage({ searchParams }: { searchParams: { archived?: string } }) {
  const access = await requirePermission("approvals.manage");
  const showArchived = searchParams.archived === "1";
  const rows = await listReviews(getDb(), access, { includeArchived: showArchived });
  return (
    <>
      <PageHeader
        eyebrow="Internal tools"
        title="Meta ad approvals"
        description="Every Meta ad review across clients. To start a new one, open the client and choose Meta ad approvals → New review."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={showArchived ? "?" : "?archived=1"}>{showArchived ? "Hide archived" : "Show archived"}</Link>
          </Button>
        }
      />
      <ReviewList rows={rows} showClient clientView={false} />
    </>
  );
}
