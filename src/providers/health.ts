export interface ProviderHealthSnapshot {
  provider: string
  consecutiveFailures: number
  openUntil: number
  available: boolean
}

interface ProviderState {
  consecutiveFailures: number
  openUntil: number
}

export class ProviderHealthRegistry {
  private readonly states = new Map<string, ProviderState>()

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 30000,
    private readonly now: () => number = Date.now
  ) {
    if (!Number.isInteger(failureThreshold) || failureThreshold < 1 || failureThreshold > 20) {
      throw new Error('Limite de falhas do circuit breaker inválido.')
    }
    if (!Number.isInteger(cooldownMs) || cooldownMs < 1000 || cooldownMs > 600000) {
      throw new Error('Período de recuperação do circuit breaker inválido.')
    }
  }

  recordSuccess(provider: string): void {
    this.validateProvider(provider)
    this.states.delete(provider)
  }

  recordFailure(provider: string): void {
    this.validateProvider(provider)
    const current = this.states.get(provider) || { consecutiveFailures: 0, openUntil: 0 }
    const consecutiveFailures = current.consecutiveFailures + 1
    this.states.set(provider, {
      consecutiveFailures,
      openUntil: consecutiveFailures >= this.failureThreshold
        ? this.now() + this.cooldownMs
        : current.openUntil
    })
  }

  isAvailable(provider: string): boolean {
    this.validateProvider(provider)
    return (this.states.get(provider)?.openUntil || 0) <= this.now()
  }

  order<T extends { name: string }>(providers: T[]): T[] {
    const available = providers.filter(provider => this.isAvailable(provider.name))
    if (available.length) return available

    // If every circuit is open, probe only the provider closest to recovery.
    return [...providers].sort((a, b) =>
      (this.states.get(a.name)?.openUntil || 0) -
      (this.states.get(b.name)?.openUntil || 0)
    ).slice(0, 1)
  }

  snapshot(): ProviderHealthSnapshot[] {
    return [...this.states.entries()].map(([provider, state]) => ({
      provider,
      consecutiveFailures: state.consecutiveFailures,
      openUntil: state.openUntil,
      available: state.openUntil <= this.now()
    }))
  }

  reset(): void {
    this.states.clear()
  }

  private validateProvider(provider: string): void {
    if (typeof provider !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(provider)) {
      throw new Error('Identificador de provedor inválido.')
    }
  }
}

let registry: ProviderHealthRegistry | undefined

export function getProviderHealthRegistry(): ProviderHealthRegistry {
  registry ??= new ProviderHealthRegistry()
  return registry
}
