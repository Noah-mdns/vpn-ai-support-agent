import rateLimit from "express-rate-limit";

const windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 15 * 60 * 1000);
const max = Number(process.env.RATE_LIMIT_MAX ?? 100);

/**
 * Simple IP-based limiter for `/v1/*`. Tune with env:
 * - RATE_LIMIT_WINDOW_MS (default 900000 = 15 min)
 * - RATE_LIMIT_MAX (default 100 requests per window)
 */
export const v1RateLimiter = rateLimit({
  windowMs: Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 15 * 60 * 1000,
  max: Number.isFinite(max) && max > 0 ? max : 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      ok: false,
      error: "Too many requests",
      details: "Rate limit exceeded. Try again later."
    });
  }
});
