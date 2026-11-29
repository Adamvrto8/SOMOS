import type { Sentence, Word } from '../data/types'
import { personLabel, TENSE_LABELS } from './conjugate'
import { dayKey } from './dates'
import { getLanguage, type Language } from './language'
import type { ExerciseType, Task } from './lesson'
import { gistSummaries, gistTranslation, sentenceTranslation, wordTranslations } from './localized'

// "Nahlásiť chybu" (docs/superpowers/specs/2026-10-25-content-reports-design.md): what a report names, and sending
// it to api/report.ts. Anonymous: no account, nothing about the learner but what they chose and wrote.

export type ReportReason = 'spanish' | 'translation' | 'answer' | 'other'
export const REPORT_REASONS: ReportReason[] = ['spanish', 'translation', 'answer', 'other']

/** The server's pattern for a target (api/report.ts). */
export const TARGET_PATTERN = /^(sentence|word|verb|gist):[a-z0-9ñ-]{1,60}$/

export interface ReportSubject {
  target: string // sentence:s001, word:casa, verb:tener, gist:g001
  detail: string // cloze index, verb form (preterito:yo), vocab direction
  exercise: ExerciseType | 'word'
  shown: { es: string; translation: string } // as on screen
}

export interface ContentReport extends ReportSubject {
  reason: ReportReason
  note: string
  answer: string | null
  version: string
  language: Language
}

const NOTE_MAX = 500
const ANSWER_MAX = 200
const SHOWN_MAX = 300

const sentenceShown = (sentence: Sentence) => ({ es: sentence.es, translation: sentenceTranslation(sentence) })
const wordShown = (word: Word) => ({
  es: word.gender ? `${word.gender === 'm' ? 'el' : 'la'} ${word.es}` : word.es,
  translation: wordTranslations(word).join(', '),
})

export function taskSubject(task: Task): ReportSubject {
  switch (task.kind) {
    case 'cloze':
    case 'choice':
      return { target: `sentence:${task.sentence.id}`, detail: task.itemId.split('#')[1] ?? '', exercise: task.kind, shown: sentenceShown(task.sentence) }
    case 'truefalse':
      // What was on screen: the swapped sentence for a false one.
      return {
        target: `sentence:${task.sentence.id}`,
        detail: task.itemId.split('#')[1] ?? '',
        exercise: task.kind,
        shown: { es: task.corrupted?.es ?? task.sentence.es, translation: sentenceTranslation(task.sentence) },
      }
    case 'findmistake':
      return {
        target: `sentence:${task.sentence.id}`,
        detail: task.itemId.split('#')[1] ?? '',
        exercise: task.kind,
        shown: { es: task.corrupted.es, translation: sentenceTranslation(task.sentence) },
      }
    case 'matching':
      return {
        target: `word:${task.pairs[0].word.id}`,
        detail: '',
        exercise: task.kind,
        shown: { es: task.pairs.map((p) => p.es).join(', '), translation: task.pairs.map((p) => p.sk).join(', ') },
      }
    case 'builder':
    case 'translation':
    case 'dictation':
    case 'speaking':
      return { target: `sentence:${task.sentence.id}`, detail: '', exercise: task.kind, shown: sentenceShown(task.sentence) }
    case 'vocab':
      return { target: `word:${task.word.id}`, detail: task.direction, exercise: 'vocab', shown: wordShown(task.word) }
    case 'gist':
      return { target: `gist:${task.gist.id}`, detail: '', exercise: 'gist', shown: { es: task.gist.es, translation: gistTranslation(task.gist) } }
    case 'conjugation':
      return {
        target: `verb:${task.verb.id}`,
        detail: `${task.tense}:${task.person}`,
        exercise: 'conjugation',
        shown: { es: task.answer, translation: `${task.verb.id} · ${personLabel(task.tense, task.person)} · ${TENSE_LABELS[task.tense]}` },
      }
  }
}

export function wordSubject(word: Word): ReportSubject {
  return { target: `word:${word.id}`, detail: '', exercise: 'word', shown: wordShown(word) }
}

/** The learner's answer in a lesson as text: a builder answer holds tile ids, reported as the tiles' words. */
export function learnerAnswerText(task: Task, answer: string | string[]): string {
  if (task.kind === 'findmistake' && Array.isArray(answer)) return `${task.corrupted.tokens[Number(answer[0])] ?? ''} → ${answer[1] ?? ''}`.trim()
  if (task.kind === 'matching' && typeof answer === 'string') {
    // "m:casa,perro": the words that were paired wrong.
    const wrong = new Set(answer.slice(2).split(','))
    return task.pairs.filter((p) => wrong.has(p.word.id)).map((p) => p.es).join(', ')
  }
  // "2": the summary picked.
  if (task.kind === 'gist' && typeof answer === 'string') return gistSummaries(task.gist)[Number(answer)] ?? ''
  if (task.kind === 'builder' && Array.isArray(answer)) {
    return answer
      .map((id) => task.tiles.find((t) => t.id === id)?.text ?? '')
      .filter(Boolean)
      .join(' ')
  }
  return answerText(answer)
}

/** The learner's answer as text: builder tiles joined with spaces. */
export function answerText(answer: string | string[]): string {
  return (Array.isArray(answer) ? answer.join(' ') : answer).trim()
}

export function buildReport(subject: ReportSubject, reason: ReportReason, note: string, answer: string | null): ContentReport {
  return {
    ...subject,
    shown: { es: subject.shown.es.slice(0, SHOWN_MAX), translation: subject.shown.translation.slice(0, SHOWN_MAX) },
    reason,
    note: note.trim().slice(0, NOTE_MAX),
    answer: reason === 'answer' && answer ? answer.slice(0, ANSWER_MAX) : null,
    // Tests run without the build's define.
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
    language: getLanguage(),
  }
}

export async function sendReport(report: ContentReport): Promise<'sent' | 'too-many' | 'failed'> {
  try {
    const res = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })
    if (res.ok) return 'sent'
    return res.status === 429 ? 'too-many' : 'failed'
  } catch {
    return 'failed'
  }
}

// Which targets this device reported today: the flag shows filled (a second report is still possible).
const REPORTED_KEY = 'somos-reported'

function readReported(): { day: string; targets: string[] } {
  const day = dayKey(new Date())
  try {
    const parsed = JSON.parse(localStorage.getItem(REPORTED_KEY) ?? 'null') as { day?: unknown; targets?: unknown } | null
    if (parsed?.day === day && Array.isArray(parsed.targets)) return { day, targets: parsed.targets.filter((t): t is string => typeof t === 'string') }
  } catch {
    // Unreadable or blocked: nothing reported.
  }
  return { day, targets: [] }
}

export const reportedToday = (target: string) => readReported().targets.includes(target)

export function markReported(target: string) {
  const { day, targets } = readReported()
  try {
    localStorage.setItem(REPORTED_KEY, JSON.stringify({ day, targets: [...new Set([...targets, target])] }))
  } catch {
    // The flag just won't stay filled.
  }
}
