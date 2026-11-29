# Porozumenie textu (`gist`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new exercise type `gist` in Cvičiť: a short Spanish text and four summaries in the learner's language; the learner picks the one that fits.

**Architecture:** Content in `src/data/gists/<level>.json` (+ English overlay `src/data/en/gists/`), loaded in `src/data/index.ts` (empty under the Spain variant). Task building and the stable pool live in a new `src/lib/gist.ts`; `lesson.ts` only dispatches to it. The view is a new `GistView.tsx`; feedback, report, summary and SOMO get one `case 'gist'` each.

**Tech Stack:** Vite + React + TypeScript, Vitest, Playwright, `scripts/validate-data.ts` (Node).

**Spec:** `docs/superpowers/specs/2026-11-29-gist-exercise-design.md`

## Global Constraints

- Work in the worktree `C:\CODE\SOMOS-gist`, branch `gist`. Never touch `C:\CODE\SOMOS` (another session edits `PracticeHub.tsx`, `LessonPage.tsx`, `lessonProgress.ts`, `path.ts` there).
- UI strings Slovak (`src/i18n/sk.ts`) and English (`src/i18n/en.ts`); code, comments, commits English.
- Spanish is Mexican: no vosotros, no Spain-only words (`checkSpanish` in the validator).
- Lesson = 5 texts (`lessonSizeOf('gist') === 5`). One question per text: "Čo najlepšie vystihuje text?". Four summaries: `answer` + 3 `distractors`.
- Length by level: A1 2–3 sentences (~25 words), A2 3–4 (~40), B1 4–5 (~60), B2 5–6 (~80); word count within ±50 % of the target.
- No retry after a wrong answer (`NO_RETRY`). No ⭐ on a gist task. Not in Cesta, Zmiešané cvičenie, Testy or Duel.
- Spain variant (`es`): `gists` is empty, so the card, the chip "Čítanie" and Chyby tasks of `gist` disappear.
- Run unit tests from PowerShell in `C:\CODE\SOMOS-gist` (Vitest fails from a lowercase `c:\` cwd). E2E on a free port: check that nobody listens first, then `$env:E2E_PORT=5311; npm run test:e2e`.
- Stage explicit paths only; never stage `CLAUDE.md`, `poznaky.txt`, `.gitignore`, `test-results/`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Summary lengths giving the answer away (the right one always the longest) → the validator rejects a set whose longest summary has more than twice the words of the shortest (Task 1).
- English learner: options, feedback, result list and report must show English, not Slovak → unit test of `gistSummaries`/`gistTranslation` under English (Task 1) and of `gradeTask` expected text (Task 2).
- A gist mistake saved, then the text removed from the data or the Spain variant on → `taskFromItem('gist', 'g999')` returns undefined, `mistakesLesson` skips it (Task 2).
- The result list speaking a Slovak summary in a Spanish voice → `TaskAnswerList` speaks `gist.es` and marks the answer with the learner's language (Task 3).
- A report of a gist rejected by the server → `parseReport` accepts `target: 'gist:g001', exercise: 'gist'` (Task 3, `api/_report.test.ts`).

---

### Task 1: Content type, loading, validation, three sample texts

**Files:**
- Modify: `src/data/types.ts` (add `Gist`, `GistEn`)
- Modify: `src/data/index.ts` (load `gists`, `gistById`, `english.gists`)
- Modify: `src/lib/localized.ts` (add `gistSummaries`, `gistTranslation`)
- Modify: `scripts/validate-data.ts` (new section "short texts")
- Create: `src/data/gists/a1.json`, `src/data/gists/a2.json`, `src/data/gists/b1.json` (one text each for now; `b2.json` comes in Task 4)
- Create: `src/data/en/gists/a1.json`, `src/data/en/gists/a2.json`, `src/data/en/gists/b1.json`
- Create: `src/lib/gist.test.ts`

**Interfaces:**
- Produces: `interface Gist { id: string; es: string; sk: string; level: Level; topics: string[]; answer: string; distractors: string[] }`, `interface GistEn { id: string; en: string; answer: string; distractors: string[] }`; `gists: Gist[]`, `gistById: Map<string, Gist>` from `src/data`; `gistSummaries(gist: Gist): string[]` (index 0 = the right one, 1–3 the distractors, in the learner's language); `gistTranslation(gist: Gist): string`.

- [ ] **Step 0: Install.** The worktree has no `node_modules`: run `npm ci` in `C:\CODE\SOMOS-gist` once.

- [ ] **Step 1: Types.** In `src/data/types.ts`, after `SentenceEn`:

```ts
/** A short text of Porozumenie textu (docs/superpowers/specs/2026-11-29-gist-exercise-design.md). */
export interface Gist {
  id: string // "g001"…
  es: string // 2–6 sentences
  sk: string // the whole text in Slovak, shown after the answer
  level: Level
  topics: string[]
  answer: string // the Slovak summary that fits
  distractors: string[] // 3 Slovak summaries, each wrong in one point
}

export interface GistEn {
  id: string
  en: string
  answer: string
  distractors: string[]
}
```

- [ ] **Step 2: Sample texts.** Write `src/data/gists/a1.json`:

```json
[
  {
    "id": "g001",
    "es": "Hola, Sofía. Hoy no voy a la escuela porque estoy enferma. ¿Me mandas la tarea en la noche?",
    "sk": "Ahoj, Sofía. Dnes nejdem do školy, lebo som chorá. Pošleš mi večer úlohu?",
    "level": "A1",
    "topics": ["school", "health"],
    "answer": "Je chorá, ostáva doma a prosí kamarátku o úlohu.",
    "distractors": [
      "Je chorá, ale aj tak ide do školy a nesie úlohu.",
      "Kamarátka je chorá a ona jej večer pošle úlohu.",
      "Je zdravá, len sa jej dnes nechce ísť do školy."
    ]
  }
]
```

`src/data/gists/a2.json`:

```json
[
  {
    "id": "g101",
    "es": "El sábado fuimos al tianguis para comprar fruta. Había mucha gente y no encontramos mangos. Al final compramos papayas y regresamos a casa en camión.",
    "sk": "V sobotu sme išli na trh kúpiť ovocie. Bolo tam veľa ľudí a mangá sme nenašli. Nakoniec sme kúpili papáje a domov sme sa vrátili autobusom.",
    "level": "A2",
    "topics": ["shopping", "food"],
    "answer": "Na trhu nemali mangá, tak kúpili papáje a vrátili sa autobusom.",
    "distractors": [
      "Na trhu kúpili veľa mangov a domov sa vrátili autobusom.",
      "Na trh pôjdu až v sobotu, lebo chcú kúpiť mangá a papáje.",
      "Na trhu bolo prázdno, tak nekúpili nič a vrátili sa pešo."
    ]
  }
]
```

`src/data/gists/b1.json`:

```json
[
  {
    "id": "g201",
    "es": "Mi jefe me pidió que trabajara el domingo. Le dije que no podía, porque era el cumpleaños de mi abuela. Pensé que se iba a enojar, pero me contestó que no había problema. Al final, mi compañero Luis cubrió mi turno.",
    "sk": "Šéf ma požiadal, aby som pracoval v nedeľu. Povedal som mu, že nemôžem, lebo mala narodeniny stará mama. Myslel som si, že sa nahnevá, ale odpísal, že to nevadí. Nakoniec za mňa zmenu zobral kolega Luis.",
    "level": "B1",
    "topics": ["work", "family"],
    "answer": "V nedeľu nepracoval kvôli babke, šéf to prijal a zastúpil ho Luis.",
    "distractors": [
      "V nedeľu musel pracovať, lebo šéf mu odmietol dať voľno na oslavu.",
      "V nedeľu nepracoval kvôli babke a šéf sa na neho veľmi nahneval.",
      "V nedeľu zastúpil kolegu Luisa, ktorý mal oslavu narodenín babky."
    ]
  }
]
```

(`trabajara` is subjuntivo imperfecto, B2. The tense test of Step 6 catches it. Replace it with "Mi jefe me preguntó si podía trabajar el domingo." and adjust `sk` to "Šéf sa ma spýtal, či môžem pracovať v nedeľu." The validator for word count must still pass.)

English overlay, `src/data/en/gists/a1.json`:

```json
[
  {
    "id": "g001",
    "en": "Hi, Sofía. I'm not going to school today because I'm sick. Can you send me the homework tonight?",
    "answer": "She's sick, stays home and asks her friend for the homework.",
    "distractors": [
      "She's sick but goes to school anyway and brings the homework.",
      "Her friend is sick and she'll send her the homework tonight.",
      "She's fine, she just doesn't feel like going to school today."
    ]
  }
]
```

`src/data/en/gists/a2.json`:

```json
[
  {
    "id": "g101",
    "en": "On Saturday we went to the street market to buy fruit. It was crowded and we didn't find any mangoes. In the end we bought papayas and went home by bus.",
    "answer": "The market had no mangoes, so they bought papayas and took the bus home.",
    "distractors": [
      "They bought lots of mangoes at the market and took the bus home.",
      "They'll go to the market on Saturday to buy mangoes and papayas.",
      "The market was empty, so they bought nothing and walked home."
    ]
  }
]
```

`src/data/en/gists/b1.json` (after the Step 6 fix of the Spanish):

```json
[
  {
    "id": "g201",
    "en": "My boss asked me if I could work on Sunday. I told him I couldn't, because it was my grandmother's birthday. I thought he'd get angry, but he answered that it was no problem. In the end my coworker Luis covered my shift.",
    "answer": "He didn't work on Sunday because of his grandma, the boss was fine and Luis covered.",
    "distractors": [
      "He had to work on Sunday because the boss refused him the day off.",
      "He didn't work on Sunday because of his grandma and the boss got very angry.",
      "He covered for his coworker Luis, who had his grandma's birthday party."
    ]
  }
]
```

- [ ] **Step 3: Load the data.** In `src/data/index.ts` add `Gist, GistEn` to the type import, and after `sentences`:

```ts
const baseGists = collect<Gist>(import.meta.glob('./gists/*.json', { eager: true, import: 'default' }))
/** Short texts of Porozumenie textu. They describe Mexico, so the Spain variant has none (the exercise is hidden). */
export const gists = variant === 'es' ? [] : baseGists
```

after `sentenceById`:

```ts
export const gistById = new Map(gists.map((g) => [g.id, g]))
```

and inside `english`, after `sentences`:

```ts
  gists: byId(collect<GistEn>(import.meta.glob('./en/gists/*.json', { eager: true, import: 'default' }))),
```

- [ ] **Step 4: Localized helpers.** In `src/lib/localized.ts` (import `Gist` from `../data/types`), after `sentenceTranslation`:

```ts
/** The four summaries of a short text in the learner's language: the right one first, then the three that do not fit. */
export function gistSummaries(gist: Gist): string[] {
  const entry = isEnglish() ? english.gists.get(gist.id) : undefined
  return entry ? [entry.answer, ...entry.distractors] : [gist.answer, ...gist.distractors]
}

/** The whole text in the learner's language, shown once it is answered. */
export function gistTranslation(gist: Gist): string {
  return (isEnglish() && english.gists.get(gist.id)?.en) || gist.sk
}
```

- [ ] **Step 5: Validator.** In `scripts/validate-data.ts`, add `Gist, GistEn` to the type import. After the sentences section (before `// ---------- guided path`), add:

```ts
// ---------- short texts of Porozumenie textu (src/data/gists) ----------

/** Sentences and the target word count by level; the count may be off by half. */
const GIST_LENGTH: Record<Level, { sentences: [number, number]; words: number }> = {
  A1: { sentences: [2, 3], words: 25 },
  A2: { sentences: [3, 4], words: 40 },
  B1: { sentences: [4, 5], words: 60 },
  B2: { sentences: [5, 6], words: 80 },
}
const gistFiles = existsSync(new URL('gists/', DATA)) ? readdirSync(new URL('gists/', DATA)).filter((f) => f.endsWith('.json')).sort() : []
const gists = gistFiles.flatMap((file) => {
  const items = readJson(new URL(`gists/${file}`, DATA)) as Gist[]
  const level = file.replace('.json', '').toUpperCase()
  for (const g of items) if (g.level !== level) fail(`gists/${file}[${g.id}]`, `level ${g.level} in the ${level} file`)
  return items
})
const wordCount = (text: string) => text.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length
// A sentence ends with . ! ? or … followed by a space or the end ("¿Vienes? Sí." = 2).
const sentenceCount = (text: string) => text.trim().split(/(?<=[.!?…])\s+/).filter(Boolean).length
checkUniqueIds(gists, 'gists')
for (const g of gists) {
  const where = `gists[${g.id}]`
  if (!/^g\d{3,}$/.test(g.id)) fail(where, 'id must be g001…')
  checkLevel(where, g.level)
  checkTopics(where, g.topics, true)
  if (!isNonEmpty(g.es) || !isNonEmpty(g.sk)) fail(where, 'needs es and sk')
  checkSpanish(where, g.es)
  const length = GIST_LENGTH[g.level]
  if (length && isNonEmpty(g.es)) {
    const n = sentenceCount(g.es)
    if (n < length.sentences[0] || n > length.sentences[1]) fail(where, `${n} sentences, ${g.level} wants ${length.sentences.join('–')}`)
    const w = wordCount(g.es)
    if (w < length.words * 0.5 || w > length.words * 1.5) fail(where, `${w} words, ${g.level} wants about ${length.words}`)
  }
  checkSummaries(where, g.answer, g.distractors)
}

/** Four different, non-empty summaries of up to 20 words, none more than twice as long as another. */
function checkSummaries(where: string, answer: unknown, distractors: unknown) {
  if (!isNonEmpty(answer) || !Array.isArray(distractors) || distractors.length !== 3 || !distractors.every(isNonEmpty)) {
    return fail(where, 'needs an answer and 3 distractors')
  }
  const all = [answer, ...(distractors as string[])]
  if (new Set(all.map((s) => s.trim().toLowerCase())).size !== 4) fail(where, 'the four summaries must differ')
  const counts = all.map(wordCount)
  if (Math.max(...counts) > 20) fail(where, 'a summary has more than 20 words')
  if (Math.max(...counts) > 2 * Math.min(...counts)) fail(where, `summary lengths ${counts.join('/')} give the answer away`)
}
```

In the English overlay section (after `enTips` is loaded):

```ts
const enGists = loadEnDir<GistEn>('gists')
const gistIds = new Set(gists.map((g) => g.id))
checkUniqueIds(enGists, 'en/gists')
for (const e of enGists) {
  const where = `en/gists[${e.id}]`
  if (!gistIds.has(e.id)) fail(where, 'no such text')
  if (!isNonEmpty(e.en)) fail(where, 'needs en')
  checkSummaries(where, e.answer, e.distractors)
}
for (const g of gists) if (!enGists.some((e) => e.id === g.id)) fail(`gists[${g.id}]`, 'no English in en/gists')
```

`checkSummaries` is a hoisted function declaration, so calling it in the English section works. In the final `console.log`, append `, ${gists.length} short texts`.

- [ ] **Step 6: Tense and localization tests.** Create `src/lib/gist.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest'
import { gists } from '../data'
import { lookupForm } from './knownForms'
import { setLanguage } from './language'
import { gistSummaries, gistTranslation } from './localized'

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)

describe('short texts', () => {
  afterEach(() => setLanguage('sk'))

  it('use no verb form of a tense above their level', () => {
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
```

- [ ] **Step 7: Run.** `npm run validate:data` is expected to pass. Then `npx vitest run src/lib/gist.test.ts` is expected to FAIL on `trabajara` (g201). Apply the fix noted in Step 2, then run both again: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/data/types.ts src/data/index.ts src/lib/localized.ts scripts/validate-data.ts src/data/gists src/data/en/gists src/lib/gist.test.ts
git commit -m "feat(gist): short texts with four summaries, loaded and validated"
```

---

### Task 2: Lesson logic and the exercise type

**Files:**
- Create: `src/lib/gist.ts`
- Modify: `src/lib/lesson.ts` (type, task, pools, grading, `taskFromItem`, `NO_RETRY`, `lessonSizeOf`, `seedFor`, `taskKeys`, `taskLevel`, `retryTasks`, `availableCount`, local `EXERCISE_TYPES`)
- Modify: `src/lib/exerciseOrder.ts` (`EXERCISE_TYPES` += `'gist'`)
- Modify: `src/lib/skills.ts` (`Skill` += `'reading'`, `SKILLS`, `SKILL_OF.gist`)
- Modify: `src/i18n/sk.ts`, `src/i18n/en.ts` (exercise type texts, skill label)
- Modify: `src/lib/skills.test.ts` (the spec table)
- Test: `src/lib/gist.test.ts` (extend)

**Interfaces:**
- Consumes: `gists`, `gistById`, `gistSummaries` (Task 1); `seededRandom`, `stableHash` (`corrupt.ts`).
- Produces: `ExerciseType` includes `'gist'`; `interface GistTask { kind: 'gist'; itemId: string; gist: Gist; order: number[] }` (order = indices into `gistSummaries(gist)` as shown; the right one is index 0); an answer is the chosen index as a string (`'0'`…`'3'`); `gistTask(gist, random)`, `gistPool(filter)`, `gistItems(filter)` from `src/lib/gist.ts`; `Skill` includes `'reading'`.

- [ ] **Step 1: Failing tests.** Append to `src/lib/gist.test.ts`:

```ts
import { createLesson, createNumberedLesson, getNumberedLessonCount, gradeTask, lessonSizeOf, mistakesLesson, retryTasks, taskFromItem, canRetry, type GistTask } from './lesson'
import { seededRandom } from './lesson'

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
    expect(getNumberedLessonCount(filter)).toBe(1)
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
```

Merge the imports at the top of the file into one import from `./lesson`. `seededRandom` is exported from `lesson.ts`.

- [ ] **Step 2: Run, expect FAIL.** `npx vitest run src/lib/gist.test.ts`: `lessonSizeOf('gist')` returns 10 / `taskFromItem` returns undefined.

- [ ] **Step 3: `src/lib/gist.ts`.**

```ts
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

function stableRandom(id: string): Random {
  let s = stableHash(id)
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}
```

`stableHash` is exported from `src/lib/corrupt.ts` (it is already imported by `lesson.ts`). The cycle `gist.ts` → `lesson.ts` is type-only (`import type`), so it is safe.

- [ ] **Step 4: Wire into `lesson.ts`.**
  - Import `Gist` type: `import type { Cloze, Gist, Level, Sentence, Verb, Word } from '../data/types'`; import `{ gistFromItem, gistItems, gistPool, gistTask }` from `./gist`; import `gistSummaries` with `wordTranslations` from `./localized`.
  - `ExerciseType`: append `| 'gist'`.
  - `lessonSizeOf`: `type === 'matching' ? 4 : type === 'gist' ? GIST_SIZE : LESSON_SIZE` with `export const GIST_SIZE = 5 // texts in a lesson of Porozumenie textu`, and update its doc comment.
  - After `MatchingTask`:

```ts
export interface GistTask {
  kind: 'gist'
  itemId: string // the text's id, "g001"
  gist: Gist
  order: number[] // the summaries as shown: indices into gistSummaries(gist), 0 = the right one
}
```

  and add `| GistTask` to `Task`.
  - `taskKeys`: `case 'gist': return { sentence: `gist:${task.gist.id}`, words: [] }`.
  - `availableCount`: `case 'gist': return gistItems(filter).length`.
  - `createLesson`: `case 'gist': return order(gistItems(filter), (g) => g.id).slice(0, size).map((g) => gistTask(g, random))`.
  - `seedFor`: `case 'gist': return 662607015`. It is unused by gist, but the switch must stay exhaustive.
  - `buildStablePool`: `case 'gist': return gistPool(filter)`.
  - `taskFromItem`: `case 'gist': return gistFromItem(itemId, random)`.
  - Local `EXERCISE_TYPES` (near `mistakesLesson`): append `'gist'`.
  - `retryTasks`: `if (task.kind === 'gist') return gistTask(task.gist, random)`.
  - `NO_RETRY`: append `'gist'`; comment: "a pick of four is not tried twice".
  - `taskLevel`: `case 'gist': return task.gist.level`.
  - `gradeTask`: `case 'gist': return exact(text === '0', gistSummaries(task.gist)[0])`.

- [ ] **Step 5: Register the type.**
  - `src/lib/exerciseOrder.ts`: append `'gist'` to `EXERCISE_TYPES`.
  - `src/lib/skills.ts`: `export type Skill = 'vocabulary' | 'grammar' | 'writing' | 'listening' | 'reading'`, `SKILLS` += `'reading'`, `SKILL_OF` += `gist: 'reading'`.
  - `src/lib/skills.test.ts`, test "matches the table of the spec": add `expect(typesOfSkill('reading')).toEqual(['gist'])`.
  - `src/i18n/sk.ts`, `exercise.types` after `matching`: `gist: { label: 'Porozumenie textu', description: 'Prečítaj krátky text a vyber, čo ho najlepšie vystihuje.', instruction: 'Čo najlepšie vystihuje text?' },`. Under `practice.skills` add `reading: 'Čítanie',`.
  - `src/i18n/en.ts`: `gist: { label: 'Reading for gist', description: 'Read a short text and pick what sums it up best.', instruction: 'What sums up the text best?' },` and `reading: 'Reading',`.
  - If `bySkill` labels in Prehľad read another dictionary entry (`grep -n "listening" src/features/stats/*.tsx src/i18n/sk.ts`), add `reading` there too.

- [ ] **Step 6: Run.** `npx vitest run src/lib/gist.test.ts src/lib/skills.test.ts src/lib/lesson.test.ts` should PASS. `npx tsc -b` still reports the UI switches (TaskView, FeedbackSheet, taskSummary, contentReport, tips). Those belong to Task 3, so note them and move on.

- [ ] **Step 7: Commit**

```bash
git add src/lib/gist.ts src/lib/lesson.ts src/lib/exerciseOrder.ts src/lib/skills.ts src/lib/skills.test.ts src/lib/gist.test.ts src/i18n/sk.ts src/i18n/en.ts
git commit -m "feat(gist): lessons of five texts, graded by the summary picked"
```

---

### Task 3: Screen, feedback, report, card in Cvičiť

**Files:**
- Create: `src/features/exercises/tasks/GistView.tsx`
- Modify: `src/features/exercises/tasks/TaskView.tsx`, `src/features/exercises/FeedbackSheet.tsx`, `src/features/exercises/taskSummary.ts`, `src/features/exercises/TaskAnswerList.tsx`, `src/features/exercises/exercises.ts`, `src/features/exercises/PracticeHub.tsx` (one line), `src/lib/tips.ts`, `src/lib/contentReport.ts`, `api/report.ts`, `api/_report.test.ts`, `api/usage.ts`, `src/i18n/sk.ts`, `src/i18n/en.ts`
- Test: `e2e/exercise-types.spec.ts`, `e2e/helpers.ts`

**Interfaces:**
- Consumes: `GistTask`, answer `'0'`–`'3'` (Task 2); `gistSummaries`, `gistTranslation` (Task 1); `gists` (Task 1).

- [ ] **Step 1: Failing e2e.** In `e2e/helpers.ts` add `Gist` to the type import and `export const gists = load<Gist>('gists')`. Append to `e2e/exercise-types.spec.ts` (import `gists` from helpers):

```ts
test.describe('porozumenie textu', () => {
  test('pick the summary that fits, then the translation of the text', async ({ page }) => {
    await page.goto(lesson('gist'))
    const text = page.getByRole('group', { name: 'Text na čítanie' })
    await expect(text).toBeVisible()
    const shown = await text.locator('p[lang="es"]').innerText()
    const gist = gists.find((g) => g.es === shown)!
    const options = page.getByRole('radiogroup', { name: 'Zhrnutia' }).getByRole('radio')
    await expect(options).toHaveCount(4)
    await page.getByRole('radio', { name: gist.answer }).click()
    await button(page, 'Skontrolovať').click()
    await expect(status(page)).toContainText(gist.answer)
    await expect(status(page)).toContainText(gist.sk)
  })

  test('a wrong pick is wrong at once, with no second try', async ({ page }) => {
    await page.goto(lesson('gist'))
    const shown = await page.getByRole('group', { name: 'Text na čítanie' }).locator('p[lang="es"]').innerText()
    const gist = gists.find((g) => g.es === shown)!
    await page.getByRole('radio', { name: gist.distractors[0] }).click()
    await button(page, 'Skontrolovať').click()
    await expect(status(page)).toContainText('Správna odpoveď')
    await expect(status(page)).toContainText(gist.answer)
  })
})
```

Check the exact heading text of a wrong verdict in `sk.ts` (`lesson.correctAnswer`) and use it.

- [ ] **Step 2: Run, expect FAIL.** Check port 5311 is free (`Get-NetTCPConnection -LocalPort 5311 -ErrorAction SilentlyContinue`), then `$env:E2E_PORT=5311; npx playwright test e2e/exercise-types.spec.ts -g "porozumenie"`. Expected: FAIL (unknown type falls back to cloze).

- [ ] **Step 3: Texts.** `sk.ts` `lesson.task`: `gistText: 'Text na čítanie', gistOptions: 'Zhrnutia',`; `en.ts`: `gistText: 'Text to read', gistOptions: 'Summaries',`.

- [ ] **Step 4: `GistView.tsx`.**

```tsx
import { SpeakButton } from '../../../components/SpeakButton'
import { useT } from '../../../i18n'
import { useLanguage } from '../../../lib/language'
import type { GistTask } from '../../../lib/lesson'
import { gistSummaries } from '../../../lib/localized'

interface GistViewProps {
  task: GistTask
  selected: string // the index picked ('0' = the right summary), '' before a pick
  onSelect: (index: string) => void
  graded: boolean
}

/** Porozumenie textu: the text with 🔊, then the four summaries one under another, in the learner's language. */
export function GistView({ task, selected, onSelect, graded }: GistViewProps) {
  const text = useT().lesson.task
  const language = useLanguage()
  const summaries = gistSummaries(task.gist)
  return (
    <div className="space-y-5">
      <div role="group" aria-label={text.gistText} className="flex items-start gap-1 rounded-card border border-line bg-surface p-5">
        <p lang="es" className="min-w-0 flex-1 font-serif text-xl leading-relaxed">
          {task.gist.es}
        </p>
        <SpeakButton text={task.gist.es} />
      </div>
      <div role="radiogroup" aria-label={text.gistOptions} className="space-y-2">
        {task.order.map((index) => {
          const value = String(index)
          const isSelected = value === selected
          const style = graded
            ? index === 0
              ? 'border-leaf bg-leaf/15'
              : isSelected
                ? 'border-error bg-error/10'
                : 'border-line bg-surface opacity-60'
            : isSelected
              ? 'border-brick bg-brick/10 ring-1 ring-brick'
              : 'border-line bg-surface hover:border-ink-muted'
          return (
            <button
              key={index}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={graded}
              onClick={() => onSelect(value)}
              lang={language}
              className={`min-h-14 w-full rounded-2xl border-2 px-4 py-3 text-left leading-snug transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brick ${style}`}
            >
              {summaries[index]}
            </button>
          )
        })}
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Hook it up.**
  - `TaskView.tsx`: import `GistView`; `case 'gist': return <GistView task={task} selected={text} onSelect={onAnswer} graded={grade !== null} />`.
  - `FeedbackSheet.tsx` `reference()`: `case 'gist': return { correct: gistSummaries(task.gist)[0], correctLang: getLanguage(), detail: gistTranslation(task.gist), detailLang: getLanguage() }`. `star`: put `task.kind === 'matching' || task.kind === 'gist' ? null`. Import both helpers from `../../lib/localized`.
  - `taskSummary.ts`: `case 'gist': return { prompt: task.gist.es, answer: gistSummaries(task.gist)[0] }`.
  - `TaskAnswerList.tsx`: `const isSlovakAnswer = (task.kind === 'vocab' && task.direction === 'es-sk') || task.kind === 'gist'`; SpeakButton text: `task.kind === 'vocab' ? task.word.es : task.kind === 'gist' ? task.gist.es : answer`. For gist the prompt is Spanish: give that `<p>` `lang={task.kind === 'gist' ? 'es' : undefined}`.
  - `src/lib/tips.ts` `tipFor`: add `case 'gist':` next to `vocab` / `matching` (returns undefined).
  - `src/lib/contentReport.ts`: `TARGET_PATTERN = /^(sentence|word|verb|gist):[a-z0-9ñ-]{1,60}$/`; `taskSubject`: `case 'gist': return { target: `gist:${task.gist.id}`, detail: '', exercise: 'gist', shown: { es: task.gist.es, translation: gistTranslation(task.gist) } }` (shown is already cut to 300 chars on send); `learnerAnswerText`: `if (task.kind === 'gist' && typeof answer === 'string') return gistSummaries(task.gist)[Number(answer)] ?? ''`.
  - `api/report.ts`: the same target pattern with `gist`, `'gist'` in `EXERCISES`, and the comments on `ReportBody.target`. In `api/_report.test.ts` add next to the other accepted cases: `expect(parseReport({ ...REPORT, target: 'gist:g001', detail: '', exercise: 'gist', reason: 'translation', note: '' })).not.toBeNull()`.
  - `api/usage.ts`: `'gist'` in `TYPES` (before `'mixed'`). If `api/_usage.test.ts` lists the types, add it there.
  - `exercises.ts`: import `BookOpenText` from lucide-react and `gists` from `../../data`. In `EXERCISES`, after `matching`: `...(gists.length > 0 ? [exercise('gist', BookOpenText)] : []),` with the comment "No texts under the Spain variant: no card".
  - `PracticeHub.tsx` line with `(['all', ...SKILLS] as const)`: change it to `(['all', ...SKILLS.filter((s) => EXERCISES.some((e) => SKILL_OF[e.type] === s))] as const)`. A group without an exercise (Čítanie under Spain) gets no chip. Change only that one line, since this file conflicts with the other session's work.

- [ ] **Step 6: Type check and tests.** `npx tsc -b` should print no errors. `npm test` should PASS. Then the e2e of Step 2 should PASS.

- [ ] **Step 7: Look at it at 375 px.** `npm run dev -- --port 5312` (never stop Adam's server on 5173), open `/practice?type=gist` and a lesson, take a screenshot at 375 px. The longest text (B1) and the four options should fit without the feedback sheet hiding the options. Fix spacing if not.

- [ ] **Step 8: Commit**

```bash
git add src/features/exercises/tasks/GistView.tsx src/features/exercises/tasks/TaskView.tsx src/features/exercises/FeedbackSheet.tsx src/features/exercises/taskSummary.ts src/features/exercises/TaskAnswerList.tsx src/features/exercises/exercises.ts src/features/exercises/PracticeHub.tsx src/lib/tips.ts src/lib/contentReport.ts api/report.ts api/_report.test.ts api/usage.ts src/i18n/sk.ts src/i18n/en.ts e2e/helpers.ts e2e/exercise-types.spec.ts
git commit -m "feat(gist): Porozumenie textu in Cvičiť, under the new chip Čítanie"
```

---

### Task 4: Pilot content, 40 texts

**Files:**
- Modify: `src/data/gists/a1.json`, `a2.json`, `b1.json`; Create: `src/data/gists/b2.json`
- Same in `src/data/en/gists/`

Ids: A1 `g001`–`g010`, A2 `g101`–`g110`, B1 `g201`–`g210`, B2 `g301`–`g310` (the samples of Task 1 count). Topics spread over the 20 topics of `topics.json`; no topic twice within a level unless unavoidable.

- [ ] **Step 1: Write A1 (9 more).** Follow spec §3.2: a person, a concrete situation, a point, Mexican realia. Distractors: same topic and people, one point wrong (day/place/person, reversed reason or result, plan vs. past, who did what). Summaries of similar length and style.
- [ ] **Step 2:** `npm run validate:data` + `npx vitest run src/lib/gist.test.ts` → PASS. Fix and rerun if not.
- [ ] **Step 3–8: A2, B1, B2 likewise** (B2 may use subjuntivo, condicional, pluscuamperfecto; validate after each level).
- [ ] **Step 9: English overlay** for all 40, then validate again.
- [ ] **Step 10: Commit**

```bash
git add src/data/gists src/data/en/gists
git commit -m "content(gist): pilot of 40 short texts, A1–B2"
```

- [ ] **Step 11: Show Adam.** Post 2 texts per level in the chat (text, four summaries, right one marked) for a style check before the phone test. Apply his changes.

---

### Task 5: Verification and hand-over

- [ ] **Step 1:** `npm run lint`, `npm run validate:data`, `npm test`, `npm run build`. All should PASS.
- [ ] **Step 2:** Full e2e on a free port (`$env:E2E_PORT=5311; npm run test:e2e`). Known flakes (duel timing, findmistake load) are rerun alone before being called flaky.
- [ ] **Step 3:** One review pass over `git diff main...gist` (one review agent, `model: "sonnet"`, per CLAUDE.md §9), fix findings.
- [ ] **Step 4:** Status at the top of the spec (built, pilot 40, what's left: batches by topic, Cesta/Zmiešané/Testy later). Commit.
- [ ] **Step 5:** Ask Adam before merging into `main` and pushing. The other session's uncommitted files in `C:\CODE\SOMOS` must be committed or set aside first; a merge must not touch his working tree. After the push, check CI via the GitHub commit status API (never curl-loop the live site), then he tests on the phone.
