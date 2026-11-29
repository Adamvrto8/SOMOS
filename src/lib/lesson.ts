import { sentenceById, sentences, verbById, verbs, vocabWords, wordById } from '../data'
import type { Cloze, Gist, Level, Sentence, Verb, Word } from '../data/types'
import { t } from '../i18n'
import { checkAnswer, diffWords, wrongAsWhole, type CheckOptions, type CheckResult, type DiffPart, type Verdict } from './checkAnswer'
import { conjugate, conjugateVosotros, drillPersonsOf, formText, TABLE_TENSES, TENSE_LEVEL, tensesUpTo, type DrillPerson, type TableTense } from './conjugate'
import { corrupt, distractorFor, eligibleClozes, matchCapital, stableHash, type Corrupted } from './corrupt'
import { gistFromItem, gistItems, gistPool, gistTask } from './gist'
import { getLanguage } from './language'
import { gistSummaries, wordTranslations } from './localized'
import { lookupUpTo } from './knownForms'
import { matchSpeech, spokenForm, type SpeechMatch } from './speechMatch'

export type ExerciseType = 'cloze' | 'choice' | 'conjugation' | 'builder' | 'translation' | 'vocab' | 'dictation' | 'speaking' | 'truefalse' | 'findmistake' | 'matching' | 'gist'

export const LESSON_SIZE = 10
export const MATCHING_SIZE = 5 // pairs in a round
export const MATCHING_MAX_WRONG = 2 // wrong pairings a round may have and still count as right
export const GIST_SIZE = 5 // texts in a lesson of Porozumenie textu

/** A matching lesson is 4 rounds of 5 pairs, a gist lesson 5 texts; every other lesson is LESSON_SIZE tasks. */
export const lessonSizeOf = (type: ExerciseType) => (type === 'matching' ? 4 : type === 'gist' ? GIST_SIZE : LESSON_SIZE)

export interface LessonFilter {
  type: ExerciseType
  topic?: string // sentence exercises or 'all'
  level?: Level
  tense?: TableTense | 'all' // conjugation drill or 'all'
}

export interface ClozeTask {
  kind: 'cloze'
  itemId: string
  sentence: Sentence
  cloze: Cloze
}

export interface ChoiceTask {
  kind: 'choice'
  itemId: string
  sentence: Sentence
  cloze: Cloze
  options: string[]
}

export interface ConjugationTask {
  kind: 'conjugation'
  itemId: string
  verb: Verb
  tense: TableTense
  person: DrillPerson
  answer: string
  irregular: boolean
}

export interface Tile {
  id: string
  text: string
}

export interface BuilderTask {
  kind: 'builder'
  itemId: string
  sentence: Sentence
  tiles: Tile[] // shuffled
  expected: string[] // words in the right order
}

export interface TranslationTask {
  kind: 'translation'
  itemId: string
  sentence: Sentence
}

export interface DictationTask {
  kind: 'dictation'
  itemId: string // sentence id
  sentence: Sentence
}

export interface SpeakingTask {
  kind: 'speaking'
  itemId: string // sentence id
  sentence: Sentence
}

export interface TrueFalseTask {
  kind: 'truefalse'
  itemId: string // "s123#0:t" (as it is) or "s123#0:f2" (the 3rd distractor swapped in)
  sentence: Sentence
  cloze: Cloze
  truth: boolean // whether the sentence on screen is the original
  corrupted?: Corrupted // set when truth is false
}

export interface FindMistakeTask {
  kind: 'findmistake'
  itemId: string // "s123#0:2": blank 0, distractor 2 swapped in
  sentence: Sentence
  cloze: Cloze
  corrupted: Corrupted
  options: string[] // the right word and up to 3 others, shuffled
}

export interface MatchingPair {
  word: Word
  es: string // with its article: "la casa"
  sk: string // the first translation
}

export interface MatchingTask {
  kind: 'matching'
  itemId: string // "m:" + the word ids, sorted
  pairs: MatchingPair[] // the left column, shuffled
  rightOrder: number[] // the right column: indices into pairs, shuffled
}

export interface GistTask {
  kind: 'gist'
  itemId: string // the text's id, "g001"
  gist: Gist
  order: number[] // the summaries as shown: indices into gistSummaries(gist), 0 = the right one
}

export interface VocabTask {
  kind: 'vocab'
  itemId: string
  word: Word
  direction: 'sk-es' | 'es-sk'
  prompt: string
  expected: string
  acceptable: string[]
}

export type Task = ClozeTask | ChoiceTask | ConjugationTask | BuilderTask | TranslationTask | VocabTask | DictationTask | SpeakingTask | TrueFalseTask | FindMistakeTask | MatchingTask | GistTask

/** Typed text or chosen option, or tile ids slot by slot (builder; '' = a slot left open in the middle). */
export type Answer = string | string[]

export interface Grade {
  correct: boolean // counts as correct: correct, accent warning or forgiven typo
  verdict: Verdict
  expected: string // correct answer to show
  check?: CheckResult // details for typed answers
  diff?: DiffPart[] // a wrong typed answer word by word (or the wrong option), for a second try
  misplaced?: string[] // a wrong built sentence: the tiles that sit in a wrong slot
  speech?: SpeechMatch // Vyslovovanie: which words were heard
}

type Random = () => number

const PUNCTUATION = /^[¿?¡!.,;:]$/

// ---------- variety: a lesson asks a sentence once, and a word once while it can ----------

/** What a task practises: its sentence, and its words (a vocab word, a conjugated verb, a blank's lemma, matching words). */
export interface TaskKeys {
  sentence?: string
  words: string[]
}

const wordKey = (word: Word) => (word.verbId ?? word.es).toLowerCase()
const blankKeys = (sentence: Sentence, cloze: Cloze): TaskKeys => ({ sentence: sentence.id, words: [cloze.lemma.toLowerCase()] })

