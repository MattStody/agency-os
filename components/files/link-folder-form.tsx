"use client";

import { useFormState } from "react-dom";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/input";
import { initialActionState, type ActionState } from "@/lib/actions";

export function LinkFolderForm({
  action,
  current,
  primary = false,
}: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  current?: string | null;
  primary?: boolean;
}) {
  const [state, formAction] = useFormState(action, initialActionState);
  return (
    <form action={formAction} className="space-y-3">
      <Field
        label={current ? "Link a different folder" : "Google Drive folder link"}
        htmlFor="drive-folder"
        hint="Open the client's folder in the Boldly Shared Drive and copy the link from the address bar."
      >
        <Input id="drive-folder" name="folder" required placeholder="https://drive.google.com/drive/folders/…" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="sm" variant={primary ? "default" : "outline"} pendingLabel="Linking…">
          {current ? "Change folder" : "Link folder"}
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
