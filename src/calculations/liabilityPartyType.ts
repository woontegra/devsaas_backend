/**
 * Yaralanma sayfalarında kusur satırının davalı türü.
 * Kusur satırlarının kimliği "def-TÜR" ya da (birden fazla işveren yetkilisinde) "def-TÜR-<davalı kimliği>" biçimindedir;
 * davalı kaydının kimliğiyle eşleşmediği için tür kimlikten okunur.
 */
export function liabilityPartyType(partyId: string, defendants: { id: string; type: string }[]): string {
  const direct = defendants.find((d) => d.id === partyId);
  if (direct) return direct.type;
  const m = /^def-([A-Z_]+)/.exec(partyId ?? "");
  return m?.[1] ?? "";
}
