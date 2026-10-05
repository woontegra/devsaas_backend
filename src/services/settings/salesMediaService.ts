import { randomBytes } from "node:crypto";
import { prisma } from "../../prisma/index.js";
import { parseAttachment } from "../support/supportDomain.js";

const PREFIX = "salesMedia:";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export class SalesMediaError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "SalesMediaError";
  }
}

export async function saveSalesMedia(input: unknown): Promise<{ id: string; url: string }> {
  let parsed;
  try {
    parsed = parseAttachment(input, { maxBytes: MAX_IMAGE_BYTES, imagesOnly: true });
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    if (code === "ATTACHMENT_SIZE") {
      throw new SalesMediaError("Görsel 4 MB sınırını aşıyor.", 400);
    }
    if (code === "ATTACHMENT_TYPE") {
      throw new SalesMediaError("Yalnızca PNG, JPEG veya WEBP yüklenebilir.", 400);
    }
    throw new SalesMediaError("Dosya geçersiz.", 400);
  }
  if (!parsed) throw new SalesMediaError("Dosya seçilmedi.", 400);
  const id = randomBytes(8).toString("hex");
  await prisma.appSetting.create({
    data: {
      key: `${PREFIX}${id}`,
      valueJson: { mimeType: parsed.mimeType, dataBase64: parsed.data.toString("base64") },
    },
  });
  return { id, url: `/sales-media/${id}` };
}

export async function readSalesMedia(id: string): Promise<{ mimeType: string; data: Buffer } | null> {
  if (!/^[a-f0-9]{16}$/.test(id)) return null;
  const row = await prisma.appSetting.findUnique({ where: { key: `${PREFIX}${id}` } });
  if (!row || typeof row.valueJson !== "object" || row.valueJson === null) return null;
  const value = row.valueJson as { mimeType?: unknown; dataBase64?: unknown };
  if (typeof value.mimeType !== "string" || typeof value.dataBase64 !== "string") return null;
  return { mimeType: value.mimeType, data: Buffer.from(value.dataBase64, "base64") };
}
