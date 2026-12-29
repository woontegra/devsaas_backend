import { buildTrafficDeathReportBlocks } from "../reports/trafficDeath/trafficDeathReportLayout.js";
import { renderReportBlocksToUdf } from "../reports/udf/udfReport.js";
import { Router } from "express";
import { tcmbRate } from "../calculations/foreignCurrency.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import type { AuthRequest } from "../middleware/authMiddleware.js";
import { validateCalculationDraft } from "../calculations/validateDraft.js";
import { blocksTrafficDeathSupportPeriods } from "../calculations/validateTrafficDeath.js";
import {
  calculationAccessService,
  isPaymentBlockedAccess,
} from "../services/calculationAccessService.js";
import { calculateTrafficInjury } from "../calculations/trafficInjury/calculateTrafficInjury.js";
import { calculateTrafficDeath } from "../calculations/trafficDeath/calculateTrafficDeath.js";
import { calculateTrafficDeathSupportPeriods } from "../calculations/trafficDeath/supportPeriods/calculateSupportPeriods.js";
import type { CalculationDraft, TrafficDeathDraft, TrafficInjuryDraft } from "../calculations/types.js";
import { isDeathDraft, isInjuryDraft } from "../calculations/types.js";
import { buildCalculationReviewSummaryForDraft } from "../calculations/buildReviewSummary.js";
import {
  generateTrafficInjuryWordReport,
  generateTrafficInjuryPdfReport,
  generateTrafficInjuryUdfReport,
  trafficInjuryReportFilename,
} from "../reports/trafficInjury/trafficInjuryWordReport.js";
import {
  buildTrafficDeathReportModel,
  trafficDeathReportFilename,
} from "../reports/trafficDeath/trafficDeathReportModel.js";
import { generateTrafficDeathWordReport } from "../reports/trafficDeath/trafficDeathWordReport.js";
import { generateTrafficDeathPdfReport } from "../reports/trafficDeath/trafficDeathPdfReport.js";
import { AnalyticsEventType } from "../services/analytics/eventTypes.js";
import { trackEventAsync } from "../services/analytics/trackEvent.js";
import {
  finalizeTrialCreditAfterSuccessfulRun,
  prepareTrialCreditForRun,
  trialErrorHttpPayload,
} from "../services/trial/trialRunCreditService.js";
import { TrialEntitlementError } from "../services/trial/trialEntitlementService.js";
import { isMalpracticeType, mapMalpracticeStrings } from "../reports/malpracticeText.js";

export const calculationsRouter = Router();

/**
 * Tıbbi Hata sayfaları trafik sayfalarının hesap motorunu aynen kullanır; ekrana dönen metinlerde
 * yalnız kelimeler değişir (kaza → olay, trafiğe özel davalı adları → tıbbi hata karşılıkları).
 */
calculationsRouter.use((req, res, next) => {
  const t = (req.body as { calculationType?: unknown } | undefined)?.calculationType;
  if (isMalpracticeType(t)) {
    const original = res.json.bind(res);
    res.json = ((body: unknown) => original(mapMalpracticeStrings(body))) as typeof res.json;
  }
  next();
});

function readClientCalculationId(req: import("express").Request): string | null {
  const header = req.header("x-aktuerya-calculation-id");
  if (typeof header === "string" && header.trim()) return header.trim();
  const bodyId = (req.body as { calculationId?: unknown })?.calculationId;
  if (typeof bodyId === "string" && bodyId.trim()) return bodyId.trim();
  return null;
}
function respondAccessDenied(
  res: import("express").Response,
  access: Awaited<ReturnType<typeof calculationAccessService.assertCalculationAccess>>
): void {
  res.status(402).json({
    code: access.code,
    message: access.message,
    inputHash: access.inputHash,
    calculationHashVersion: access.calculationHashVersion,
  });
}

/**
 * POST /calculations/validate
 * Yalnızca veri doğrulama. Parasal sonuç, motor, TRH, rapor yok.
 */
/** Yabancı para birimiyle hesap: TCMB döviz alış kuru (tarihteki ya da önceki son iş günü). Sterlin için yoktur. */
calculationsRouter.get("/fx-rate", authMiddleware, (req, res) => {
  const code = String(req.query.code ?? "");
  const date = String(req.query.date ?? "");
  if ((code !== "EUR" && code !== "USD" && code !== "GBP") || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: "Geçersiz para birimi veya tarih." });
    return;
  }
  const r = tcmbRate(code, date);
  res.json(r ? { rate: r.rate, date: r.date, source: "TCMB döviz alış" } : { rate: null, date: null, source: null });
});

calculationsRouter.post("/validate", authMiddleware, (req, res) => {
  const outcome = validateCalculationDraft(req.body);
  if (!outcome.valid) {
    res.status(422).json(outcome);
    return;
  }
  res.status(200).json(outcome);
});

/**
 * POST /calculations/review-summary
 * Girdi özeti + inputHash — motor çalıştırmaz, parasal sonuç dönmez.
 */
