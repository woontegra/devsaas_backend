/**
 * IP geo lookup — provider abstraction.
 * API key yoksa veya private IP ise alanlar boş kalır; hata fırlatmaz.
 */

export type GeoLookupResult = {
  country: string | null;
  region: string | null;
  city: string | null;
};

export function isPrivateOrLocalIp(ip: string | null | undefined): boolean {
  if (!ip) return true;
  const v = ip.replace(/^::ffff:/, "").trim();
  if (v === "127.0.0.1" || v === "::1" || v === "localhost") return true;
  if (v.startsWith("10.")) return true;
  if (v.startsWith("192.168.")) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(v)) return true;
  if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
  return false;
}

/** Express / proxy arkasında istemci IP */
export function extractRequestIp(req: {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}): string | null {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.trim()) {
    return xf.split(",")[0]?.trim() || null;
  }
  if (Array.isArray(xf) && xf[0]) {
    return xf[0].split(",")[0]?.trim() || null;
  }
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) return realIp.trim();
  return req.ip || req.socket?.remoteAddress || null;
}

/** Aynı IP için tekrar tekrar sormamak (ücretsiz sınırı korumak) için 12 saatlik bellek önbelleği. */
const GEO_CACHE_MS = 12 * 60 * 60 * 1000;
const geoCache = new Map<string, { value: GeoLookupResult; expires: number }>();

export async function lookupGeoByIp(ip: string | null | undefined): Promise<GeoLookupResult> {
  const empty: GeoLookupResult = { country: null, region: null, city: null };
  if (!ip || isPrivateOrLocalIp(ip)) return empty;

  // Varsayılan: freeipapi.com (anahtarsız, ticari kullanıma açık, dakikada 60 sorgu). GEO_PROVIDER=none ile kapatılır.
  const provider = (process.env.GEO_PROVIDER ?? "freeipapi").trim().toLowerCase();
  const apiKey = process.env.GEO_API_KEY?.trim();
  if (provider === "none" || provider === "off") return empty;

  const cacheKey = ip.replace(/^::ffff:/, "").trim();
  const cached = geoCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;

  const remember = (value: GeoLookupResult): GeoLookupResult => {
    if (geoCache.size > 5000) geoCache.clear();
    geoCache.set(cacheKey, { value, expires: Date.now() + GEO_CACHE_MS });
    return value;
  };

  try {
    if (provider === "freeipapi") {
      // Yalnızca IP adresi gönderilir; kullanıcı bilgisi gönderilmez. Hata olursa boş döner.
      const res = await fetch(`https://free.freeipapi.com/api/v1/json/${encodeURIComponent(cacheKey)}`, {
        signal: AbortSignal.timeout(2500),
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return empty;
      const data = (await res.json()) as { countryName?: string; regionName?: string; cityName?: string };
      const clean = (v: string | undefined) => (v && v.trim() && v.trim() !== "-" ? v.trim() : null);
      const value: GeoLookupResult = {
        country: clean(data.countryName),
        region: clean(data.regionName),
        city: clean(data.cityName),
      };
      if (!value.country && !value.city) return empty;
      return remember(value);
    }
    if (provider === "ipapi" || provider === "ip-api") {
      // Yalnızca IP adresi gönderilir; kullanıcı bilgisi gönderilmez. Hata olursa boş döner.
      const url = `https://ipapi.co/${encodeURIComponent(cacheKey)}/json/${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ""}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) return empty;
      const data = (await res.json()) as {
        country_name?: string;
        country?: string;
        region?: string;
        city?: string;
        error?: boolean;
      };
      if (data.error) return empty;
      const value: GeoLookupResult = {
        country: data.country_name || data.country || null,
        region: data.region || null,
        city: data.city || null,
      };
      return remember(value);
    }
  } catch {
    return empty;
  }

  return empty;
}
