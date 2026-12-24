import { notFound } from "next/navigation";
import { ItemForm } from "@/components/approvals/item-form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { can } from "@/lib/permissions";
import { requireClient } from "@/lib/shell";
import { createItemAction } from "@/modules/approvals/actions";

export const metadata = { title: "New clip for approval" };

export default async function NewApprovalPage({ params }: { params: { client: string } }) {
  const { access, client } = await requireClient(params.client);
  if (!can(access, "approvals.manage")) notFound();
  return (
    <>
      <PageHeader
        eyebrow={`${client.name} · Clip approvals`}
        title="New clip"
        description="Save it as a draft, upload the video, then send it to the client. For Meta ads, use Meta ad approvals."
      />
      <Card>
        <CardContent className="pt-5">
          <ItemForm action={createItemAction.bind(null, client.id, client.slug)} submitLabel="Create draft" />
        </CardContent>
      </Card>
    </>
  );
}
