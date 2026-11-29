import { afterEach, describe, expect, it } from 'vitest'
import { gists } from '../data'
import { canRetry, createLesson, createNumberedLesson, getNumberedLessonCount, gradeTask, lessonSizeOf, mistakesLesson, retryTasks, seededRandom, taskFromItem, type GistTask } from './lesson'
import { lookupForm } from './knownForms'
import { setLanguage } from './language'
import { gistSummaries, gistTranslation } from './localized'

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)

describe('short texts', () => {
  afterEach(() => setLanguage('sk'))

  it('use no verb form of a tense above their level', () => {
    expect(gists.length).toBeGreaterThan(0)
    const above = gists.flatMap((g) =>
      wordsOf(g.es)
        .filter((w) => lookupForm(w) !== undefined && lookupForm(w, g.level) === undefined)
        .map((w) => `${g.id} (${g.level}): ${w}`),
    )
    expect(above).toEqual([])
  })

  it('give the summaries and the translation in the learner language, the right summary first', () => {
    const g = gists.find((x) => x.id === 'g001')!
    expect(gistSummaries(g)[0]).toBe(g.answer)
    expect(gistTranslation(g)).toBe(g.sk)
    setLanguage('en')
    expect(gistSummaries(g)[0]).toBe("She's sick, stays home and asks her friend for the homework.")
    expect(gistSummaries(g)).toHaveLength(4)
    expect(gistTranslation(g)).toMatch(/^Hi, Sofía/)
  })
})

describe('gist lessons', () => {
  afterEach(() => setLanguage('sk'))
  const filter = { type: 'gist' as const, topic: 'all', level: 'A1' as const }

  it('has lessons of five texts, each with its four summaries shuffled', () => {
    expect(lessonSizeOf('gist')).toBe(5)
    const lesson = createLesson(filter, undefined, seededRandom(1)) as GistTask[]
    expect(lesson.length).toBeGreaterThan(0)
    expect(lesson.length).toBeLessThanOrEqual(5)
    for (const task of lesson) {
      expect(task.kind).toBe('gist')
      expect([...task.order].sort()).toEqual([0, 1, 2, 3])
      expect(task.gist.level).toBe('A1')
    }
    expect(getNumberedLessonCount(filter)).toBe(Math.ceil(gists.filter((g) => g.level === 'A1').length / 5))
    expect(createNumberedLesson(filter, 1, seededRandom(2)).every((t) => t.kind === 'gist')).toBe(true)
  })

  it('grades the right summary as right, in the learner language, and is not retried', () => {
    const task = taskFromItem('gist', 'g001', seededRandom(3)) as GistTask
    expect(gradeTask(task, '0')).toMatchObject({ correct: true, verdict: 'correct', expected: task.gist.answer })
    expect(gradeTask(task, '2')).toMatchObject({ correct: false, verdict: 'wrong' })
    expect(gradeTask(task, '')).toMatchObject({ correct: false })
    expect(canRetry(task)).toBe(false)
    setLanguage('en')
    expect(gradeTask(task, '0').expected).toBe("She's sick, stays home and asks her friend for the homework.")
  })

  it('rebuilds a mistake by its id, and leaves out a text that is gone', () => {
    expect(taskFromItem('gist', 'g001')?.kind).toBe('gist')
    expect(taskFromItem('gist', 'g999')).toBeUndefined()
    const lesson = mistakesLesson([
      { exercise: 'gist', itemId: 'g999', wrongCount: 3, lastWrongAt: 1 },
      { exercise: 'gist', itemId: 'g001', wrongCount: 1, lastWrongAt: 2 },
    ])
    expect(lesson.map((t) => t.itemId)).toEqual(['g001'])
  })

  it('reshuffles the summaries when a lesson is repeated', () => {
    const task = taskFromItem('gist', 'g001', () => 0) as GistTask
    const orders = new Set(Array.from({ length: 8 }, (_, i) => (retryTasks([task], seededRandom(i + 10))[0] as GistTask).order.join('')))
    expect(orders.size).toBeGreaterThan(1)
  })
})
