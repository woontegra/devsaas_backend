import { addDaysIso, addYearsToIso, compareIso } from "../../trafficInjury/dateUtils.js";
import {
  DECEASED_KEY,
  PROBABLE_CHILD_1_KEY,
  PROBABLE_CHILD_R1_KEY,
  PROBABLE_CHILD_R2_KEY,
  PROBABLE_SPOUSE_KEY,
  probableChildLabel,
  SUPPORT_PERIOD_ASSUMPTIONS,
} from "./config.js";
import { childSupportExitDate } from "./childSupportDates.js";
import type { ParsedSupportContext, TimelineEvent } from "./types.js";

/** Pay timeline üst sınırı — TRAFFIC_DEATH: müteveffa muhtemel ömür sonu (mutlak) */
export function collectSupportEndCandidates(ctx: ParsedSupportContext): string[] {
  const dates: string[] = [ctx.deathDate];

  if (ctx.deceasedProbableLifeEndDate) {
    dates.push(ctx.deceasedProbableLifeEndDate);
  }

  if (ctx.isChildAtDeath && ctx.rearingEndDate) {
    const rearingEnd = ctx.rearingEndDate;
    if (compareIso(rearingEnd, ctx.deathDate) > 0) {
      dates.push(rearingEnd);
    }
  }

  if (ctx.militaryStartDate && ctx.militaryEndExclusive) {
    dates.push(ctx.militaryEndExclusive);
  }

  // Hak sahibi çıkışları timeline boundary üretimi için event listesinde kalır;
  // üst sınır yalnızca müteveffa muhtemel ömür sonudur (timelineEndDate).

  if (ctx.generateProbableFamily) {
    dates.push(...collectProbableFamilyEndDates(ctx));
  }

  return dates;
}

/**
 * TRAFFIC_DEATH mutlak üst sınır: müteveffanın muhtemel ömür sonu.
 * Hak sahibi destek sonları bu tarihten sonra timeline’ı uzatamaz.
 * Bu tarih SON hesap günüdür (inclusive).
 */
export function timelineEndDate(ctx: ParsedSupportContext): string {
  if (ctx.deceasedProbableLifeEndDate) {
    return ctx.deceasedProbableLifeEndDate;
  }
  return ctx.deathDate;
}

/**
 * Inclusive last support/calculation day → timeline exit boundary (start of next day).
 * When exit coincides with deceased probable life end, shift to lifeEnd+1 so the life-end
 * day remains inside the prior period (no empty life-end marker row).
 */
function exclusiveExitBoundary(
  inclusiveLastDay: string,
  deceasedProbableLifeEndDate: string | null
): string {
  if (
    deceasedProbableLifeEndDate &&
    compareIso(inclusiveLastDay, deceasedProbableLifeEndDate) === 0
  ) {
    return addDaysIso(deceasedProbableLifeEndDate, 1);
  }
  return inclusiveLastDay;
}

/**
 * Farazi aile takvimi: muhtemel evlilik tarihi ve farazi çocuk doğumları.
 * SINGLE_FULL (bekar): evlilik öğrenim/askerlik sonrası 2 yıl, çocuklar 2'şer yıl arayla.
 * FROM_DEATH (evli/dul): evlilik (varsa) ölümden 2 yıl sonra; ilk farazi çocuk evlilikten
 * (evlilik yoksa ölümden) 2 yıl sonra, sonraki 2 yıl sonra.
 */
/** Eşin çıkışı sonrası yeniden evlenme hesaba katılmış farazi aile takvimi. */
export function probableFamilySchedule(ctx: ParsedSupportContext): ReturnType<typeof baseProbableFamilySchedule> {
  const base = baseProbableFamilySchedule(ctx);
  if (!base) return base;
  const replacement = spouseReplacement(ctx);
  if (!replacement || replacement.births.size === 0) return base;
  return {
    ...base,
    children: base.children.map((c) => ({ ...c, birthDate: replacement.births.get(c.key) ?? c.birthDate })),
  };
}

/**
 * "Belirli bir yaşta" seçilmişse farazi evlenme tarihi = doğum tarihi + yaş.
 * Bu tarih başlangıç noktasından (ölüm veya eşin çıkışı) sonra değilse kullanılmaz (bugünkü kural uygulanır).
 */
