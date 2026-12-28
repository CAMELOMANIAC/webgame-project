/**
 * Binary min-heap priority queue storing integer node IDs paired with numeric priorities.
 * Uses parallel arrays to avoid per-push object allocation in hot pathfinding loops.
 */
export class NumberMinHeap {
  private readonly ids: number[] = [];
  private readonly priorities: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, priority: number): void {
    const ids = this.ids;
    const priorities = this.priorities;
    let index = ids.length;
    ids.push(id);
    priorities.push(priority);

    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      const parentPriority = priorities[parentIndex]!;
      if (parentPriority <= priority) break;
      ids[index] = ids[parentIndex]!;
      priorities[index] = parentPriority;
      index = parentIndex;
    }

    ids[index] = id;
    priorities[index] = priority;
  }

  peekPriority(): number {
    return this.priorities[0] ?? Infinity;
  }

  popId(): number {
    const ids = this.ids;
    const priorities = this.priorities;
    const length = ids.length;
    if (length === 0) return -1;

    const topId = ids[0]!;
    const lastId = ids.pop()!;
    const lastPriority = priorities.pop()!;
    const newLength = length - 1;

    if (newLength > 0) {
      let index = 0;
      const half = newLength >> 1;
      while (index < half) {
        let childIndex = (index << 1) + 1;
        let childPriority = priorities[childIndex]!;
        const rightIndex = childIndex + 1;
        if (rightIndex < newLength) {
          const rightPriority = priorities[rightIndex]!;
          if (rightPriority < childPriority) {
            childIndex = rightIndex;
            childPriority = rightPriority;
          }
        }
        if (lastPriority <= childPriority) break;
        ids[index] = ids[childIndex]!;
        priorities[index] = childPriority;
        index = childIndex;
      }
      ids[index] = lastId;
      priorities[index] = lastPriority;
    }

    return topId;
  }

  pop(): { id: number; priority: number } | undefined {
    if (this.ids.length === 0) return undefined;
    const priority = this.peekPriority();
    const id = this.popId();
    return { id, priority };
  }

  clear(): void {
    this.ids.length = 0;
    this.priorities.length = 0;
  }
}

export interface GraphNeighbor {
  readonly id: number;
  readonly weight: number;
}

export type GraphAdjacencyList = readonly (readonly GraphNeighbor[])[];

export interface ShortestPathTree {
  readonly sourceId: number;
  readonly distances: Float64Array;
  readonly previous: Int32Array;
}

/**
 * Computes a single-source shortest path tree over an indexed adjacency list
 * using a binary min-heap Dijkstra traversal in O((V + E) log V) time.
 */
export function buildShortestPathTree(
  adjacency: GraphAdjacencyList,
  sourceId: number,
): ShortestPathTree {
  const nodeCount = adjacency.length;
  const distances = new Float64Array(nodeCount);
  distances.fill(Infinity);
  const previous = new Int32Array(nodeCount);
  previous.fill(-1);

  if (sourceId < 0 || sourceId >= nodeCount) {
    return { sourceId, distances, previous };
  }

  distances[sourceId] = 0;
  const heap = new NumberMinHeap();
  heap.push(sourceId, 0);

  while (heap.size > 0) {
    const currentDist = heap.peekPriority();
    const currentId = heap.popId();
    if (currentDist > distances[currentId]!) continue;

    const neighbors = adjacency[currentId];
    if (!neighbors) continue;

    for (let i = 0; i < neighbors.length; i++) {
      const neighbor = neighbors[i]!;
      const nextDist = currentDist + neighbor.weight;
      if (nextDist < distances[neighbor.id]!) {
        distances[neighbor.id] = nextDist;
        previous[neighbor.id] = currentId;
        heap.push(neighbor.id, nextDist);
      }
    }
  }

  return { sourceId, distances, previous };
}

/**
 * Reconstructs the shortest path from tree.sourceId to targetId.
 * Returns [] if targetId is out of bounds or unreachable.
 */
export function reconstructPathFromTree(
  tree: ShortestPathTree,
  targetId: number,
): number[] {
  const { sourceId, distances, previous } = tree;
  const nodeCount = distances.length;
  if (
    sourceId < 0 ||
    sourceId >= nodeCount ||
    targetId < 0 ||
    targetId >= nodeCount
  ) {
    return [];
  }
  if (targetId === sourceId) return [sourceId];
  if (!Number.isFinite(distances[targetId]!)) return [];

  const path: number[] = [];
  let curr = targetId;
  while (curr !== sourceId) {
    path.push(curr);
    const prev = previous[curr]!;
    if (prev === -1) return [];
    curr = prev;
  }
  path.push(sourceId);
  path.reverse();
  return path;
}

/**
 * Reconstructs the shortest path from fromId to tree.sourceId
 * on an undirected symmetric graph without requiring a separate reversal.
 */
export function reconstructReversePathFromTree(
  tree: ShortestPathTree,
  fromId: number,
): number[] {
  const { sourceId, distances, previous } = tree;
  const nodeCount = distances.length;
  if (
    sourceId < 0 ||
    sourceId >= nodeCount ||
    fromId < 0 ||
    fromId >= nodeCount
  ) {
    return [];
  }
  if (fromId === sourceId) return [sourceId];
  if (!Number.isFinite(distances[fromId]!)) return [];

  const path: number[] = [];
  let curr = fromId;
  while (curr !== sourceId) {
    path.push(curr);
    const prev = previous[curr]!;
    if (prev === -1) return [];
    curr = prev;
  }
  path.push(sourceId);
  return path;
}
