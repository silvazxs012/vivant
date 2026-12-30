import type { MemoryStore } from './store.js'

export const MEMORY_RELATIONS = [
  'related_to',
  'supports',
  'contradicts',
  'derived_from',
  'part_of',
  'causes',
  'follows',
  'references',
  'same_as',
  'instance_of',
] as const

export type MemoryRelation = typeof MEMORY_RELATIONS[number]
export type MemoryLink = ReturnType<MemoryStore['getLinks']>[number]
export type MemoryRecord = NonNullable<ReturnType<MemoryStore['get']>>

export interface NeighborhoodOptions {
  depth?: number
  maxNodes?: number
}

export interface MemoryNeighborhood {
  rootId: string
  nodes: MemoryRecord[]
  edges: MemoryLink[]
  depth: number
}

export class MemoryGraph {
  constructor(private readonly store: MemoryStore) {}

  connect(
    sourceId: string,
    targetId: string,
    relation: MemoryRelation,
  ) {
    if (!(MEMORY_RELATIONS as readonly string[]).includes(relation)) {
      throw new Error(`Unsupported memory relation: ${relation}`)
    }

    return this.store.link(sourceId, targetId, relation)
  }

  getNeighborhood(
    rootId: string,
    { depth = 1, maxNodes = 100 }: NeighborhoodOptions = {},
  ): MemoryNeighborhood | null {
    if (!Number.isInteger(depth) || depth < 1 || depth > 5) {
      throw new Error('Depth must be an integer between 1 and 5')
    }

    if (!Number.isInteger(maxNodes) || maxNodes < 1 || maxNodes > 500) {
      throw new Error('maxNodes must be an integer between 1 and 500')
    }

    const root = this.store.get(rootId)
    if (!root) return null

    const nodes = new Map<string, MemoryRecord>([[rootId, root]])
    const edges = new Map<string, MemoryLink>()
    const visited = new Set<string>([rootId])
    const queue: Array<{ id: string; level: number }> = [
      { id: rootId, level: 0 },
    ]

    while (queue.length > 0) {
      const current = queue.shift()!
      if (current.level >= depth) continue

      for (const link of this.store.getLinks(current.id)) {
        const sourceId =
          typeof link.source_id === 'string' ? link.source_id : null
        const targetId =
          typeof link.target_id === 'string' ? link.target_id : null

        if (!sourceId || !targetId) continue

        const neighborId =
          sourceId === current.id ? targetId : sourceId

        if (!nodes.has(neighborId)) {
          if (nodes.size >= maxNodes) continue

          const neighbor = this.store.get(neighborId)
          if (!neighbor) continue

          nodes.set(neighborId, neighbor)

          if (!visited.has(neighborId)) {
            visited.add(neighborId)
            queue.push({
              id: neighborId,
              level: current.level + 1,
            })
          }
        }

        const edgeKey = `${sourceId}:${targetId}:${String(link.relation)}`
        edges.set(edgeKey, link)
      }
    }

    return {
      rootId,
      nodes: [...nodes.values()],
      edges: [...edges.values()],
      depth,
    }
  }

  getNeighbors(memoryId: string): MemoryRecord[] {
    const neighbors = new Map<string, MemoryRecord>()

    for (const link of this.store.getLinks(memoryId)) {
      const sourceId =
        typeof link.source_id === 'string' ? link.source_id : null
      const targetId =
        typeof link.target_id === 'string' ? link.target_id : null

      if (!sourceId || !targetId) continue

      const neighborId =
        sourceId === memoryId ? targetId : sourceId

      if (neighborId === memoryId || neighbors.has(neighborId)) continue

      const memory = this.store.get(neighborId)
      if (memory) neighbors.set(neighborId, memory)
    }

    return [...neighbors.values()]
  }
}
