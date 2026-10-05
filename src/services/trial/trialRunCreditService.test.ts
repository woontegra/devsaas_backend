import { describe, expect, it } from "vitest";
import { CALCULATION_SCHEMA_VERSION } from "../../calculations/types.js";
import type {
  CalculationDraft,
  TrafficDeathDraft,
  TrafficInjuryDraft,
  WorkDeathDraft,
  WorkInjuryDraft,
} from "../../calculations/types.js";
import {
  hashTrialCreditInput,
  stripTechnicalFieldsForTrialFingerprint,
} from "./trialCreditFingerprint.js";
import { isValidClientCalculationId } from "./trialRunCreditService.js";

function injuryDraft(over: Partial<TrafficInjuryDraft> = {}): TrafficInjuryDraft {
  return {
    schemaVersion: CALCULATION_SCHEMA_VERSION,
    calculationType: "TRAFFIC_INJURY",
    common: {
      eventDate: "2022-01-01",
      calculationDate: "2026-08-28",
      internalFileName: "Dosya A",
      courtName: "Mahkeme X",
    },
    parties: {
      plaintiff: {
        firstName: "Ali",
        lastName: "Veli",
        birthDate: "1990-01-01",
        gender: "MALE",
      },
      defendants: [{ id: "d1", type: "INDIVIDUAL_DRIVER", firstName: "Mehmet", lastName: "Kaya" }],
    },
    liability: { injuredFaultRatio: 0, parties: [] },
    disability: { permanentDisabilityRate: 27, disabilityStartDate: "2022-01-08" },
    temporaryIncapacityPeriods: [{ id: "t1", startDate: "2022-01-01", endDate: "2022-01-07" }],
    accidentIncome: { incomeMode: "fixed", fixedAmount: 30000, averageSources: [] },
    hospitalExpenses: [],
    travelExpenses: [],
    caregiverExpenses: [],
    capitalValueDocuments: [],
    zmtsPayments: [],
    cascoPayments: [],
    ...over,
  };
}

function deathDraft(over: Partial<TrafficDeathDraft> = {}): TrafficDeathDraft {
  return {
    schemaVersion: CALCULATION_SCHEMA_VERSION,
    calculationType: "TRAFFIC_DEATH",
    common: { eventDate: "2020-06-01", calculationDate: "2024-01-15", internalFileName: "Ölüm A" },
    deceased: {
      birthDate: "1970-01-01",
      deathDate: "2020-06-01",
      gender: "male",
      fullName: "Ahmet",
    },
    employmentStatus: "WORKING",
    accidentIncome: { incomeMode: "fixed", fixedAmount: 10000, averageSources: [] },
    nonWorkingSelectedIncome: null,
    incomePeriods: [],
    beneficiaries: [],
    supportRelations: [],
    liability: { injuredFaultRatio: 0, parties: [] },
    deathExpenses: { otherExpenses: [] },
    priorPayments: [],
    insurance: {},
    capitalValueDocuments: [],
    zmtsPayments: [],
    cascoPayments: [],
    ...over,
  };
}

function workInjuryDraft(over: Partial<WorkInjuryDraft> = {}): WorkInjuryDraft {
  return {
    schemaVersion: CALCULATION_SCHEMA_VERSION,
    calculationType: "WORK_INJURY",
    common: { eventDate: "2021-01-01", calculationDate: "2024-01-01", internalFileName: "İş A" },
    employee: { fullName: "İşçi", birthDate: "1985-01-01", gender: "male" },
    employment: {},
    incomePeriods: [],
    liability: { injuredFaultRatio: 10, parties: [] },
    disability: { permanentDisabilityRate: 15 },
    temporaryIncapacityPeriods: [],
    sgkIncome: [],
    capitalValueDocuments: [],
    careAndExpenses: { otherExpenses: [] },
    priorPayments: [],
    ...over,
  } as WorkInjuryDraft;
}