calculationsRouter.post("/review-summary", authMiddleware, (req, res) => {
  const validation = validateCalculationDraft(req.body);
  if (!validation.valid) {
    res.status(422).json(validation);
    return;
  }

  const draft = req.body as CalculationDraft;
  if (!isInjuryDraft(draft) && !isDeathDraft(draft)) {
    res.status(501).json({
      code: "REVIEW_SUMMARY_NOT_AVAILABLE",
      message: "Giriş özeti bu hesap türü için henüz kullanılamıyor.",
    });
    return;
  }

  res.status(200).json(buildCalculationReviewSummaryForDraft(draft));
});

/**
 * POST /calculations/support-periods
 * TRAFFIC_DEATH pay / destek dönemleri — parasal sonuç yok.
 */
calculationsRouter.post("/support-periods", authMiddleware, (req, res) => {
  const validation = validateCalculationDraft(req.body);
  if (blocksTrafficDeathSupportPeriods(validation)) {
    res.status(422).json(validation);
    return;
  }

  const draft = req.body as CalculationDraft;
  if (!isDeathDraft(draft)) {
    res.status(501).json({
      code: "SUPPORT_PERIODS_NOT_AVAILABLE",
      message: "Bu işlem yalnızca trafik kazası ölüm hesabında kullanılabilir.",
    });
    return;
  }

  const result = calculateTrafficDeathSupportPeriods(draft as TrafficDeathDraft);
  if (result.errors.length > 0) {
    res.status(422).json({
      valid: false,
      errors: result.errors.map((message) => ({ field: "supportPeriods", message, code: "SUPPORT_PERIOD" })),
      warnings: validation.warnings,
      missingSections: validation.missingSections,
      completedSections: validation.completedSections,
    });
    return;
  }

  res.status(200).json({
    valid: true,
    periods: result.periods,
    shareRatioPeriods: result.shareRatioPeriods,
    columnKeys: result.columnKeys,
    personLives: result.personLives,
    probableChildAgeNotes: result.probableChildAgeNotes ?? [],
    warnings: [...validation.warnings, ...result.warnings.map((m) => ({ code: "SUPPORT_PERIOD", message: m }))],
    errors: result.errors,
  });
});

/**
 * POST /calculations/run
 */
