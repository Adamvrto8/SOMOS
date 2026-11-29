// Storage and progression tracking for numbered lessons.
// Rules:
// - A lesson is passed when score >= passThreshold(total) (at least 8/10 or 80%).
// - Lesson 1 is always unlocked.
// - Lesson N is unlocked only if Lesson N-1 is passed.
// - The app remembers the last played topic/tense and returns to the first unpassed lesson.
// Only LessonPage records attempts, and only for a full run of a numbered lesson
// (not for "repeat mistakes" runs), so `total` is the lesson's real size — lessons
// of small topics have fewer than LESSON_SIZE tasks.
// - A lesson left before it is passed continues with the tasks not answered right yet (`solved`).

import { useSyncExternalStore } from 'react'
import type { ExerciseType } from './lesson'

export interface LessonRecord {
  bestScore: number
  total: number
  passed: boolean
  passedAt?: number
  solved?: string[] // itemIds answered right in the run still open; gone once the lesson is passed
}

export type LessonProgressionMap = Record<string, LessonRecord>

// v2: the v1 keys hold records written by a bug that passed lesson N+1 with lesson N's
// answers, and "topic:level" groups stored as topics. They are left in place, unread.
const STORAGE_KEY = 'somos-lesson-progression-v2'
const ACTIVE_KEY = 'somos-lesson-active-v2'

export function passThreshold(total: number): number {
  return Math.max(1, Math.ceil(total * 0.8))
}

export function progressionGroup(group: string, level?: string): string {
  return level && level !== 'all' ? `${group}:${level}` : `${group}:all`
}

export function lessonKey(type: ExerciseType, group: string, lessonNumber: number): string {
  return `${type}:${group}:${lessonNumber}`
}

function safeGetItem(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  } catch {
    // Ignore quota/access errors
  }
}

function isValidRecord(val: unknown): val is LessonRecord {
  if (!val || typeof val !== 'object') return false
  const { bestScore, total, passed, solved } = val as Partial<LessonRecord>
  return (
    (solved === undefined || (Array.isArray(solved) && solved.every((id) => typeof id === 'string'))) &&
    typeof bestScore === 'number' &&
    typeof total === 'number' &&
    typeof passed === 'boolean' &&
    Number.isInteger(total) &&
    total >= 1 &&
    bestScore >= 0 &&
    bestScore <= total
  )
}

/** The valid lesson records in data from outside (localStorage, a backup file). */
export function parseProgression(data: unknown): { records: LessonProgressionMap; skipped: number } {
  const records: LessonProgressionMap = {}
  let skipped = 0
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
      if (isValidRecord(val)) records[key] = val
      else skipped++
    }
  }
  return { records, skipped }
}

function loadMap(): LessonProgressionMap {
  try {
    const raw = safeGetItem(STORAGE_KEY)
    if (!raw) return {}
    const { records, skipped } = parseProgression(JSON.parse(raw))
    if (skipped) safeSetItem(STORAGE_KEY, JSON.stringify(records))
    return records
  } catch {
    // Missing or invalid JSON
  }
  return {}
}

let progressionMap: LessonProgressionMap = loadMap()
const listeners = new Set<() => void>()

function notifyListeners() {
  listeners.forEach((notify) => notify())
}

function saveMap(next: LessonProgressionMap) {
  progressionMap = next
  safeSetItem(STORAGE_KEY, JSON.stringify(next))
  notifyListeners()
}

/** Signing out: the lessons' progress leaves the device (src/lib/sync/engine.ts). */
export function clearLessonProgress(): void {
  progressionMap = {}
  activeStore = {}
  lastPathUnit = null
  safeSetItem(STORAGE_KEY, '{}')
  safeSetItem(ACTIVE_KEY, '{}')
  safeSetItem(PATH_KEY, '')
  notifyListeners()
}

export const resetProgressionForTesting = clearLessonProgress

