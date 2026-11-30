import { notFound } from "next/navigation";
import { NewReviewForm } from "@/components/meta-ads/new-review-form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { can } from "@/lib/permissions";
import { requireClient } from "@/lib/shell";
import { createReviewAction } from "@/modules/meta-ads/actions";

export const metadata = { title: "New Meta ad review" };

export default async function NewMetaReviewPage({ params }: { params: { client: string } }) {
  const { access, client } = await requireClient(params.client);
  if (!can(access, "approvals.manage")) notFound();
  return (
    <>
      <PageHeader eyebrow={`${client.name} · Meta ad approvals`} title="New review" description="You'll add the variants and creatives next." />
      <Card className="max-w-xl">
        <CardContent className="pt-6">
          <NewReviewForm action={createReviewAction.bind(null, client.id, client.slug)} pageName={client.name} />
        </CardContent>
      </Card>
    </>
  );
}
