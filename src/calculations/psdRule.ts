/**
 * Peşin sermaye değeri (PSD) ve sosyal yardım (geçici iş göremezlik) ödeneği mahsup kuralı —
 * yaralanma ve ölüm hesaplarında ortak.
 *
 * Trafik kazası: tutar × seçim (tamamı / yarısı / düşülmesin) × her davalının kusuru.
 * İş kazası (ve SGK rücu sayfaları):
 *   İşveren payı      = tutar × işveren kusuru                      (5510 m.21/1)
 *   Üçüncü kişi payı  = (tutar ÷ 2) × üçüncü kişi kusuru            (5510 m.21/4)
 *   Dava dışı kusurun payı yalnızca işveren ile birlikte (müteselsil) sorumluluk seçildiğinde eklenir.
 * Sosyal yardım ödeneği kendi seçimlerini kullanır (işveren / üçüncü kişi, müteselsil); varsayılan
 * olarak yarım kuralı uygulanmaz (ödenek × kusur), isteyen "yarısı" seçer.
 * SGK'nın kusur uyguladığı belgeler (faultApplied) olduğu gibi düşülür.
 * Mahsup edilen tutara faiz işletilmez.
 */
export type PsdTrafficMode = "FULL" | "HALF" | "NONE";
export type PsdRole = "EMPLOYER" | "THIRD_PARTY";
export type SocialAidMode = "FULL" | "HALF";

export interface PsdSettings {
  /** PSD · trafik kazası: tamamı / yarısı / düşülmesin (boşsa tamamı) */
  trafficMode?: PsdTrafficMode;
  /** PSD · iş kazası: davalı kimliği → işveren / üçüncü kişi */
  roles?: Record<string, PsdRole>;
  /** PSD · iş kazası: işveren ile üçüncü kişi birlikte (müteselsil) sorumlu mu? Seçim zorunlu. */
  jointLiability?: boolean | null;
  /** Sosyal yardım ödeneği: tamamı (varsayılan) ya da yarım kuralı */
  socialAidMode?: SocialAidMode;
  /** Sosyal yardım ödeneği · iş kazası: davalı kimliği → işveren / üçüncü kişi */
  aidRoles?: Record<string, PsdRole>;
  /** Sosyal yardım ödeneği · iş kazası: müteselsil sorumluluk seçimi */
  aidJointLiability?: boolean | null;
}

export interface PsdParty {
  id: string;
  name: string;
  type: string;
  faultRate: number;
}

export type PsdShareRole = "DEFENDANT" | "EMPLOYER" | "THIRD_PARTY" | "EXTERNAL";

/** Hesapta payı ayrı satırda yazılan her davalı (ya da dava dışı kusur). */
export interface PsdShare {
  id: string;
  name: string;
  role: PsdShareRole;
  faultRate: number;
  /** Tutarın yarısı üzerinden mi */
  halved: boolean;
}

export interface PsdRuleResult {
  kind: "traffic" | "work";
  trafficMode?: PsdTrafficMode;
  /** Trafik: davalıların toplam kusuru (%) */
  defendantFault?: number;
  /** İş kazası: işveren sayılan davalıların toplam kusuru (%) */
  employerFault?: number;
  /** İş kazası: üçüncü kişi sayılan davalıların toplam kusuru (%) */
  thirdFault?: number;
  /** İş kazası: dava dışı kusur (%) */
  externalFault?: number;
  jointLiability?: boolean | null;
  /** Dava dışı kusurun payı eklendi mi */
  externalIncluded?: boolean;
  /** İş kazası: üçüncü kişi ve dava dışı pay yarısı üzerinden mi */
  thirdHalf?: boolean;
  /** Davalı davalı paylar */
  shares: PsdShare[];
  /** Tutarın ne kadarlık oranı düşülür (0–1) */
  rate: number;
  /** Eksik seçimler: işveren/üçüncü kişi seçilmemiş davalılar ve müteselsil seçimi */
  missingRoleNames: string[];
  missingJoint: boolean;
}

const clamp = (n: unknown) => {
  const v = typeof n === "number" && Number.isFinite(n) ? n : 0;
  return Math.min(100, Math.max(0, v));
};
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** Davalı türüne göre önerilen rol. Taşeronun rolü dosyaya göre değiştiği için önerilmez. */
export function defaultPsdRole(type: string): PsdRole | null {
  if (type === "EMPLOYER") return "EMPLOYER";
  if (type === "SUBCONTRACTOR") return null;
  return "THIRD_PARTY";
}

