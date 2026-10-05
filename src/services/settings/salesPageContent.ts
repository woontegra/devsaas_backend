export type SalesTextItem = { title: string; text: string };
export type SalesShot = { id: string; caption: string; alt: string; url: string };
export type SalesSections = {
  modules: boolean;
  features: boolean;
  gallery: boolean;
  audience: boolean;
  reasons: boolean;
  demo: boolean;
  faq: boolean;
  mobile: boolean;
  closing: boolean;
};

export type SalesPageContent = {
  heroTitle: string;
  heroHeadline: string;
  heroLead: string;
  logoUrl: string;
  heroImageUrl: string;
  gallery: SalesShot[];
  modules: SalesTextItem[];
  features: SalesTextItem[];
  sections: SalesSections;
  mobileTitle: string;
  mobileText: string;
  googlePlayKicker: string;
  googlePlayLabel: string;
  googlePlayUrl: string;
  appStoreKicker: string;
  appStoreLabel: string;
  appStoreUrl: string;
};

export const DEFAULT_SALES_PAGE: SalesPageContent = {
  heroTitle: "Aktüerya Hesaplama",
  heroHeadline: "Aktüeryal Tazminat Hesaplamaları Tek Platformda",
  heroLead:
    "Trafik ve iş kazalarında yaralanma ve ölüm tazminatı hesaplamalarınızı Web, Masaüstü ve Mobil uygulamalar üzerinden yönetin.",
  logoUrl: "",
  heroImageUrl: "",
  gallery: [
    { id: "hesap-turleri", caption: "Hesap türleri", alt: "Aktüerya Hesaplama hesap türleri ekranı", url: "" },
    { id: "hesap-sonucu", caption: "Hesap sonucu", alt: "Aktüerya Hesaplama sonuç ekranı", url: "" },
    { id: "kayitli-calismalar", caption: "Kayıtlı çalışmalar", alt: "Aktüerya Hesaplama kayıtlı çalışmalar ekranı", url: "" },
  ],
  modules: [
    { title: "Trafik Kazası — Yaralanma", text: "Trafik kazasından kaynaklanan yaralanma tazminatının aktüeryal hesabı." },
    {
      title: "Trafik Kazası — Ölüm",
      text: "Trafik kazasından kaynaklanan ölüm tazminatının aktüeryal hesabı. Sonuç PDF veya Word olarak alınabilir.",
    },
    { title: "İş Kazası — Yaralanma", text: "İş kazasından kaynaklanan yaralanma tazminatının aktüeryal hesabı." },
    { title: "İş Kazası — Ölüm", text: "İş kazasından kaynaklanan ölüm tazminatının aktüeryal hesabı." },
  ],
  features: [
    { title: "Dört hesap modülü", text: "Trafik ve iş kazasında yaralanma ile ölüm hesapları aynı platformdadır." },
    { title: "Kayıtlı çalışmalar", text: "Tamamladığınız hesaplar hesabınızda saklanır." },
    { title: "Hesabı yeniden açma", text: "Kayıtlı bir çalışmayı daha sonra açıp kaldığınız yerden sürdürebilirsiniz." },
    { title: "Hesap ve lisans", text: "Profil, şifre ve lisans bilgileriniz hesabınızda yer alır." },
    { title: "Bildirim merkezi", text: "Hesabınıza gelen bildirimleri tek yerden izlersiniz." },
    { title: "Destek talebi", text: "Destek talebi açabilir ve yazışmayı aynı yerden takip edebilirsiniz." },
    { title: "Rapor çıktısı", text: "Trafik kazası ölüm hesabının sonucunu PDF veya Word olarak alabilirsiniz." },
    { title: "Web, masaüstü ve mobil", text: "Web, Windows, macOS ve mobil uygulamalar üzerinden kullanabilirsiniz." },
    { title: "Açık ve koyu görünüm", text: "Açık, koyu veya sistem görünümünden birini seçebilirsiniz." },
    {
      title: "Güvenli hesap",
      text: "Erişim kullanıcı hesabına bağlıdır. Şifrenizi unutursanız sıfırlama bağlantısı isteyebilirsiniz.",
    },
  ],
  sections: {
    modules: true,
    features: true,
    gallery: true,
    audience: true,
    reasons: true,
    demo: true,
    faq: true,
    mobile: true,
    closing: true,
  },
  mobileTitle: "Aktüerya Mobil",
  mobileText: "Android ve iOS uygulaması. Mağaza bağlantıları yayınlandığında buradan indirilebilir.",
  googlePlayKicker: "Google Play'den",
  googlePlayLabel: "İndirin",
  googlePlayUrl: "",
  appStoreKicker: "App Store'dan",
  appStoreLabel: "İndirin",
  appStoreUrl: "",
};

