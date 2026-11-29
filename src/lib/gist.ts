import { gistById, gists } from '../data'
import type { Gist, Level } from '../data/types'
import { stableHash } from './corrupt'
import type { GistTask, LessonFilter } from './lesson'

// Porozumenie textu: a short text and four summaries (docs/superpowers/specs/2026-11-29-gist-exercise-design.md).

type Random = () => number

const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2']

/** The four summaries in a shuffled order: indices into gistSummaries(), 0 = the right one. */
export function gistTask(gist: Gist, random: Random): GistTask {
  const order = [0, 1, 2, 3]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return { kind: 'gist', itemId: gist.id, gist, order }
}

/** The texts of a topic and level ('all' or none: every one). */
export const gistItems = ({ topic, level }: LessonFilter): Gist[] =>
  gists.filter((g) => (!topic || topic === 'all' || g.topics.includes(topic)) && (!level || g.level === level))

/** Numbered lessons: level by level, by id, each text's summaries in an order of its own that stays put. */
export function gistPool(filter: LessonFilter): GistTask[] {
  const items = gistItems(filter)
  return LEVELS.flatMap((level) =>
    items
      .filter((g) => g.level === level)
      .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
      .map((g) => gistTask(g, stableRandom(g.id))),
  )
}

/** A task from a stored item id; undefined once the text is gone (or under the Spain variant). */
export function gistFromItem(itemId: string, random: Random): GistTask | undefined {
  const gist = gistById.get(itemId)
  return gist && gistTask(gist, random)
}

/** The same numbers for the same id (an LCG seeded by the id's hash). */
function stableRandom(id: string): Random {
  let s = stableHash(id)
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}
