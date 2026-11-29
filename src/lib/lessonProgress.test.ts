import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getFirstUnpassedLesson,
  getLastPathUnit,
  getLessonRecord,
  isLessonUnlocked,
  lastOpenedLessons,
  lessonKey,
  mergeProgression,
  parseProgression,
  passThreshold,
  progressionGroup,
  recordLessonAttempt,
  rememberActiveLesson,
  rememberPathUnit,
  resetProgressionForTesting,
  resumeLesson,
} from './lessonProgress'

const storage = new Map<string, string>()

// Mock localStorage for Node test runner
const mockStorage: Storage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
  key: (index: number) => Array.from(storage.keys())[index] ?? null,
  get length() {
    return storage.size
  },
}

Object.defineProperty(globalThis, 'localStorage', {
  value: mockStorage,
  writable: true,
})

describe('lessonProgress', () => {
  beforeEach(() => {
    storage.clear()
    resetProgressionForTesting()
  })

  it('knows when each exercise was last opened as its own lesson, and the unit of the path played last', () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(2000)
    rememberActiveLesson('conjugation', 'preterito', 2)
    rememberActiveLesson('cloze', 'food', 1, 'A1')
    expect(lastOpenedLessons()).toEqual(new Map([['conjugation', 1000], ['cloze', 2000]]))
    expect(getLastPathUnit()).toBeNull()
    rememberPathUnit('a1-food-2')
    expect(getLastPathUnit()).toBe('a1-food-2')
    // Signing out forgets both.
    resetProgressionForTesting()
    expect(lastOpenedLessons().size).toBe(0)
    expect(getLastPathUnit()).toBeNull()
    vi.restoreAllMocks()
  })

  it('calculates 80% pass threshold (at least 8/10)', () => {
    expect(passThreshold(10)).toBe(8)
    expect(passThreshold(9)).toBe(8)
    expect(passThreshold(8)).toBe(7)
    expect(passThreshold(5)).toBe(4)
  })

  it('creates stable lesson keys', () => {
    expect(lessonKey('cloze', 'basics', 1)).toBe('cloze:basics:1')
    expect(lessonKey('conjugation', 'presente', 3)).toBe('conjugation:presente:3')
  })

  it('keeps lesson 1 always unlocked and lesson 2 locked until lesson 1 passes', () => {
    expect(isLessonUnlocked('cloze', 'basics', 1)).toBe(true)
    expect(isLessonUnlocked('cloze', 'basics', 2)).toBe(false)

    // Score 7/10: does not pass (threshold is 8)
    const failResult = recordLessonAttempt('cloze', 'basics', 1, 7, 10)
    expect(failResult.passed).toBe(false)
    expect(failResult.newlyPassed).toBe(false)
    expect(isLessonUnlocked('cloze', 'basics', 2)).toBe(false)
    expect(getLessonRecord('cloze', 'basics', 1)?.passed).toBe(false)

    // Score 8/10: passes!
    const passResult = recordLessonAttempt('cloze', 'basics', 1, 8, 10)
    expect(passResult.passed).toBe(true)
    expect(passResult.newlyPassed).toBe(true)
    expect(isLessonUnlocked('cloze', 'basics', 2)).toBe(true)
    expect(isLessonUnlocked('cloze', 'basics', 3)).toBe(false)
  })

  it('determines the first unpassed lesson correctly', () => {
    expect(getFirstUnpassedLesson('cloze', 'basics', 3)).toBe(1)

    recordLessonAttempt('cloze', 'basics', 1, 9, 10)
    expect(getFirstUnpassedLesson('cloze', 'basics', 3)).toBe(2)

    recordLessonAttempt('cloze', 'basics', 2, 7, 10) // failed attempt
    expect(getFirstUnpassedLesson('cloze', 'basics', 3)).toBe(2)

    recordLessonAttempt('cloze', 'basics', 2, 10, 10) // passed
    expect(getFirstUnpassedLesson('cloze', 'basics', 3)).toBe(3)
  })

  it('distinguishes progression groups by level', () => {
    expect(progressionGroup('all', 'A1')).toBe('all:A1')
    expect(progressionGroup('all', 'A2')).toBe('all:A2')
    expect(progressionGroup('all', undefined)).toBe('all:all')
    expect(progressionGroup('all', 'all')).toBe('all:all')

    // Passing Lesson 1 in A1 does not unlock Lesson 2 in A2
    recordLessonAttempt('vocab', progressionGroup('all', 'A1'), 1, 9, 10)
    expect(isLessonUnlocked('vocab', progressionGroup('all', 'A1'), 2)).toBe(true)
    expect(isLessonUnlocked('vocab', progressionGroup('all', 'A2'), 2)).toBe(false)
    expect(isLessonUnlocked('vocab', progressionGroup('all', 'all'), 2)).toBe(false)
  })

  it('passes a small lesson (topic with fewer than LESSON_SIZE tasks) at 80 %', () => {
    expect(recordLessonAttempt('cloze', 'food:B1', 1, 1, 2).passed).toBe(false)
    expect(recordLessonAttempt('cloze', 'food:B1', 1, 2, 2).passed).toBe(true)
    expect(getLessonRecord('cloze', 'food:B1', 1)).toMatchObject({ bestScore: 2, total: 2, passed: true })
  })

  it('ignores invalid attempts', () => {
    expect(recordLessonAttempt('cloze', 'basics', 1, 0, 0).passed).toBe(false)
    expect(recordLessonAttempt('cloze', 'basics', 1, 11, 10).passed).toBe(false)
    expect(getLessonRecord('cloze', 'basics', 1)).toBeUndefined()
  })

  it('keeps a passed lesson passed after a worse attempt', () => {
    recordLessonAttempt('cloze', 'basics', 1, 9, 10)
    const worse = recordLessonAttempt('cloze', 'basics', 1, 3, 10)
    expect(worse.passed).toBe(false)
    expect(worse.bestScore).toBe(9)
    expect(isLessonUnlocked('cloze', 'basics', 2)).toBe(true)
  })

  it('unlocks only the lesson right after the passed one', () => {
    recordLessonAttempt('cloze', 'basics', 1, 10, 10)
    expect(isLessonUnlocked('cloze', 'basics', 2)).toBe(true)
    expect(isLessonUnlocked('cloze', 'basics', 3)).toBe(false)
    // Failing lesson 2 does not unlock lesson 3.
    recordLessonAttempt('cloze', 'basics', 2, 7, 10)
    expect(isLessonUnlocked('cloze', 'basics', 3)).toBe(false)
  })

  it('drops malformed records from storage on load', async () => {
    storage.set(
      'somos-lesson-progression-v2',
      JSON.stringify({
        'cloze:basics:1': { bestScore: 7, total: 1, passed: true },
        'cloze:basics:2': { bestScore: 9, total: 10, passed: true },
        'cloze:basics:3': { bestScore: 'x', total: 10, passed: true },
      }),
    )
    vi.resetModules()
    const fresh = await import('./lessonProgress')
    expect(fresh.getLessonRecord('cloze', 'basics', 1)).toBeUndefined()
    expect(fresh.getLessonRecord('cloze', 'basics', 2)?.passed).toBe(true)
    expect(fresh.getLessonRecord('cloze', 'basics', 3)).toBeUndefined()
    expect(Object.keys(JSON.parse(storage.get('somos-lesson-progression-v2')!) as object)).toEqual(['cloze:basics:2'])
  })

  it('keeps only the valid records of a backup', () => {
    const good = { bestScore: 9, total: 10, passed: true, passedAt: 5 }
    expect(parseProgression({ 'cloze:basics:1': good, 'cloze:basics:2': { bestScore: 'x' }, 'cloze:basics:3': null })).toEqual({
      records: { 'cloze:basics:1': good },
      skipped: 2,
    })
    expect(parseProgression(undefined)).toEqual({ records: {}, skipped: 0 }) // a backup made before lessons were saved
    expect(parseProgression(['nonsense'])).toEqual({ records: {}, skipped: 0 })
  })

  it('merges a backup, keeping the better record of each lesson', () => {
    recordLessonAttempt('cloze', 'basics', 1, 9, 10) // passed here
    recordLessonAttempt('cloze', 'basics', 2, 5, 10) // not passed here
    const taken = mergeProgression({
      'cloze:basics:1': { bestScore: 6, total: 10, passed: false },
      'cloze:basics:2': { bestScore: 8, total: 10, passed: true, passedAt: 5 },
      'vocab:all:A1:1': { bestScore: 10, total: 10, passed: true },
    })
    expect(taken).toBe(2)
    expect(getLessonRecord('cloze', 'basics', 1)).toMatchObject({ bestScore: 9, passed: true })
    expect(getLessonRecord('cloze', 'basics', 2)).toMatchObject({ bestScore: 8, passed: true })
    expect(isLessonUnlocked('vocab', 'all:A1', 2)).toBe(true)
    expect(JSON.parse(storage.get('somos-lesson-progression-v2')!)).toHaveProperty(['vocab:all:A1:1'])
  })

  it('remembers which tasks of an unfinished lesson were answered right', () => {
    recordLessonAttempt('cloze', 'basics', 1, 2, 10, ['s001#0', 's002#0'])
    expect(getLessonRecord('cloze', 'basics', 1)?.solved).toEqual(['s001#0', 's002#0'])
    expect(JSON.parse(storage.get('somos-lesson-progression-v2')!)).toHaveProperty(['cloze:basics:1', 'solved'], ['s001#0', 's002#0'])

    // A run from scratch starts its own list; the best score stays.
    recordLessonAttempt('cloze', 'basics', 1, 1, 10, ['s003#0'])
    expect(getLessonRecord('cloze', 'basics', 1)).toMatchObject({ bestScore: 2, solved: ['s003#0'] })

    // Passed: nothing is left to continue.
    const eight = Array.from({ length: 8 }, (_, i) => `s00${i}#0`)
    recordLessonAttempt('cloze', 'basics', 1, 8, 10, eight)
    expect(getLessonRecord('cloze', 'basics', 1)?.solved).toBeUndefined()
    recordLessonAttempt('cloze', 'basics', 1, 1, 10, ['s003#0'])
    expect(getLessonRecord('cloze', 'basics', 1)?.solved).toBeUndefined()
  })

  it('continues an unfinished lesson with the tasks not answered right yet', () => {
    const tasks = ['a', 'b', 'c', 'd'].map((itemId) => ({ itemId }))
    const record = { bestScore: 2, total: 4, passed: false }
    // "gone": a task the lesson lost when the dataset changed.
    expect(resumeLesson(tasks, { ...record, solved: ['b', 'gone', 'd'] })).toEqual({
      tasks: [{ itemId: 'a' }, { itemId: 'c' }],
      solved: ['b', 'd'],
    })
    expect(resumeLesson(tasks, undefined)).toBeUndefined()
    expect(resumeLesson(tasks, record)).toBeUndefined() // saved before solved tasks were remembered
    expect(resumeLesson(tasks, { ...record, solved: ['gone'] })).toBeUndefined()
    expect(resumeLesson(tasks, { ...record, solved: ['a', 'b', 'c', 'd'] })).toBeUndefined()
    expect(resumeLesson(tasks, { bestScore: 4, total: 4, passed: true, solved: ['a'] })).toBeUndefined()
  })

  it('skips a record whose list of solved tasks is malformed', () => {
    const base = { bestScore: 2, total: 10, passed: false }
    expect(parseProgression({ 'cloze:basics:1': { ...base, solved: ['s001#0'] }, 'cloze:basics:2': { ...base, solved: [1] }, 'cloze:basics:3': { ...base, solved: 'x' } })).toEqual({
      records: { 'cloze:basics:1': { ...base, solved: ['s001#0'] } },
      skipped: 2,
    })
  })

  it('does not read progress written by the buggy v1 build', async () => {
    storage.set('somos-lesson-progression', JSON.stringify({ 'cloze:basics:1': { bestScore: 10, total: 10, passed: true } }))
    vi.resetModules()
    const fresh = await import('./lessonProgress')
    expect(fresh.isLessonUnlocked('cloze', 'basics', 2)).toBe(false)
  })
})
