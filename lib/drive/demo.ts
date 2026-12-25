// Fictional demo tree for the three demo clients (DRIVE_DRIVER=memory). Folder IDs are
// fixed so db/seed can link them. Nothing here is real client material.
import type { memoryDrive } from "./memory";

export const DEMO_DRIVE = {
  harbourline: {
    root: "demo-harbourline-root",
    shared: "demo-harbourline-shared",
    inbox: "demo-harbourline-inbox",
    approved: "demo-harbourline-approved",
  },
  escarpment: {
    root: "demo-escarpment-root",
    shared: "demo-escarpment-shared",
    inbox: "demo-escarpment-inbox",
    approved: "demo-escarpment-approved",
  },
} as const;

export const SUBFOLDERS = {
  shared: "Shared with client",
  inbox: "From client",
  approved: "Approved",
} as const;

/** A one-page PDF with a single line of text, so demo downloads open properly. */
export function tinyPdf(text: string): string {
  const safe = text.replace(/[()\\]/g, "");
  const stream = `BT /F1 18 Tf 72 720 Td (${safe}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

/**
 * Optional real media for the demo tree, so "Add from Drive" has something to pick.
 * `read(name)` returns a file from public/demo-media, or null (tests pass nothing).
 */
export function seedDemoDrive(d: ReturnType<typeof memoryDrive>, read: (name: string) => Uint8Array | null = () => null) {
  const pdf = "application/pdf";
  const shared = d.addFolder(null, "Boldly clients", "demo-shared-drive-root");

  const h = DEMO_DRIVE.harbourline;
  d.addFolder(shared.id, "Harbourline Dental Group", h.root);
  d.addFolder(h.root, SUBFOLDERS.shared, h.shared);
  d.addFolder(h.root, SUBFOLDERS.inbox, h.inbox);
  d.addFolder(h.root, SUBFOLDERS.approved, h.approved);
  const hInternal = d.addFolder(h.root, "Internal working files");
  d.addFile(hInternal.id, "Media plan draft (internal).pdf", pdf, tinyPdf("Internal draft - demo"));
  const media = (parent: string, file: string, name: string, type: string) => {
    const body = read(file);
    if (body) d.addFile(parent, name, type, body);
  };
  media(hInternal.id, "harbourline-spring-offer.jpg", "Spring offer - square final.jpg", "image/jpeg");
  media(hInternal.id, "harbourline-spring-story.jpg", "Spring offer - story final.jpg", "image/jpeg");
  media(hInternal.id, "harbourline-testimonial.mp4", "Maria testimonial - cut 2.mp4", "video/mp4");
  d.addFile(h.shared, "Q1 campaign plan.pdf", pdf, tinyPdf("Harbourline Q1 campaign plan - demo"));
  d.addFile(h.shared, "Monthly report - November.pdf", pdf, tinyPdf("November report - demo"));
  const hReports = d.addFolder(h.shared, "Reports");
  d.addFile(hReports.id, "Monthly report - October.pdf", pdf, tinyPdf("October report - demo"));
  d.addFile(h.inbox, "Logo pack.pdf", pdf, tinyPdf("Harbourline logo pack - demo"));
  d.addFile(h.inbox, "New patient offer details.csv", "text/csv", "offer,start,end\nFree whitening consult,2027-01-05,2027-02-28\n");
  d.addFile(h.approved, "Spring new-patient ad - square.pdf", pdf, tinyPdf("Approved creative - demo"));

  const e = DEMO_DRIVE.escarpment;
  d.addFolder(shared.id, "Escarpment Brewing Co.", e.root);
  d.addFolder(e.root, SUBFOLDERS.shared, e.shared);
  d.addFolder(e.root, SUBFOLDERS.inbox, e.inbox);
  d.addFolder(e.root, SUBFOLDERS.approved, e.approved);
  const eRaw = d.addFolder(e.root, "Raw footage");
  d.addFile(eRaw.id, "Taproom shoot notes.pdf", pdf, tinyPdf("Shoot notes - demo"));
  media(eRaw.id, "escarpment-harvest-1.jpg", "Harvest Ale - still 1.jpg", "image/jpeg");
  media(eRaw.id, "escarpment-taproom-reel.mp4", "Taproom reel - rough cut.mp4", "video/mp4");
  d.addFile(e.shared, "Content calendar - January.pdf", pdf, tinyPdf("Escarpment content calendar - demo"));
  d.addFile(e.inbox, "Harvest Ale label art.pdf", pdf, tinyPdf("Label art - demo"));

  // A folder for Northvale exists but isn't linked yet, to show the linking step.
  d.addFolder(shared.id, "Northvale Credit Union", "demo-northvale-root");
}
