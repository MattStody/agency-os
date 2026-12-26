import { File, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, Presentation } from "lucide-react";

export function FileIcon({ mimeType, isFolder }: { mimeType: string; isFolder: boolean }) {
  const cls = "h-[18px] w-[18px]";
  if (isFolder) return <Folder className={cls} />;
  if (mimeType.startsWith("image/")) return <FileImage className={cls} />;
  if (mimeType.startsWith("video/")) return <FileVideo className={cls} />;
  if (mimeType.includes("spreadsheet") || mimeType === "text/csv") return <FileSpreadsheet className={cls} />;
  if (mimeType.includes("presentation")) return <Presentation className={cls} />;
  if (mimeType === "application/pdf" || mimeType.includes("document") || mimeType.startsWith("text/")) return <FileText className={cls} />;
  return <File className={cls} />;
}

export function formatSize(bytes: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