export function taskKeys(task: Task): TaskKeys {
  switch (task.kind) {
    case 'vocab':
      return { words: [wordKey(task.word)] }
    case 'conjugation':
      return { words: [task.verb.id] }
    case 'matching':
      return { words: task.pairs.map((p) => wordKey(p.word)) }
    case 'gist':
      return { sentence: `gist:${task.gist.id}`, words: [] }
    case 'cloze':
    case 'choice':
    case 'truefalse':
    case 'findmistake':
      return blankKeys(task.sentence, task.cloze)
    default:
      return { sentence: task.sentence.id, words: [] }
  }
}

/** The sentences and words a lesson already has. */
export interface Used {
  sentences: Set<string>
  words: Set<string>
}
export const noneUsed = (): Used => ({ sentences: new Set(), words: new Set() })

/** Notes a task's sentence and words as used. */
export function markUsed(used: Used, { sentence, words }: TaskKeys) {
  if (sentence !== undefined) used.sentences.add(sentence)
  for (const w of words) used.words.add(w)
}

/** Whether an item may join: never a sentence again; a word again only when `strict` is off. */
export const fitsUsed = (used: Used, { sentence, words }: TaskKeys, strict: boolean) =>
  !(sentence !== undefined && used.sentences.has(sentence)) && !(strict && words.some((w) => used.words.has(w)))

/**
 * Up to `size` items in their order: none whose sentence is already in, and, while the items allow it,
 * none whose word is (a second pass then lets a word come again). `used` holds what the lesson has already
 * and is updated.
 */
export function pickVaried<T>(items: readonly T[], size: number, keysOf: (item: T) => TaskKeys, used: Used = noneUsed()): T[] {
  const out: T[] = []
  const taken = new Set<number>()
  for (const strict of [true, false]) {
    for (let i = 0; i < items.length && out.length < size; i++) {
      if (taken.has(i)) continue
      const keys = keysOf(items[i])
      if (!fitsUsed(used, keys, strict)) continue
      taken.add(i)
      out.push(items[i])
      markUsed(used, keys)
    }
  }
  return out
}

/** A stable pool cut into lessons of `size`, each as varied as pickVaried makes it; the order kept otherwise. */
function variedChunks(pool: Task[], size: number): Task[] {
  let rest = pool
  const out: Task[] = []
  while (rest.length > 0) {
    const chunk = new Set(pickVaried(rest, size, taskKeys))
    out.push(...chunk)
    rest = rest.filter((task) => !chunk.has(task))
  }
  return out
}

// ---------- helpers ----------

function shuffle<T>(items: T[], random: Random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Takes up to `size` items, at most `max` per key. */
function takeLimited<T>(items: T[], size: number, key: (item: T) => string, max: number): T[] {
  const counts = new Map<string, number>()
  const out: T[] = []
  for (const item of items) {
    if (out.length === size) break
    const k = key(item)
    const n = counts.get(k) ?? 0
    if (n >= max) continue
    counts.set(k, n + 1)
    out.push(item)
  }
  return out
}

const matchesSentence = (s: Sentence, { topic, level }: LessonFilter) =>
  (!topic || topic === 'all' || s.topics.includes(topic)) && (!level || s.level === level)

/** Words for the sentence builder: no punctuation, sentence-initial capital dropped. */
export function builderWords(sentence: Sentence): string[] {
  return sentence.tokens
    .filter((t) => !PUNCTUATION.test(t))
    .map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w))
}

function shuffleTiles(words: string[], random: Random): Tile[] {
  const tiles = words.map((text, i) => ({ id: `t${i}`, text }))
  let shuffled = shuffle(tiles, random)
  // A "shuffle" that happens to be the answer would be a free point.
  for (let attempt = 0; attempt < 10 && shuffled.map((t) => t.text).join(' ') === words.join(' '); attempt++) {
    shuffled = shuffle(tiles, random)
  }
  return shuffled
}

// ---------- pools ----------

function clozeItems(filter: LessonFilter) {
  return sentences
    .filter((s) => matchesSentence(s, filter))
    .flatMap((sentence) => (sentence.cloze ?? []).map((cloze, index) => ({ sentence, cloze, itemId: `${sentence.id}#${index}` })))
}

function choiceItems(filter: LessonFilter) {
  return clozeItems(filter).filter((item) => (item.cloze.distractors?.length ?? 0) >= 2)
}

function conjugationItems({ level, tense }: LessonFilter) {
  const tenses = tense && tense !== 'all' ? [tense] : tensesUpTo(level)
  return verbs
    .filter((v) => !level || v.level === level)
    .flatMap((verb) => tenses.flatMap((t) => drillPersonsOf(t).map((person) => ({ verb, tense: t, person }))))
}

function builderSentences(filter: LessonFilter) {
  return sentences.filter((s) => matchesSentence(s, filter) && builderWords(s).length >= 3)
}

function translationSentences(filter: LessonFilter) {
  return sentences.filter((s) => matchesSentence(s, filter))
}

/** Sentences to hear or say: a digit ("1965") has no single spoken or typed form. */
function listeningSentences(filter: LessonFilter) {
  return sentences.filter((s) => matchesSentence(s, filter) && !/\d/.test(s.es))
}

/** Blanks whose answer can be swapped for a distractor (src/lib/corrupt.ts). */
function corruptItems(filter: LessonFilter) {
  return sentences
    .filter((s) => matchesSentence(s, filter))
    .flatMap((sentence) => eligibleClozes(sentence).map((index) => ({ sentence, index, itemId: `${sentence.id}#${index}` })))
}

