import Link from "next/link";
import { PortalInviteForm } from "@/components/portal/invite-form";
import { ActionButton } from "@/components/forms/action-button";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { inviteAction, removeAccessAction, resendInviteAction } from "@/modules/portal/actions";
import { clientsForInvite, listPortalUsers } from "@/modules/portal/service";

export const metadata = { title: "Client portal" };

const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", dateStyle: "medium" });

export default async function PortalAdminPage() {
  const access = await requirePermission("portal.manage");
  const db = getDb();
  const [people, clients] = await Promise.all([listPortalUsers(db, access), clientsForInvite(db, access)]);

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Client portal"
        description="Client contacts who can sign in to review and approve their own work. Each person only ever sees the clients listed against them."
      />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Invite someone</CardTitle>
            <CardDescription>
              They get an email with a sign-in link (valid 7 days). After that they sign in with their email any time — no password.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PortalInviteForm action={inviteAction} clients={clients} />
          </CardContent>
        </Card>

        {people.length === 0 ? (
          <EmptyState title="No client users yet">Invite a client contact above, or from a client&rsquo;s settings page.</EmptyState>
        ) : (
          <Card>
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Person</TH>
                  <TH>Client</TH>
                  <TH className="hidden md:table-cell">Status</TH>
                  <TH className="text-right">Access</TH>
                </TR>
              </THead>
              <TBody>
                {people.map((p) => (
                  <TR key={`${p.userId}:${p.clientId}`}>
                    <TD>
                      <p className="font-medium text-brand-ink">{p.name ?? p.email}</p>
                      <p className="text-xs text-muted-foreground">{[p.title, p.name ? p.email : null].filter(Boolean).join(" · ")}</p>
                    </TD>
                    <TD>
                      <Link href={`/c/${p.clientSlug}`} className="text-brand-sea hover:underline">
                        {p.clientName}
                      </Link>
                    </TD>
                    <TD className="hidden md:table-cell">
                      {!p.isActive ? (
                        <Badge variant="muted">Deactivated</Badge>
                      ) : p.lastSignInAt ? (
                        <span className="text-sm text-muted-foreground">Last signed in {dateFmt.format(p.lastSignInAt)}</span>
                      ) : (
                        <Badge variant="lavender">Invited{p.invitedAt ? ` ${dateFmt.format(p.invitedAt)}` : ""}</Badge>
                      )}
                    </TD>
                    <TD className="text-right">
                      <div className="flex justify-end gap-1">
                        {!p.lastSignInAt && p.isActive && (
                          <ActionButton variant="ghost" size="sm" action={resendInviteAction.bind(null, p.clientId, p.email)} pendingLabel="Sending…">
                            Resend invite
                          </ActionButton>
                        )}
                        <ActionButton
                          variant="ghost"
                          size="sm"
                          action={removeAccessAction.bind(null, p.clientId, p.userId)}
                          confirm={`Remove ${p.name ?? p.email}'s access to ${p.clientName}?`}
                          pendingLabel="Removing…"
                        >
                          Remove
                        </ActionButton>
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        )}
      </div>
    </>
  );
}
