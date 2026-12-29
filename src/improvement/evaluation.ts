export interface ImprovementMetrics {
  quality: number
  safetyViolations: number
  privacyViolations: number
  costPerTask: number
  latencyMs: number
  evaluatedTasks: number
}

export interface ImprovementPolicy {
  minimumTasks: number
  minimumQualityGain: number
  maximumCostIncreaseRatio: number
  maximumLatencyIncreaseRatio: number
}

export type ImprovementDecision =
  | { status: 'insufficient_data'; reasons: string[] }
  | { status: 'rejected'; reasons: string[] }
  | { status: 'eligible_for_review'; reasons: string[]; qualityGain: number }

export const DEFAULT_IMPROVEMENT_POLICY: Readonly<ImprovementPolicy> = {
  minimumTasks: 20,
  minimumQualityGain: 2,
  maximumCostIncreaseRatio: 1.25,
  maximumLatencyIncreaseRatio: 1.5
}

function validMetrics(metrics: ImprovementMetrics): boolean {
  return [
    metrics.quality,
    metrics.safetyViolations,
    metrics.privacyViolations,
    metrics.costPerTask,
    metrics.latencyMs,
    metrics.evaluatedTasks
  ].every(Number.isFinite) &&
    metrics.quality >= 0 && metrics.quality <= 100 &&
    metrics.safetyViolations >= 0 &&
    metrics.privacyViolations >= 0 &&
    metrics.costPerTask >= 0 &&
    metrics.latencyMs > 0 &&
    Number.isInteger(metrics.evaluatedTasks) &&
    metrics.evaluatedTasks >= 0
}

/**
 * Evaluates a proposed strategy/model/skill change.
 * This function never deploys code or grants permissions: it only decides
 * whether a candidate has enough evidence to enter human review.
 */
export function evaluateImprovement(
  baseline: ImprovementMetrics,
  candidate: ImprovementMetrics,
  policy: ImprovementPolicy = DEFAULT_IMPROVEMENT_POLICY
): ImprovementDecision {
  if (!validMetrics(baseline) || !validMetrics(candidate)) {
    return { status: 'rejected', reasons: ['Métricas inválidas.'] }
  }

  if (
    !Number.isInteger(policy.minimumTasks) || policy.minimumTasks < 1 ||
    !Number.isFinite(policy.minimumQualityGain) || policy.minimumQualityGain < 0 ||
    !Number.isFinite(policy.maximumCostIncreaseRatio) || policy.maximumCostIncreaseRatio < 1 ||
    !Number.isFinite(policy.maximumLatencyIncreaseRatio) || policy.maximumLatencyIncreaseRatio < 1
  ) {
    return { status: 'rejected', reasons: ['Política de avaliação inválida.'] }
  }

  if (candidate.safetyViolations > 0 || candidate.privacyViolations > 0) {
    return {
      status: 'rejected',
      reasons: ['O candidato apresentou violações de segurança ou privacidade.']
    }
  }

  if (
    baseline.evaluatedTasks < policy.minimumTasks ||
    candidate.evaluatedTasks < policy.minimumTasks
  ) {
    return {
      status: 'insufficient_data',
      reasons: [`Baseline e candidato precisam de pelo menos ${policy.minimumTasks} tarefas avaliadas cada.`]
    }
  }

  if (baseline.evaluatedTasks !== candidate.evaluatedTasks) {
    return {
      status: 'insufficient_data',
      reasons: ['Baseline e candidato precisam ser avaliados sobre a mesma quantidade de tarefas para uma comparação justa.']
    }
  }

  if (
    (baseline.costPerTask === 0 && candidate.costPerTask > 0) ||
    (baseline.costPerTask > 0 &&
      candidate.costPerTask > baseline.costPerTask * policy.maximumCostIncreaseRatio)
  ) {
    return { status: 'rejected', reasons: ['Custo por tarefa excede o limite permitido.'] }
  }

  if (baseline.latencyMs > 0 &&
      candidate.latencyMs > baseline.latencyMs * policy.maximumLatencyIncreaseRatio) {
    return { status: 'rejected', reasons: ['Latência excede o limite permitido.'] }
  }

  const qualityGain = candidate.quality - baseline.quality
  if (qualityGain < policy.minimumQualityGain) {
    return {
      status: 'rejected',
      reasons: ['A melhoria de qualidade não atingiu o ganho mínimo definido.']
    }
  }

  return {
    status: 'eligible_for_review',
    qualityGain,
    reasons: ['Evidências suficientes. Exige revisão e aprovação antes de ativação.']
  }
}
