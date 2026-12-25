"use client";

import { useRouter } from "next/navigation";
import type { ActionState } from "@/lib/actions";
import { browseForImportAction, stageForApprovalAction } from "@/modules/files/actions";
import type { RegisterAssetInput } from "@/modules/approvals/validation";
import { DrivePicker } from "./drive-picker";

/** "Add from Drive" for a Clip approval's draft version. */
export function ApprovalDrivePicker({
  clientId,
  itemId,
  register,
}: {
  clientId: string;
  itemId: string;
  register: (input: RegisterAssetInput) => Promise<ActionState>;
}) {
  const router = useRouter();
  return (
    <DrivePicker
      browse={(folderId) => browseForImportAction(clientId, folderId)}
      stage={(fileId) => stageForApprovalAction(clientId, itemId, fileId)}
      register={async (f, m) => {
        const res = await register({
          key: f.key,
          name: f.name,
          type: f.type,
          size: f.size,
          width: m.w ? Math.round(m.w) : null,
          height: m.h ? Math.round(m.h) : null,
          durationS: m.dur ?? null,
        });
        if (res.error) return res.error;
        router.refresh();
        return null;
      }}
    />
  );
}
