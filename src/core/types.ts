export type AgentState =
  | "intake"
  | "extract"
  | "ask_user"
  | "collect_evidence"
  | "analyze"
  | "reflect"
  | "plan_solution"
  | "output"
  | "failed";

export interface FeedbackInput {
  ticketId: string;
  feedbackText: string;
  appVersion?: string;
  os?: string;
  regionHint?: string;
}

export interface RegionEvidence {
  country: string;
  isp: string;
  risk: "low" | "medium" | "high";
  note: string;
}

export interface NodeEvidence {
  nodeId: string;
  health: "healthy" | "degraded" | "down";
  latencyMs: number;
  packetLoss: number;
}

export interface VersionEvidence {
  current: string;
  latest: string;
  isOutdated: boolean;
  knownIssue?: string;
}

export interface EvidenceBundle {
  region?: RegionEvidence;
  node?: NodeEvidence;
  version?: VersionEvidence;
}

export interface RootCause {
  name: string;
  confidence: number;
  evidence: string[];
}

export interface SolutionStep {
  priority: number;
  step: string;
  expected: string;
}

export interface DiagnosisReport {
  ticketId: string;
  status: "resolved_suggestion" | "need_more_info" | "escalated";
  rootCauses: RootCause[];
  solutions: SolutionStep[];
  missingInfo: string[];
  clarifyingQuestions: string[];
  /** How many extra evidence passes were triggered by low-confidence reflect */
  reflectRetriesUsed?: number;
  stateTrace: AgentState[];
}

export interface AgentContext {
  input: FeedbackInput;
  state: AgentState;
  parsed: {
    mentionedRegion?: string;
    mentionedNode?: string;
  };
  evidence: EvidenceBundle;
  rootCauses: RootCause[];
  solutions: SolutionStep[];
  missingInfo: string[];
  clarifyingQuestions: string[];
  /** Completed reflect-driven re-check passes (incremented when looping back to collect_evidence) */
  reflectRetries: number;
  trace: AgentState[];
}