interface RuleParams {
  work: boolean;
  parties: PsdParty[];
  externalFaultRate?: number;
  settings?: PsdSettings | null;
}

function buildRule(
  params: RuleParams,
  opts: { trafficMode: PsdTrafficMode; roles?: Record<string, PsdRole>; joint: boolean | null; thirdHalf: boolean }
): PsdRuleResult {
  const parties = params.parties.filter((p) => clamp(p.faultRate) > 0);

  if (!params.work) {
    const mode = opts.trafficMode;
    const defendantFault = r4(parties.reduce((s, p) => s + clamp(p.faultRate), 0));
    const factor = mode === "FULL" ? 1 : mode === "HALF" ? 0.5 : 0;
    return {
      kind: "traffic",
      trafficMode: mode,
      defendantFault,
      shares:
        mode === "NONE"
          ? []
          : parties.map((p) => ({ id: p.id, name: p.name, role: "DEFENDANT" as const, faultRate: clamp(p.faultRate), halved: mode === "HALF" })),
      rate: (defendantFault / 100) * factor,
      missingRoleNames: [],
      missingJoint: false,
    };
  }

  let employerFault = 0;
  let thirdFault = 0;
  const shares: PsdShare[] = [];
  const thirdShares: PsdShare[] = [];
  const missingRoleNames: string[] = [];
  for (const p of parties) {
    const role = opts.roles?.[p.id] ?? defaultPsdRole(p.type);
    const f = clamp(p.faultRate);
    if (role === "EMPLOYER") {
      employerFault += f;
      shares.push({ id: p.id, name: p.name, role: "EMPLOYER", faultRate: f, halved: false });
    } else if (role === "THIRD_PARTY") {
      thirdFault += f;
      thirdShares.push({ id: p.id, name: p.name, role: "THIRD_PARTY", faultRate: f, halved: opts.thirdHalf });
    } else missingRoleNames.push(p.name);
  }
  employerFault = r4(employerFault);
  thirdFault = r4(thirdFault);
  const externalFault = r4(clamp(params.externalFaultRate));
  const needsJoint = employerFault > 0 && (thirdFault > 0 || externalFault > 0);
  const joint = opts.joint;
  const missingJoint = needsJoint && joint == null;
  const externalIncluded = joint === true && externalFault > 0;
  shares.push(...thirdShares);
  if (externalIncluded) {
    shares.push({ id: "__external", name: "Dava dışı kusur", role: "EXTERNAL", faultRate: externalFault, halved: opts.thirdHalf });
  }
  const extra = thirdFault + (externalIncluded ? externalFault : 0);
  const rate = employerFault / 100 + extra / (opts.thirdHalf ? 200 : 100);
  return {
    kind: "work",
    employerFault,
    thirdFault,
    externalFault,
    jointLiability: joint,
    externalIncluded,
    thirdHalf: opts.thirdHalf,
    shares,
    rate,
    missingRoleNames,
    missingJoint,
  };
}

/** Peşin sermaye değeri kuralı. */
export function resolvePsdRule(params: RuleParams): PsdRuleResult {
  const s = params.settings ?? {};
  return buildRule(params, {
    trafficMode: s.trafficMode ?? "FULL",
    roles: s.roles,
    joint: s.jointLiability ?? null,
    thirdHalf: true,
  });
}

/** Sosyal yardım (geçici iş göremezlik) ödeneği kuralı: kendi seçimleri, varsayılan yarım kuralı yok. */
export function resolveSocialAidRule(params: RuleParams): PsdRuleResult {
  const s = params.settings ?? {};
  const half = s.socialAidMode === "HALF";
  return buildRule(params, {
    trafficMode: half ? "HALF" : "FULL",
    roles: s.aidRoles,
    joint: s.aidJointLiability ?? null,
    thirdHalf: half,
  });
}

const money = (n: number) => Math.round(n * 100) / 100;

export interface PsdShareAmount {
  name: string;
  role: PsdShareRole;
  base: number;
  faultRate: number;
  amount: number;
}

export interface PsdDeductionParts {
  /** Tutarın yarısı (yarım pay varsa) */
  half: number;
  /** Davalı davalı paylar */
  items: PsdShareAmount[];
  total: number;
}