export function customProbableMarriageDate(ctx: ParsedSupportContext, after: string): string | null {
  if (ctx.probableMarriageAge == null) return null;
  const d = addYearsToIso(ctx.deceasedBirthDate, ctx.probableMarriageAge);
  if (!d || compareIso(d, after) <= 0) return null;
  return d;
}

function baseProbableFamilySchedule(ctx: ParsedSupportContext): {
  preDates: string[];
  marriageDate: string | null;
  children: Array<{ key: string; birthDate: string; exitGender: "male" | "female" }>;
} | null {
  const plan = ctx.probableFamily;
  if (!plan) return null;
  const { postMilitaryWaitYears, firstProbableChildAfterMarriageYears, secondProbableChildAfterFirstYears } =
    SUPPORT_PERIOD_ASSUMPTIONS;
  const preDates: string[] = [];
  let marriageDate: string | null = null;
  let firstChildBase: string | null = null;

  if (plan.mode === "SINGLE_FULL") {
    let flowStart = ctx.deathDate;
    if (ctx.isChildAtDeath && ctx.rearingEndDate) {
      const rearingEnd = ctx.rearingEndDate;
      if (compareIso(rearingEnd, ctx.deathDate) > 0) {
        flowStart = rearingEnd;
        preDates.push(rearingEnd);
      }
    }
    if (
      ctx.deceasedGender === "male" &&
      ctx.militaryStartDate &&
      ctx.militaryEndExclusive &&
      compareIso(ctx.militaryStartDate, flowStart) >= 0
    ) {
      const milEnd = ctx.militaryEndExclusive;
      preDates.push(milEnd);
      marriageDate = addYearsToIso(milEnd, postMilitaryWaitYears);
    } else {
      marriageDate = addYearsToIso(flowStart, postMilitaryWaitYears);
    }
    marriageDate = customProbableMarriageDate(ctx, ctx.deathDate) ?? marriageDate;
    firstChildBase = marriageDate;
  } else {
    if (plan.marriage) {
      marriageDate = customProbableMarriageDate(ctx, ctx.deathDate) ?? addYearsToIso(ctx.deathDate, postMilitaryWaitYears);
      firstChildBase = marriageDate;
    } else {
      firstChildBase = ctx.deathDate;
    }
  }

  const children: Array<{ key: string; birthDate: string; exitGender: "male" | "female" }> = [];
  let prevBirth: string | null = null;
  for (const key of plan.childKeys) {
    const birth: string | null =
      prevBirth == null
        ? firstChildBase
          ? addYearsToIso(firstChildBase, firstProbableChildAfterMarriageYears)
          : null
        : addYearsToIso(prevBirth, secondProbableChildAfterFirstYears);
    if (!birth) break;
    children.push({ key, birthDate: birth, exitGender: key === PROBABLE_CHILD_1_KEY ? "female" : "male" });
    prevBirth = birth;
  }

  return { preDates, marriageDate: plan.marriage ? marriageDate : null, children };
}

/**
 * Eş (yeniden evlenme veya vefat ile) müteveffanın ömür sonundan önce destekten çıkarsa:
 * - Henüz doğmamış farazi çocuk varsa müteveffa eşin çıkışından 2 yıl sonra yeniden evlenmiş
 *   sayılır (muhtemel eş) ve kalan farazi çocuklar bu evlilikten 2'şer yıl sonra doğar.
 * - Doğacak farazi çocuk yoksa bu yalnızca seçilirse uygulanır; yeni farazi çocuk eklenmez.
 */