function text(value: unknown, fallback: string, max: number): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().slice(0, max);
  return trimmed || fallback;
}

function optionalUrl(value: unknown, max = 500): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().slice(0, max);
  if (!trimmed) return "";
  if (trimmed.startsWith("/sales-media/") || trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return "";
}

function items(value: unknown, fallback: SalesTextItem[], max: number): SalesTextItem[] {
  if (!Array.isArray(value)) return fallback.map((item) => ({ ...item }));
  const next = value.slice(0, max).map((row, index) => {
    const base = fallback[index] ?? { title: "Başlık", text: "" };
    const record = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
    return {
      title: text(record.title, base.title, 120),
      text: text(record.text, base.text, 500),
    };
  });
  return next.length ? next : fallback.map((item) => ({ ...item }));
}

export function normalizeSalesPage(raw: unknown): SalesPageContent {
  const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const sectionsRaw =
    row.sections && typeof row.sections === "object" ? (row.sections as Record<string, unknown>) : {};
  const sections = { ...DEFAULT_SALES_PAGE.sections };
  (Object.keys(sections) as (keyof SalesSections)[]).forEach((key) => {
    if (typeof sectionsRaw[key] === "boolean") sections[key] = sectionsRaw[key];
  });
  const gallery = Array.isArray(row.gallery)
    ? row.gallery.slice(0, 12).flatMap((item, index) => {
        if (!item || typeof item !== "object") return [];
        const shot = item as Record<string, unknown>;
        const id = text(shot.id, `gorsel-${index + 1}`, 40);
        return [
          {
            id,
            caption: text(shot.caption, "Ekran görüntüsü", 80),
            alt: text(shot.alt, "Aktüerya Hesaplama ekran görüntüsü", 160),
            url: optionalUrl(shot.url),
          },
        ];
      })
    : DEFAULT_SALES_PAGE.gallery.map((item) => ({ ...item }));
  return {
    heroTitle: text(row.heroTitle, DEFAULT_SALES_PAGE.heroTitle, 80),
    heroHeadline: text(row.heroHeadline, DEFAULT_SALES_PAGE.heroHeadline, 180),
    heroLead: text(row.heroLead, DEFAULT_SALES_PAGE.heroLead, 400),
    logoUrl: optionalUrl(row.logoUrl),
    heroImageUrl: optionalUrl(row.heroImageUrl),
    gallery,
    modules: items(row.modules, DEFAULT_SALES_PAGE.modules, 8),
    features: items(row.features, DEFAULT_SALES_PAGE.features, 16),
    sections,
    mobileTitle: text(row.mobileTitle, DEFAULT_SALES_PAGE.mobileTitle, 80),
    mobileText: text(row.mobileText, DEFAULT_SALES_PAGE.mobileText, 400),
    googlePlayKicker: text(row.googlePlayKicker, DEFAULT_SALES_PAGE.googlePlayKicker, 40),
    googlePlayLabel: text(row.googlePlayLabel, DEFAULT_SALES_PAGE.googlePlayLabel, 40),
    googlePlayUrl: optionalUrl(row.googlePlayUrl),
    appStoreKicker: text(row.appStoreKicker, DEFAULT_SALES_PAGE.appStoreKicker, 40),
    appStoreLabel: text(row.appStoreLabel, DEFAULT_SALES_PAGE.appStoreLabel, 40),
    appStoreUrl: optionalUrl(row.appStoreUrl),
  };
}