/** Düşülecek tutarı raporda yazılan ara adımlarla aynı yuvarlamayla hesaplar. */
export function psdDeductionParts(amount: number, rule: PsdRuleResult): PsdDeductionParts {
  const a = amount > 0 ? money(amount) : 0;
  const half = money(a / 2);
  const items = rule.shares.map((s) => {
    const base = s.halved ? half : a;
    return { name: s.name, role: s.role, base, faultRate: s.faultRate, amount: money(base * (s.faultRate / 100)) };
  });
  return { half, items, total: money(items.reduce((t, i) => t + i.amount, 0)) };
}

export function psdDeductionFor(amount: number, rule: PsdRuleResult): number {
  return psdDeductionParts(amount, rule).total;
}

/**
 * total: belgelerin toplamı; faultApplied: SGK'nın kusur uyguladığı belgelerin toplamı (olduğu gibi düşülür).
 */
export function sgkDeduction(total: number, faultApplied: number, rule: PsdRuleResult): number {
  const applied = Math.min(Math.max(0, money(faultApplied)), Math.max(0, money(total)));
  const normal = money(Math.max(0, total) - applied);
  return money(psdDeductionFor(normal, rule) + applied);
}

function shareLabel(s: PsdShareAmount): string {
  const lower = s.name.toLocaleLowerCase("tr-TR");
  if (s.role === "EMPLOYER") return lower.includes("işveren") ? `${s.name} payı` : `${s.name} (işveren) payı`;
  if (s.role === "THIRD_PARTY") return lower.includes("üçüncü kişi") ? `${s.name} payı` : `${s.name} (üçüncü kişi) payı`;
  if (s.role === "EXTERNAL") return "Dava dışı kusurun payı (birlikte sorumluluk)";
  return `${s.name} payı`;
}

/** Raporda ve ekranda yazılan ara adımlar. fmt tutarı birimiyle yazar (ör. "500.000,00 TL"). */
/** subject: hangi tutar için (varsayılan PSD); ör. sosyal yardım ödeneği için "Sosyal yardım ödeneği". */
export function psdExplainLines(
  amount: number,
  rule: PsdRuleResult,
  fmt: (n: number) => string,
  subject = "Peşin sermaye değeri"
): string[] {
  if (rule.kind === "traffic" && rule.trafficMode === "NONE") return [`${subject} düşülmedi (seçim: Düşülmesin).`];
  const p = psdDeductionParts(amount, rule);
  const pct = (n: number) => `%${(Math.round(n * 100) / 100).toLocaleString("tr-TR")}`;
  const lines: string[] = [];
  if (p.items.length === 0) return [`Kusurlu davalı bulunmadığından ${subject.toLocaleLowerCase("tr-TR")} düşülmedi.`];
  let halfWritten = false;
  p.items.forEach((i, k) => {
    if (rule.shares[k]?.halved && !halfWritten) {
      lines.push(`${subject}nin yarısı: ${fmt(amount)} ÷ 2 = ${fmt(p.half)}`);
      halfWritten = true;
    }
    lines.push(`${shareLabel(i)}: ${fmt(i.base)} × ${pct(i.faultRate)} = ${fmt(i.amount)}`);
  });
  if (p.items.length > 1) lines.push(`Düşülecek toplam: ${p.items.map((i) => fmt(i.amount)).join(" + ")} = ${fmt(p.total)}`);
  return lines;
}

/** Kusur uygulanmış belgeler de varsa satırlar: önce kurala göre olan kısım, sonra olduğu gibi düşülen kısım. */
export function sgkExplainLines(
  total: number,
  faultApplied: number,
  rule: PsdRuleResult,
  fmt: (n: number) => string,
  subject = "Peşin sermaye değeri"
): string[] {
  const applied = Math.min(Math.max(0, money(faultApplied)), Math.max(0, money(total)));
  if (applied <= 0) return psdExplainLines(total, rule, fmt, subject);
  const normal = money(Math.max(0, total) - applied);
  const lines: string[] = [];
  let normalPart = 0;
  if (normal > 0) {
    lines.push(`Kusur oranı uygulanacak kısım: ${fmt(normal)}`);
    lines.push(...psdExplainLines(normal, rule, fmt, subject));
    normalPart = psdDeductionFor(normal, rule);
  }
  lines.push(`SGK'nın kusur oranını uyguladığı kısım (olduğu gibi düşülür): ${fmt(applied)}`);
  if (normal > 0) lines.push(`Düşülecek ${subject.toLocaleLowerCase("tr-TR")}: ${fmt(normalPart)} + ${fmt(applied)} = ${fmt(money(normalPart + applied))}`);
  return lines;
}