export function spouseReplacement(
  ctx: ParsedSupportContext
): { exitDate: string; marriageDate: string; births: Map<string, string>; extraKeys: string[] } | null {
  const sp = ctx.realSpouse;
  if (!sp?.effectiveSupportEndDate) return null;
  const lifeEnd = ctx.deceasedProbableLifeEndDate;
  if (lifeEnd && compareIso(sp.effectiveSupportEndDate, lifeEnd) >= 0) return null;
  const exitDate = exclusiveExitBoundary(sp.effectiveSupportEndDate, lifeEnd);
  if (compareIso(exitDate, ctx.deathDate) <= 0) return null;
  const { postMilitaryWaitYears, firstProbableChildAfterMarriageYears, secondProbableChildAfterFirstYears } =
    SUPPORT_PERIOD_ASSUMPTIONS;
  const marriageDate = (ctx.probableSpouseAfterExit ? customProbableMarriageDate(ctx, exitDate) : null) ?? addYearsToIso(exitDate, postMilitaryWaitYears);
  if (!marriageDate || (lifeEnd && compareIso(marriageDate, lifeEnd) > 0)) return null;

  const schedule = ctx.probableFamily && !ctx.probableFamily.marriage ? baseProbableFamilySchedule(ctx) : null;
  const pending = (schedule?.children ?? []).filter((c) => compareIso(c.birthDate, exitDate) >= 0);
  if (pending.length === 0 && !ctx.probableSpouseAfterExit) return null;

  // Seçimlik: yeni evlilikten istenen sayıda farazi çocuk (bekleyen farazi çocuklar dahil).
  const wanted = ctx.probableSpouseAfterExit ? ctx.probableSpouseAfterExitChildCount : 0;
  const extraKeys = [PROBABLE_CHILD_R1_KEY, PROBABLE_CHILD_R2_KEY].slice(0, Math.max(0, wanted - pending.length));
  const births = new Map<string, string>();
  let prev: string | null = null;
  for (const c of [...pending, ...extraKeys.map((key) => ({ key }))]) {
    const birth: string | null =
      prev == null
        ? addYearsToIso(marriageDate, firstProbableChildAfterMarriageYears)
        : addYearsToIso(prev, secondProbableChildAfterFirstYears);
    if (!birth) break;
    births.set(c.key, birth);
    prev = birth;
  }
  return { exitDate, marriageDate, births, extraKeys };
}

function collectProbableFamilyEndDates(ctx: ParsedSupportContext): string[] {
  const dates: string[] = [];
  const replacement = spouseReplacement(ctx);
  if (replacement) {
    dates.push(replacement.marriageDate);
    for (const key of replacement.extraKeys) {
      const birth = replacement.births.get(key);
      if (!birth) continue;
      dates.push(birth);
      const exit = childSupportExitDate(birth, key === PROBABLE_CHILD_R1_KEY ? "female" : "male", true);
      if (exit) dates.push(exit);
    }
  }
  const schedule = probableFamilySchedule(ctx);
  if (!schedule) return dates;
  dates.push(...schedule.preDates);
  if (schedule.marriageDate) dates.push(schedule.marriageDate);
  for (const c of schedule.children) {
    dates.push(c.birthDate);
    const exit = childSupportExitDate(c.birthDate, c.exitGender, true);
    if (exit) dates.push(exit);
  }
  return dates;
}

