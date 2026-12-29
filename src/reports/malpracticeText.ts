/**
 * Tıbbi Hata (malpraktis) sayfaları trafik sayfalarının hesap ve rapor yapısını aynen kullanır.
 * Raporda yalnız kelimeler değişir: kaza → olay / tıbbi müdahale, trafiğe özel davalı adları → tıbbi hata karşılıkları.
 */
export function isMalpracticeType(t: unknown): boolean {
  return t === "MALPRACTICE_INJURY" || t === "MALPRACTICE_DEATH";
}

const L = "a-zçğıöşüâîû";
const U = "A-ZÇĞİÖŞÜÂÎÛ";
const W = `${L}${U}`;

/** Sıra önemlidir: uzun ifadeler önce. "kazanç" gibi kelimeler değişmez (kelime sınırı aranır). */
const RULES: Array<[RegExp, string]> = [
  [/TRAFİK KAZASI/g, "TIBBİ MÜDAHALE"],
  [/Trafik Kazası/g, "Tıbbi Hata"],
  [/Trafik kazası/g, "Tıbbi müdahale"],
  [/trafik kazası/g, "tıbbi müdahale"],
  [/Gerçek Kişi Şoför/g, "Hekim"],
  [/Gerçek kişi şoför/g, "Hekim"],
  [/Gerçek Kişi Araç [Ss]ahibi/g, "Kamu Hastanesi / İdare"],
  [/Gerçek kişi araç sahibi/g, "Kamu hastanesi / İdare"],
  [/Tüzel Kişi Araç [Ss]ahibi/g, "Özel Hastane / Sağlık Kuruluşu"],
  [/Tüzel kişi araç sahibi/g, "Özel hastane / sağlık kuruluşu"],
  [/İşveren Yetkilisi \/ Diğer/g, "Diğer"],
  [/İşveren yetkilisi \/ diğer/g, "Diğer"],
  [/Sigorta [Şş]irketi \(Kasko( Şirketi)?\)/g, "Mesleki sorumluluk sigortası"],
  [/Kasko Şirketinden/g, "Mesleki Sorumluluk Sigortasından"],
  [/Kasko şirketinden/g, "Mesleki sorumluluk sigortasından"],
  [/Kasko Sigortacısı/g, "Mesleki Sorumluluk Sigortacısı"],
  [/Kasko Şirketi/g, "Mesleki Sorumluluk Sigortası"],
  [/Kasko şirketi/g, "Mesleki sorumluluk sigortası"],
  [new RegExp(`(?<![${W}])Kasko(?![${W}])`, "g"), "Mesleki sorumluluk sigortası"],
  [new RegExp(`(?<![${W}])KAZA(?![${W}])`, "g"), "OLAY"],
  [new RegExp(`(?<![${W}])Kaza(dan|da|daki|nın|ya)?(?![${W}])`, "g"), "Olay"],
  [new RegExp(`(?<![${W}])kaza(dan|da|daki|nın|ya)?(?![${W}])`, "g"), "olay"],
  [/Davacı kusuru/g, "Hastanın kusuru"],
  [/Davacının kusuru/g, "Hastanın kusuru"],
];

/** "kaza" ekleri: kazadan → olaydan, kazanın → olayın, kazaya → olaya. */
const SUFFIX: Record<string, string> = { dan: "dan", da: "da", daki: "daki", nın: "ın", ya: "a" };

export function malpracticeText(s: string): string {
  let out = s;
  for (const [re, rep] of RULES) {
    out = rep === "Olay" || rep === "olay" ? out.replace(re, (_m, suf?: string) => rep + (suf ? SUFFIX[suf] ?? "" : "")) : out.replace(re, rep);
  }
  return out;
}

/** Rapor bloklarındaki / modeldeki bütün metinleri dönüştürür (sayılar ve diğer değerler aynen kalır). */
export function mapMalpracticeStrings<T>(value: T): T {
  if (typeof value === "string") return malpracticeText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => mapMalpracticeStrings(v)) as unknown as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = mapMalpracticeStrings(v);
    return out as T;
  }
  return value;
}