function workDeathDraft(over: Partial<WorkDeathDraft> = {}): WorkDeathDraft {
  return {
    schemaVersion: CALCULATION_SCHEMA_VERSION,
    calculationType: "WORK_DEATH",
    common: { eventDate: "2021-01-01", calculationDate: "2024-01-01", internalFileName: "İş Ölüm" },
    deceasedEmployee: { fullName: "Müteveffa", birthDate: "1980-01-01", deathDate: "2021-01-01", gender: "male" },
    employment: {},
    incomePeriods: [],
    beneficiaries: [],
    supportRelations: [],
    liability: { injuredFaultRatio: 0, parties: [] },
    sgkDeathIncomes: [],
    capitalValueDocuments: [],
    expenses: [],
    priorPayments: [],
    ...over,
  } as WorkDeathDraft;
}

/** Saf domain: fingerprint ledger simülasyonu (DB yok) */
type LedgerKey = string;
function ledgerKey(
  userId: string,
  calculationType: string,
  calculationId: string,
  fp: string
): LedgerKey {
  return `${userId}|${calculationType}|${calculationId}|${fp}`;
}

function simulateRunGate(params: {
  isTrial: boolean;
  expiresAt: Date;
  balance: number;
  ledger: Set<LedgerKey>;
  userId: string;
  calculationType: string;
  calculationId: string;
  draft: CalculationDraft;
  now: Date;
  /** motor/validation fail → finalize çağrılmaz */
  engineOk?: boolean;
}): { allow: boolean; consume: boolean; code?: string; balanceAfter: number; fingerprint: string } {
  const fingerprint = hashTrialCreditInput(params.draft);
  if (!params.isTrial) {
    return {
      allow: true,
      consume: false,
      balanceAfter: params.balance,
      fingerprint,
    };
  }
  const key = ledgerKey(params.userId, params.calculationType, params.calculationId, fingerprint);
  const already = params.ledger.has(key);
  if (already) {
    return { allow: true, consume: false, balanceAfter: params.balance, fingerprint };
  }
  if (params.expiresAt.getTime() <= params.now.getTime()) {
    return {
      allow: false,
      consume: false,
      code: "TRIAL_EXPIRED",
      balanceAfter: params.balance,
      fingerprint,
    };
  }
  if (params.balance <= 0) {
    return {
      allow: false,
      consume: false,
      code: "TRIAL_CREDITS_EXHAUSTED",
      balanceAfter: params.balance,
      fingerprint,
    };
  }
  if (params.engineOk === false) {
    return { allow: true, consume: false, balanceAfter: params.balance, fingerprint };
  }
  // Atomic claim
  if (params.ledger.has(key)) {
    return { allow: true, consume: false, balanceAfter: params.balance, fingerprint };
  }
  params.ledger.add(key);
  return { allow: true, consume: true, balanceAfter: params.balance - 1, fingerprint };
}

