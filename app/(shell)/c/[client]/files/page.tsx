import { ChevronRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DownloadButton } from "@/components/files/download-button";
import { FileIcon, formatSize } from "@/components/files/file-icon";
import { LinkFolderForm } from "@/components/files/link-folder-form";
import { UploadPanel } from "@/components/files/upload-panel";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { requireClient } from "@/lib/shell";
import { cn } from "@/lib/utils";
import { linkFolderAction } from "@/modules/files/actions";
import { AREA_LABELS, getFilesPage, MAX_CLIENT_UPLOAD_BYTES } from "@/modules/files/service";

export const metadata = { title: "Files" };

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Toronto" }) : "—";

export default async function ClientFilesPage({
  params,
  searchParams,
}: {
  params: { client: string };
  searchParams: { area?: string; folder?: string };
}) {
  const { access, client } = await requireClient(params.client);
  if (!can(access, "files.view")) notFound();
  const page = await getFilesPage(getDb(), access, client.id, { area: searchParams.area, folderId: searchParams.folder }).catch((e: Error) => {
    if (e.name === "ForbiddenError") notFound();
    throw e;
  });
  const staff = access.isInternal;
  const base = `/c/${client.slug}/files`;

  const header = (
    <PageHeader
      eyebrow={client.name}
      title="Files"
      description={
        staff
          ? "This client's Google Drive folder. Clients see Shared with client and Approved, and can upload to From client."
          : "Files from Boldly, your approved finals, and anything you've sent us."
      }
      actions={
        page.link?.rootUrl && (
          <Button asChild variant="outline" size="sm">
            <a href={page.link.rootUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" />
              Open in Drive
            </a>
          </Button>
        )
      }
    />
  );

  if (!page.connected) {
    return (
      <>
        {header}
        <EmptyState title={staff ? "Google Drive isn't connected" : "Files aren't available yet"}>
          {staff
            ? "An admin needs to add the Drive service account key (GOOGLE_SERVICE_ACCOUNT_KEY). See docs/GOOGLE_DRIVE.md."
            : "Boldly is still setting this up. In the meantime, send files to your Boldly contact."}
        </EmptyState>
      </>
    );
  }

  if (!page.link) {
    return (
      <>
        {header}
        {page.canManage ? (
          <div className="max-w-2xl rounded-xl border bg-surface p-6">
            <h2 className="text-[18px] font-semibold text-ink">Link this client&rsquo;s Drive folder</h2>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">
              Use a folder inside the Boldly Shared Drive. Boldly OS adds <strong className="font-semibold text-ink">Shared with client</strong>,{" "}
              <strong className="font-semibold text-ink">From client</strong> and <strong className="font-semibold text-ink">Approved</strong> subfolders if
              they&rsquo;re missing. Nothing else in the folder is shown to the client.
              {page.accountEmail && (
                <>
                  {" "}
                  The Shared Drive must include <span className="font-medium text-ink">{page.accountEmail}</span> as a Content manager.
                </>
              )}
            </p>
            <LinkFolderForm action={linkFolderAction.bind(null, client.id)} primary />
          </div>
        ) : (
          <EmptyState title="Files aren't available yet">Boldly is still setting up your shared folder. In the meantime, send files to your Boldly contact.</EmptyState>
        )}
      </>
    );
  }

  const href = (area: string, folder?: string) => `${base}?area=${area}${folder ? `&folder=${encodeURIComponent(folder)}` : ""}`;
  const current = page.path.at(-1)!;

  return (
    <>
      {header}
      <nav className="mb-5 flex gap-1 overflow-x-auto border-b" aria-label="Folders">
        {page.areas.map((a) => {
          const active = a === page.area;
          return (
            <Link
              key={a}
              href={href(a)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm transition",
                active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {staff ? AREA_LABELS[a].staff : AREA_LABELS[a].client}
            </Link>
          );
        })}
      </nav>

      {page.path.length > 1 && (
        <ol className="mb-4 flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
          {page.path.map((p, i) => (
            <li key={p.id} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5" />}
              {i < page.path.length - 1 ? (
                <Link href={href(page.area, i === 0 ? undefined : p.id)} className="hover:text-ink hover:underline">
                  {p.name}
                </Link>
              ) : (
                <span className="font-medium text-ink">{p.name}</span>
              )}
            </li>
          ))}
        </ol>
      )}

      {page.canUpload && <UploadPanel clientId={client.id} maxMb={MAX_CLIENT_UPLOAD_BYTES / 1048576} />}

      {page.entries.length === 0 ? (
        <EmptyState title={`${current.name} is empty`}>
          {page.area === "inbox"
            ? staff
              ? "Files the client uploads land here."
              : "Upload logos, brand guides, photos or anything else Boldly needs."
            : page.area === "approved"
              ? "Finals are copied here automatically when they're approved."
              : staff
                ? "Add files to this folder in Google Drive and the client will see them here."
                : "Nothing has been shared yet."}
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-surface">
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="hidden w-36 px-4 py-2.5 font-medium sm:table-cell">Modified</th>
                <th className="hidden w-24 px-4 py-2.5 text-right font-medium sm:table-cell">Size</th>
                <th className={cn("px-4 py-2.5", staff ? "w-48" : "w-36")}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {page.entries.map((e) => (
                <tr key={e.id} className="hover:bg-hover/50">
                  <td className="px-4 py-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={cn("shrink-0", e.isFolder ? "text-muted-foreground" : "text-brand")}>
                        <FileIcon mimeType={e.mimeType} isFolder={e.isFolder} />
                      </span>
                      {e.isFolder ? (
                        <Link href={href(page.area, e.id)} className="truncate font-medium text-ink hover:underline">
                          {e.name}
                        </Link>
                      ) : (
                        <span className="truncate text-ink">{e.name}</span>
                      )}
                    </div>
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-2 text-muted-foreground sm:table-cell">{fmtDate(e.modifiedTime)}</td>
                  <td className="hidden whitespace-nowrap px-4 py-2 text-right tabular-nums text-muted-foreground sm:table-cell">
                    {e.isFolder ? "—" : formatSize(e.size)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {!e.isFolder && <DownloadButton clientId={client.id} fileId={e.id} name={e.name} />}
                      {e.driveUrl && (
                        <Button asChild variant="ghost" size="icon" aria-label={`Open ${e.name} in Drive`}>
                          <a href={e.driveUrl} target="_blank" rel="noreferrer">
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