export function availableCount(filter: LessonFilter): number {
  switch (filter.type) {
    case 'cloze':
      return clozeItems(filter).length
    case 'choice':
      return choiceItems(filter).length
    case 'conjugation':
      return conjugationItems(filter).length
    case 'builder':
      return builderSentences(filter).length
    case 'translation':
      return translationSentences(filter).length
    case 'speaking':
    case 'dictation':
      return listeningSentences(filter).length
    case 'truefalse':
    case 'findmistake':
      return corruptItems(filter).length
    case 'matching':
      return matchingRounds(matchingWords(filter), filter.topic).length
    case 'gist':
      return gistItems(filter).length
    case 'vocab':
      return vocabWords.filter((w) => (!filter.topic || filter.topic === 'all' || w.topics.includes(filter.topic)) && (!filter.level || w.level === filter.level)).length
  }
}

const NUMBER_VALUES: Record<string, number> = {
  cero: 0, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciséis: 16, veinte: 20, treinta: 30, cuarenta: 40,
  cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, mil: 1000, millón: 1000000,
}

// Pronouns and particles a Slovak phrase can do without: "ako sa ti darí?" ≈ "ako sa darí?".
const OPTIONAL_SK = new Set(['ti', 'mi', 'si', 'sa', 'ťa', 'ma', 'to'])

/** "to have" is also right as "have", "rain" as "the rain": English answers with or without their little words. */
function englishVariants(answer: string): string[] {
  if (/^to /i.test(answer)) return [answer, answer.slice(3)]
  const bare = answer.replace(/^(the|an?) /i, '')
  return [answer, bare, `the ${bare}`, `a ${bare}`, `an ${bare}`]
}

/** Answers accepted for a vocab task from Spanish: the word's translations in the learner's language. */
export function nativeAnswers(word: Word): string[] {
  const english = getLanguage() === 'en'
  const out = new Set<string>()
  for (const translation of wordTranslations(word)) {
    // Parentheses explain usage ("prosím? (keď si nepočul)"), nobody types them.
    const bare = translation.replace(/\s*\([^)]*\)/g, '').trim()
    for (const variant of [translation, bare]) {
      if (!variant) continue
      out.add(variant)
      if (english) {
        englishVariants(variant).forEach((v) => out.add(v))
        continue
      }
      const parts = variant.split(/\s+/)
      if (parts.length < 3) continue // "volať sa" without "sa" is another verb
      parts.forEach((part, i) => {
        if (OPTIONAL_SK.has(part.toLowerCase())) out.add(parts.filter((_, j) => j !== i).join(' '))
      })
    }
  }
  const value = NUMBER_VALUES[word.es]
  if (value !== undefined) {
    out.add(String(value))
    // "1 000" in Slovak (a plain space for the narrow one the locale gives), "1,000" in English.
    if (value >= 1000) out.add(value.toLocaleString(t().dateLocale).replace(/\s/g, ' '))
  }
  return [...out]
}

/** A noun with its article ("la casa"), any other word as it is. */
const withArticle = (word: Word) => (word.gender ? `${word.gender === 'm' ? 'el' : 'la'} ${word.es}` : word.es)

/** The first translation, the one two words can share ("otec": padre, papá). */
const translationKey = (word: Word) => wordTranslations(word)[0].toLowerCase()

function matchingWords(filter: LessonFilter): Word[] {
  const all = !filter.topic || filter.topic === 'all'
  return vocabWords.filter((w) => {
    const sk = wordTranslations(w)[0]
    // Long phrases do not fit a chip.
    return (all || w.topics.includes(filter.topic!)) && (!filter.level || w.level === filter.level) && w.es.length <= 24 && !!sk && sk.length <= 28
  })
}

/** Rounds of MATCHING_SIZE words of one level and topic, no two with the same first translation. */
function matchingRounds(words: Word[], topic?: string): Word[][] {
  const groups = new Map<string, Word[]>()
  for (const word of words) {
    const key = `${word.level}|${topic && topic !== 'all' ? topic : word.topics[0]}`
    groups.set(key, [...(groups.get(key) ?? []), word])
  }
  const rounds: Word[][] = []
  for (const key of [...groups.keys()].sort()) {
    let rest = groups.get(key)!
    while (rest.length >= MATCHING_SIZE) {
      const round: Word[] = []
      const taken = new Set<string>()
      const left: Word[] = []
      for (const word of rest) {
        const first = translationKey(word)
        if (round.length < MATCHING_SIZE && !taken.has(first)) {
          round.push(word)
          taken.add(first)
        } else left.push(word)
      }
      if (round.length < MATCHING_SIZE) break
      rounds.push(round)
      rest = left
    }
  }
  return rounds
}

/** The topics of a round: those every word shares, else all of them (so the Chyby filter finds it). */
export function matchingTopics(task: MatchingTask): string[] {
  const lists = task.pairs.map((p) => p.word.topics)
  const shared = lists[0].filter((topic) => lists.every((list) => list.includes(topic)))
  return shared.length > 0 ? shared : [...new Set(lists.flat())]
}

export function matchingTask(words: Word[], random: Random): MatchingTask {
  const pairs = shuffle(
    words.map((word): MatchingPair => ({ word, es: withArticle(word), sk: wordTranslations(word)[0] })),
    random,
  )
  return {
    kind: 'matching',
    itemId: `m:${words.map((w) => w.id).sort().join(',')}`,
    pairs,
    rightOrder: shuffle(
      pairs.map((_, i) => i),
      random,
    ),
  }
}

let synonymIndex: { language: string; byKey: Map<string, Word[]> } | undefined

