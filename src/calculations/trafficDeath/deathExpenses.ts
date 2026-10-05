import type { DeathExpenseBlock, ExpenseItem, TrafficDeathDraft } from "../types.js";
import { applyFault } from "../trafficInjury/applyFault.js";
import { roundMoney } from "../trafficInjury/money.js";
import type { TrafficDeathExpenseTotals } from "./types.js";

export const LEGACY_TRANSPORT_CATEGORY = "legacy-transport";
export const LEGACY_TRANSPORT_NAME = "Nakil gideri";

/** Eski `transportCost` alanını otherExpenses satırına taşır; çift sayımı önler. */
export function migrateDeathExpenseTransport(block: DeathExpenseBlock): DeathExpenseBlock {
  const transport =
    typeof block.transportCost === "number" && Number.isFinite(block.transportCost) && block.transportCost > 0
      ? block.transportCost
      : 0;
  const others = [...(block.otherExpenses ?? [])];
  if (transport <= 0) {
    return {
      ...block,
      otherExpenses: others,
      ...(block.transportCost != null ? { transportCost: undefined } : {}),
    };
  }
  const hasLegacy = others.some(
    (row) =>
      row.category === LEGACY_TRANSPORT_CATEGORY ||
      (row.name.trim() === LEGACY_TRANSPORT_NAME && Math.abs((row.amount ?? 0) - transport) < 0.005)
  );
  if (!hasLegacy) {
    others.push({
      id: LEGACY_TRANSPORT_CATEGORY,
      name: LEGACY_TRANSPORT_NAME,
      amount: transport,
      category: LEGACY_TRANSPORT_CATEGORY,
    });
  }
  return {
    ...block,
    otherExpenses: others,
    transportCost: undefined,
  };
}

function positiveAmount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function sumOtherExpenses(rows: ExpenseItem[] | undefined): number {
  return roundMoney(
    (rows ?? []).reduce((sum, row) => sum + positiveAmount(row.amount), 0)
  );
}

function afterFault(amount: number, deceasedFaultRate: number): number {
  return applyFault(amount, deceasedFaultRate).totalAfterFault;
}

/** Brüt giderleri kusur sonrası hesaba dahil tutarlara çevirir. */
export function sumDeathExpenses(
  draft: TrafficDeathDraft,
  deceasedFaultRate: number
): TrafficDeathExpenseTotals {
  const block = migrateDeathExpenseTransport(draft.deathExpenses);
  const grossPreDeathTreatment = roundMoney(positiveAmount(block.preDeathTreatment));
  const grossFuneralCost = roundMoney(positiveAmount(block.funeralCost));
  const grossOtherExpenses = sumOtherExpenses(block.otherExpenses);
  const grossTotal = roundMoney(grossPreDeathTreatment + grossFuneralCost + grossOtherExpenses);

  const preDeathTreatment = afterFault(grossPreDeathTreatment, deceasedFaultRate);
  const funeralCost = afterFault(grossFuneralCost, deceasedFaultRate);
  const otherExpenses = afterFault(grossOtherExpenses, deceasedFaultRate);
  const transportCost = 0;
  const total = roundMoney(preDeathTreatment + funeralCost + otherExpenses);

  return {
    preDeathTreatment,
    funeralCost,
    transportCost,
    otherExpenses,
    total,
    grossPreDeathTreatment,
    grossFuneralCost,
    grossOtherExpenses,
    grossTotal,
  };
}
