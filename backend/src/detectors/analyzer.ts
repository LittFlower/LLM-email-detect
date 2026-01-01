import { runFeatureExtraction } from "./features.js";
import {
  Classification,
  FeatureExtraction,
  LLMAnalysisResult,
  ParsedEmail,
  RuleFinding,
  SemanticFinding,
} from "../types.js";

type Severity = RuleFinding["severity"];

const SEVERITY_WEIGHT: Record<Severity, number> = {
  low: 5,
  medium: 12,
  high: 20,
  critical: 30,
};

const SEMANTIC_WEIGHT: Record<SemanticFinding["category"], number> = {
  urgency: 12,
  threat: 16,
  coercion: 14,
  impersonation: 18,
  llm_signature: 10,
  logic_gap: 8,
  financial: 14,
  credential: 20,
  other: 8,
};

function clamp(num: number, min: number, max: number) {
  return Math.min(Math.max(num, min), max);
}

function scoreRuleFindings(findings: RuleFinding[]): number {
  let score = 0;
  for (const f of findings) {
    score += SEVERITY_WEIGHT[f.severity] ?? 0;
  }
  // Cap rule-based contribution
  return clamp(score, 0, 65);
}

function scoreSemanticFindings(findings: SemanticFinding[]): number {
  let score = 0;
  for (const f of findings) {
    const w = SEMANTIC_WEIGHT[f.category] ?? 8;
    score += (w * f.confidence) / 100;
  }
  // Cap semantic contribution
  return clamp(score, 0, 45);
}

function classify(riskScore: number, features: FeatureExtraction): Classification {
  if (riskScore >= 75) return "phishing";
  if (riskScore >= 55) return "suspicious";
  if (features.ruleFindings.length === 0 && features.semanticFindings.length === 0) {
    return "normal";
  }
  return "suspicious";
}

function buildSummary(
  email: ParsedEmail,
  features: FeatureExtraction,
  riskScore: number,
  classification: Classification,
): string {
  const parts: string[] = [];
  parts.push(`邮件主题: ${email.subject || "（无主题）"}`);
  parts.push(`发件人: ${email.from || "未知"}`);
  parts.push(`收件人: ${email.to || "未知"}`);
  parts.push(`风险评分: ${riskScore}`);
  parts.push(`判定: ${classification.toUpperCase()}`);

  if (features.ruleFindings.length) {
    const topRules = features.ruleFindings
      .slice(0, 5)
      .map((f) => `[${f.severity}] ${f.type} -> ${f.indicator}`)
      .join("; ");
    parts.push(`传统特征: ${topRules}`);
  } else {
    parts.push("传统特征: 未发现明显异常。");
  }

  if (features.semanticFindings.length) {
    const topSem = features.semanticFindings
      .slice(0, 5)
      .map((f) => `[${f.category}] ${f.evidence}`)
      .join("; ");
    parts.push(`语义特征: ${topSem}`);
  } else {
    parts.push("语义特征: 未发现明显异常。");
  }

  if (classification === "phishing" || classification === "suspicious") {
    parts.push(
      "建议: 不要点击可疑链接或附件；通过独立渠道核实发件人；启用双因素认证；若涉及财务指令，请电话复核。",
    );
  } else {
    parts.push("建议: 保持警惕，正常处理。");
  }

  return parts.join("\n");
}

/**
 * Heuristic analyzer that scores and classifies without external LLM calls.
 * If you want to augment with an LLM, merge its result fields into this output.
 */
export async function analyzeWithHeuristics(email: ParsedEmail): Promise<LLMAnalysisResult> {
  const features = runFeatureExtraction(email);

  const ruleScore = scoreRuleFindings(features.ruleFindings);
  const semanticScore = scoreSemanticFindings(features.semanticFindings);

  // Combine with diminishing returns
  const combined = clamp(ruleScore + semanticScore * 0.9, 0, 100);

  const classification = classify(combined, features);

  const summary = buildSummary(email, features, Math.round(combined), classification);

  // Confidence: depend on how many signals we have
  const signalCount = features.ruleFindings.length + features.semanticFindings.length;
  const confidence = clamp(40 + Math.min(signalCount * 6, 50), 40, 90);

  const suggestions =
    classification === "normal"
      ? ["保持常规安全意识，勿随意泄露敏感信息。"]
      : [
          "勿点击邮件中的链接或下载附件，除非已独立验证。",
          "通过电话/内部 IM 复核发件人身份与请求真实性。",
          "若涉及账号或支付，请走正式流程并启用多因素认证。",
        ];

  const result: LLMAnalysisResult = {
    riskScore: Math.round(combined),
    classification,
    features,
    summary,
    suggestions,
  };

  return result;
}
