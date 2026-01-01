import {
  FeatureExtraction,
  ParsedEmail,
  RuleFinding,
  SemanticFinding,
} from "../types.js";

/**
 * Simple URL/domain/IP regexes for heuristic scanning.
 */
const URL_REGEX = /\bhttps?:\/\/[^\s"'<>]+/gi;
const IP_REGEX = /\b(?:(?:2[0-4]\d|25[0-5]|1?\d?\d)(?:\.(?!$)|$)){4}\b/g;
const HOMOGLYPH_CHAR_REGEX = /[\u0400-\u04FF\u0370-\u03FF\u00C0-\u017F]/; // Cyrillic/Greek/Latin-1 supplement
const ZERO_WIDTH_REGEX = /[\u200B-\u200F\uFEFF]/;
const URGENCY_KEYWORDS = [
  "urgent",
  "immediately",
  "asap",
  "立即",
  "紧急",
  "马上",
  "立刻",
  "尽快",
];
const FINANCIAL_KEYWORDS = [
  "invoice",
  "payment",
  "wire",
  "transfer",
  "bank",
  "付款",
  "转账",
];
const CREDENTIAL_KEYWORDS = [
  "password",
  "login",
  "account",
  "verify",
  "credential",
  "验证",
  "登录",
];

/**
 * Detect possible homoglyph usage by finding non-ASCII within ASCII-like tokens.
 */
function detectHomoglyphs(text: string): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const tokens = text.split(/\s+/);
  for (const token of tokens) {
    if (/[A-Za-z0-9]/.test(token) && HOMOGLYPH_CHAR_REGEX.test(token)) {
      findings.push({
        type: "homoglyph",
        indicator: token,
        description:
          "Detected non-ASCII characters mixed with ASCII (possible homoglyph attack).",
        severity: "medium",
      });
    }
  }
  return findings;
}

function detectZeroWidth(text: string): RuleFinding[] {
  const findings: RuleFinding[] = [];
  if (ZERO_WIDTH_REGEX.test(text)) {
    findings.push({
      type: "hidden_text",
      indicator: "zero-width",
      description: "Zero-width characters detected, possible obfuscation.",
      severity: "medium",
    });
  }
  return findings;
}

function detectUrls(text: string): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const urls = text.match(URL_REGEX) || [];
  for (const url of urls) {
    findings.push({
      type: "url",
      indicator: url,
      description: "URL found in body.",
      severity: "medium",
    });
  }
  return findings;
}

function detectIPs(text: string): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const ips = text.match(IP_REGEX) || [];
  for (const ip of ips) {
    findings.push({
      type: "ip",
      indicator: ip,
      description: "IP address found in body.",
      severity: "medium",
    });
  }
  return findings;
}

function detectHeaders(rawHeaders?: Record<string, string>): RuleFinding[] {
  if (!rawHeaders) return [];
  const findings: RuleFinding[] = [];
  const suspiciousHeaders = ["reply-to", "return-path"];
  for (const key of suspiciousHeaders) {
    const v = rawHeaders[key];
    if (v) {
      findings.push({
        type: "header",
        indicator: `${key}: ${v}`,
        description: "Header of interest detected.",
        severity: "low",
      });
    }
  }
  return findings;
}

function detectAttachments(
  attachments?: ParsedEmail["attachments"],
): RuleFinding[] {
  if (!attachments || attachments.length === 0) return [];
  return attachments.map((att) => ({
    type: "attachment",
    indicator: att.filename,
    description: `Attachment detected (${att.contentType}, ${att.size} bytes).`,
    severity: att.contentType?.startsWith("application/") ? "medium" : "low",
  }));
}

function detectUrgency(text: string): SemanticFinding[] {
  const lower = text.toLowerCase();
  const hits = URGENCY_KEYWORDS.filter((k) => lower.includes(k.toLowerCase()));
  if (!hits.length) return [];
  return [
    {
      category: "urgency",
      evidence: `Urgency keywords: ${hits.join(", ")}`,
      confidence: Math.min(30 + hits.length * 10, 90),
    },
  ];
}

function detectFinancial(text: string): SemanticFinding[] {
  const lower = text.toLowerCase();
  const hits = FINANCIAL_KEYWORDS.filter((k) =>
    lower.includes(k.toLowerCase()),
  );
  if (!hits.length) return [];
  return [
    {
      category: "financial",
      evidence: `Financial keywords: ${hits.join(", ")}`,
      confidence: Math.min(30 + hits.length * 10, 90),
    },
  ];
}

function detectCredential(text: string): SemanticFinding[] {
  const lower = text.toLowerCase();
  const hits = CREDENTIAL_KEYWORDS.filter((k) =>
    lower.includes(k.toLowerCase()),
  );
  if (!hits.length) return [];
  return [
    {
      category: "credential",
      evidence: `Credential keywords: ${hits.join(", ")}`,
      confidence: Math.min(30 + hits.length * 10, 90),
    },
  ];
}

/**
 * Heuristic detection of LLM-sounding text:
 * - Very uniform sentence lengths
 * - Excessive politeness/structure words
 */
function detectLLMSignature(text: string): SemanticFinding[] {
  const sentences = text.split(/[.!?。！？]/).filter(Boolean);
  if (sentences.length < 5) return [];
  const lengths = sentences.map((s) => s.trim().length).filter((l) => l > 0);
  if (!lengths.length) return [];

  const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  const variance =
    lengths.reduce((a, b) => a + (b - avg) * (b - avg), 0) / lengths.length;
  const cv = Math.sqrt(variance) / (avg || 1);
  // Low coefficient of variation => overly uniform text, possible LLM
  if (cv < 0.35) {
    return [
      {
        category: "llm_signature",
        evidence:
          "Low stylistic variance (uniform sentence lengths), possible LLM-generated.",
        confidence: 55,
      },
    ];
  }
  return [];
}

function mergeRuleFindings(...arrays: RuleFinding[][]): RuleFinding[] {
  return arrays.flat();
}

function mergeSemanticFindings(
  ...arrays: SemanticFinding[][]
): SemanticFinding[] {
  return arrays.flat();
}

export function runFeatureExtraction(email: ParsedEmail): FeatureExtraction {
  const body = email.text || email.html || "";
  const ruleFindings = mergeRuleFindings(
    detectUrls(body),
    detectIPs(body),
    detectHomoglyphs(body),
    detectZeroWidth(body),
    detectHeaders(email.rawHeaders),
    detectAttachments(email.attachments),
  );

  const semanticFindings = mergeSemanticFindings(
    detectUrgency(body),
    detectFinancial(body),
    detectCredential(body),
    detectLLMSignature(body),
  );

  const traditional = Array.from(
    new Set(ruleFindings.map((f) => `${f.type}: ${f.indicator}`)),
  );
  const semantic = Array.from(
    new Set(semanticFindings.map((f) => `${f.category}: ${f.evidence}`)),
  );

  return {
    traditional,
    semantic,
    ruleFindings,
    semanticFindings,
  };
}
