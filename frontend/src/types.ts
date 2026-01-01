/* Frontend shared types */

export type Classification = 'phishing' | 'suspicious' | 'normal' | 'unknown';

export interface RuleFinding {
  type:
    | 'url'
    | 'ip'
    | 'domain'
    | 'header'
    | 'attachment'
    | 'keyword'
    | 'homoglyph'
    | 'hidden_text'
    | 'other';
  indicator: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
}

export interface SemanticFinding {
  category:
    | 'urgency'
    | 'threat'
    | 'coercion'
    | 'impersonation'
    | 'llm_signature'
    | 'logic_gap'
    | 'financial'
    | 'credential'
    | 'other';
  evidence: string;
  confidence: number; // 0-100
}

export interface FeatureExtraction {
  traditional: string[];
  semantic: string[];
  ruleFindings: RuleFinding[];
  semanticFindings: SemanticFinding[];
}

export interface AnalysisResult {
  id: string;
  fileName: string;
  uploadDate: string;
  riskScore: number;
  classification: Classification;
  confidence: number;
  features: FeatureExtraction;
  deepseekAnalysis: string;
  suggestions: string[];
}

export interface HistoryResponse {
  history: AnalysisResult[];
}
