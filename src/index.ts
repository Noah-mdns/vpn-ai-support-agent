import express from "express";
import path from "path";
import { existsSync, readFileSync } from "fs";
import { runDiagnosis } from "./core/agent";
import { DiagnoseReplySchema, DiagnoseRequestSchema } from "./api/schema";
import { reloadOfflineDataset } from "./core/offlineData";
import { getSession, getTicketView, listTickets, mergeSessionReply, upsertSession } from "./core/sessions";
import { requireApiKey } from "./middleware/apiKey";
import { v1RateLimiter } from "./middleware/rateLimit";

function resolvePublicDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "public"),
    path.resolve(__dirname, "..", "public"),
    path.resolve(__dirname, "..", "..", "public")
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "admin.html"))) {
      return dir;
    }
  }
  return candidates[0];
}

const publicDir = resolvePublicDir();
const adminHtml = path.join(publicDir, "admin.html");

const app = express();

function sendAdmin(_req: express.Request, res: express.Response): void {
  try {
    const html = readFileSync(adminHtml, "utf8");
    res.type("text/html; charset=utf-8").send(html);
  } catch {
    res
      .status(500)
      .type("text/plain; charset=utf-8")
      .send(`admin UI missing or unreadable.\nTried: ${adminHtml}\npublicDir: ${publicDir}\n__dirname: ${__dirname}\ncwd: ${process.cwd()}`);
  }
}

/** Register admin + health before JSON/static so nothing can shadow them */
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "vpn-ai-agent" });
});
app.get("/admin", sendAdmin);
app.get("/admin/", sendAdmin);
app.get("/admin.html", sendAdmin);
app.get("/", (_req, res) => {
  res.type("text/html; charset=utf-8").send(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>VPN AI Agent</title></head><body>
    <p>API: <a href="/health">/health</a> · Admin: <a href="/admin">/admin</a></p>
    </body></html>`
  );
});

app.use(express.json());

if (process.env.TRUST_PROXY === "1" || process.env.TRUST_PROXY === "true") {
  app.set("trust proxy", 1);
}

app.use(express.static(publicDir));

const v1 = express.Router();
v1.use(requireApiKey);
v1.use(v1RateLimiter);

v1.post("/diagnose", async (req, res) => {
  const parsed = DiagnoseRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: "Invalid request body",
      details: parsed.error.flatten()
    });
  }

  try {
    const report = await runDiagnosis(parsed.data);
    upsertSession(parsed.data, report);
    return res.json({ ok: true, report });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: "Diagnosis failed",
      details: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

/** List must be registered before `/diagnose/:ticketId` */
v1.get("/diagnose", (req, res) => {
  const page = Number(req.query.page ?? 1);
  const pageSize = Number(req.query.pageSize ?? 20);
  const result = listTickets(page, pageSize);

  return res.json({
    ok: true,
    ...result
  });
});

v1.get("/diagnose/:ticketId", (req, res) => {
  const ticketId = req.params.ticketId;
  const ticket = getTicketView(ticketId);
  if (!ticket) {
    return res.status(404).json({
      ok: false,
      error: "Ticket not found",
      details: `No ticket data for ticketId=${ticketId}`
    });
  }

  return res.json({
    ok: true,
    ticketId,
    input: ticket.input,
    lastReport: ticket.lastReport ?? null,
    updatedAt: ticket.updatedAt
  });
});

v1.post("/diagnose/:ticketId/reply", async (req, res) => {
  const ticketId = req.params.ticketId;
  const parsed = DiagnoseReplySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: "Invalid reply body",
      details: parsed.error.flatten()
    });
  }

  const existing = getSession(ticketId);
  if (!existing) {
    return res.status(404).json({
      ok: false,
      error: "Ticket session not found",
      details: `No existing diagnose session for ticketId=${ticketId}`
    });
  }

  try {
    const mergedInput = mergeSessionReply(existing, parsed.data);
    const report = await runDiagnosis(mergedInput);
    upsertSession(mergedInput, report);
    return res.json({ ok: true, report, mergedInput });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: "Diagnosis reply failed",
      details: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

v1.post("/diagnose/reload-data", async (_req, res) => {
  try {
    const dataset = await reloadOfflineDataset();
    return res.json({
      ok: true,
      message: "Offline dataset reloaded.",
      stats: {
        regions: dataset.regions.length,
        nodes: dataset.nodes.length,
        versions: dataset.versions.length
      }
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: "Failed to reload offline dataset",
      details: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

app.use("/v1", v1);

const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, () => {
  console.log(`vpn-ai-agent listening on :${port}`);
  console.log(`[admin] publicDir=${publicDir} adminHtmlExists=${existsSync(adminHtml)}`);
});
server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `[fatal] Port ${port} is already in use. Another process is serving that port — you may be seeing its 404 for /admin. Try: PORT=3001 npm run dev`
    );
  }
});
