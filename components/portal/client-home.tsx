import { ArrowUpRight, Clapperboard, Megaphone } from "lucide-react";
import Link from "next/link";
import { PageHeader, SectionTitle } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getDb } from "@/lib/db/client";
import type { Access } from "@/lib/permissions";
import type { Client } from "@/lib/db/schema";
import { listQueue } from "@/modules/approvals/service";
import { listReviews } from "@/modules/meta-ads/service";

interface Row {
  href: string;
  kind: "ads" | "clip";
  title: string;
  detail: string;
  thumb: { type: "image" | "video"; url: string } | null;
}

/** What a client user sees first: what's waiting for them, then what's done. */
export async function ClientHome({ access, client }: { access: Access; client: Client }) {
  const db = getDb();
  const [reviews, clips] = await Promise.all([
    listReviews(db, access, { clientId: client.id }),
    listQueue(db, access, { clientId: client.id, statuses: ["pending", "approved", "changes_requested"] }),
  ]);

  const waiting: Row[] = [
    ...reviews
      .filter((r) => r.variantCount - r.approved - r.changes > 0)
      .map((r) => {
        const n = r.variantCount - r.approved - r.changes;
        return {
          href: `/c/${client.slug}/meta-ads/${r.id}`,
          kind: "ads" as const,
          title: r.title,
          detail: `Meta ads · ${n} of ${r.variantCount} variant${r.variantCount === 1 ? "" : "s"} to review`,
          thumb: r.thumb,
        };
      }),
    ...clips
      .filter((c) => c.status === "pending")
      .map((c) => ({
        href: `/c/${client.slug}/approvals/${c.id}`,
        kind: "clip" as const,
        title: c.title,
        detail: `Video · version ${c.versionNo ?? 1}${c.dueAt ? ` · needed by ${new Date(`${c.dueAt}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}` : ""}`,
        thumb: c.thumb ? { type: c.thumb.kind, url: c.thumb.url } : null,
      })),
  ];
  const done: Row[] = [
    ...reviews
      .filter((r) => r.variantCount > 0 && r.variantCount - r.approved - r.changes === 0)
      .map((r) => ({
        href: `/c/${client.slug}/meta-ads/${r.id}`,
        kind: "ads" as const,
        title: r.title,
        detail: `Meta ads · ${r.approved} approved${r.changes ? ` · ${r.changes} with changes` : ""}`,
        thumb: r.thumb,
      })),
    ...clips
      .filter((c) => c.status !== "pending")
      .map((c) => ({
        href: `/c/${client.slug}/approvals/${c.id}`,
        kind: "clip" as const,
        title: c.title,
        detail: c.status === "approved" ? "Video · approved" : "Video · Boldly is making your changes",
        thumb: c.thumb ? { type: c.thumb.kind, url: c.thumb.url } : null,
      })),
  ].slice(0, 6);

  const first = access.name?.split(" ")[0];
  return (
    <>
      <PageHeader
        eyebrow={client.name}
        title={`Welcome${first ? `, ${first}` : ""}.`}
        description={
          waiting.length
            ? `${waiting.length} item${waiting.length === 1 ? " is" : "s are"} waiting for your review.`
            : "You're all caught up. We'll email you when there's something new to review."
        }
      />
      {waiting.length > 0 && (
        <section className="mb-10">
          <SectionTitle>Waiting for your review</SectionTitle>
          <RowList rows={waiting} cta />
        </section>
      )}
      {done.length > 0 && (
        <section>
          <SectionTitle>Recently reviewed</SectionTitle>
          <RowList rows={done} />
        </section>
      )}
    </>
  );
}

function RowList({ rows, cta }: { rows: Row[]; cta?: boolean }) {
  return (
    <Card className="divide-y">
      {rows.map((r) => {
        const Icon = r.kind === "ads" ? Megaphone : Clapperboard;
        return (
          <Link key={r.href} href={r.href} className="group flex items-center gap-4 px-4 py-3.5 transition hover:bg-brand-paper/50">
            <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-md bg-brand-paper text-brand-sea">
              {r.thumb ? (
                r.thumb.type === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.thumb.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <video src={`${r.thumb.url}#t=0.5`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
                )
              ) : (
                <Icon className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-brand-ink">{r.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{r.detail}</p>
            </div>
            {cta ? (
              <Badge variant="periwinkle" className="shrink-0">
                Review
              </Badge>
            ) : (
              <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-brand-ink" />
            )}
          </Link>
        );
      })}
    </Card>
  );
}
