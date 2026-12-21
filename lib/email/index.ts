// Outbound email. Uses Resend's HTTP API when RESEND_API_KEY is set; otherwise
// logs to the console (local dev) so flows can be exercised without sending.

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailTransport {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

export function resendTransport(apiKey: string, from: string): EmailTransport {
  return {
    name: "resend",
    async send(m) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
      });
      if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
    },
  };
}

export const consoleTransport: EmailTransport = {
  name: "console",
  async send(m) {
    console.info(`[email:dev] to=${m.to} subject="${m.subject}"\n${m.text}`);
  },
};

export function defaultTransport(): EmailTransport {
  const key = process.env.RESEND_API_KEY;
  return key ? resendTransport(key, process.env.EMAIL_FROM ?? "Boldly OS <notifications@boldlymedia.com>") : consoleTransport;
}

/** Absolute base URL for links in emails. */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Minimal branded email. */
export function renderEmail(opts: { title: string; body?: string | null; link?: string | null; cta?: string }): {
  text: string;
  html: string;
} {
  const url = opts.link ? `${appUrl()}${opts.link}` : null;
  const text = [opts.title, opts.body ?? "", url ? `${opts.cta ?? "Open in Boldly OS"}: ${url}` : ""]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html><html><body style="margin:0;background:#F0F2F5;font-family:Inter,Helvetica,Arial,sans-serif;color:#1C1E21">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;border:1px solid #DADDE1">
<tr><td style="border-bottom:1px solid #E4E6EB;padding:18px 28px;font-size:19px;font-weight:700;color:#0F4A54">Boldly <span style="font-size:10px;font-weight:600;background:#0F4A54;color:#ffffff;padding:2px 4px;border-radius:3px">OS</span></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 12px;font-weight:700;font-size:20px;line-height:1.3;color:#1C1E21">${esc(opts.title)}</h1>
${opts.body ? `<p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#65676B;white-space:pre-line">${esc(opts.body)}</p>` : ""}
${url ? `<a href="${esc(url)}" style="display:inline-block;background:#0F4A54;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:6px">${esc(opts.cta ?? "Open in Boldly OS")}</a>` : ""}
</td></tr></table>
<p style="font-size:12px;color:#65676B;margin-top:16px">Boldly Media · Hamilton, ON</p>
</td></tr></table></body></html>`;
  return { text, html };
}