export function buildTimelineEvents(ctx: ParsedSupportContext): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  events.push({ date: ctx.deathDate, kind: "DEATH", label: "Ölüm" });

  if (ctx.isChildAtDeath && ctx.rearingEndDate) {
    const rearingEnd = ctx.rearingEndDate;
    if (compareIso(rearingEnd, ctx.deathDate) > 0) {
      events.push({ date: ctx.deathDate, kind: "REARING_START" });
      events.push({
        date: rearingEnd,
        kind: "REARING_END",
        label: "Yetiştirme Dönemi",
      });
    }
  }

  if (ctx.supportStartDate) {
    events.push({ date: ctx.supportStartDate, kind: "SUPPORT_START_18", label: "Destek başlangıcı (18 yaş)" });
  }

  if (
    ctx.deceasedGender === "male" &&
    ctx.militaryStartDate &&
    ctx.militaryEndExclusive
  ) {
    const milEnd = ctx.militaryEndExclusive;
    events.push({ date: ctx.militaryStartDate, kind: "MILITARY_START" });
    events.push({ date: milEnd, kind: "MILITARY_END", label: "Askerlik Dönemi" });
  }

  // Eş destekten çıkınca müteveffanın 2 yıl sonra yeniden evleneceği kabul edilir (bkz. spouseReplacement).
  const replacement = spouseReplacement(ctx);
  if (replacement) {
    events.push({
      date: replacement.marriageDate,
      kind: "PROBABLE_MARRIAGE",
      factorKey: PROBABLE_SPOUSE_KEY,
    });
    for (const key of replacement.extraKeys) {
      const birth = replacement.births.get(key);
      if (!birth || (ctx.deceasedProbableLifeEndDate && compareIso(birth, ctx.deceasedProbableLifeEndDate) > 0)) continue;
      events.push({ date: birth, kind: "PROBABLE_CHILD_BIRTH", factorKey: key });
      const exit = childSupportExitDate(birth, key === PROBABLE_CHILD_R1_KEY ? "female" : "male", true);
      if (exit) {
        events.push({
          date: exclusiveExitBoundary(exit, ctx.deceasedProbableLifeEndDate),
          kind: "PROBABLE_CHILD_EXIT",
          factorKey: key,
        });
      }
    }
  }

  const schedule = probableFamilySchedule(ctx);
  if (schedule) {
    // Muhtemel evlilik gerekiyorsa (bekar/dul) evlilik ölümden sonra olmalıdır; olmazsa farazi aile kurulmaz.
    const marriageOk = !ctx.probableFamily?.marriage || (schedule.marriageDate != null && compareIso(schedule.marriageDate, ctx.deathDate) > 0);
    if (marriageOk) {
      if (schedule.marriageDate) {
        events.push({
          date: schedule.marriageDate,
          kind: "PROBABLE_MARRIAGE",
          factorKey: PROBABLE_SPOUSE_KEY,
        });
      }
      for (const c of schedule.children) {
        if (compareIso(c.birthDate, ctx.deathDate) <= 0) break;
        events.push({
          date: c.birthDate,
          kind: "PROBABLE_CHILD_BIRTH",
          factorKey: c.key,
        });
        const exit = childSupportExitDate(c.birthDate, c.exitGender, true);
        if (exit && compareIso(exit, ctx.deathDate) > 0) {
          events.push({
            date: exclusiveExitBoundary(exit, ctx.deceasedProbableLifeEndDate),
            kind: "PROBABLE_CHILD_EXIT",
            factorKey: c.key,
          });
        }
      }
    }
  }

  // Kazadan sonra doğan çocuk doğum gününde pay hesabına girer.
  for (const child of ctx.realChildren) {
    if (!child.bornAfterDeath || !child.supportActiveAtDeath) continue;
    if (ctx.deceasedProbableLifeEndDate && compareIso(child.birthDate, ctx.deceasedProbableLifeEndDate) > 0) continue;
    events.push({ date: child.birthDate, kind: "REAL_CHILD_BIRTH", factorKey: child.key });
  }

  for (const child of ctx.realChildren) {
    if (!child.supportActiveAtDeath || !child.effectiveSupportEndDate) continue;
    const exit = child.effectiveSupportEndDate;
    if (compareIso(exit, ctx.deathDate) > 0) {
      events.push({
        date: exclusiveExitBoundary(exit, ctx.deceasedProbableLifeEndDate),
        kind: "CHILD_SUPPORT_END",
        factorKey: child.key,
      });
    }
  }

  if (ctx.realSpouse?.effectiveSupportEndDate) {
    const exit = ctx.realSpouse.effectiveSupportEndDate;
    if (compareIso(exit, ctx.deathDate) > 0) {
      events.push({
        date: exclusiveExitBoundary(exit, ctx.deceasedProbableLifeEndDate),
        kind: "SPOUSE_SUPPORT_END",
        factorKey: ctx.realSpouse.beneficiaryId,
      });
    }
  }

  if (ctx.realMother && compareIso(ctx.realMother.supportEndDate, ctx.deathDate) > 0) {
    events.push({
      date: exclusiveExitBoundary(
        ctx.realMother.supportEndDate,
        ctx.deceasedProbableLifeEndDate
      ),
      kind: "MOTHER_SUPPORT_END",
      factorKey: ctx.realMother.key,
    });
  }
  if (ctx.realFather && compareIso(ctx.realFather.supportEndDate, ctx.deathDate) > 0) {
    events.push({
      date: exclusiveExitBoundary(
        ctx.realFather.supportEndDate,
        ctx.deceasedProbableLifeEndDate
      ),
      kind: "FATHER_SUPPORT_END",
      factorKey: ctx.realFather.key,
    });
  }

  if (ctx.deceasedProbableLifeEndDate) {
    // Inclusive last calculation day = probableLifeEndDate; exit applies the next morning.
    events.push({
      date: addDaysIso(ctx.deceasedProbableLifeEndDate, 1),
      kind: "DECEASED_PROBABLE_LIFE_END",
    });
  }

  return mergeSameDateEvents(events);
}

