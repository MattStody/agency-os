import { Megaphone } from "lucide-react";
import type { ModuleManifest } from "../types";

/** Per-client Meta ad reviews, under the client switcher. */
export const metaAdsModule: ModuleManifest = {
  id: "meta-ads",
  name: "Meta ad approvals",
  description: "Build Meta ad variants with live FB/IG/Stories previews, get client sign-off per variant, export to Ads Manager.",
  icon: Megaphone,
  scope: "client",
  section: "workspace",
  status: "live",
  requires: "approvals.view",
  order: 5,
};

/** Boldly's list of every Meta ad review across clients. */
export const metaAdsToolModule: ModuleManifest = {
  id: "meta-ads-tool",
  name: "Meta ad approvals",
  description: "Every Meta ad review across all clients.",
  icon: Megaphone,
  scope: "global",
  section: "tools",
  status: "live",
  requires: "approvals.manage",
  path: "tools/meta-ads",
  order: 1,
};
