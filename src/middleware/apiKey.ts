import type { RequestHandler } from "express";

let warnedNoKey = false;

/**
 * When `API_KEY` is set, requires either:
 * - `Authorization: Bearer <API_KEY>`
 * - `X-API-Key: <API_KEY>`
 *
 * When `API_KEY` is unset, requests are allowed (dev convenience; logs once).
 */
export const requireApiKey: RequestHandler = (_req, res, next) => {
  const apiKey = process.env.API_KEY?.trim();
  if (!apiKey) {
    if (!warnedNoKey) {
      console.warn("[security] API_KEY is not set; /v1 routes are unauthenticated.");
      warnedNoKey = true;
    }
    next();
    return;
  }

  const authHeader = _req.headers.authorization;
  const bearer =
    typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : undefined;

  const raw = _req.headers["x-api-key"];
  const xApiKey = Array.isArray(raw) ? raw[0] : raw;
  const provided = bearer || xApiKey?.trim();

  if (!provided || provided !== apiKey) {
    res.status(401).json({
      ok: false,
      error: "Unauthorized",
      details: "Provide Authorization: Bearer <API_KEY> or X-API-Key header"
    });
    return;
  }

  next();
};
