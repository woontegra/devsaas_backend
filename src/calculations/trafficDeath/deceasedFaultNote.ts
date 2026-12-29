/**
 * KTK m.92/j (7327 sayılı Kanun m.19, yürürlük 19.06.2021) öncesi kazalar için uyarı notu.
 * Hesap değişmez; yalnız kullanıcının dikkati çekilir. Ön yüzde aynı metin lib/deceasedFaultNote.ts içindedir.
 */
export const KTK_92J_DATE = "2021-06-19";

export function deceasedFaultOldLawNote(eventDate: string | undefined | null, deceasedFaultRate: number | undefined | null, calculationType?: string): string | null {
  if (!eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || eventDate >= KTK_92J_DATE) return null;
  if (!((deceasedFaultRate ?? 0) > 0)) return null;
  if (calculationType === "SGK_RECOURSE_DEATH" || calculationType === "MALPRACTICE_DEATH") return null;
  return "Dikkat: Kaza tarihi 19.06.2021'den öncedir. KTK m.92'nin (j) bendi (\"Destekten yoksun kalan hak sahibinin, destek şahsının kusuruna denk gelen tazminat talepleri\") 7327 sayılı Kanunla eklenmiş ve 19.06.2021'de yürürlüğe girmiştir. Program, müteveffanın kusurunu düşerek hesaplamıştır.";
}