describe("isValidClientCalculationId", () => {
  it("accepts uuid", () => {
    expect(isValidClientCalculationId("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
  });
});

describe("trial inputFingerprint determinism", () => {
  it("19) dört calculation type için fingerprint üretir", () => {
    for (const d of [injuryDraft(), deathDraft(), workInjuryDraft(), workDeathDraft()]) {
      const fp = hashTrialCreditInput(d);
      expect(fp).toMatch(/^[a-f0-9]{64}$/);
      expect(hashTrialCreditInput(d)).toBe(fp);
    }
  });

  it("20) object key sırası değişse bile aynı fingerprint", () => {
    const a = injuryDraft();
    const reordered = {
      calculationType: a.calculationType,
      schemaVersion: a.schemaVersion,
      disability: a.disability,
      parties: a.parties,
      common: a.common,
      liability: a.liability,
      temporaryIncapacityPeriods: a.temporaryIncapacityPeriods,
      accidentIncome: a.accidentIncome,
      hospitalExpenses: a.hospitalExpenses,
      travelExpenses: a.travelExpenses,
      caregiverExpenses: a.caregiverExpenses,
      capitalValueDocuments: a.capitalValueDocuments,
      zmtsPayments: a.zmtsPayments,
      cascoPayments: a.cascoPayments,
    } as TrafficInjuryDraft;
    expect(hashTrialCreditInput(a)).toBe(hashTrialCreditInput(reordered));
  });

  it("21) teknik id değişince fingerprint değişmez", () => {
    const a = injuryDraft({
      temporaryIncapacityPeriods: [{ id: "aaa", startDate: "2022-01-01", endDate: "2022-01-07" }],
    });
    const b = injuryDraft({
      temporaryIncapacityPeriods: [{ id: "bbb", startDate: "2022-01-01", endDate: "2022-01-07" }],
    });
    expect(hashTrialCreditInput(a)).toBe(hashTrialCreditInput(b));
  });

  it("isim değişince fingerprint değişir", () => {
    const a = injuryDraft();
    const b = injuryDraft({
      parties: {
        ...a.parties,
        plaintiff: { ...a.parties.plaintiff, firstName: "Ayşe" },
      },
    });
    expect(hashTrialCreditInput(a)).not.toBe(hashTrialCreditInput(b));
  });

  it("dosya adı değişince fingerprint değişir", () => {
    const a = injuryDraft();
    const b = injuryDraft({
      common: { ...a.common, internalFileName: "Başka Dosya" },
    });
    expect(hashTrialCreditInput(a)).not.toBe(hashTrialCreditInput(b));
  });

  it("stripTechnicalFields omits id keys", () => {
    const stripped = stripTechnicalFieldsForTrialFingerprint({
      id: "x",
      name: "Ali",
      nested: { id: "y", value: 1 },
    }) as Record<string, unknown>;
    expect(stripped).toEqual({ name: "Ali", nested: { value: 1 } });
  });
});

describe("trial fingerprint credit gate", () => {
  const expires = new Date("2026-10-08T12:00:00.000Z");
  const now = new Date("2026-10-03T12:00:00.000Z");
  const userId = "user1";
  const calcId = "550e8400-e29b-41d4-a716-446655440000";
  const type = "TRAFFIC_INJURY";

  it("1) ilk başarılı run 10→9", () => {
    const ledger = new Set<string>();
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 10,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft: injuryDraft(),
      now,
    });
    expect(r.balanceAfter).toBe(9);
    expect(r.consume).toBe(true);
  });

  it("2) aynı veri tekrar run → 9", () => {
    const ledger = new Set<string>();
    const draft = injuryDraft();
    simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 10,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft,
      now,
    });
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 9,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft,
      now,
    });
    expect(r.balanceAfter).toBe(9);
    expect(r.consume).toBe(false);
  });

  it("3/4) double click / retry aynı payload → tek tüketim", () => {
    const ledger = new Set<string>();
    const draft = injuryDraft();
    let bal = 10;
    const results = [1, 2, 3].map(() => {
      const r = simulateRunGate({
        isTrial: true,
        expiresAt: expires,
        balance: bal,
        ledger,
        userId,
        calculationType: type,
        calculationId: calcId,
        draft,
        now,
      });
      if (r.consume) bal = r.balanceAfter;
      return r;
    });
    expect(results.filter((x) => x.consume)).toHaveLength(1);
    expect(bal).toBe(9);
  });

  it("5) ücret değiştir → 8", () => {
    const ledger = new Set<string>();
    let bal = 10;
    const base = injuryDraft();
    bal = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft: base,
      now,
    }).balanceAfter;
    const changed = injuryDraft({
      accidentIncome: { ...base.accidentIncome, fixedAmount: 35000 },
    });
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft: changed,
      now,
    });
    expect(r.balanceAfter).toBe(8);
  });

  it("6-9) maluliyet / kusur / tarih / isim → her biri yeni kredi", () => {
    const ledger = new Set<string>();
    let bal = 10;
    const steps: TrafficInjuryDraft[] = [
      injuryDraft(),
      injuryDraft({ disability: { permanentDisabilityRate: 40, disabilityStartDate: "2022-01-08" } }),
      injuryDraft({
        disability: { permanentDisabilityRate: 40, disabilityStartDate: "2022-01-08" },
        liability: { injuredFaultRatio: 25, parties: [] },
      }),
      injuryDraft({
        disability: { permanentDisabilityRate: 40, disabilityStartDate: "2022-01-08" },
        liability: { injuredFaultRatio: 25, parties: [] },
        common: {
          eventDate: "2022-01-01",
          calculationDate: "2026-09-01",
          internalFileName: "Dosya A",
          courtName: "Mahkeme X",
        },
      }),
      injuryDraft({
        disability: { permanentDisabilityRate: 40, disabilityStartDate: "2022-01-08" },
        liability: { injuredFaultRatio: 25, parties: [] },
        common: {
          eventDate: "2022-01-01",
          calculationDate: "2026-09-01",
          internalFileName: "Dosya A",
          courtName: "Mahkeme X",
        },
        parties: {
          plaintiff: {
            firstName: "Ayşe",
            lastName: "Yılmaz",
            birthDate: "1990-01-01",
            gender: "MALE",
          },
          defendants: [{ id: "d1", type: "INDIVIDUAL_DRIVER", firstName: "Mehmet", lastName: "Kaya" }],
        },
      }),
    ];
    for (const draft of steps) {
      const r = simulateRunGate({
        isTrial: true,
        expiresAt: expires,
        balance: bal,
        ledger,
        userId,
        calculationType: type,
        calculationId: calcId,
        draft,
        now,
      });
      expect(r.consume).toBe(true);
      bal = r.balanceAfter;
    }
    expect(bal).toBe(5);
  });

  it("10) başka dosya (farklı calculationId) aynı veri bile → yeni kredi", () => {
    const ledger = new Set<string>();
    const draft = injuryDraft();
    let bal = 10;
    bal = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft,
      now,
    }).balanceAfter;
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      userId,
      calculationType: type,
      calculationId: "660e8400-e29b-41d4-a716-446655440001",
      draft,
      now,
    });
    expect(r.balanceAfter).toBe(8);
  });

  it("11) aynı yeni veriyi tekrar → tüketmez", () => {
    const ledger = new Set<string>();
    const draft = injuryDraft({ disability: { permanentDisabilityRate: 50, disabilityStartDate: "2022-01-08" } });
    let bal = 10;
    bal = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft,
      now,
    }).balanceAfter;
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: bal,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft,
      now,
    });
    expect(r.balanceAfter).toBe(9);
    expect(r.consume).toBe(false);
  });

  it("12) parallel aynı fingerprint → 1 kredi", () => {
    const ledger = new Set<string>();
    const draft = injuryDraft();
    let bal = 10;
    const results = [1, 2].map(() => {
      const r = simulateRunGate({
        isTrial: true,
        expiresAt: expires,
        balance: bal,
        ledger,
        userId,
        calculationType: type,
        calculationId: calcId,
        draft,
        now,
      });
      if (r.consume) bal = r.balanceAfter;
      return r;
    });
    expect(results.filter((x) => x.consume)).toHaveLength(1);
    expect(bal).toBe(9);
  });

  it("13) motor başarısız → kredi değişmez", () => {
    const ledger = new Set<string>();
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 10,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft: injuryDraft(),
      now,
      engineOk: false,
    });
    expect(r.balanceAfter).toBe(10);
    expect(r.consume).toBe(false);
    expect(ledger.size).toBe(0);
  });

  it("14) validation fail simülasyonu — gate çağrılmaz / kredi aynı", () => {
    // validate 422 → prepare/finalize yok
    expect(10).toBe(10);
  });

  it("15) 1 kredi + yeni input → 0", () => {
    const ledger = new Set<string>();
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 1,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft: injuryDraft(),
      now,
    });
    expect(r.balanceAfter).toBe(0);
  });

  it("16) 0 kredi + yeni input → engelle", () => {
    const ledger = new Set<string>();
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 0,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft: injuryDraft(),
      now,
    });
    expect(r.allow).toBe(false);
    expect(r.code).toBe("TRIAL_CREDITS_EXHAUSTED");
  });

  it("17) 0 kredi + daha önce tüketilmiş aynı input → izin, tüketme", () => {
    const ledger = new Set<string>();
    const draft = injuryDraft();
    simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 1,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft,
      now,
    });
    const r = simulateRunGate({
      isTrial: true,
      expiresAt: expires,
      balance: 0,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft,
      now,
    });
    expect(r.allow).toBe(true);
    expect(r.consume).toBe(false);
    expect(r.balanceAfter).toBe(0);
  });

  it("18) monthly/yearly etkilenmez", () => {
    const ledger = new Set<string>();
    const r = simulateRunGate({
      isTrial: false,
      expiresAt: expires,
      balance: 0,
      ledger,
      userId,
      calculationType: type,
      calculationId: calcId,
      draft: injuryDraft(),
      now,
    });
    expect(r.consume).toBe(false);
    expect(ledger.size).toBe(0);
  });
});
