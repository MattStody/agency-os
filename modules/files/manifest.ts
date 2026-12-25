import { FolderOpen } from "lucide-react";
import type { ModuleManifest } from "../types";

export const filesModule: ModuleManifest = {
  id: "files",
  name: "Files",
  description: "The client's Google Drive folder: shared files, client uploads and approved finals.",
  icon: FolderOpen,
  scope: "client",
  section: "workspace",
  status: "live",
  requires: "files.view",
  order: 15,
};
