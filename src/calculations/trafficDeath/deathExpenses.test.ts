import { describe, expect, it } from "vitest";
import { CALCULATION_SCHEMA_VERSION } from "../types.js";
import type { TrafficDeathDraft } from "../types.js";
import { calculateTrafficDeath } from "./calculateTrafficDeath.js";
import { migrateDeathExpenseTransport, sumDeathExpenses } from "./deathExpenses.js";

function baseDraft(overrides: Partial<TrafficDeathDraft> = {}): TrafficDeathDraft {
  return {
    schemaVersion: CALCULATION_SCHEMA_VERSION,
    calculationType: "TRAFFIC_DEATH",
    employmentStatus: "WORKING",
    common: { eventDate: "2020-06-01", calculationDate: "2026-09-28" },
    deceased: { birthDate: "1970-01-01", deathDate: "2020-06-01", gender: "male", fullName: "Ahmet" },
    deceasedFamilyInfo: {
      maritalStatus: null,
      militaryStatus: "COMPLETED",
      educationStatus: "graduate",
      educationOtherDescription: "",
      hasChildren: false,
      childrenCount: 0,
      children: [],
      militaryServiceStartDate: "1990-01-01",
      militaryServiceDurationMonths: 12,
    },
    accidentIncome: { incomeMode: "minWage", fixedAmount: null, averageSources: [] },
    nonWorkingSelectedIncome: null,
    incomePeriods: [],
    beneficiaries: [
      {
        id: "sp",
        fullName: "Ayşe",
        relation: "spouse",
        birthDate: "1975-01-01",
        gender: "female",
        claimantStatus: "PLAINTIFF",
        remarried: false,
        remarriageDate: null,
      },
    ],
    supportRelations: [],
    liability: { injuredFaultRatio: 0, parties: [], externalFaultRatio: 0 },
    deceasedFaultRate: 35,
    responsibleParties: [],
    externalFaultRate: 65,
    deathExpenses: {
      preDeathTreatment: 10000,
      funeralCost: 5000,
      otherExpenses: [{ id: "n1", name: "Nakil gideri", amount: 2000 }],
    },
    priorPayments: [],
    insurance: {},
    sosyalYardimOdenekleri: [],
    capitalValueDocuments: [],
    zmtsPayments: [],
    cascoPayments: [],
    marriageProbabilityDeduction: { under18ChildCount: 0, note: "" },
    educationExpenseDeduction: { notes: "" },
    ...overrides,
  } as TrafficDeathDraft;
}

describe("TRAFFIC_DEATH death expenses fault application", () => {
  it("migrates legacy transportCost into otherExpenses once", () => {
    const first = migrateDeathExpenseTransport({
      preDeathTreatment: 1000,
      transportCost: 2000,
      otherExpenses: [],
    });
    expect(first.transportCost).toBeUndefined();
    expect(first.otherExpenses).toEqual([
      { id: "legacy-transport", name: "Nakil gideri", amount: 2000, category: "legacy-transport" },
    ]);
    const second = migrateDeathExpenseTransport({ ...first, transportCost: 2000 });
    expect(second.otherExpenses).toHaveLength(1);
  });

  it("applies 35% deceased fault to expense groups", () => {
    const draft = baseDraft();
    const totals = sumDeathExpenses(draft, 35);
    expect(totals.grossPreDeathTreatment).toBe(10000);
    expect(totals.grossOtherExpenses).toBe(2000);
    expect(totals.grossFuneralCost).toBe(5000);
    expect(totals.grossTotal).toBe(17000);
    expect(totals.preDeathTreatment).toBe(6500);
    expect(totals.otherExpenses).toBe(1300);
    expect(totals.funeralCost).toBe(3250);
    expect(totals.total).toBe(11050);
    expect(totals.transportCost).toBe(0);
  });

  it("includes 100% at 0% fault and 0 at 100% fault", () => {
    const draft = baseDraft({ deceasedFaultRate: 0 });
    expect(sumDeathExpenses(draft, 0).total).toBe(17000);
    expect(sumDeathExpenses(draft, 100).total).toBe(0);
  });

  it("does not double-count migrated transport with otherExpenses", () => {
    const draft = baseDraft({
      deathExpenses: {
        preDeathTreatment: 10000,
        funeralCost: 5000,
        transportCost: 2000,
        otherExpenses: [{ id: "legacy-transport", name: "Nakil gideri", amount: 2000, category: "legacy-transport" }],
      },
    });
    const totals = sumDeathExpenses(draft, 35);
    expect(totals.grossOtherExpenses).toBe(2000);
    expect(totals.total).toBe(11050);
  });

  it("feeds faulted expense total into finalCompensation", () => {
    const result = calculateTrafficDeath(baseDraft());
    expect(result.deathExpenses.total).toBe(11050);
    expect(result.finalCompensation).toBe(
      Math.round((result.totalAfterClaimantInsurance! + 11050) * 100) / 100
    );
  });
});
