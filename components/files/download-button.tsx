"use client";

import { Download } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { downloadUrlAction } from "@/modules/files/actions";

export function DownloadButton({ clientId, fileId, name }: { clientId: string; fileId: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Download ${name}`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await downloadUrlAction(clientId, fileId);
            if (res.ok) window.location.assign(res.data);
            else setError(res.error);
          })
        }
      >
        <Download className="h-4 w-4" />
        {pending ? "Preparing…" : "Download"}
      </Button>
      {error && <span className="mt-1 max-w-[220px] text-right text-xs text-destructive">{error}</span>}
    </span>
  );
}
