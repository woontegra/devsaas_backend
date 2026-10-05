import rateLimit from "express-rate-limit";

/** Login, kayıt ve şifre sıfırlama için ortak sınır: 15 dakikada 20 istek. */
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many authentication attempts. Try again later." },
});
