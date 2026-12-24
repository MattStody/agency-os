"use client";

import { useFormState } from "react-dom";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/input";
import { initialActionState, type ActionState } from "@/lib/actions";

export function NewReviewForm({ action, pageName }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; pageName: string }) {
  const [state, formAction] = useFormState(action, initialActionState);
  return (
    <form action={formAction} className="space-y-5">
      <Field label="Review title (client sees this)" htmlFor="title" hint="e.g. Spring campaign — Round 1">
        <Input id="title" name="title" required autoFocus />
      </Field>
      <Field label="Page / account name" htmlFor="pageName" hint="As it appears on Facebook and Instagram.">
        <Input id="pageName" name="pageName" required defaultValue={pageName} />
      </Field>
      <div className="flex items-center gap-3">
        <SubmitButton>Create review</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
