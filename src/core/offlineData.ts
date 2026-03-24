import { promises as fs } from "fs";
import path from "path";
import { z } from "zod";

const RegionRowSchema = z.object({
  country_code: z.string().min(2),
  country_name: z.string().min(1),
  isp: z.string().min(1),
  risk_level: z.enum(["low", "medium", "high"]),
  status: z.enum(["normal", "degraded", "blocked"]),
  note: z.string().min(1)
});

const NodeRowSchema = z.object({
  node_id: z.string().min(1),
  country_code: z.string().min(2),
  city: z.string().min(1),
  protocol: z.enum(["wireguard", "openvpn"]),
  health: z.enum(["healthy", "degraded", "down"]),
  latency_ms: z.coerce.number().nonnegative(),
  packet_loss: z.coerce.number().min(0).max(1),
  bandwidth_usage: z.coerce.number().min(0).max(1),
  last_updated: z.string().min(1)
});

const VersionRowSchema = z.object({
  platform: z.enum(["mac", "windows", "ios", "android"]),
  version: z.string().min(1),
  is_latest: z.enum(["true", "false"]).transform((v) => v === "true"),
  severity: z.enum(["none", "low", "high"]),
  known_issue_code: z.string().optional().default(""),
  known_issue_desc: z.string().optional().default(""),
  suggested_action: z.string().optional().default("")
});

const RulesSchema = z.object({
  reflect: z
    .object({
      low_confidence_threshold: z.number().min(0).max(1),
      max_reflect_retries: z.number().int().nonnegative()
    })
    .default({ low_confidence_threshold: 0.55, max_reflect_retries: 1 }),
  thresholds: z.object({
    high_latency_ms: z.number().nonnegative(),
    high_packet_loss: z.number().min(0).max(1),
    high_bandwidth_usage: z.number().min(0).max(1)
  }),
  symptom_keywords: z.object({
    timeout: z.array(z.string()),
    slow: z.array(z.string()),
    disconnect: z.array(z.string())
  }),
  cause_templates: z.object({
    node_instability: z.string().min(1),
    outdated_version: z.string().min(1),
    regional_risk: z.string().min(1)
  }),
  solution_templates: z.object({
    node_instability: z.object({ step: z.string().min(1), expected: z.string().min(1) }),
    outdated_version: z.object({ step: z.string().min(1), expected: z.string().min(1) }),
    regional_risk: z.object({ step: z.string().min(1), expected: z.string().min(1) })
  })
});

export type RegionRow = z.infer<typeof RegionRowSchema>;
export type NodeRow = z.infer<typeof NodeRowSchema>;
export type VersionRow = z.infer<typeof VersionRowSchema>;
export type RulesConfig = z.infer<typeof RulesSchema>;

export interface OfflineDataset {
  regions: RegionRow[];
  nodes: NodeRow[];
  versions: VersionRow[];
  rules: RulesConfig;
}

let cachedDataset: OfflineDataset | null = null;

function parseCsv(text: string): Record<string, string>[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) return [];

  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(",").map((v) => v.trim());
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ?? "";
    });
    return row;
  });
}

async function readTextFile(projectPath: string, relativePath: string): Promise<string> {
  return fs.readFile(path.join(projectPath, relativePath), "utf8");
}

export async function loadOfflineDataset(forceReload = false): Promise<OfflineDataset> {
  if (cachedDataset && !forceReload) return cachedDataset;

  const projectRoot = path.resolve(__dirname, "..", "..");
  const [regionsText, nodesText, versionsText, rulesText] = await Promise.all([
    readTextFile(projectRoot, "data/regions.csv"),
    readTextFile(projectRoot, "data/nodes.csv"),
    readTextFile(projectRoot, "data/versions.csv"),
    readTextFile(projectRoot, "data/rules.json")
  ]);

  const regions = parseCsv(regionsText).map((row) => RegionRowSchema.parse(row));
  const nodes = parseCsv(nodesText).map((row) => NodeRowSchema.parse(row));
  const versions = parseCsv(versionsText).map((row) => VersionRowSchema.parse(row));
  const rules = RulesSchema.parse(JSON.parse(rulesText));

  cachedDataset = { regions, nodes, versions, rules };
  return cachedDataset;
}

export async function reloadOfflineDataset(): Promise<OfflineDataset> {
  return loadOfflineDataset(true);
}