/** The other words with the same first translation: right answers to each other's prompt. */
export function synonymsOf(word: Word): Word[] {
  const language = getLanguage()
  if (synonymIndex?.language !== language) {
    const byKey = new Map<string, Word[]>()
    for (const w of vocabWords) byKey.set(translationKey(w), [...(byKey.get(translationKey(w)) ?? []), w])
    synonymIndex = { language, byKey }
  }
  return (synonymIndex.byKey.get(translationKey(word)) ?? []).filter((w) => w !== word)
}

export function vocabTask(word: Word, direction: 'sk-es' | 'es-sk'): VocabTask {
  const isToSpanish = direction === 'sk-es'
  const prompt = isToSpanish ? wordTranslations(word).join(', ') : withArticle(word)
  const expected = isToSpanish ? word.es : wordTranslations(word)[0]
  // "otec" is padre as much as papá.
  const acceptable = isToSpanish
    ? [word, ...synonymsOf(word)].flatMap((w) => (w.gender ? [w.es, withArticle(w)] : [w.es]))
    : nativeAnswers(word)

  return {
    kind: 'vocab',
    itemId: `${word.id}:${direction}`,
    word,
    direction,
    prompt,
    expected,
    acceptable,
  }
}

/**
 * Each word is asked once in the lessons, every other one towards Spanish. The opposite
 * direction comes days later in review (reviewQueue's slovakFirst), not in the next lesson.
 */
const alternateDirection = (word: Word, i: number): VocabTask => vocabTask(word, i % 2 === 0 ? 'sk-es' : 'es-sk')

export function trueFalseTask(sentence: Sentence, clozeIndex: number, truth: boolean, distractorIndex = 0): TrueFalseTask | undefined {
  const cloze = sentence.cloze?.[clozeIndex]
  if (!cloze) return undefined
  const base = `${sentence.id}#${clozeIndex}`
  if (truth) return { kind: 'truefalse', itemId: `${base}:t`, sentence, cloze, truth }
  const corrupted = corrupt(sentence, clozeIndex, distractorIndex)
  return corrupted && { kind: 'truefalse', itemId: `${base}:f${distractorIndex}`, sentence, cloze, truth, corrupted }
}

export function findMistakeTask(sentence: Sentence, clozeIndex: number, distractorIndex: number, random: Random): FindMistakeTask | undefined {
  const cloze = sentence.cloze?.[clozeIndex]
  const corrupted = cloze && corrupt(sentence, clozeIndex, distractorIndex)
  if (!cloze || !corrupted) return undefined
  const seen = new Set([corrupted.right.toLowerCase()])
  const others: string[] = []
  ;(cloze.distractors ?? []).forEach((d, i) => {
    const word = matchCapital(corrupted.right, d)
    if (i === distractorIndex || seen.has(word.toLowerCase())) return
    seen.add(word.toLowerCase())
    others.push(word)
  })
  return {
    kind: 'findmistake',
    itemId: `${sentence.id}#${clozeIndex}:${distractorIndex}`,
    sentence,
    cloze,
    corrupted,
    options: shuffle([corrupted.right, ...others].slice(0, 4), random),
  }
}

// ---------- lesson ----------

export function conjugationTask(verb: Verb, tense: TableTense, person: DrillPerson): ConjugationTask {
  const parts = person === 'vosotros' ? conjugateVosotros(verb, tense) : conjugate(verb, tense, person, verbById.get('estar')!)
  return {
    kind: 'conjugation',
    itemId: `${verb.id}:${tense}:${person}`,
    verb,
    tense,
    person,
    answer: formText(parts),
    irregular: parts.some((p) => p.irregular),
  }
}

const choiceTask = (sentence: Sentence, cloze: Cloze, itemId: string, random: Random): ChoiceTask => ({
  kind: 'choice',
  itemId,
  sentence,
  cloze,
  options: shuffle([cloze.answer, ...(cloze.distractors ?? [])], random),
})

const builderTask = (sentence: Sentence, random: Random): BuilderTask => {
  const expected = builderWords(sentence)
  return { kind: 'builder', itemId: sentence.id, sentence, expected, tiles: shuffleTiles(expected, random) }
}

/** Answer counts per "sentence#blank": the ":suffix" of a truefalse / findmistake item id is dropped. */
function foldSeen(seen: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const [id, count] of seen) {
    const key = id.includes('#') ? id.replace(/:.*$/, '') : id
    out.set(key, (out.get(key) ?? 0) + count)
  }
  return out
}

/**
 * A lesson for the filter. `seen` (answers per itemId) makes items practised least come
 * first, so lessons don't keep repeating the same sentences; ties stay random.
 */
