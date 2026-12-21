"use client";

import { useEffect, useRef } from "react";
import { useFormState } from "react-dom";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/input";
import { initialActionState, type ActionState } from "@/lib/actions";

export function PortalInviteForm({
  action,
  clients,
}: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  clients: { id: string; name: string }[];
}) {
  const [state, formAction] = useFormState(action, initialActionState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.success) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={formAction} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Client" htmlFor="p-client">
          <Select id="p-client" name="clientId" required defaultValue="">
            <option value="" disabled>
              Choose a client…
            </option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Email" htmlFor="p-email">
          <Input id="p-email" name="email" type="email" required />
        </Field>
        <Field label="Name" htmlFor="p-name">
          <Input id="p-name" name="name" />
        </Field>
        <Field label="Title" htmlFor="p-title">
          <Input id="p-title" name="title" placeholder="e.g. Marketing Director" />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton pendingLabel="Sending…">Send invite</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
