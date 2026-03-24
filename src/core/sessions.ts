import { DiagnosisReport, FeedbackInput } from "./types";
import Database from "better-sqlite3";
import path from "path";
import { mkdirSync } from "fs";

const projectRoot = path.resolve(__dirname, "..", "..");
const dataDir = path.join(projectRoot, "data");
const dbPath = path.join(dataDir, "sessions.db");

mkdirSync(dataDir, { recursive: true });

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    ticket_id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    last_report TEXT,
    updated_at TEXT NOT NULL
  );
`);

const columns = db.prepare("PRAGMA table_info(sessions)").all() as Array<{ name: string }>;
if (!columns.some((column) => column.name === "last_report")) {
  db.exec("ALTER TABLE sessions ADD COLUMN last_report TEXT");
}

const upsertStmt = db.prepare(`
  INSERT INTO sessions (ticket_id, payload, last_report, updated_at)
  VALUES (@ticketId, @payload, @lastReport, @updatedAt)
  ON CONFLICT(ticket_id) DO UPDATE SET
    payload = excluded.payload,
    last_report = excluded.last_report,
    updated_at = excluded.updated_at
`);

const getStmt = db.prepare(`
  SELECT payload, last_report, updated_at FROM sessions WHERE ticket_id = ? LIMIT 1
`);

const listStmt = db.prepare(`
  SELECT ticket_id, payload, last_report, updated_at
  FROM sessions
  ORDER BY updated_at DESC
  LIMIT ? OFFSET ?
`);

const countStmt = db.prepare(`
  SELECT COUNT(*) as total FROM sessions
`);

export interface TicketView {
  ticketId: string;
  input: FeedbackInput;
  lastReport?: DiagnosisReport;
  updatedAt: string;
}

export interface TicketListResult {
  items: TicketView[];
  page: number;
  pageSize: number;
  total: number;
}

export function upsertSession(input: FeedbackInput, report?: DiagnosisReport): void {
  upsertStmt.run({
    ticketId: input.ticketId,
    payload: JSON.stringify(input),
    lastReport: report ? JSON.stringify(report) : null,
    updatedAt: new Date().toISOString()
  });
}

export function getSession(ticketId: string): FeedbackInput | undefined {
  const row = getStmt.get(ticketId) as { payload: string } | undefined;
  if (!row) return undefined;
  return JSON.parse(row.payload) as FeedbackInput;
}

export function getTicketView(ticketId: string): TicketView | undefined {
  const row = getStmt.get(ticketId) as
    | { payload: string; last_report: string | null; updated_at: string }
    | undefined;
  if (!row) return undefined;

  return {
    ticketId,
    input: JSON.parse(row.payload) as FeedbackInput,
    lastReport: row.last_report ? (JSON.parse(row.last_report) as DiagnosisReport) : undefined,
    updatedAt: row.updated_at
  };
}

export function listTickets(page = 1, pageSize = 20): TicketListResult {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const safePageSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.min(Math.floor(pageSize), 100) : 20;
  const offset = (safePage - 1) * safePageSize;

  const rows = listStmt.all(safePageSize, offset) as Array<{
    ticket_id: string;
    payload: string;
    last_report: string | null;
    updated_at: string;
  }>;
  const totalRow = countStmt.get() as { total: number };

  return {
    items: rows.map((row) => ({
      ticketId: row.ticket_id,
      input: JSON.parse(row.payload) as FeedbackInput,
      lastReport: row.last_report ? (JSON.parse(row.last_report) as DiagnosisReport) : undefined,
      updatedAt: row.updated_at
    })),
    page: safePage,
    pageSize: safePageSize,
    total: totalRow.total
  };
}

export function mergeSessionReply(
  base: FeedbackInput,
  reply: Partial<Pick<FeedbackInput, "feedbackText" | "appVersion" | "os" | "regionHint">>
): FeedbackInput {
  return {
    ...base,
    feedbackText: reply.feedbackText ? `${base.feedbackText}\n${reply.feedbackText}` : base.feedbackText,
    appVersion: reply.appVersion ?? base.appVersion,
    os: reply.os ?? base.os,
    regionHint: reply.regionHint ?? base.regionHint
  };
}