export function createLesson(
  filter: LessonFilter,
  size = lessonSizeOf(filter.type),
  random: Random = Math.random,
  seen?: Map<string, number>,
): Task[] {
  // truefalse / findmistake answers are stored as "s123#0:t", "s123#0:f2", "s123#0:2": one sentence blank, however it was shown.
  const folded = seen && (filter.type === 'truefalse' || filter.type === 'findmistake') ? foldSeen(seen) : seen
  const order = <T>(items: T[], itemId: (item: T) => string) => {
    const shuffled = shuffle(items, random)
    return folded ? shuffled.sort((a, b) => (folded.get(itemId(a)) ?? 0) - (folded.get(itemId(b)) ?? 0)) : shuffled
  }

  switch (filter.type) {
    case 'cloze':
      // One cloze per sentence, so a lesson never shows the same sentence twice; and a word once while it can.
      return pickVaried(order(clozeItems(filter), (i) => i.itemId), size, (i) => blankKeys(i.sentence, i.cloze)).map(
        (i): ClozeTask => ({ kind: 'cloze', ...i }),
      )
    case 'choice':
      return pickVaried(order(choiceItems(filter), (i) => i.itemId), size, (i) => blankKeys(i.sentence, i.cloze)).map((i) =>
        choiceTask(i.sentence, i.cloze, i.itemId, random),
      )
    case 'conjugation':
      return pickVaried(order(conjugationItems(filter), (i) => `${i.verb.id}:${i.tense}:${i.person}`), size, (i) => ({
        words: [i.verb.id],
      })).map(({ verb, tense, person }) => conjugationTask(verb, tense, person))
    case 'builder':
      return order(builderSentences(filter), (s) => s.id)
        .slice(0, size)
        .map((sentence) => builderTask(sentence, random))
    case 'translation':
      return order(translationSentences(filter), (s) => s.id)
        .slice(0, size)
        .map((sentence): TranslationTask => ({ kind: 'translation', itemId: sentence.id, sentence }))
    case 'dictation':
      return order(listeningSentences(filter), (s) => s.id)
        .slice(0, size)
        .map((sentence): DictationTask => ({ kind: 'dictation', itemId: sentence.id, sentence }))
    case 'speaking':
      return order(listeningSentences(filter), (s) => s.id)
        .slice(0, size)
        .map((sentence): SpeakingTask => ({ kind: 'speaking', itemId: sentence.id, sentence }))
    case 'truefalse':
      return pickVaried(order(corruptItems(filter), (i) => i.itemId), size, (i) => blankKeys(i.sentence, i.sentence.cloze![i.index])).flatMap((i) => {
        const task = trueFalseTask(i.sentence, i.index, random() < 0.5, distractorFor(i.sentence, i.index, random()))
        return task ? [task] : []
      })
    case 'findmistake':
      return pickVaried(order(corruptItems(filter), (i) => i.itemId), size, (i) => blankKeys(i.sentence, i.sentence.cloze![i.index])).flatMap((i) => {
        const d = distractorFor(i.sentence, i.index, random())
        const task = d === undefined ? undefined : findMistakeTask(i.sentence, i.index, d, random)
        return task ? [task] : []
      })
    case 'matching': {
      const rounds = matchingRounds(shuffle(matchingWords(filter), random), filter.topic).map((words) => matchingTask(words, random))
      return order(rounds, (t) => t.itemId).slice(0, size)
    }
    case 'gist':
      return order(gistItems(filter), (g) => g.id)
        .slice(0, size)
        .map((g) => gistTask(g, random))
    case 'vocab': {
      // One word of a translation per lesson: "otec" once, not as padre and then as papá.
      const pool = getStablePool(filter).filter((t): t is VocabTask => t.kind === 'vocab')
      return takeLimited(order(pool, (t) => t.itemId), size, (t) => translationKey(t.word), 1)
    }
  }
}

const sameTranslation = (a: Task, b: Task) => a.kind === 'vocab' && b.kind === 'vocab' && translationKey(a.word) === translationKey(b.word)

/** Two tasks that should not come one after the other: one sentence, one word, or one translation. */
function clash(a: Task, b: Task): boolean {
  if (sameTranslation(a, b)) return true
  const ka = taskKeys(a)
  const kb = taskKeys(b)
  return (ka.sentence !== undefined && ka.sentence === kb.sentence) || ka.words.some((w) => kb.words.includes(w))
}

/**
 * Two tasks of one sentence, one word (tener conjugated, then a blank of tener) or one translation (después
 * and luego: "potom") never come one after the other: the second moves to the first place where it clashes
 * with neither neighbour. A lesson where no such place is left stays as it is.
 */
export function spreadRepeats(tasks: Task[]): Task[] {
  const out = [...tasks]
  const fits = (task: Task, at: number) => !(at > 0 && clash(out[at - 1], task)) && !(at < out.length && clash(out[at], task))
  // Taking a task out can join two others, so the scan starts over after a move; at most one move per task.
  for (let i = 1, moves = 0; i < out.length && moves < tasks.length; i++) {
    if (!clash(out[i - 1], out[i])) continue
    const [task] = out.splice(i, 1)
    const at = [...out.keys(), out.length].find((p) => p !== i && fits(task, p))
    out.splice(at ?? i, 0, task)
    if (at !== undefined) {
      moves++
      i = 0
    }
  }
  return out
}

const LEVEL_ORDER: Record<Level, number> = { A1: 1, A2: 2, B1: 3, B2: 4 }
const LEVEL_NAMES: Level[] = ['A1', 'A2', 'B1', 'B2']

function seedFor(type: ExerciseType): number {
  switch (type) {
    case 'cloze': return 1013904223
    case 'choice': return 2147483647
    case 'builder': return 1664525
    case 'translation': return 982451653
    case 'vocab': return 42424242
    case 'conjugation': return 7777777
    case 'dictation': return 314159265
    case 'speaking': return 271828182
    case 'truefalse': return 161803398
    case 'findmistake': return 577215664
    case 'matching': return 141421356
    case 'gist': return 662607015
  }
}

