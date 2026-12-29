import { addDaysIso, compareIso, completedAgeYears } from "../../trafficInjury/dateUtils.js";
import type { TrafficDeathDraft } from "../../types.js";
import { buildFactorRegistry, parseSupportContext } from "./parseContext.js";
import { buildShareEntriesFromCarry, evolveShares, formatPercentageTr, type ShareCarry } from "./shareCalculator.js";
import {
  buildTimelineEvents,
  isInactiveSegment,
  resolvePeriodType,
  sortedBoundaries,
  stateAtDate,
  customProbableMarriageDate,
  spouseReplacement,
  stateToFactors,
  timelineEndDate,
} from "./timeline.js";
import type { ParsedSupportContext, ProbableChildAgeNote, SupportPeriod, SupportPeriodMotorResult, TimelineEvent } from "./types.js";

/** AYİM evlenme ihtimali tablosunun kadın ve erkekte son yaşı. */
export const PROBABLE_CHILD_AGE_NOTE_LIMIT = 55;

/** Farazi çocuğun doğum tarihinde müteveffa veya gerçek eş 55 yaşını geçiyorsa bilgi notu üretir. Hesabı etkilemez. */
function buildProbableChildAgeNotes(
  ctx: ParsedSupportContext,
  events: TimelineEvent[],
  draft: TrafficDeathDraft
): ProbableChildAgeNote[] {
  const lifeEnd = ctx.deceasedProbableLifeEndDate;
  const births = events
    .filter(
      (e) =>
        e.kind === "PROBABLE_CHILD_BIRTH" &&
        compareIso(e.date, ctx.deathDate) > 0 &&
        (!lifeEnd || compareIso(e.date, lifeEnd) <= 0)
    )
    .sort((a, b) => compareIso(a.date, b.date));
  if (births.length === 0) return [];
  const replacement = spouseReplacement(ctx);
  const spouseBirth = ctx.realSpouse
    ? draft.beneficiaries.find((b) => b.id === ctx.realSpouse!.beneficiaryId)?.birthDate ?? null
    : null;
  const plan = ctx.probableFamily;
  const notes: ProbableChildAgeNote[] = [];
  births.forEach((e, i) => {
    const key = e.factorKey ?? "";
    const fromProbableSpouse = plan?.marriage === true || (replacement?.births.has(key) ?? false);
    const deceasedAge = completedAgeYears(ctx.deceasedBirthDate, e.date);
    const spouseAge = !fromProbableSpouse && spouseBirth ? completedAgeYears(spouseBirth, e.date) : null;
    if (deceasedAge == null) return;
    const over = deceasedAge > PROBABLE_CHILD_AGE_NOTE_LIMIT || (spouseAge != null && spouseAge > PROBABLE_CHILD_AGE_NOTE_LIMIT);
    if (!over) return;
    let controlLabel = "Farazi aile kuralları uygulansın";
    let childLabel = `${i + 1}. farazi çocuğun`;
    if (replacement?.extraKeys.includes(key)) {
      controlLabel = "Eş destekten çıkarsa (yeniden evlenme veya vefat)";
    } else if (plan && plan.mode === "FROM_DEATH" && plan.childKeys.length === 1 && ctx.realChildren.length === 1) {
      controlLabel = plan.marriage ? "Yeniden evlenme + farazi 2. çocuk eklensin" : "Farazi 2. çocuk eklensin";
      childLabel = "Farazi 2. çocuğun";
    }
    notes.push({ order: i + 1, childLabel, birthDate: e.date, deceasedAge, spouseAge, controlLabel });
  });
  return notes;
}
import { PROBABLE_CHILD_1_KEY, PROBABLE_CHILD_R1_KEY, PROBABLE_CHILD_R2_KEY } from "./config.js";

/**
 * Pay dağılımı tablosunda takip kolay olsun diye her dönemin başına ne olduğunu yazar.
 * Yalnız açıklamadır; pay ve tutar hesabına etkisi yoktur.
 */