/* ---------- SGK cenaze ödeneği (ölüm dosyası): cenaze giderinden düşülür ---------- */

export type FuneralAidMode = "NONE" | "FULL" | "HALF" | "MANUAL";

/** Yeni dosyada: iş kazasında ödenek × davalı kusuru, trafik kazasında düşülmez. */
export function defaultFuneralAidMode(work: boolean): FuneralAidMode {
  return work ? "FULL" : "NONE";
}

export interface FuneralAidInfo {
  amount: number;
  mode: FuneralAidMode;
  /** Elle oran (%) */
  manualRate?: number;
  /** SGK bu tutara kusur oranını uygulamış: olduğu gibi düşülür */
  faultApplied?: boolean;
}

/** Cenaze ödeneği için davalı davalı paylar (rol ayrımı yok; "yarısı" seçilirse hepsi yarı üzerinden). */
export function resolveFuneralAidRule(parties: PsdParty[], mode: FuneralAidMode): PsdRuleResult {
  return buildRule(
    { work: false, parties },
    { trafficMode: mode === "NONE" ? "NONE" : mode === "HALF" ? "HALF" : "FULL", joint: null, thirdHalf: false }
  );
}

export function funeralAidDeduction(info: FuneralAidInfo, rule: PsdRuleResult): number {
  const a = info.amount > 0 ? money(info.amount) : 0;
  if (a <= 0 || info.mode === "NONE") return 0;
  if (info.faultApplied) return a;
  if (info.mode === "MANUAL") return money(a * (clamp(info.manualRate) / 100));
  return psdDeductionFor(a, rule);
}

export function funeralAidExplainLines(info: FuneralAidInfo, rule: PsdRuleResult, fmt: (n: number) => string): string[] {
  const a = info.amount > 0 ? money(info.amount) : 0;
  if (a <= 0) return [];
  if (info.mode === "NONE") return ["Cenaze ödeneği düşülmedi (seçim: Düşülmesin)."];
  if (info.faultApplied) return [`SGK'nın kusur oranını uyguladığı cenaze ödeneği (olduğu gibi düşülür): ${fmt(a)}`];
  if (info.mode === "MANUAL") {
    const r = clamp(info.manualRate);
    return [`Cenaze ödeneği × elle girilen oran: ${fmt(a)} × %${(Math.round(r * 100) / 100).toLocaleString("tr-TR")} = ${fmt(money(a * (r / 100)))}`];
  }
  return psdExplainLines(a, rule, fmt, "Cenaze ödeneği");
}

/** İş kazası payları: rol ve müteselsil seçimleri verilerek (SGK rücu kalemleri için). */
export function resolveShareRule(
  parties: PsdParty[],
  externalFaultRate: number,
  opts: { roles?: Record<string, PsdRole>; joint?: boolean | null; thirdHalf: boolean }
): PsdRuleResult {
  return buildRule(
    { work: true, parties, externalFaultRate },
    { trafficMode: "FULL", roles: opts.roles, joint: opts.joint ?? null, thirdHalf: opts.thirdHalf }
  );
}

/** 5510 sayılı Kanun m.21'in yürürlük tarihi: bu tarihten önceki kazalarda üçüncü kişiden PSD'nin tamamı isteniyordu. */
export const PSD_OLD_LAW_DATE = "2008-10-01";

/**
 * Kaza 01.10.2008'den önceyse ve üçüncü kişi payı yarı üzerinden alınmışsa gösterilecek not; yoksa null.
 * Hesap değişmez, yalnız bilgi verilir.
 */
export function psdOldLawNote(eventDate: string | null | undefined, rule: PsdRuleResult | null | undefined): string | null {
  if (!eventDate || !rule || eventDate >= PSD_OLD_LAW_DATE) return null;
  if (rule.kind !== "work" || !rule.shares.some((s) => s.halved)) return null;
  return "Dikkat: Kaza tarihi 01.10.2008'den öncedir. Bu tarihten önceki kazalarda (506 sayılı Kanun dönemi) üçüncü kişiden peşin sermaye değerinin yarısı değil, tamamı × kusur oranı kadar istenebiliyordu. Program, 5510 sayılı Kanun m.21/4'e göre yarısını esas almıştır. Eski kural uygulanırsa üçüncü kişi payı iki katı olur.";
}
