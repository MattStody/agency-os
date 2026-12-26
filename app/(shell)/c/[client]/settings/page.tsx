import { notFound } from "next/navigation";
import { ChannelsEditor } from "@/components/core/channels-editor";
import { ClientForm } from "@/components/core/client-form";
import { ContactsEditor } from "@/components/core/contacts-editor";
import { LinkFolderForm } from "@/components/files/link-folder-form";
import { ActionButton } from "@/components/forms/action-button";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { requireClient } from "@/lib/shell";
import {
  addChannelAction,
  addContactAction,
  removeChannelAction,
  removeContactAction,
  updateClientAction,
  updateContactAction,
} from "@/modules/core/actions";
import { getClientDetail } from "@/modules/core/service";
import { linkFolderAction, unlinkFolderAction } from "@/modules/files/actions";
import { getDriveSettings } from "@/modules/files/service";
import { inviteContactAction } from "@/modules/portal/actions";
import { portalEmailsForClient } from "@/modules/portal/service";

export const metadata = { title: "Client settings" };

export default async function ClientSettingsPage({
  params,
  searchParams,
}: {
  params: { client: string };
  searchParams: { saved?: string; created?: string };
}) {
  const { access, client } = await requireClient(params.client);
  if (!can(access, "clients.edit")) notFound();
  const { channels, contacts } = await getClientDetail(getDb(), access, client.id);
  const canInvite = can(access, "portal.manage");
  const portalEmails = canInvite ? await portalEmailsForClient(getDb(), access, client.id) : [];
  const id = client.id;
  const drive = can(access, "files.manage") ? await getDriveSettings(getDb(), access, id) : null;

  return (
    <>
      <PageHeader eyebrow={client.name} title="Client settings" description="Profile, connected ad accounts and contacts." />

      {(searchParams.saved || searchParams.created) && (
        <p role="status" className="mb-6 rounded-md bg-accent px-4 py-2.5 text-sm text-foreground">
          {searchParams.created ? "Client created. Add their ad accounts and contacts below." : "Changes saved."}
        </p>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <ClientForm
              action={updateClientAction.bind(null, id)}
              client={client}
              canChangeStatus={can(access, "clients.status")}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Channels &amp; ad accounts</CardTitle>
            <CardDescription>Used by Approvals (Meta) and, later, Reporting.</CardDescription>
          </CardHeader>
          <CardContent>
            <ChannelsEditor
              channels={channels}
              addAction={addChannelAction.bind(null, id)}
              removeActions={Object.fromEntries(channels.map((ch) => [ch.id, removeChannelAction.bind(null, id, ch.id)]))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Contacts</CardTitle>
            <CardDescription>Invite approvers to the client portal so they can sign off on ads and clips themselves.</CardDescription>
          </CardHeader>
          <CardContent>
            <ContactsEditor
              contacts={contacts}
              addAction={addContactAction.bind(null, id)}
              updateActions={Object.fromEntries(contacts.map((c) => [c.id, updateContactAction.bind(null, id, c.id)]))}
              removeActions={Object.fromEntries(contacts.map((c) => [c.id, removeContactAction.bind(null, id, c.id)]))}
              portalEmails={portalEmails}
              inviteActions={
                canInvite
                  ? Object.fromEntries(
                      contacts.filter((c) => c.email).map((c) => [c.id, inviteContactAction.bind(null, id, c.email!, c.name, c.title)])
                    )
                  : undefined
              }
            />
          </CardContent>
        </Card>

        {drive && (
          <Card>
            <CardHeader>
              <CardTitle>Google Drive</CardTitle>
              <CardDescription>
                The client&rsquo;s folder in the Boldly Shared Drive, shown on their Files page. Approved finals are copied to its Approved folder.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!drive.connected ? (
                <p className="text-sm text-muted-foreground">
                  Drive isn&rsquo;t connected yet. An admin needs to add GOOGLE_SERVICE_ACCOUNT_KEY (see docs/GOOGLE_DRIVE.md).
                </p>
              ) : (
                <>
                  {drive.link && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{drive.link.rootName}</p>
                        <p className={drive.link.missing ? "text-xs text-danger-ink" : "text-xs text-muted-foreground"}>
                          {drive.link.missing
                            ? "Boldly OS can't reach this folder any more. Check it wasn't moved out of the Shared Drive, or link it again."
                            : `Linked ${drive.link.linkedAt.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        {drive.link.rootUrl && (
                          <Button asChild variant="ghost" size="sm">
                            <a href={drive.link.rootUrl} target="_blank" rel="noreferrer">
                              Open in Drive
                            </a>
                          </Button>
                        )}
                        <ActionButton
                          variant="ghost"
                          size="sm"
                          action={unlinkFolderAction.bind(null, id)}
                          confirm="Unlink this folder? Nothing in Drive is deleted, but the client won't see their files until a folder is linked again."
                        >
                          Unlink
                        </ActionButton>
                      </div>
                    </div>
                  )}
                  <LinkFolderForm action={linkFolderAction.bind(null, id)} current={drive.link?.rootName} />
                  {drive.accountEmail && (
                    <p className="text-xs text-muted-foreground">
                      The Shared Drive must include <span className="font-medium text-ink">{drive.accountEmail}</span> as a Content manager.
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
