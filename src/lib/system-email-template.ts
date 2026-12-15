type SystemEmail = {
  subject: string;
  text: string;
  actionUrl?: string;
  actionLabel?: string;
};

const escapeHtml = (value: string) => value
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#39;");

function safeActionUrl(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function renderSystemEmail({ subject, text, actionUrl, actionLabel }: SystemEmail) {
  const paragraphs = text.trim().split(/\n\s*\n/).filter(Boolean);
  const url = safeActionUrl(actionUrl);
  const visibleParagraphs = url && paragraphs.at(-1) === `Open Rack & Frame: ${url}` ? paragraphs.slice(0, -1) : paragraphs;
  const message = visibleParagraphs.map((paragraph) => `<p style="margin:0 0 16px;line-height:1.65;color:#334155;font-size:16px;white-space:pre-line">${escapeHtml(paragraph)}</p>`).join("");
  const button = url ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td bgcolor="#007f78" style="border-radius:10px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 22px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700">${escapeHtml(actionLabel || "Open Rack & Frame")}</a></td></tr></table><p style="margin:0 0 20px;color:#64748b;font-size:12px;line-height:1.5">If the button does not work, open this link: <a href="${escapeHtml(url)}" style="color:#007f78;overflow-wrap:anywhere">${escapeHtml(url)}</a></p>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:0;background:#eef3f5;font-family:Arial,Helvetica,sans-serif;color:#102033"><span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${escapeHtml(paragraphs[0] || subject)}</span><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f5"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dbe5e8;border-radius:16px;overflow:hidden"><tr><td style="background:#071b31;padding:24px 30px"><p style="margin:0;color:#5eead4;font-size:13px;font-weight:700;letter-spacing:2px">RACK &amp; FRAME</p><p style="margin:7px 0 0;color:#cbd5e1;font-size:13px">Your league, connected</p></td></tr><tr><td style="padding:30px"><h1 style="margin:0 0 20px;font-size:25px;line-height:1.25;color:#0f172a">${escapeHtml(subject)}</h1>${message}${button}<p style="margin:24px 0 0;padding-top:18px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.5">This is an automated Rack &amp; Frame message. For help with a league decision or submission, contact your captain or league officer.</p></td></tr></table><p style="margin:16px 0 0;color:#64748b;font-size:12px">Rack &amp; Frame League Manager</p></td></tr></table></body></html>`;
}