function describePeriod(
  segStart: string,
  segEnd: string,
  ctx: ParsedSupportContext,
  events: TimelineEvent[],
  draft: TrafficDeathDraft
): string | undefined {
  const nameOf = (id?: string) => {
    const b = id ? draft.beneficiaries.find((x) => x.id === id) : undefined;
    const name = b?.fullName?.trim() ? ` (${b.fullName.trim()})` : "";
    // Vefat tarihi girilmişse çıkış vefatla olmuştur.
    const died = b?.deathDate?.trim();
    if (died && died === segStart) return `${name} vefat etti,`;
    const married = b?.relation === "child" && b.marriedAfterEvent === true ? b.marriageDate?.trim() : "";
    return married && married === segStart ? `${name} evlendi,` : name;
  };
  const parts: string[] = [];
  if (segStart === ctx.deathDate) parts.push("Ölüm – işlemiş dönem");
  if (segStart === addDaysIso(ctx.calculationDate, 1)) parts.push("Hesap tarihi sonrası – işleyecek dönem");
  for (const e of events) {
    if (e.date !== segStart) continue;
    const childNo =
      e.factorKey === PROBABLE_CHILD_R1_KEY ? "Yeni evlilikten 1." : e.factorKey === PROBABLE_CHILD_R2_KEY ? "Yeni evlilikten 2." : e.factorKey === PROBABLE_CHILD_1_KEY ? "1." : "2.";
    switch (e.kind) {
      case "REARING_END":
        parts.push("Öğrenim bitti");
        break;
      case "MILITARY_END":
        parts.push("Askerlik bitti");
        break;
      case "SUPPORT_START_18":
        parts.push("18 yaşını doldurdu, destek başladı");
        break;
      case "PROBABLE_MARRIAGE":
        parts.push(ctx.probableMarriageAge != null && customProbableMarriageDate(ctx, ctx.deathDate) === e.date ? `Muhtemel evlilik (${ctx.probableMarriageAge} yaşında)` : "Muhtemel evlilik");
        break;
      case "PROBABLE_CHILD_BIRTH":
        parts.push(`${childNo} farazi çocuk doğumu`);
        break;
      case "PROBABLE_CHILD_EXIT":
        parts.push(`${childNo} farazi çocuk destekten çıktı`);
        break;
      case "REAL_CHILD_BIRTH": {
        const b = draft.beneficiaries.find((x) => x.id === e.factorKey);
        parts.push(`${b?.fullName?.trim() || "Çocuk"} doğdu`);
        break;
      }
      case "CHILD_SUPPORT_END":
        parts.push(`Çocuk${nameOf(e.factorKey)} destekten çıktı`);
        break;
      case "SPOUSE_SUPPORT_END":
        parts.push(`Eş${nameOf(e.factorKey)} destekten çıktı`);
        break;
      case "MOTHER_SUPPORT_END":
        parts.push(`Anne${nameOf(e.factorKey)} destek sonu`);
        break;
      case "FATHER_SUPPORT_END":
        parts.push(`Baba${nameOf(e.factorKey)} destek sonu`);
        break;
      default:
        break;
    }
  }
  if (ctx.isChildAtDeath && ctx.rearingEndDate && compareIso(segEnd, ctx.rearingEndDate) < 0) {
    parts.push("Yetiştirme (öğrenim) dönemi");
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export function calculateTrafficDeathSupportPeriods(
  draft: TrafficDeathDraft
): SupportPeriodMotorResult {
  const { context, personLives, errors: parseErrors } = parseSupportContext(draft);
  if (!context || parseErrors.length) {
    return {
      periods: [],
      shareRatioPeriods: [],
      columnKeys: [],
      personLives,
      warnings: [],
      errors: parseErrors,
    };
  }

  const events = buildTimelineEvents(context);
  const boundaries = sortedBoundaries(context, events);
  const end = timelineEndDate(context);
  const periods: SupportPeriod[] = [];
  let carry: ShareCarry | null = null;

  for (let i = 0; i < boundaries.length - 1; i++) {
    const startDate = boundaries[i]!;
    const nextBoundary = boundaries[i + 1]!;
    const endDate = addDaysIso(nextBoundary, -1);
    if (compareIso(startDate, endDate) > 0) continue;
    if (compareIso(endDate, context.deathDate) < 0) continue;
    if (compareIso(startDate, end) > 0) continue;

    const segStart = compareIso(startDate, context.deathDate) < 0 ? context.deathDate : startDate;
    const segEnd = compareIso(endDate, end) > 0 ? end : endDate;
    if (compareIso(segStart, segEnd) > 0) continue;

    const periodType = resolvePeriodType(segStart, segEnd, context.calculationDate);
    const inactive = isInactiveSegment(segStart, segEnd, context, events);
    if (inactive.inactive) {
      periods.push({
        startDate: segStart,
        endDate: segEnd,
        periodType,
        label: inactive.label,
        supportActive: false,
        activeFactors: [],
        shares: {},
      });
      continue;
    }

    const after = stateAtDate(context, events, segStart);
    const activeFactors = stateToFactors(after, context);
    // Paylar bir önceki hesaplı dönemden devralınarak güncellenir (çıkan çocuğun payı ana-babaya gitmez).
    carry = evolveShares(carry, activeFactors);
    const shares = buildShareEntriesFromCarry(carry, draft.shareMethod === "PERCENT" ? "PERCENT" : "PAY");

    periods.push({
      startDate: segStart,
      endDate: segEnd,
      periodType,
      note: describePeriod(segStart, segEnd, context, events, draft),
      supportActive: true,
      activeFactors,
      shares,
    });
  }

  const registry = buildFactorRegistry(context);
  const columnKeys = [
    { key: "deceased", header: "MÜTEVEFFA" },
    ...[...registry.entries()]
      .filter(([k]) => k !== "deceased")
      .map(([key, meta]) => ({
        key,
        header: meta.label,
        synthetic: meta.kind.startsWith("PROBABLE"),
      })),
  ];

  const shareRatioPeriods = periods.map((p) => ({
    startDate: p.startDate,
    endDate: p.endDate,
    label: p.label,
    note: p.note,
    periodType: p.periodType,
    shares: p.supportActive
      ? Object.fromEntries(Object.entries(p.shares).map(([k, v]) => [k, v.fraction]))
      : {},
    percentages: p.supportActive
      ? Object.fromEntries(
          Object.entries(p.shares).map(([k, v]) => [k, formatPercentageTr(v.percentage)])
        )
      : {},
    ...(p.supportActive && Object.values(p.shares).some((v) => v.differsFromFraction) ? { fractionDiffers: true } : {}),
  }));

  return {
    periods,
    shareRatioPeriods,
    columnKeys,
    personLives: context.personLives,
    probableChildAgeNotes: buildProbableChildAgeNotes(context, events, draft),
    warnings:
      context.probableMarriageAge != null &&
      events.some((e) => e.kind === "PROBABLE_MARRIAGE") &&
      !events.some((e) => e.kind === "PROBABLE_MARRIAGE" && e.date === customProbableMarriageDate(context, context.deathDate))
        ? [`Girilen farazi evlenme yaşı (${context.probableMarriageAge}) ölüm tarihinden veya eşin destekten çıkışından önceye denk geldiği için kullanılmamış; bugünkü kural (2 yıl sonra) uygulanmıştır.`]
        : [],
    errors: [],
  };
}