function mergeSameDateEvents(events: TimelineEvent[]): TimelineEvent[] {
  const byDate = new Map<string, TimelineEvent[]>();
  for (const e of events) {
    const list = byDate.get(e.date) ?? [];
    list.push(e);
    byDate.set(e.date, list);
  }
  const dates = [...byDate.keys()].sort();
  const merged: TimelineEvent[] = [];
  for (const d of dates) {
    for (const e of byDate.get(d)!) {
      merged.push(e);
    }
  }
  return merged;
}

export function sortedBoundaries(ctx: ParsedSupportContext, events: TimelineEvent[]): string[] {
  const end = timelineEndDate(ctx);
  const set = new Set<string>();
  set.add(ctx.deathDate);

  const futureSplit = addDaysIso(ctx.calculationDate, 1);
  if (
    compareIso(ctx.calculationDate, ctx.deathDate) >= 0 &&
    compareIso(futureSplit, end) <= 0
  ) {
    set.add(futureSplit);
  }

  for (const e of events) {
    if (compareIso(e.date, ctx.deathDate) >= 0 && compareIso(e.date, end) <= 0) {
      set.add(e.date);
    }
  }

  const terminalBoundary = addDaysIso(end, 1);
  if (!set.has(terminalBoundary)) {
    set.add(terminalBoundary);
  }

  return [...set].sort();
}

export function resolvePeriodType(
  _segStart: string,
  segEnd: string,
  calculationDate: string
): "PAST" | "FUTURE" {
  if (compareIso(segEnd, calculationDate) <= 0) return "PAST";
  return "FUTURE";
}

export function isInactiveSegment(
  start: string,
  end: string,
  ctx: ParsedSupportContext,
  _events: TimelineEvent[]
): { inactive: boolean; label?: string } {
  // Yetiştirme dönemi normal hesaplanır (yetiştirme gideri ayrıca tazminattan düşülür).
  // Hesap yapılmayan dönemler: "18 yaşından başlat" seçiliyse 18 yaş öncesi ve askerlik dönemi.
  if (ctx.supportStartDate && compareIso(start, ctx.supportStartDate) < 0) {
    return { inactive: true, label: "18 Yaş Öncesi (destek hesaplanmaz)" };
  }
  if (ctx.militaryStartDate && ctx.militaryEndExclusive) {
    if (compareIso(end, ctx.militaryStartDate) >= 0 && compareIso(start, ctx.militaryEndExclusive) < 0) {
      return { inactive: true, label: "Askerlik Dönemi" };
    }
  }

  return { inactive: false };
}

interface ActiveState {
  deceased: boolean;
  spouse: Set<string>;
  children: Set<string>;
  mother: Set<string>;
  father: Set<string>;
  probableSpouse: boolean;
  probableChildren: Set<string>;
}

export function createInitialState(ctx: ParsedSupportContext): ActiveState {
  return {
    deceased: true,
    spouse: ctx.realSpouse ? new Set([ctx.realSpouse.beneficiaryId]) : new Set(),
    children: new Set(
      ctx.realChildren.filter((c) => c.supportActiveAtDeath && !c.bornAfterDeath).map((c) => c.key)
    ),
    mother: ctx.realMother ? new Set([ctx.realMother.key]) : new Set(),
    father: ctx.realFather ? new Set([ctx.realFather.key]) : new Set(),
    probableSpouse: false,
    probableChildren: new Set(),
  };
}

