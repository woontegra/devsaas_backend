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

export async function lookupGeoByIp(ip: string | null | undefined): Promise<GeoLookupResult> {
  const empty: GeoLookupResult = { country: null, region: null, city: null };
  if (!ip || isPrivateOrLocalIp(ip)) return empty;

  const provider = (process.env.GEO_PROVIDER ?? "").trim().toLowerCase();
  const apiKey = process.env.GEO_API_KEY?.trim();

  // Ücretli/harici bağımlılık yoksa sessizce boş dön
  if (!provider || !apiKey) return empty;

  try {
    if (provider === "ipapi" || provider === "ip-api") {
      // ip-api.com ücretsiz katman (key opsiyonel); key yoksa zaten boş döndük.
      // Key varsa yine de basit GET — hata olursa boş.
      const url = `https://ipapi.co/${encodeURIComponent(ip)}/json/?key=${encodeURIComponent(apiKey)}`;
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
      return {
        country: data.country_name || data.country || null,
        region: data.region || null,
        city: data.city || null,
      };
    }
  } catch {
    return empty;
  }

  return empty;
}
