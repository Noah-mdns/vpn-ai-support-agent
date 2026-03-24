import { loadOfflineDataset } from "./offlineData";
import type { NodeRow } from "./offlineData";
import { FeedbackInput, NodeEvidence, RegionEvidence, VersionEvidence } from "./types";

function pickRegion(input: FeedbackInput): string {
  const text = input.feedbackText.toLowerCase();
  if (text.includes("香港") || text.includes("hong kong")) return "HK";
  if (text.includes("日本") || text.includes("japan")) return "JP";
  if (text.includes("美国") || text.includes("us")) return "US";
  return input.regionHint ?? "UNKNOWN";
}

export async function checkRegion(input: FeedbackInput): Promise<RegionEvidence> {
  const { regions } = await loadOfflineDataset();
  const code = pickRegion(input);
  const matched = regions.find((r) => r.country_code === code);

  if (!matched) {
    return {
      country: code,
      isp: "Unknown",
      risk: "medium",
      note: "No exact region record found in offline dataset."
    };
  }

  return {
    country: matched.country_code,
    isp: matched.isp,
    risk: matched.risk_level,
    note: matched.note
  };
}

function hasAnyKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((k) => text.includes(k.toLowerCase()));
}

function pickNodeBySymptoms(
  nodes: NodeRow[],
  feedbackText: string,
  countryCode: string | undefined,
  reflectPass: number
): NodeRow | undefined {
  const lowered = feedbackText.toLowerCase();
  const scoped = countryCode ? nodes.filter((n) => n.country_code === countryCode) : nodes;
  if (scoped.length === 0) return undefined;

  const sortedByWorst = [...scoped].sort((a, b) => {
    if (a.health !== b.health) {
      const rank = { down: 3, degraded: 2, healthy: 1 } as const;
      return rank[b.health] - rank[a.health];
    }
    if (a.packet_loss !== b.packet_loss) return b.packet_loss - a.packet_loss;
    return b.latency_ms - a.latency_ms;
  });

  const timeoutLike = lowered.includes("超时") || lowered.includes("timeout");
  const rankList = timeoutLike ? sortedByWorst : [...scoped];
  const idx = Math.min(Math.max(reflectPass, 0), rankList.length - 1);
  return rankList[idx];
}

export async function checkNode(input: FeedbackInput, opts?: { reflectPass?: number }): Promise<NodeEvidence> {
  const reflectPass = opts?.reflectPass ?? 0;
  const { nodes, rules } = await loadOfflineDataset();
  const region = pickRegion(input);
  const picked = pickNodeBySymptoms(nodes, input.feedbackText, region, reflectPass) ?? nodes[0];

  const text = input.feedbackText.toLowerCase();
  const timeoutLike = hasAnyKeyword(text, rules.symptom_keywords.timeout);
  const slowLike = hasAnyKeyword(text, rules.symptom_keywords.slow);

  if (timeoutLike || slowLike) {
    const health =
      picked.health === "healthy" &&
      (picked.latency_ms > rules.thresholds.high_latency_ms || picked.packet_loss > rules.thresholds.high_packet_loss)
        ? "degraded"
        : picked.health;
    return {
      nodeId: picked.node_id,
      health,
      latencyMs: picked.latency_ms,
      packetLoss: picked.packet_loss
    };
  }

  return {
    nodeId: picked.node_id,
    health: picked.health,
    latencyMs: picked.latency_ms,
    packetLoss: picked.packet_loss
  };
}

function detectPlatform(input: FeedbackInput): "mac" | "windows" | "ios" | "android" {
  const os = (input.os ?? "").toLowerCase();
  if (os.includes("mac")) return "mac";
  if (os.includes("win")) return "windows";
  if (os.includes("ios") || os.includes("iphone") || os.includes("ipad")) return "ios";
  if (os.includes("android")) return "android";
  return "mac";
}

export async function checkVersion(input: FeedbackInput): Promise<VersionEvidence> {
  const { versions } = await loadOfflineDataset();
  const platform = detectPlatform(input);
  const current = input.appVersion ?? "unknown";
  const platformRows = versions.filter((row) => row.platform === platform);
  const latestRow = platformRows.find((row) => row.is_latest);
  const latest = latestRow?.version ?? current;
  const currentRow = platformRows.find((row) => row.version === current);
  const isOutdated = current === "unknown" ? false : current.localeCompare(latest, undefined, { numeric: true }) < 0;

  return {
    current,
    latest,
    isOutdated,
    knownIssue: currentRow?.known_issue_desc || (isOutdated ? "Version is behind latest stable build." : undefined)
  };
}