export function applyEvent(state: ActiveState, event: TimelineEvent): ActiveState {
  const next: ActiveState = {
    deceased: state.deceased,
    spouse: new Set(state.spouse),
    children: new Set(state.children),
    mother: new Set(state.mother),
    father: new Set(state.father),
    probableSpouse: state.probableSpouse,
    probableChildren: new Set(state.probableChildren),
  };

  switch (event.kind) {
    case "PROBABLE_MARRIAGE":
      next.probableSpouse = true;
      break;
    case "PROBABLE_CHILD_BIRTH":
      if (event.factorKey) next.probableChildren.add(event.factorKey);
      break;
    case "REAL_CHILD_BIRTH":
      if (event.factorKey) next.children.add(event.factorKey);
      break;
    case "PROBABLE_CHILD_EXIT":
    case "CHILD_SUPPORT_END":
      if (event.factorKey) {
        next.children.delete(event.factorKey);
        next.probableChildren.delete(event.factorKey);
      }
      break;
    case "SPOUSE_SUPPORT_END":
      if (event.factorKey) next.spouse.delete(event.factorKey);
      break;
    case "MOTHER_SUPPORT_END":
      if (event.factorKey) next.mother.delete(event.factorKey);
      break;
    case "FATHER_SUPPORT_END":
      if (event.factorKey) next.father.delete(event.factorKey);
      break;
    case "DECEASED_PROBABLE_LIFE_END":
      next.deceased = false;
      break;
    default:
      break;
  }
  return next;
}

export function stateAtDate(
  ctx: ParsedSupportContext,
  events: TimelineEvent[],
  date: string
): ActiveState {
  let state = createInitialState(ctx);
  for (const e of events) {
    if (compareIso(e.date, date) <= 0) {
      state = applyEvent(state, e);
    }
  }
  return state;
}

export function stateToFactors(state: ActiveState, _ctx: ParsedSupportContext) {
  const { units } = SUPPORT_PERIOD_ASSUMPTIONS;
  const factors = [];
  if (state.deceased) {
    factors.push({
      key: DECEASED_KEY,
      kind: "DECEASED" as const,
      label: "MÜTEVEFFA",
      units: units.deceased,
    });
  }
  for (const id of state.spouse) {
    factors.push({
      key: id,
      kind: "REAL_SPOUSE" as const,
      label: "EŞ",
      units: units.spouse,
      beneficiaryId: id,
    });
  }
  if (state.probableSpouse) {
    factors.push({
      key: PROBABLE_SPOUSE_KEY,
      kind: "PROBABLE_SPOUSE" as const,
      label: "MUHTEMEL EŞ",
      units: units.spouse,
    });
  }
  for (const id of state.children) {
    factors.push({
      key: id,
      kind: "REAL_CHILD" as const,
      label: "ÇOCUK",
      units: units.child,
      beneficiaryId: id,
    });
  }
  for (const id of state.probableChildren) {
    factors.push({
      key: id,
      kind: "PROBABLE_CHILD" as const,
      label: probableChildLabel(id),
      units: units.child,
    });
  }
  for (const id of state.mother) {
    factors.push({
      key: id,
      kind: "REAL_MOTHER" as const,
      label: "ANNE",
      units: units.parent,
      beneficiaryId: id,
    });
  }
  for (const id of state.father) {
    factors.push({
      key: id,
      kind: "REAL_FATHER" as const,
      label: "BABA",
      units: units.parent,
      beneficiaryId: id,
    });
  }
  return factors;
}

export function computeParentTransfer(
  before: ActiveState,
  after: ActiveState,
  ctx: ParsedSupportContext
): { mother?: number; father?: number } {
  const transfer: { mother?: number; father?: number } = {};
  const { units } = SUPPORT_PERIOD_ASSUMPTIONS;

  for (const id of before.mother) {
    if (!after.mother.has(id) && after.father.size > 0 && ctx.realFather) {
      transfer.mother = (transfer.mother ?? 0) + units.parent;
    }
  }
  for (const id of before.father) {
    if (!after.father.has(id) && after.mother.size > 0 && ctx.realMother) {
      transfer.father = (transfer.father ?? 0) + units.parent;
    }
  }
  return transfer;
}