calculationsRouter.post("/run", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const validation = validateCalculationDraft(req.body);
  if (!validation.valid) {
    res.status(422).json(validation);
    return;
  }

  const draft = req.body as CalculationDraft;
  const access = await calculationAccessService.assertCalculationAccess({
    userId,
    draft,
    action: "RUN",
  });
  if (!access.allowed || isPaymentBlockedAccess(access.code)) {
    respondAccessDenied(res, access);
    return;
  }

  if (!isInjuryDraft(draft) && !isDeathDraft(draft)) {
    // WORK_* motor bağlandığında trial kapısı aynı prepare/finalize yoluna alınacak.
    res.status(501).json({
      code: "CALCULATION_ENGINE_NOT_BOUND",
      message: "Bu hesap türü henüz kullanıma açılmamıştır.",
    });
    return;
  }

  const clientCalcId = readClientCalculationId(req);

  let trialPrep: Awaited<ReturnType<typeof prepareTrialCreditForRun>>;
  try {
    // Ücretli kullanıcıda calculationId zorunlu değil; demo'da fingerprint idempotency için zorunlu.
    const { getTrialEntitlement } = await import("../services/trial/trialEntitlementService.js");
    const ent = await getTrialEntitlement(userId);
    if (ent.isTrial) {
      if (!clientCalcId) {
        res.status(400).json({
          code: "CALCULATION_ID_REQUIRED",
          message: "Hesaplama kimliği gerekli.",
          error: "Hesaplama kimliği gerekli.",
        });
        return;
      }
      trialPrep = await prepareTrialCreditForRun({
        userId,
        calculationId: clientCalcId,
        calculationType: draft.calculationType,
        draft,
      });
    } else {
      trialPrep = {
        isTrial: false,
        calculationId: clientCalcId ?? "",
        inputFingerprint: "",
        alreadyConsumed: false,
        mustConsumeOnSuccess: false,
      };
    }
  } catch (e) {
    if (e instanceof TrialEntitlementError) {
      res.status(e.status).json(trialErrorHttpPayload(e));
      return;
    }
    throw e;
  }

  const accessPayload = {
    code: access.code,
    inputHash: access.inputHash,
    calculationHashVersion: access.calculationHashVersion,
  };

  async function attachTrialAndRespond(
    status: number,
    payload: Record<string, unknown>
  ): Promise<void> {
    try {
      const fin = await finalizeTrialCreditAfterSuccessfulRun({
        userId: userId!,
        calculationId: trialPrep.calculationId || clientCalcId || "noop",
        calculationType: draft.calculationType,
        inputFingerprint: trialPrep.inputFingerprint,
        mustConsumeOnSuccess: trialPrep.mustConsumeOnSuccess,
      });
      res.status(status).json({
        ...payload,
        calculationId: trialPrep.calculationId || undefined,
        inputFingerprint: trialPrep.inputFingerprint || undefined,
        trial: fin.trial,
        trialCreditConsumed: fin.consumed,
      });
    } catch (e) {
      if (e instanceof TrialEntitlementError) {
        res.status(e.status).json(trialErrorHttpPayload(e));
        return;
      }
      throw e;
    }
  }

  if (isInjuryDraft(draft)) {
    const injuryDraft = draft as TrafficInjuryDraft;
    const result = calculateTrafficInjury(injuryDraft);
    trackEventAsync({
      type: AnalyticsEventType.CALCULATION_RUN,
      userId,
      sessionId: (req as AuthRequest).user?.sid,
      props: { calculationType: injuryDraft.calculationType },
    });
    await attachTrialAndRespond(200, {
      valid: true,
      warnings: [...validation.warnings, ...result.warnings.map((m) => ({ code: "ENGINE", message: m }))],
      result,
      access: accessPayload,
    });
    return;
  }

  if (isDeathDraft(draft)) {
    try {
      const deathDraft = draft as TrafficDeathDraft;
      const result = calculateTrafficDeath(deathDraft);
      trackEventAsync({
        type: AnalyticsEventType.CALCULATION_RUN,
        userId,
        sessionId: (req as AuthRequest).user?.sid,
        props: { calculationType: deathDraft.calculationType },
      });
      await attachTrialAndRespond(200, {
        valid: true,
        warnings: [
          ...validation.warnings,
          ...result.warnings.map((m) => ({ code: "ENGINE", message: m })),
        ],
        result,
        access: accessPayload,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Hesaplama yapılamadı.";
      res.status(422).json({
        valid: false,
        errors: [{ field: "calculation", message, code: "DEATH_ENGINE" }],
        warnings: validation.warnings,
        missingSections: validation.missingSections,
        completedSections: validation.completedSections,
        message,
      });
    }
    return;
  }

  res.status(501).json({
    code: "CALCULATION_ENGINE_NOT_BOUND",
    message: "Bu hesap türü henüz kullanıma açılmamıştır.",
  });
});

/**
 * POST /calculations/report
 */
calculationsRouter.post("/report", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).user?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const validation = validateCalculationDraft(req.body);
  if (!validation.valid) {
    res.status(422).json(validation);
    return;
  }

  const draft = req.body as CalculationDraft;
  const access = await calculationAccessService.assertCalculationAccess({
    userId,
    draft,
    action: "REPORT",
  });
  if (!access.allowed || isPaymentBlockedAccess(access.code)) {
    respondAccessDenied(res, access);
    return;
  }

  const format = req.query.format === "pdf" ? "pdf" : req.query.format === "udf" ? "udf" : "docx";
  const contentType =
    format === "pdf"
      ? "application/pdf"
      : format === "udf"
        ? "application/octet-stream"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  if (isDeathDraft(draft)) {
    try {
      const deathDraft = draft as TrafficDeathDraft;
      const result = calculateTrafficDeath(deathDraft);
      const model = buildTrafficDeathReportModel(deathDraft, result);
      const buffer =
        format === "pdf"
          ? await generateTrafficDeathPdfReport(model)
          : format === "udf"
            ? renderReportBlocksToUdf(buildTrafficDeathReportBlocks(model))
            : await generateTrafficDeathWordReport(model);
      const filename = trafficDeathReportFilename(deathDraft, format);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
      res.setHeader("X-Calculation-Access-Code", access.code);
      if (access.inputHash) {
        res.setHeader("X-Input-Hash", access.inputHash);
      }
      trackEventAsync({
        type: AnalyticsEventType.REPORT_CREATED,
        userId,
        sessionId: (req as AuthRequest).user?.sid,
        props: { calculationType: deathDraft.calculationType, format },
      });
      res.send(buffer);
    } catch (err) {
      console.error("[calculations/report]", err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Rapor oluşturulamadı." });
    }
    return;
  }

  if (!isInjuryDraft(draft)) {
    res.status(501).json({
      code: "REPORT_NOT_AVAILABLE",
      message: "Bu hesap türü için istenen rapor biçimi kullanılamaz.",
    });
    return;
  }

  try {
    const injuryDraft = draft as TrafficInjuryDraft;
    const result = calculateTrafficInjury(injuryDraft);
    const buffer =
      format === "pdf"
        ? await generateTrafficInjuryPdfReport(injuryDraft, result)
        : format === "udf"
          ? generateTrafficInjuryUdfReport(injuryDraft, result)
          : await generateTrafficInjuryWordReport(injuryDraft, result);
    const filename = trafficInjuryReportFilename(injuryDraft, format);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
    res.setHeader("X-Calculation-Access-Code", access.code);
    if (access.inputHash) {
      res.setHeader("X-Input-Hash", access.inputHash);
    }
    trackEventAsync({
      type: AnalyticsEventType.REPORT_CREATED,
      userId,
      sessionId: (req as AuthRequest).user?.sid,
      props: { calculationType: injuryDraft.calculationType, format },
    });
    res.send(buffer);
  } catch (err) {
    console.error("[calculations/report]", err instanceof Error ? err.message : err);
    res.status(500).json({ error: "Rapor oluşturulamadı." });
  }
});
