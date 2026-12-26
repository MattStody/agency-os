// Links two demo clients to the fictional Drive tree in lib/drive/demo.ts (DRIVE_DRIVER=memory).
// Northvale stays unlinked so the "link a folder" state can be seen.
import { DEMO_DRIVE } from "@/lib/drive/demo";
import type { Db } from "@/lib/db/types";
import { clientDriveFolders } from "@/modules/files/schema";
import { DEMO_IDS } from "./data";

export async function seedFiles(db: Db): Promise<{ inserted: boolean }> {
  const rows = [
    { clientId: DEMO_IDS.clients.harbourline, rootName: "Harbourline Dental Group", f: DEMO_DRIVE.harbourline },
    { clientId: DEMO_IDS.clients.escarpment, rootName: "Escarpment Brewing Co.", f: DEMO_DRIVE.escarpment },
  ];
  const res = await db
    .insert(clientDriveFolders)
    .values(
      rows.map((r) => ({
        clientId: r.clientId,
        rootName: r.rootName,
        rootFolderId: r.f.root,
        sharedFolderId: r.f.shared,
        inboxFolderId: r.f.inbox,
        approvedFolderId: r.f.approved,
        linkedBy: DEMO_IDS.users.admin,
      }))
    )
    .onConflictDoNothing()
    .returning({ id: clientDriveFolders.clientId });
  return { inserted: res.length > 0 };
}
