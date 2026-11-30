import { Film } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { ReviewListRow } from "@/modules/meta-ads/service";

const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric" });

export function ReviewList({ rows, showClient, clientView }: { rows: ReviewListRow[]; showClient: boolean; clientView: boolean }) {
  if (rows.length === 0) {
    return (
      <EmptyState title={clientView ? "Nothing to review yet" : "No Meta ad reviews yet"}>
        {clientView ? "When Boldly shares ads with you, they'll appear here." : "Create one to build variants and send them for sign-off."}
      </EmptyState>
    );
  }
  return (
    <Card className="divide-y">
      {rows.map((r) => {
        const waiting = r.variantCount - r.approved - r.changes;
        return (
          <Link
            key={r.id}
            href={`/c/${r.clientSlug}/meta-ads/${r.id}`}
            className="flex items-center gap-4 px-4 py-3.5 transition hover:bg-brand-paper/50 focus-visible:bg-brand-paper/60 focus-visible:outline-none"
          >
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-brand-paper">
              {r.thumb &&
                (r.thumb.type === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.thumb.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <>
                    <video src={`${r.thumb.url}#t=0.5`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
                    <Film className="absolute bottom-1 right-1 h-3 w-3 text-white drop-shadow" />
                  </>
                ))}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-brand-ink">{r.title}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                {showClient && <span className="font-medium text-brand-sea">{r.clientName}</span>}
                <span>
                  {r.variantCount} variant{r.variantCount === 1 ? "" : "s"}
                </span>
                {r.approved > 0 && <span className="text-emerald-700">{r.approved} approved</span>}
                {r.changes > 0 && <span className="text-red-700">{r.changes} with changes</span>}
                {r.publishedAt && <span>Published {dateFmt.format(r.publishedAt)}</span>}
              </div>
            </div>
            <div className="w-40 text-right">
              {clientView ? (
                waiting > 0 ? <Badge variant="periwinkle">{waiting} to review</Badge> : <Badge variant="mint">Reviewed</Badge>
              ) : r.status === "draft" ? (
                <Badge variant="muted">Draft</Badge>
              ) : r.status === "archived" ? (
                <Badge variant="muted">Archived</Badge>
              ) : (
                <Badge variant="periwinkle">Published</Badge>
              )}
            </div>
          </Link>
        );
      })}
    </Card>
  );
}
