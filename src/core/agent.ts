import { checkNode, checkRegion, checkVersion } from "./tools";
import { loadOfflineDataset } from "./offlineData";
import { AgentContext, AgentState, DiagnosisReport, FeedbackInput, RootCause, SolutionStep } from "./types";

function nextState(state: AgentState): AgentState {
  switch (state) {
    case "intake":
      return "extract";
    case "extract":
      return "collect_evidence";
    case "ask_user":
      return "output";
    case "collect_evidence":
      return "analyze";
    case "plan_solution":
      return "output";
    default:
      return "failed";
  }
}

function initContext(input: FeedbackInput): AgentContext {
  return {
    input,
    state: "intake",
    parsed: {},
    evidence: {},
    rootCauses: [],
    solutions: [],
    missingInfo: [],
    clarifyingQuestions: [],
    reflectRetries: 0,
    trace: []
  };
}

function buildClarifyingQuestion(field: string): string {
  switch (field) {
    case "appVersion":
      return "请提供你当前客户端版本号（例如 3.7.1）。";
    case "os":
      return "请提供你的系统信息（例如 macOS 14.6 / Windows 11 / iOS / Android）。";
    case "region":
      return "请提供你当前所在地区（国家/城市）或你使用的节点地区。";
    default:
      return `请补充信息：${field}`;
  }
}

function runExtract(context: AgentContext): boolean {
  const text = context.input.feedbackText;
  if (!text || text.trim().length === 0) {
    context.missingInfo.push("feedbackText");
    context.state = "failed";
    return false;
  }

  if (text.includes("香港")) context.parsed.mentionedRegion = "HK";
  if (text.includes("日本")) context.parsed.mentionedRegion = "JP";
  if (text.includes("节点")) context.parsed.mentionedNode = "mentioned";

  const missing: string[] = [];
  if (!context.input.appVersion) missing.push("appVersion");
  if (!context.input.os) missing.push("os");
  if (!context.input.regionHint && !context.parsed.mentionedRegion) missing.push("region");

  if (missing.length > 0) {
    context.missingInfo = Array.from(new Set([...context.missingInfo, ...missing]));
    context.clarifyingQuestions = missing.map(buildClarifyingQuestion);
    context.state = "ask_user";
    return false;
  }
  return true;
}

async function runCollectEvidence(context: AgentContext): Promise<void> {
  if (context.reflectRetries > 0) {
    await loadOfflineDataset(true);
  }

  const [region, node, version] = await Promise.all([
    checkRegion(context.input),
    checkNode(context.input, { reflectPass: context.reflectRetries }),
    checkVersion(context.input)
  ]);
  context.evidence.region = region;
  context.evidence.node = node;
  context.evidence.version = version;
}

function runAnalyze(context: AgentContext): void {
  const causes: RootCause[] = [];
  const node = context.evidence.node;
  const version = context.evidence.version;
  const region = context.evidence.region;

  if (node && (node.health === "degraded" || node.packetLoss > 0.08)) {
    causes.push({
      name: "Node congestion or instability",
      confidence: 0.82,
      evidence: [`health=${node.health}`, `packetLoss=${node.packetLoss}`]
    });
  }

  if (version?.isOutdated) {
    causes.push({
      name: "Outdated client version",
      confidence: 0.76,
      evidence: [`current=${version.current}`, `latest=${version.latest}`]
    });
  }

  if (region?.risk === "high" || region?.risk === "medium") {
    causes.push({
      name: "Regional network path risk",
      confidence: region.risk === "high" ? 0.8 : 0.62,
      evidence: [`country=${region.country}`, `risk=${region.risk}`]
    });
  }

  if (causes.length === 0) {
    causes.push({
      name: "Insufficient evidence",
      confidence: 0.3,
      evidence: ["No clear anomaly from current checks"]
    });
  }

  context.rootCauses = causes.sort((a, b) => b.confidence - a.confidence);
}

