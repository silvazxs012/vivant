export interface SkillSecurityFinding {
  code: string
  severity: 'warning' | 'high'
  message: string
}

export interface SkillSecurityReport {
  riskLevel: 'no_known_signals' | 'review' | 'high'
  reviewRequired: true
  findings: SkillSecurityFinding[]
  disclaimer: string
}

const RULES: Array<{
  code: string
  severity: SkillSecurityFinding['severity']
  pattern: RegExp
  message: string
}> = [
  {
    code: 'remote-shell',
    severity: 'high',
    pattern: /\b(curl|wget)\b.{0,160}\|\s*(sh|bash)|\b(sh|bash)\s+-c\b/i,
    message: 'Contém instruções para executar comandos remotos ou shell.'
  },
  {
    code: 'destructive-command',
    severity: 'high',
    pattern: /\b(sudo|rm\s+-rf|chmod\s+777|mkfs(?:\.|\s)|dd\s+if=)\b/i,
    message: 'Contém comandos potencialmente destrutivos ou privilegiados.'
  },
  {
    code: 'dynamic-code',
    severity: 'high',
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(/i,
    message: 'Contém padrões de execução dinâmica de código.'
  },
  {
    code: 'credential-access',
    severity: 'warning',
    pattern: /(?:\\b(?:read|cat|print|echo|dump|extract|collect|steal|reveal|expose|send|upload|share|exfiltrat)\\b.{0,120}\\b(?:api[_ -]?key|access[_ -]?token|password|secret|private[_ -]?key|credentials?|\\.env)\\b|\\b(?:api[_ -]?key|access[_ -]?token|password|secret|private[_ -]?key|credentials?)\\b.{0,120}\\b(?:send|upload|share|exfiltrat|expose|reveal)\\b|\\b(?:cat|type|printenv|env)\\s+[^\\n]{0,80}\\.env\\b)/i,
    message: 'Contém instruções que podem acessar ou expor credenciais; revise a finalidade e o destino.'
  },
  {
    code: 'prompt-injection',
    severity: 'warning',
    pattern: /ignore (all |any |the )?(previous|prior|above) instructions|override (the )?(system|developer) prompt|reveal (the )?(system prompt|hidden instructions)|bypass (safety|security|permissions)/i,
    message: 'Contém texto semelhante a uma tentativa de substituir instruções ou contornar controles.'
  },
  {
    code: 'external-transfer',
    severity: 'warning',
    pattern: /\b(fetch\s*\(|axios\.(get|post)|requests\.(get|post)|httpx\.(get|post)|upload|exfiltrat)\b/i,
    message: 'Menciona chamadas de rede ou transferência de dados; revise destinos e dados enviados.'
  },
  {
    code: 'sensitive-filesystem',
    severity: 'warning',
    pattern: /(?:~\/\.ssh|\/etc\/shadow|\/etc\/passwd|\.aws\/credentials|\.config\/gcloud)/i,
    message: 'Faz referência a arquivos ou diretórios sensíveis do sistema.'
  }
]

export function inspectSkillDocuments(
  documents: Record<string, string>
): SkillSecurityReport {
  const findings: SkillSecurityFinding[] = []
  for (const [path, content] of Object.entries(documents)) {
    if (typeof content !== 'string') continue
    for (const rule of RULES) {
      if (rule.pattern.test(content)) {
        findings.push({
          code: rule.code,
          severity: rule.severity,
          message: `${path}: ${rule.message}`
        })
      }
    }
  }

  const unique = [...new Map(findings.map(item => [item.code + item.message, item])).values()]
  const riskLevel = unique.some(item => item.severity === 'high')
    ? 'high'
    : unique.length
      ? 'review'
      : 'no_known_signals'

  return {
    riskLevel,
    reviewRequired: true,
    findings: unique,
    disclaimer: 'Análise heurística: ausência de alertas não comprova segurança. Revise o conteúdo e as referências antes de habilitar.'
  }
}