export function subscribeProgression(notify: () => void): () => void {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

export function getProgressionSnapshot(): LessonProgressionMap {
  return progressionMap
}

export function useLessonProgression(): LessonProgressionMap {
  return useSyncExternalStore(subscribeProgression, getProgressionSnapshot)
}

export function getLessonRecord(
  type: ExerciseType,
  group: string,
  lessonNumber: number,
  map: LessonProgressionMap = progressionMap,
): LessonRecord | undefined {
  return map[lessonKey(type, group, lessonNumber)]
}

export function isLessonUnlocked(
  type: ExerciseType,
  group: string,
  lessonNumber: number,
  map: LessonProgressionMap = progressionMap,
): boolean {
  if (lessonNumber <= 1) return true
  return map[lessonKey(type, group, lessonNumber - 1)]?.passed === true
}

export function getFirstUnpassedLesson(
  type: ExerciseType,
  group: string,
  totalLessons: number,
  map: LessonProgressionMap = progressionMap,
): number {
  if (totalLessons <= 1) return 1
  for (let i = 1; i <= totalLessons; i++) {
    const record = map[lessonKey(type, group, i)]
    if (!record || !record.passed) {
      return i
    }
  }
  // All passed: return 1 (or allow replaying any)
  return 1
}

export interface RecordAttemptResult {
  passed: boolean
  newlyPassed: boolean
  bestScore: number
}

/**
 * Stores the result of one full run of a numbered lesson (`total` = its task count).
 * `solved` = the tasks answered right in it so far, for continuing the lesson later.
 */
export function recordLessonAttempt(
  type: ExerciseType,
  group: string,
  lessonNumber: number,
  score: number,
  total: number,
  solved?: readonly string[],
): RecordAttemptResult {
  return recordProgressAttempt(lessonKey(type, group, lessonNumber), score, total, solved)
}

/** recordLessonAttempt for any key of the map: a step of the path is stored as "path:a1-food-1:words" (src/lib/path.ts). */
export function recordProgressAttempt(key: string, score: number, total: number, solved?: readonly string[]): RecordAttemptResult {
  if (!Number.isInteger(total) || total < 1 || score < 0 || score > total) {
    return { passed: false, newlyPassed: false, bestScore: 0 }
  }
  const current = progressionMap[key]
  const passed = score >= passThreshold(total)
  // min: a lesson shrinks only when the dataset changes.
  const bestScore = Math.min(total, Math.max(current?.bestScore ?? 0, score))
  const wasPassed = current?.passed === true
  const newlyPassed = !wasPassed && passed

  saveMap({
    ...progressionMap,
    [key]: {
      bestScore,
      total,
      passed: wasPassed || passed,
      passedAt: newlyPassed ? Date.now() : current?.passedAt,
      // A passed lesson opens on its overview and is repeated whole.
      solved: wasPassed || passed || !solved ? undefined : [...solved],
    },
  })

  return { passed, newlyPassed, bestScore }
}

/**
 * What is left of a lesson that was not passed yet: its tasks without the ones already answered
 * right, and those answers (`solved`, only the tasks the lesson still has). Undefined when there
 * is nothing to continue.
 */
export function resumeLesson<T extends { itemId: string }>(
  tasks: T[],
  record: LessonRecord | undefined,
): { tasks: T[]; solved: string[] } | undefined {
  if (!record?.solved || record.passed) return undefined
  const done = new Set(record.solved)
  const solved = tasks.filter((task) => done.has(task.itemId)).map((task) => task.itemId)
  const left = tasks.filter((task) => !done.has(task.itemId))
  return solved.length > 0 && left.length > 0 ? { tasks: left, solved } : undefined
}

/**
 * Restores a backup's lesson records. Where this device has the lesson too, the better
 * record stays (passed beats not passed, then the higher score). Returns how many were taken.
 * `tiesToIncoming`: an equally good record from outside replaces this one (sync: devices settle on one).
 */
export function mergeProgression(incoming: LessonProgressionMap, tiesToIncoming = false): number {
  const isBetter = (a: LessonRecord, b: LessonRecord) => (a.passed !== b.passed ? a.passed : a.bestScore > b.bestScore)
  const next = { ...progressionMap }
  let taken = 0
  for (const [key, record] of Object.entries(incoming)) {
    const here = next[key]
    if (here && (tiesToIncoming ? isBetter(here, record) || JSON.stringify(here) === JSON.stringify(record) : !isBetter(record, here))) continue
    next[key] = record
    taken++
  }
  if (taken) saveMap(next)
  return taken
}

// ---------- active lesson memory ----------

export interface ActiveLessonInfo {
  group: string // topic id or tense (not the progression group), or 'all'
  lesson: number
  level?: string // undefined = all levels
  at?: number // when it was last played (missing in entries saved before 2026-09-30)
}

type ActiveLessonsStore = Partial<Record<ExerciseType, ActiveLessonInfo>>

function loadActiveStore(): ActiveLessonsStore {
  try {
    const raw = safeGetItem(ACTIVE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'object' && parsed !== null) return parsed as ActiveLessonsStore
  } catch {
    // Ignore
  }
  return {}
}

let activeStore = loadActiveStore()

/** Remembers the numbered lesson being played, for Cvičiť (topic/tense) and Home ("Pokračovať"). */
export function rememberActiveLesson(type: ExerciseType, group: string, lesson: number, level?: string): void {
  activeStore = {
    ...activeStore,
    [type]: { group, lesson, level, at: Date.now() },
  }
  safeSetItem(ACTIVE_KEY, JSON.stringify(activeStore))
}

/** The most recently played numbered lesson across all exercise types. */
export function getLastActiveLesson(): (ActiveLessonInfo & { type: ExerciseType }) | undefined {
  let last: (ActiveLessonInfo & { type: ExerciseType }) | undefined
  for (const [type, entry] of Object.entries(activeStore) as [ExerciseType, ActiveLessonInfo | undefined][]) {
    if (!entry || typeof entry.group !== 'string' || typeof entry.lesson !== 'number') continue
    if (!last || (entry.at ?? 0) > (last.at ?? 0)) last = { ...entry, type }
  }
  return last
}

// ---------- the unit of the path played last ----------

const PATH_KEY = 'somos-path-last'
let lastPathUnit: string | null = safeGetItem(PATH_KEY) || null

/** A step or the test of a unit of the path was begun: Cesta goes on from there (src/lib/path.ts nextStep). */
export function rememberPathUnit(unitId: string): void {
  lastPathUnit = unitId
  safeSetItem(PATH_KEY, unitId)
}

/** The id of the unit of the path played last on this device, null before any. */
export const getLastPathUnit = (): string | null => lastPathUnit

/**
 * When each exercise type's numbered lesson was last opened, for the order "Naposledy" in Cvičiť. Only lessons
 * of the exercise itself: a task of the type in Cesta, Zmiešané cvičenie, a test or a duel does not move it.
 */
export function lastOpenedLessons(): Map<ExerciseType, number> {
  const out = new Map<ExerciseType, number>()
  for (const [type, entry] of Object.entries(activeStore) as [ExerciseType, ActiveLessonInfo | undefined][]) {
    if (typeof entry?.at === 'number') out.set(type, entry.at)
  }
  return out
}

/** The numbered lesson of an exercise type played last; undefined when it was never played. */
export function getRememberedLesson(type: ExerciseType): ActiveLessonInfo | undefined {
  const entry = activeStore[type]
  return entry && typeof entry.group === 'string' && typeof entry.lesson === 'number' ? entry : undefined
}

export function getActiveLesson(type: ExerciseType, fallbackGroup: string): ActiveLessonInfo {
  const entry = activeStore[type]
  if (entry && typeof entry.group === 'string' && typeof entry.lesson === 'number') {
    return entry
  }
  return { group: fallbackGroup, lesson: 1 }
}
