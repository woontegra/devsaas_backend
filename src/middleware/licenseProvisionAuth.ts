import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const LICENSE_PROVISION_SECRET_HEADER = "x-internal-api-key";

function secretsMatch(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function licenseProvisionAuth(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.AKTUERYA_LICENSE_PROVISION_SECRET?.trim() ?? "";
  if (!expected) {
    res.status(503).json({
      ok: false,
      code: "PROVISION_SECRET_MISSING",
      message: "Provision yapılandırması eksik.",
    });
    return;
  }

  const provided = req.get(LICENSE_PROVISION_SECRET_HEADER) ?? "";
  if (!secretsMatch(provided, expected)) {
    res.status(401).json({ ok: false, code: "UNAUTHORIZED", message: "Yetkisiz." });
    return;
  }
  next();
}
