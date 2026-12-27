export interface ComplianceFinding {
  term: string;
  reason: string;
  safeReplacement: string;
}

export interface ComplianceScanResult {
  passed: boolean;
  findings: ComplianceFinding[];
  sanitizedText: string;
}

interface ComplianceRule {
  pattern: RegExp;
  safeReplacement: string;
  reason: string;
}

const AD_POLICY_RULES: ComplianceRule[] = [
  {
    pattern: /\b(cures?|heals?|treats?|eliminates?\s+(disease|pain|acne|wrinkles|anxiety))\b/gi,
    safeReplacement: "supports everyday comfort",
    reason: "Unverified medical or cure claims trigger Meta & Google Merchant Center ad rejections.",
  },
  {
    pattern: /\b(guaranteed\s+(results?|profit|return|income|weight\s+loss|success))\b/gi,
    safeReplacement: "designed for consistent everyday performance",
    reason: "Guaranteed outcome claims violate Meta & TikTok advertising policies.",
  },
  {
    pattern: /\b(100%\s*(risk[- ]?free|effective|guaranteed|proven)|miracle|magic\s+cure)\b/gi,
    safeReplacement: "customer-tested quality",
    reason: "Absolute or miracle claims flag automated ad review systems.",
  },
  {
    pattern: /\b(instant\s+(results?|weight\s+loss|cure|relief)|overnight\s+transformation)\b/gi,
    safeReplacement: "noticeable everyday upgrade",
    reason: "Unrealistic timeframe claims frequently trigger TikTok & Meta disapprovals.",
  },
  {
    pattern: /\b(clinically\s+proven|doctor\s+recommended|fda\s+approved)\b/gi,
    safeReplacement: "thoughtfully formulated",
    reason: "Regulated endorsement claims require formal certification documentation.",
  },
  {
    pattern: /\b(get\s+rich\s+quick|effortless\s+money|zero\s+risk)\b/gi,
    safeReplacement: "streamlined workflow",
    reason: "Prohibited financial promise phrasing causes ad account restrictions.",
  },
];

export function scanAdCompliance(text: string): ComplianceScanResult {
  const findings: ComplianceFinding[] = [];
  let sanitized = text || "";

  for (const rule of AD_POLICY_RULES) {
    const matches = sanitized.match(rule.pattern);
    if (matches && matches.length > 0) {
      for (const term of Array.from(new Set(matches))) {
        findings.push({
          term,
          reason: rule.reason,
          safeReplacement: rule.safeReplacement,
        });
      }
      sanitized = sanitized.replace(rule.pattern, rule.safeReplacement);
    }
  }

  return {
    passed: findings.length === 0,
    findings,
    sanitizedText: sanitized,
  };
}
