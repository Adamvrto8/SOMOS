import { beforeEach, describe, expect, it, vi } from 'vitest'

// The Spain variant has no short texts: a gist lesson played under Mexico must not break Domov after the switch.
vi.mock('../../data', async (original) => ({ ...(await original<typeof import('../../data')>()), gists: [], gistById: new Map() }))

const { getProgressionSnapshot, rememberActiveLesson, resetProgressionForTesting } = await import('../../lib/lessonProgress')
const { continueLesson } = await import('./continueLesson')
const { exerciseInfo, EXERCISES } = await import('../exercises/exercises')

const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
    key: () => null,
    length: 0,
  },
  writable: true,
})

describe('without short texts (Spain)', () => {
  beforeEach(() => {
    storage.clear()
    resetProgressionForTesting()
  })

  it('has no card for them, yet still names the exercise', () => {
    expect(EXERCISES.some((e) => e.type === 'gist')).toBe(false)
    expect(exerciseInfo('gist').label).toBe('Porozumenie textu')
  })

  it('leaves a gist lesson played last out of "continue"', () => {
    rememberActiveLesson('gist', 'all', 1, 'A1')
    const next = continueLesson(getProgressionSnapshot())
    expect(next.href).toBe('/practice/lesson?type=vocab&topic=all&level=A1&lesson=1')
  })
})
