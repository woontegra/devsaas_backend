import { Router } from "express";
import { licenseProvisionAuth } from "../middleware/licenseProvisionAuth.js";
import { createPrismaSaasProvisionRepository } from "../services/license/saasProvisionRepository.js";
import {
  parseProvisionRequest,
  provisionAktueryaSaas,
} from "../services/license/saasProvisionService.js";

export const internalLicenseRouter = Router();

internalLicenseRouter.post("/saas-provision", licenseProvisionAuth, async (req, res) => {
  const parsed = parseProvisionRequest(req.body);
  if (!parsed.ok) {
    res.status(parsed.status).json({ ok: false, code: parsed.code, message: parsed.message });
    return;
  }

  try {
    const result = await provisionAktueryaSaas(parsed.value, {
      repository: createPrismaSaasProvisionRepository(),
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, code: result.code, message: result.message });
      return;
    }
    res.status(200).json(result);
  } catch (err) {
    console.error("[license-provision] failed");
    if (process.env.NODE_ENV !== "production" && err instanceof Error) {
      console.error("[license-provision]", err.name);
    }
    res.status(500).json({ ok: false, code: "PROVISION_FAILED", message: "Provision tamamlanamadı." });
  }
});
