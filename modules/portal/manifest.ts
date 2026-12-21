import { DoorOpen } from "lucide-react";
import type { ModuleManifest } from "../types";

export const portalModule: ModuleManifest = {
  id: "portal",
  name: "Client portal",
  description: "Invite client contacts to sign in and approve their own work. Each sees only their own company.",
  icon: DoorOpen,
  scope: "global",
  section: "admin",
  status: "live",
  requires: "portal.manage",
  order: 30,
};