/** A repeatable sequence of numbers in [0, 1) from a seed (an LCG): the same seed, the same lesson or duel. */
export function seededRandom(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

/**
 * Level by level, each level in an order of its own for every exercise type: lesson 1 of Doplňovanie
 * and lesson 1 of Skladanie viet ask different sentences of a topic, not the same ones in another form.
 */
function orderSentences(items: Sentence[], type: ExerciseType): Sentence[] {
  const byLevel = new Map<Level, Sentence[]>()
  for (const s of items) {
    const list = byLevel.get(s.level) ?? []
    list.push(s)
    byLevel.set(s.level, list)
  }
  const sortedLevels: Level[] = ['A1', 'A2', 'B1', 'B2']
  const result: Sentence[] = []
  for (const lvl of sortedLevels) {
    const list = byLevel.get(lvl)
    if (list && list.length > 0) {
      list.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
      result.push(...shuffle(list, seededRandom(seedFor(type) + (LEVEL_ORDER[lvl] ?? 1))))
    }
  }
  return result
}

/** Deterministic list of all candidate items for a topic/tense filter, sorted stably. */
export function getStablePool(filter: LessonFilter): Task[] {
  // Made once per filter and language (the data does not change while the app runs); a copy, since callers shuffle it.
  const key = `${getLanguage()}|${filter.type}|${filter.topic ?? ''}|${filter.level ?? ''}|${filter.tense ?? ''}`
  let pool = poolCache.get(key)
  if (!pool) {
    pool = buildStablePool(filter)
    poolCache.set(key, pool)
  }
  return [...pool]
}

const poolCache = new Map<string, Task[]>()

function buildStablePool(filter: LessonFilter): Task[] {
  switch (filter.type) {
    case 'cloze': {
      const matching = sentences.filter((s) => matchesSentence(s, filter) && (s.cloze?.length ?? 0) > 0)
      const ordered = orderSentences(matching, 'cloze')
      return variedChunks(
        ordered.map((sentence): ClozeTask => ({
          kind: 'cloze',
          itemId: `${sentence.id}#0`,
          sentence,
          cloze: sentence.cloze![0],
        })),
        LESSON_SIZE,
      )
    }
    case 'choice': {
      const matching = sentences.filter((s) => matchesSentence(s, filter) && (s.cloze?.[0].distractors?.length ?? 0) >= 2)
      const ordered = orderSentences(matching, 'choice')
      return variedChunks(
        ordered.map((sentence) => choiceTask(sentence, sentence.cloze![0], `${sentence.id}#0`, () => 0.5)),
        LESSON_SIZE,
      )
    }
    case 'conjugation': {
      const isAll = !filter.tense || filter.tense === 'all'
      const tenses: TableTense[] = isAll ? tensesUpTo(filter.level) : [filter.tense as TableTense]
      const matchingVerbs = verbs.filter((v) => !filter.level || v.level === filter.level)
      matchingVerbs.sort((a, b) => (LEVEL_ORDER[a.level] ?? 1) - (LEVEL_ORDER[b.level] ?? 1) || a.id.localeCompare(b.id))
      // Round r asks verb i for person i + r: a lesson of 10 verbs has every person twice,
      // and after 5 rounds each verb has been through all of them.
      const allTasks = tenses.flatMap((tense) => {
        const persons = drillPersonsOf(tense)
        return persons.flatMap((_, round) => matchingVerbs.map((verb, i) => conjugationTask(verb, tense, persons[(i + round) % persons.length])))
      })
      if (isAll) {
        allTasks.sort((a, b) => a.itemId.localeCompare(b.itemId))
        return variedChunks(shuffle(allTasks, seededRandom(seedFor('conjugation'))), LESSON_SIZE)
      }
      return variedChunks(allTasks, LESSON_SIZE)
    }
    case 'builder': {
      const matching = builderSentences(filter)
      const ordered = orderSentences(matching, 'builder')
      return ordered.map((sentence) => builderTask(sentence, () => 0.5))
    }
    case 'translation': {
      const matching = translationSentences(filter)
      const ordered = orderSentences(matching, 'translation')
      return ordered.map((sentence): TranslationTask => ({
        kind: 'translation',
        itemId: sentence.id,
        sentence,
      }))
    }
    case 'dictation': {
      const ordered = orderSentences(listeningSentences(filter), 'dictation')
      return ordered.map((sentence): DictationTask => ({ kind: 'dictation', itemId: sentence.id, sentence }))
    }
    case 'speaking': {
      const ordered = orderSentences(listeningSentences(filter), 'speaking')
      return ordered.map((sentence): SpeakingTask => ({ kind: 'speaking', itemId: sentence.id, sentence }))
    }
    case 'truefalse': {
      const matching = sentences.filter((s) => matchesSentence(s, filter) && eligibleClozes(s).length > 0)
      const pool = orderSentences(matching, 'truefalse').flatMap((sentence) => {
        const index = eligibleClozes(sentence)[0]
        const truth = stableHash(sentence.id) % 2 === 0
        const task = trueFalseTask(sentence, index, truth, distractorFor(sentence, index, stableHash(`${sentence.id}d`) / 2 ** 32))
        return task ? [task] : []
      })
      return variedChunks(pool, LESSON_SIZE)
    }
    case 'findmistake': {
      const matching = sentences.filter((s) => matchesSentence(s, filter) && eligibleClozes(s).length > 0)
      const pool = orderSentences(matching, 'findmistake').flatMap((sentence) => {
        const index = eligibleClozes(sentence)[0]
        const d = distractorFor(sentence, index, stableHash(`${sentence.id}d`) / 2 ** 32)
        const task = d === undefined ? undefined : findMistakeTask(sentence, index, d, () => 0.5)
        return task ? [task] : []
      })
      return variedChunks(pool, LESSON_SIZE)
    }
    case 'matching': {
      const ordered = LEVEL_NAMES.flatMap((level) =>
        shuffle(
          matchingWords(filter).filter((w) => w.level === level).sort((a, b) => a.id.localeCompare(b.id)),
          seededRandom(seedFor('matching') + LEVEL_ORDER[level]),
        ),
      )
      return matchingRounds(ordered, filter.topic).map((words) => matchingTask(words, () => 0.5))
    }
    case 'gist':
      return gistPool(filter)
    case 'vocab': {
      const isAll = !filter.topic || filter.topic === 'all'
      const matching = vocabWords.filter(
        (w) => (isAll || w.topics.includes(filter.topic!)) && (!filter.level || w.level === filter.level),
      )
      if (isAll) {
        const byLevel = new Map<Level, Word[]>()
        for (const w of matching) {
          const list = byLevel.get(w.level) ?? []
          list.push(w)
          byLevel.set(w.level, list)
        }
        const sortedLevels: Level[] = ['A1', 'A2', 'B1', 'B2']
        const orderedWords: Word[] = []
        for (const lvl of sortedLevels) {
          const list = byLevel.get(lvl)
          if (list && list.length > 0) {
            list.sort((a, b) => a.id.localeCompare(b.id))
            orderedWords.push(...shuffle(list, seededRandom(seedFor('vocab') + (LEVEL_ORDER[lvl] ?? 1))))
          }
        }
        return orderedWords.map(alternateDirection)
      }
      matching.sort((a, b) => (LEVEL_ORDER[a.level] ?? 1) - (LEVEL_ORDER[b.level] ?? 1) || a.es.localeCompare(b.es))
      return matching.map(alternateDirection)
    }
  }
}

export function getNumberedLessonCount(filter: LessonFilter): number {
  const size = lessonSizeOf(filter.type)
  const pool = getStablePool(filter)
  if (pool.length === 0) return 0
  if (pool.length <= size) return 1
  return Math.ceil(pool.length / size)
}

export function createNumberedLesson(
  filter: LessonFilter,
  lessonNumber: number,
  random: Random = Math.random,
): Task[] {
  const size = lessonSizeOf(filter.type)
  const pool = getStablePool(filter)
  if (pool.length === 0) return []
  if (pool.length <= size) return retryTasks(pool, random)

  const totalLessons = Math.ceil(pool.length / size)
  const clampedNum = Math.max(1, Math.min(lessonNumber, totalLessons))

  let slice: Task[]
  if (clampedNum < totalLessons) {
    const start = (clampedNum - 1) * size
    slice = pool.slice(start, start + size)
  } else {
    // The last lesson: the rest of the pool, filled from the lessons before it, as varied as they allow.
    const start = (clampedNum - 1) * size
    slice = pickVaried([...pool.slice(start), ...pool.slice(0, start).reverse()], size, taskKeys)
  }

  return retryTasks(slice, random)
}

/** Rebuilds a task from what attempts and mistakes store: exercise type + itemId. */
export function taskFromItem(exercise: ExerciseType, itemId: string, random: Random = Math.random): Task | undefined {
  switch (exercise) {
    case 'cloze':
    case 'choice': {
      const [sentenceId, index] = itemId.split('#')
      const sentence = sentenceById.get(sentenceId)
      const cloze = sentence?.cloze?.[Number(index)]
      if (!sentence || !cloze) return undefined
      return exercise === 'cloze' ? { kind: 'cloze', itemId, sentence, cloze } : choiceTask(sentence, cloze, itemId, random)
    }
    case 'conjugation': {
      const [verbId, tense, person] = itemId.split(':')
      const verb = verbById.get(verbId)
      if (!verb || !TABLE_TENSES.includes(tense as TableTense) || !drillPersonsOf(tense as TableTense).includes(person as DrillPerson)) return undefined
      return conjugationTask(verb, tense as TableTense, person as DrillPerson)
    }
    case 'builder': {
      const sentence = sentenceById.get(itemId)
      return sentence ? builderTask(sentence, random) : undefined
    }
    case 'translation': {
      const sentence = sentenceById.get(itemId)
      return sentence ? { kind: 'translation', itemId, sentence } : undefined
    }
    case 'dictation': {
      const sentence = sentenceById.get(itemId)
      return sentence ? { kind: 'dictation', itemId, sentence } : undefined
    }
    case 'speaking': {
      const sentence = sentenceById.get(itemId)
      return sentence ? { kind: 'speaking', itemId, sentence } : undefined
    }
    case 'truefalse': {
      const found = /^([^#]+)#(\d+):(t|f(\d+))$/.exec(itemId)
      const sentence = found && sentenceById.get(found[1])
      if (!found || !sentence) return undefined
      return trueFalseTask(sentence, Number(found[2]), found[3] === 't', found[4] === undefined ? 0 : Number(found[4]))
    }
    case 'findmistake': {
      const found = /^([^#]+)#(\d+):(\d+)$/.exec(itemId)
      const sentence = found && sentenceById.get(found[1])
      if (!found || !sentence) return undefined
      return findMistakeTask(sentence, Number(found[2]), Number(found[3]), random)
    }
    case 'matching': {
      if (!itemId.startsWith('m:')) return undefined
      const words = itemId.slice(2).split(',').map((id) => wordById.get(id))
      if (words.length < 2 || words.some((w) => !w || w.drill === false)) return undefined
      return matchingTask(words as Word[], random)
    }
    case 'vocab': {
      const [wordId, direction] = itemId.split(':')
      const word = wordById.get(wordId)
      // An article is no vocab task any more, not even one on the mistakes list.
      if (!word || word.drill === false || (direction !== 'sk-es' && direction !== 'es-sk')) return undefined
      return vocabTask(word, direction)
    }
    case 'gist':
      return gistFromItem(itemId, random)
  }
}

export interface MistakeRef {
  exercise: string
  itemId: string
  wrongCount: number
  lastWrongAt: number
}

const EXERCISE_TYPES: ExerciseType[] = ['cloze', 'choice', 'conjugation', 'builder', 'translation', 'vocab', 'dictation', 'speaking', 'truefalse', 'findmistake', 'matching', 'gist']

/**
 * A lesson from the mistakes list: most-missed first, then the ones not seen for longest.
 * `canSpeak` false (no speech recognition) leaves Vyslovovanie mistakes out.
 */
export function mistakesLesson(mistakes: MistakeRef[], size = LESSON_SIZE, random: Random = Math.random, canSpeak = true): Task[] {
  const tasks = [...mistakes]
    .filter((m) => canSpeak || m.exercise !== 'speaking')
    .sort((a, b) => b.wrongCount - a.wrongCount || a.lastWrongAt - b.lastWrongAt)
    .flatMap((m) => {
      const task = EXERCISE_TYPES.includes(m.exercise as ExerciseType) ? taskFromItem(m.exercise as ExerciseType, m.itemId, random) : undefined
      return task ? [task] : []
    })
  // Two mistakes of one sentence (its blank and its building): one now, the other in the next lesson.
  return spreadRepeats(pickVaried(tasks, size, taskKeys))
}

/** "Teraz nemôžem hovoriť": the answered tasks stay, the speaking ones ahead go (a mistakes lesson mixes types). */
export function skipSpeaking(tasks: Task[], index: number): Task[] {
  return tasks.filter((task, i) => i < index || task.kind !== 'speaking')
}

/** The same tasks again (e.g. "repeat mistakes") with options and tiles reshuffled. */
export function retryTasks(tasks: Task[], random: Random = Math.random): Task[] {
  return spreadRepeats(shuffle(tasks, random)).map((task) => {
    if (task.kind === 'choice') return { ...task, options: shuffle(task.options, random) }
    if (task.kind === 'builder') return { ...task, tiles: shuffleTiles(task.expected, random) }
    if (task.kind === 'findmistake') return { ...task, options: shuffle(task.options, random) }
    if (task.kind === 'matching') return matchingTask(task.pairs.map((p) => p.word), random)
    if (task.kind === 'gist') return gistTask(task.gist, random)
    return task
  })
}

// ---------- grading ----------

const fromCheck = (check: CheckResult): Grade => ({
  correct: check.verdict !== 'wrong',
  verdict: check.verdict,
  expected: check.expected,
  check,
})

const exact = (correct: boolean, expected: string): Grade => ({ correct, verdict: correct ? 'correct' : 'wrong', expected })

/** A typed answer with one expected text: a wrong one also says which of its words to fix. */
function typed(text: string, expected: string, options: CheckOptions): Grade {
  const grade = fromCheck(checkAnswer(text, expected, options))
  return grade.correct ? grade : { ...grade, diff: diffWords(text, expected, options) }
}

/** Tasks that are answered once: Vyslovovanie has its own three recordings, a swipe or a pick of four is not tried twice. */
const NO_RETRY: Task['kind'][] = ['speaking', 'truefalse', 'findmistake', 'matching', 'gist']

/** A wrong answer may be fixed and checked again; the task counts as wrong only when the learner gives up. */
export function canRetry(task: Task): boolean {
  return !NO_RETRY.includes(task.kind)
}

/** The level a task is asked at: forms of tenses above it are no other words in its answer. */
function taskLevel(task: Task): Level {
  switch (task.kind) {
    case 'conjugation':
      return TENSE_LEVEL[task.tense]
    case 'vocab':
      return task.word.level
    case 'matching':
      return task.pairs[0].word.level
    case 'gist':
      return task.gist.level
    default:
      return task.sentence.level
  }
}

export function gradeTask(task: Task, answer: Answer): Grade {
  const text = typeof answer === 'string' ? answer : ''
  const lookupForm = lookupUpTo(taskLevel(task))
  switch (task.kind) {
    case 'cloze':
      return typed(text, task.cloze.answer, { lookup: lookupForm })
    case 'choice': {
      const grade = exact(text === task.cloze.answer, task.cloze.answer)
      return grade.correct || text === '' ? grade : { ...grade, diff: [{ text, state: 'wrong' }] }
    }
    case 'conjugation':
      return typed(text, task.answer, { lookup: lookupForm })
    case 'builder': {
      const ids = Array.isArray(answer) ? answer : []
      const lower = (words: string[]) => words.map((word) => word.toLowerCase())
      const built = lower(ids.map((id) => task.tiles.find((t) => t.id === id)?.text ?? ''))
      const expected = lower(task.expected)
      const grade = exact(built.join(' ') === expected.join(' '), task.sentence.es)
      // Slot by slot: the right words stay where they are, the marked ones are taken out and put back in order.
      return grade.correct ? grade : { ...grade, misplaced: ids.filter((id, i) => id !== '' && built[i] !== expected[i]) }
    }
    case 'translation':
      return typed(text, task.sentence.es, { lookup: lookupForm, optionalSubject: true })
    case 'vocab': {
      const grade = fromCheck(checkAnswer(text, task.acceptable, task.direction === 'sk-es' ? { lookup: lookupForm } : {}))
      return grade.correct ? grade : { ...grade, diff: wrongAsWhole(text) }
    }
    case 'truefalse':
      return exact((text === 'true') === task.truth, task.sentence.es)
    case 'findmistake': {
      const [tapped = '', fix = ''] = Array.isArray(answer) ? answer : []
      return exact(Number(tapped) === task.corrupted.index && tapped !== '' && fix === task.corrupted.right, task.sentence.es)
    }
    case 'matching': {
      const wrong = text.startsWith('m:') ? text.slice(2).split(',').filter(Boolean) : []
      const expected = task.pairs.map((p) => `${p.es} = ${p.sk}`).join('\n')
      const grade = exact(text.startsWith('m:') && wrong.length <= MATCHING_MAX_WRONG, expected)
      return wrong.length === 0 ? grade : { ...grade, misplaced: [...new Set(wrong)] }
    }
    case 'gist':
      return exact(text === '0', gistSummaries(task.gist)[0])
    case 'dictation':
      // "8" is what was heard as much as "ocho".
      return typed(spokenForm(text), task.sentence.es, { lookup: lookupForm })
    case 'speaking': {
      const speech = matchSpeech(text, task.sentence.es)
      return { correct: speech.verdict !== 'wrong', verdict: speech.verdict, expected: task.sentence.es, speech }
    }
  }
}
