import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Nodemailer inline görseli. Dış URL veya Windows yolu kullanılmaz. */
export const AKTUERYA_LOGO_CID = "aktuerya-logo";

const NAVY = "#123b63";
const TEXT = "#1a2332";
const MUTED = "#5c6b7a";
const LINE = "#e4e9ef";
const PAGE = "#f3f5f8";
const CARD = "#ffffff";
const SOFT = "#f7f8fa";

const FOOTER_LINES = [
  "Aktüerya Platformu",
  "Woontegra Teknoloji Yazılım ve Dijital Hizmetler",
  "Bu e-posta Aktüerya Platformu tarafından otomatik olarak gönderilmiştir.",
];

export type AktueryaEmailFact = { label: string; value: string };

export type AktueryaEmailContent = {
  title: string;
  intro?: string[];
  badge?: string;
  facts?: AktueryaEmailFact[];
  callout?: { label: string; text: string };
  action?: { label: string; href: string };
  notes?: string[];
  /** Düz metin gövdesi. Ortak footer satırları ayrıca eklenir. */
  textLines: string[];
  /** Testlerde logoyu kapatmak için null. Verilmezse dosya varsa CID kullanılır. */
  logoSrc?: string | null;
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function textToHtml(value: string): string {
  return escapeHtml(value).replace(/\r\n/g, "\n").replace(/\n/g, "<br>");
}

let logoCache: Buffer | null | undefined;

/** Login ekranındaki logo-horizontal.png kopyası. Dosya yoksa null. */
export function readAktueryaLogo(): Buffer | null {
  if (logoCache !== undefined) return logoCache;
  const path = join(dirname(fileURLToPath(import.meta.url)), "assets", "logo-horizontal.png");
  logoCache = existsSync(path) ? readFileSync(path) : null;
  return logoCache;
}

export function aktueryaLogoAttachment(): {
  filename: string;
  content: Buffer;
  cid: string;
  contentDisposition: "inline";
} | null {
  const content = readAktueryaLogo();
  if (!content) return null;
  return {
    filename: "logo-horizontal.png",
    content,
    cid: AKTUERYA_LOGO_CID,
    contentDisposition: "inline",
  };
}

function logoMarkup(src: string | null): string {
  if (!src) {
    return `<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:${NAVY};">Aktüerya</p>`;
  }
  const safe = escapeHtml(src);
  return `<img src="${safe}" width="168" alt="Aktüerya" style="display:block;width:168px;max-width:168px;height:auto;border:0;outline:none;text-decoration:none;">`;
}

function paragraph(value: string, extra = ""): string {
  return `<p style="margin:0 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:${TEXT};${extra}">${textToHtml(value)}</p>`;
}

export function AktueryaEmailTemplate(input: AktueryaEmailContent): { html: string; text: string } {
  const logoSrc = input.logoSrc === undefined ? (readAktueryaLogo() ? `cid:${AKTUERYA_LOGO_CID}` : null) : input.logoSrc;
  const intro = (input.intro ?? []).filter((line) => line.trim().length > 0);
  const notes = (input.notes ?? []).filter((line) => line.trim().length > 0);
  const facts = input.facts ?? [];

  const factRows = facts
    .map(
      (fact) =>
        `<tr><td style="padding:7px 10px;border:1px solid ${LINE};font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.4;color:${MUTED};width:132px;">${escapeHtml(fact.label)}</td><td style="padding:7px 10px;border:1px solid ${LINE};font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.4;color:${TEXT};">${textToHtml(fact.value)}</td></tr>`
    )
    .join("");

  const badge = input.badge
    ? `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.03em;color:${NAVY};">${escapeHtml(input.badge)}</p>`
    : "";

  const callout = input.callout
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-collapse:collapse;"><tr><td bgcolor="${SOFT}" style="padding:12px 14px;background:${SOFT};border:1px solid ${LINE};"><p style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;color:${MUTED};">${escapeHtml(input.callout.label)}</p><p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:${TEXT};">${textToHtml(input.callout.text)}</p></td></tr></table>`
    : "";

  const action = input.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 12px;border-collapse:collapse;"><tr><td bgcolor="${NAVY}" style="background:${NAVY};border-radius:6px;"><a href="${escapeHtml(input.action.href)}" style="display:inline-block;padding:10px 18px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;">${escapeHtml(input.action.label)}</a></td></tr></table><p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${MUTED};">Bağlantı açılmazsa bu adresi kullanın:<br><a href="${escapeHtml(input.action.href)}" style="color:${NAVY};word-break:break-all;">${escapeHtml(input.action.href)}</a></p>`
    : "";

  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(input.title)}</title></head><body style="margin:0;padding:0;background:${PAGE};color:${TEXT};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PAGE}" style="width:100%;background:${PAGE};border-collapse:collapse;"><tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="600" cellpadding="0" cellspacing="0" bgcolor="${CARD}" style="width:100%;max-width:600px;background:${CARD};border:1px solid ${LINE};border-collapse:collapse;"><tr><td style="padding:22px 28px 4px;">${logoMarkup(logoSrc)}<h1 style="margin:14px 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:1.3;font-weight:700;color:${NAVY};">${escapeHtml(input.title)}</h1>${intro.map((line) => paragraph(line)).join("")}${badge}${factRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-collapse:collapse;">${factRows}</table>` : ""}${callout}${action}${notes.map((line) => paragraph(line)).join("")}</td></tr><tr><td style="padding:14px 28px 22px;border-top:1px solid ${LINE};"><p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;color:${TEXT};">${FOOTER_LINES[0]}</p><p style="margin:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.45;color:${MUTED};">${FOOTER_LINES[1]}</p><p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.45;color:${MUTED};">${FOOTER_LINES[2]}</p></td></tr></table></td></tr></table></body></html>`;

  const textParts = [...input.textLines.map((line) => line.trimEnd()), ""];
  if (input.action) textParts.push(`${input.action.label}: ${input.action.href}`, "");
  textParts.push(...FOOTER_LINES);
  const text = textParts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { html, text };
}