async function runReflect(context: AgentContext): Promise<void> {
  const { rules } = await loadOfflineDataset();
  const { low_confidence_threshold: threshold, max_reflect_retries: maxRetries } = rules.reflect;
  const top = context.rootCauses[0];
  const lowConfidence =
    !top || top.confidence < threshold || top.name === "Insufficient evidence";

  if (!lowConfidence) {
    context.state = "plan_solution";
    return;
  }

  if (context.reflectRetries < maxRetries) {
    context.reflectRetries += 1;
    context.state = "collect_evidence";
    return;
  }

  context.missingInfo = Array.from(new Set([...context.missingInfo, "low_confidence_followup"]));
  const extra =
    "当前自动诊断置信度偏低。请补充：具体报错/错误码、出现问题的时间段、是否仅某个节点或地区、切换网络（如 Wi‑Fi/蜂窝）后是否仍出现。";
  if (!context.clarifyingQuestions.includes(extra)) {
    context.clarifyingQuestions = [...context.clarifyingQuestions, extra];
  }
  context.state = "ask_user";
}

function runPlanSolution(context: AgentContext): void {
  const solutions: SolutionStep[] = [];
  for (const cause of context.rootCauses) {
    if (cause.name.includes("Node")) {
      solutions.push({
        priority: 1,
        step: "Switch to another nearby WireGuard node and retry connection.",
        expected: "Lower latency and reduced timeout rate."
      });
    }
    if (cause.name.includes("Outdated")) {
      solutions.push({
        priority: 2,
        step: "Upgrade client to latest stable version 3.8.2.",
        expected: "Avoid known handshake instability issue."
      });
    }
    if (cause.name.includes("Regional")) {
      solutions.push({
        priority: 3,
        step: "Enable smart routing and fallback DNS in app settings.",
        expected: "Improve cross-region routing reliability."
      });
    }
  }

  if (solutions.length === 0) {
    solutions.push({
      priority: 1,
      step: "Collect app logs and run in-app network diagnostics.",
      expected: "Gather enough signal for targeted troubleshooting."
    });
    context.missingInfo.push("network diagnostics result");
  }

  context.solutions = solutions;
}

function toReport(context: AgentContext): DiagnosisReport {
  return {
    ticketId: context.input.ticketId,
    status: context.missingInfo.length > 0 ? "need_more_info" : "resolved_suggestion",
    rootCauses: context.rootCauses,
    solutions: context.solutions.sort((a, b) => a.priority - b.priority),
    missingInfo: context.missingInfo,
    clarifyingQuestions: context.clarifyingQuestions,
    reflectRetriesUsed: context.reflectRetries > 0 ? context.reflectRetries : undefined,
    stateTrace: context.trace
  };
}

export async function runDiagnosis(input: FeedbackInput): Promise<DiagnosisReport> {
  const context = initContext(input);

  while (context.state !== "output" && context.state !== "failed") {
    context.trace.push(context.state);

    if (context.state === "intake") {
      context.state = nextState(context.state);
      continue;
    }

    if (context.state === "extract") {
      const ok = runExtract(context);
      if (!ok) continue;
      context.state = nextState(context.state);
      continue;
    }

    if (context.state === "ask_user") {
      context.state = nextState(context.state);
      continue;
    }

    if (context.state === "collect_evidence") {
      await runCollectEvidence(context);
      context.state = nextState(context.state);
      continue;
    }

    if (context.state === "analyze") {
      runAnalyze(context);
      context.state = "reflect";
      continue;
    }

    if (context.state === "reflect") {
      await runReflect(context);
      continue;
    }

    if (context.state === "plan_solution") {
      runPlanSolution(context);
      context.state = nextState(context.state);
      continue;
    }
  }

  if (context.state === "failed") {
    return {
      ticketId: input.ticketId,
      status: "escalated",
      rootCauses: [],
      solutions: [
        {
          priority: 1,
          step: "Escalate to human support with user logs.",
          expected: "Manual triage starts."
        }
      ],
      missingInfo: context.missingInfo.length > 0 ? context.missingInfo : ["unknown error"],
      clarifyingQuestions: context.clarifyingQuestions,
      reflectRetriesUsed: context.reflectRetries > 0 ? context.reflectRetries : undefined,
      stateTrace: [...context.trace, "failed"]
    };
  }

  context.trace.push("output");
  return toReport(context);
}
