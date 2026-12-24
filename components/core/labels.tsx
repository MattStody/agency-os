import { Badge } from "@/components/ui/badge";
import type { ClientStatus } from "@/lib/db/schema";

const STATUS: Record<ClientStatus, { label: string; variant: "status" | "muted" | "warn" | "violet" }> = {
  active: { label: "Active", variant: "status" },
  prospect: { label: "Prospect", variant: "violet" },
  paused: { label: "Paused", variant: "warn" },
  archived: { label: "Archived", variant: "muted" },
};

export function StatusBadge({ status }: { status: ClientStatus }) {
  const s = STATUS[status];
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export { CHANNEL_LABELS } from "@/modules/core/validation";
