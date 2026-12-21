import { CheckCircle2, Inbox } from "lucide-react";
import type { ModuleManifest } from "../types";

/** Per-client approvals, under the client switcher. */
export const approvalsModule: ModuleManifest = {
  id: "approvals",
  name: "Clip approvals",
  description: "Client sign-off on video clips and reels, with timecoded comments and versions.",
  icon: CheckCircle2,
  scope: "client",
  section: "workspace",
  status: "live",
  requires: "approvals.view",
  order: 10,
};

/** Boldly's cross-client view of everything awaiting a decision. */
export const approvalsQueueModule: ModuleManifest = {
  id: "approvals-queue",
  name: "Clip approvals",
  description: "Every open clip and reel approval across all clients.",
  icon: Inbox,
  scope: "global",
  section: "tools",
  status: "live",
  requires: "approvals.manage",
  path: "tools/approvals",
  order: 0,
};
