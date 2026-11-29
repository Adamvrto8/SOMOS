import { Repeat, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { Button } from '../../components/Button'
import { tipById } from '../../data'
import { useT } from '../../i18n'
import { loadSeenCounts, recordAttempt } from '../../lib/attempts'
import { holdCelebrations } from '../../lib/celebration'
import { playSound, soundForVerdict } from '../../lib/sound'
import { personLabel, TENSE_LABELS } from '../../lib/conjugate'
import {
  canRetry,
  createLesson,
  createNumberedLesson,
  getNumberedLessonCount,
  gradeTask,
  LESSON_SIZE,
  lessonSizeOf,
  mistakesLesson,
  retryTasks,
  skipSpeaking,
  spreadRepeats,
  type Answer,
  type Grade,
  type LessonFilter,
  type Task,
} from '../../lib/lesson'
import {
  getLessonRecord,
  getProgressionSnapshot,
  isLessonUnlocked,
  progressionGroup,
  recordLessonAttempt,
  recordProgressAttempt,
  rememberActiveLesson,
  rememberPathUnit,
  resumeLesson,
  useLessonProgression,
  type LessonRecord,
} from '../../lib/lessonProgress'
import { loadMistakes, recordMistake, removeMistake } from '../../lib/mistakes'
import { localizedTip } from '../../lib/localized'
import { learnerUnits, parsePathStep, reviewTasks, stepHref, stepKey, stepNewWords, stepTasks, unitSteps, usePathState } from '../../lib/path'
import { recordPractice } from '../../lib/practice'
import { speechSupported } from '../../lib/speech'
import { itemKey, parseTestKey, prepareLesson, TEST_TYPES, testToParams } from '../../lib/tests'
import { tipFor, tipLabel } from '../../lib/tips'
import { TipContent, type TipHere } from '../grammar/TipContent'
import { TipSheet } from '../grammar/TipSheet'
import { exerciseInfo, filterFromParams, filterLabel, filterToParams } from './exercises'
import { askInNewChat } from '../../lib/assistant/history'
import { explainQuestion } from '../assistant/explainTask'
import { SomoHost } from '../assistant/Somo'
import { useOpenSomo, useSomoAvailable } from '../assistant/somoVisibility'
import { FeedbackSheet } from './FeedbackSheet'
import { LessonOverview } from './LessonOverview'
import { LessonResult, type LessonAnswer } from './LessonResult'
import { SaveProgressCard } from '../onboarding/SaveProgressCard'
import { LevelOffer } from '../path/LevelOffer'
import { MeetCards } from '../path/MeetCards'
import { TipIntro } from '../path/TipIntro'
import { TaskView } from './tasks/TaskView'
import { createLessonRun, lessonUsage, type LessonRun, type LessonSource } from './lessonUsage'
import { learnerAnswerText } from '../../lib/contentReport'

const emptyAnswer = (task?: Task): Answer => (task?.kind === 'builder' || task?.kind === 'findmistake' ? [] : '')

/** Tasks that submit by themselves (a swipe, a tap): no "Skontrolovať" under them. */
const AUTO_SUBMIT: Task['kind'][] = ['truefalse', 'findmistake', 'matching']

/**
 * What the tasks on screen are: the whole lesson, the mistakes of the previous round again ('fix'),
 * or what was left of a numbered lesson when it was last quit ('resume').
 */
type Round = 'full' | 'fix' | 'resume'

/** What the task asked, as the tip repeats it above its reason. */
function askedIn(task: Task): TipHere['asked'] {
  if (task.kind === 'cloze' || task.kind === 'choice') return { sentence: task.sentence, cloze: task.cloze }
  if (task.kind === 'conjugation') return { prompt: `${task.verb.id} · ${personLabel(task.tense, task.person)} · ${TENSE_LABELS[task.tense]}`, answer: task.answer }
  return undefined
}

/** How often each item of the test's exercise types was answered, by itemKey. */
async function loadTestSeenCounts(): Promise<Map<string, number>> {
  const seen = new Map<string, number>()
  for (const type of TEST_TYPES) {
    for (const [itemId, n] of await loadSeenCounts(type)) seen.set(itemKey(type, itemId), n)
  }
  return seen
}

type PathStep = NonNullable<ReturnType<typeof parsePathStep>>

/** A fresh lesson: from the mistakes list, or a step of the path, or to prepare for a test, or numbered lesson, or least-practised items. */
async function buildLesson(filter: LessonFilter, fromMistakes: boolean, lessonNumber?: number, prepareKey?: string | null, path?: PathStep): Promise<Task[]> {
  if (fromMistakes) return mistakesLesson(await loadMistakes(), LESSON_SIZE, Math.random, speechSupported)
  if (path?.step === 'review') {
    const mistakes = new Set((await loadMistakes()).map((m) => itemKey(m.exercise, m.itemId)))
    return spreadRepeats(reviewTasks(path.unit, learnerUnits(), mistakes, await loadTestSeenCounts()))
  }
  if (path) return retryTasks(stepTasks(path.unit, path.step))
  const test = parseTestKey(prepareKey ?? null)
  if (test) {
    const mistakes = new Set((await loadMistakes()).map((m) => itemKey(m.exercise, m.itemId)))
    return spreadRepeats(prepareLesson(test, mistakes, await loadTestSeenCounts()))
  }
  if (lessonNumber) return createNumberedLesson(filter, lessonNumber)
  return createLesson(filter, lessonSizeOf(filter.type), Math.random, await loadSeenCounts(filter.type))
}

/**
 * Full-screen lesson player (no tab bar): one task per screen, check, feedback, result.
 * `?mistakes=1` practises the mistakes list instead of the filter.
 * `?lesson=X` plays the fixed, numbered lesson X.
 * `?prepare=food:A1` (a test key) practises the material of that test ("Pripraviť sa").
 * `?path=a1-food-1&step=words` plays a step of the path (src/lib/path.ts), scored like a numbered lesson.
 * `?mixed=A1` is Zmiešané cvičenie of Cvičiť: the level exam's preparation (mistakes first, then the least practised).
 */
export function LessonPage() {
  const dictionary = useT()
  const text = dictionary.lesson
  const [params] = useSearchParams()
  const filter = useMemo(() => filterFromParams(params), [params])
  const fromMistakes = params.get('mistakes') === '1'
  // The lesson the welcome ends in: closing it goes to Domov, and its result offers an account.
  const firstLesson = params.get('first') === '1'
  const pathStep = useMemo(() => (fromMistakes ? undefined : parsePathStep(params.get('path'), params.get('step'))), [fromMistakes, params])
  // Zmiešané cvičenie is played as the preparation for its level's exam; only its name and way back differ.
  const mixedParam = fromMistakes || pathStep ? null : params.get('mixed')
  const mixedTest = parseTestKey(mixedParam)
  const mixing = mixedTest !== undefined && !mixedTest.topic && !mixedTest.type
  const prepareKey = fromMistakes || pathStep ? null : mixing ? mixedParam : params.get('prepare')
  const preparing = parseTestKey(prepareKey) !== undefined
  const lessonParam = fromMistakes || preparing || pathStep ? null : params.get('lesson')
  const lessonNumber = lessonParam === null ? undefined : Number(lessonParam)
  const rawGroup = filter.type === 'conjugation' ? (filter.tense ?? 'all') : (filter.topic ?? 'all')
  const group = progressionGroup(rawGroup, filter.level)
  // Usage statistics (lessonUsage.ts): the lesson on screen, started once and ended once.
  const source: LessonSource = firstLesson ? 'first' : fromMistakes ? 'mistakes' : mixing ? 'mixed' : preparing ? 'test' : pathStep ? 'path' : 'lesson'
  const usage = useMemo(() => lessonUsage(filter, source, parseTestKey(prepareKey), pathStep?.unit), [filter, source, prepareKey, pathStep])
  const run = useRef<LessonRun | null>(null)
  /** A fresh lesson (not a correction round, not a passed lesson's overview). */
  const trackStart = (count: number) => {
    run.current?.end(false)
    run.current = createLessonRun(usage, count)
  }
  const totalLessons = useMemo(() => getNumberedLessonCount(filter), [filter])
  const progression = useLessonProgression()
  const pathUnit = usePathState().find((u) => u.unit.id === pathStep?.unit.id)
  // A typed URL, an old link or browser history must not open (and then pass) a locked lesson or step.
  const locked =
    (lessonNumber !== undefined &&
      !(
        Number.isInteger(lessonNumber) &&
        lessonNumber >= 1 &&
        lessonNumber <= totalLessons &&
        isLessonUnlocked(filter.type, group, lessonNumber, progression)
      )) ||
    (pathStep !== undefined && pathUnit?.steps.find((s) => s.id === pathStep.step)?.unlocked !== true)

  const navigate = useNavigate()
  const location = useLocation()

  const [tasks, setTasks] = useState<Task[] | null>(null) // null = loading
  // The numbered lesson these tasks belong to (its full run or a correction round).
  // Kept with the tasks, not read from the URL: after "Ďalšia lekcia" the URL already
  // names the next lesson while the finished one is still on screen.
  const [runLesson, setRunLesson] = useState<number | undefined>()
  const [round, setRound] = useState<Round>('full')
  // Numbered lesson score: tasks answered right in the full run, in any correction round
  // or before the lesson was quit.
  const [solved, setSolved] = useState<ReadonlySet<string>>(new Set())
  const [lessonTotal, setLessonTotal] = useState(0)
  // A passed lesson opens on its overview (correct answers) instead of starting right away.
  const [overview, setOverview] = useState<LessonRecord | null>(null)
  // A step of the path begun afresh opens on the cards of its new words, or on its grammar tip.
  const [intro, setIntro] = useState<'meet' | 'tip' | null>(null)
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState<Answer>('')
  const [grade, setGrade] = useState<Grade | null>(null)
  // A wrong try: shown as a hint while the learner fixes the answer.
  const [hint, setHint] = useState<Grade | null>(null)
  const [answers, setAnswers] = useState<LessonAnswer[]>([]) // this round
  const [confirmExit, setConfirmExit] = useState(false)
  const [recording, setRecording] = useState(false) // Vyslovovanie: the mic is open
  // The grammar tip open over the feedback ("Prečo?"). Opening it also adds a history entry (same URL,
  // so the lesson is not rebuilt): the phone's back button then closes the tip instead of leaving the lesson.
  const [openTip, setOpenTip] = useState<string | null>(null)
  const tipInHistory = (location.state as { tip?: true } | null)?.tip === true
  // "Prečo? Opýtaj sa SOMO": the sheet opens over the lesson like the tip, Back closes it.
  const somoAvailable = useSomoAvailable()
  const openSomo = useOpenSomo()

  /** `score`: where the lesson's score starts. A correction round keeps the one it has. */
  const start = (next: Task[], lesson?: number, nextRound: Round = 'full', score = { solved: new Set<string>(), total: next.length }) => {
    setOverview(null)
    setTasks(next)
    setRunLesson(lesson)
    setRound(nextRound)
    if (nextRound !== 'fix') {
      setSolved(score.solved)
      setLessonTotal(score.total)
    }
    setIndex(0)
    setAnswer(emptyAnswer(next[0]))
    setGrade(null)
    setHint(null)
    setAnswers([])
    setConfirmExit(false)
  }

  useEffect(() => {
    if (locked) return
    let active = true
    void buildLesson(filter, fromMistakes, lessonNumber, prepareKey, pathStep).then((next) => {
      if (!active) return
      // Read once, on entry: the record also changes while the lesson is being played.
      const record = pathStep
        ? getProgressionSnapshot()[stepKey(pathStep.unit, pathStep.step)]
        : lessonNumber === undefined
          ? undefined
          : getLessonRecord(filter.type, group, lessonNumber)
      // A lesson quit before it was passed goes on with what was wrong or not reached.
      const left = resumeLesson(next, record)
      if (left) start(left.tasks, lessonNumber, 'resume', { solved: new Set(left.solved), total: next.length })
      else start(next, lessonNumber)
      // Begun afresh, a step brings in its words or its tip first; passed before or quit halfway, it does not.
      const fresh = pathStep !== undefined && !left && record?.passed !== true
      setIntro(fresh && stepNewWords(pathStep.unit, pathStep.step).length > 0 ? 'meet' : fresh && pathStep.step === 'grammar' ? 'tip' : null)
      // A passed step of the path is simply played again.
      const showOverview = record?.passed === true && next.length > 0 && !pathStep
      setOverview(showOverview ? record : null)
      if (!showOverview) {
        run.current?.end(false)
        run.current = createLessonRun(usage, next.length)
      }
    })
    if (lessonNumber !== undefined) rememberActiveLesson(filter.type, rawGroup, lessonNumber, filter.level)
    if (pathStep) rememberPathUnit(pathStep.unit.id)
    return () => {
      active = false
    }
  }, [filter, fromMistakes, lessonNumber, prepareKey, pathStep, locked, rawGroup, group, usage])

  const task: Task | undefined = tasks?.[index]
  const total = tasks?.length ?? 0
  const finished = total > 0 && index >= total
  // A lesson of only pravda/nepravda cards runs without verdicts: they all come on the result screen.
  const flow = filter.type === 'truefalse' && !fromMistakes && !pathStep

  // A daily goal reached by a card would give its verdict away: it is celebrated on the result screen.
  useEffect(() => (flow && !finished ? holdCelebrations() : undefined), [flow, finished])

  // The result screen ends the lesson (a correction round's result: it has ended already).
  useEffect(() => {
    if (finished) run.current?.end(true)
  }, [finished])

  // Leaving by the phone's back button, or anything else that closes the lesson without ✕.
  useEffect(() => () => run.current?.end(false), [])

  // Braces matter: newer browsers return a Promise from scrollTo, which React
  // would treat as an (invalid) effect cleanup.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [index, tasks, overview, intro])

  const exit = () => {
    if (!finished) run.current?.end(false)
    if (firstLesson) void navigate('/', { replace: true })
    else if (location.key !== 'default') void navigate(-1)
    else {
      const test = parseTestKey(prepareKey)
      const fallback = fromMistakes
        ? '/archive?tab=mistakes'
        : mixing
          ? '/practice'
          : pathStep
          ? '/path'
          : test
            ? `/practice/test?${testToParams(test)}`
            : `/practice?${filterToParams(filter)}`
      void navigate(fallback, { replace: true })
    }
  }

  const isAnswered = (value: Answer) =>
    task
      ? task.kind === 'builder'
        ? Array.isArray(value) && value.length === task.tiles.length && value.every(Boolean)
        : task.kind === 'findmistake'
          ? Array.isArray(value) && value.length === 2 && value[0] !== ''
          : typeof value === 'string' && value.trim() !== ''
      : false
  const canCheck = isAnswered(answer)

  /**
   * Shows the verdict. A right answer is settled by it and counts at once, so a daily goal it
   * completes is celebrated before the next task; a wrong one waits for "Pokračovať", where it
   * can still be overruled.
   */
  const showGrade = (result: Grade) => {
    if (task && result.correct) void recordAttempt(task.kind, task.itemId, true)
    setHint(null)
    setGrade(result)
    // Close the phone keyboard so the feedback sheet is visible.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  /** `value` lets a task submit an answer it has just set (Vyslovovanie's 3rd recording). */
  const check = (value: Answer = answer) => {
    if (!task || grade || !isAnswered(value)) return
    setAnswer(value)
    const result = gradeTask(task, value)
    if (flow && task.kind === 'truefalse') {
      // No verdict yet: the card is counted and the next one comes.
      if (result.correct) void recordAttempt(task.kind, task.itemId, true)
      next({}, result)
      return
    }
    // A wrong answer can be fixed and checked again, as often as it takes:
    // it sounds like "not yet", the sound of a wrong answer is kept for the one that stands.
    if (!result.correct && canRetry(task)) {
      playSound('almost')
      setHint(result)
      // The wrong option is out: another one has to be picked before the next check.
      if (task.kind === 'choice') setAnswer('')
    } else {
      playSound(soundForVerdict(result.verdict))
      showGrade(result)
    }
  }

  /** "Vzdať sa": shows the correct answer; the task counts as wrong. */
  const giveUp = () => {
    if (!task || grade) return
    playSound('wrong')
    showGrade(gradeTask(task, answer))
  }

  /**
   * "Teraz nemôžem hovoriť": the speaking tasks ahead are dropped and count neither way; a mistakes
   * lesson goes on with its other tasks, otherwise the lesson ends here.
   */
  const skipRest = () => {
    if (!tasks || grade) return
    const rest = skipSpeaking(tasks, index)
    if (rest.length === index && answers.length === 0) return exit()
    setTasks(rest)
    setAnswer(emptyAnswer(rest[index]))
  }

  /**
   * Records the answer (a right one already counted when it was shown) and moves on. `resolve` drops the item from the mistakes list.
   * `given` is the verdict of a card that was never shown (a pravda/nepravda lesson).
   */
  const next = ({ override, resolve }: { override?: boolean; resolve?: boolean } = {}, given?: Grade) => {
    const verdict = given ?? grade
    if (!task || !verdict || !tasks) return
    const correct = override ?? verdict.correct
    if (!verdict.correct) void recordAttempt(task.kind, task.itemId, correct)
    void recordPractice(task.kind, task.itemId, correct)
    run.current?.answered()
    if (!correct) void recordMistake(task.kind, task.itemId)
    // A mistake fixed in a correction round or on coming back leaves Chyby; the ones left behind
    // stay there. (The mistakes list itself asks "Nechať / Odstrániť" instead.)
    // Preparing for a test puts the mistakes first: one answered right is fixed too.
    if (resolve || ((round !== 'full' || preparing) && correct && !fromMistakes)) void removeMistake(task.kind, task.itemId)
    setAnswers([...answers, { task, grade: verdict, correct }])
    if (runLesson !== undefined || pathStep) {
      const nextSolved = correct ? new Set(solved).add(task.itemId) : solved
      setSolved(nextSolved)
      // Saved on every right answer and at the end of each round, so quitting halfway keeps
      // the credit: the store keeps the best score, and the solved tasks to continue from.
      if (correct || index + 1 === tasks.length) {
        if (pathStep) recordProgressAttempt(stepKey(pathStep.unit, pathStep.step), nextSolved.size, lessonTotal, [...nextSolved])
        else if (runLesson !== undefined) recordLessonAttempt(filter.type, group, runLesson, nextSolved.size, lessonTotal, [...nextSolved])
      }
    }
    if (index + 1 === tasks.length) playSound('lesson')
    setIndex(index + 1)
    setAnswer(emptyAnswer(tasks[index + 1]))
    setGrade(null)
    setHint(null)
    setOpenTip(null)
  }

  const taskTip = task && grade ? tipFor(task, grade) : undefined
  // Both are needed: after a reload the history entry is still there, but nothing was opened.
  const shownTip = grade && tipInHistory && openTip ? tipById.get(openTip) : undefined
  const isTaskTip = shownTip !== undefined && shownTip === taskTip?.tip

  const showTip = (id: string) => {
    setOpenTip(id)
    void navigate({ search: location.search }, { state: { tip: true } })
  }

  const closeTip = () => {
    setOpenTip(null)
    void navigate(-1)
  }

  const progress = total ? (answers.length / total) * 100 : 0
  const scored = runLesson !== undefined || pathStep !== undefined
  const pathText = dictionary.path
  // The step after this one in its unit, offered once this one is passed.
  const pathSteps = pathStep && unitSteps(pathStep.unit)
  const nextPathStep = pathStep && pathSteps?.[pathSteps.indexOf(pathStep.step) + 1]

  return (
    <div className="mx-auto min-h-dvh max-w-[480px] sm:border-x sm:border-line">
      <header className="sticky top-0 z-10 box-content flex h-14 items-center gap-2 bg-bg px-2 pt-[env(safe-area-inset-top)]">
        <button
          type="button"
          onClick={() => (answers.length > 0 && !finished ? setConfirmExit(true) : exit())}
          aria-label={text.quit}
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-brick"
        >
          <X size={22} strokeWidth={1.75} aria-hidden />
        </button>
        <div
          role="progressbar"
          aria-label={text.progress}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={answers.length}
          className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2"
        >
          <div className="h-full rounded-full bg-brick transition-[width] duration-300" style={{ width: `${progress}%` }} />
        </div>
        <span className="min-w-16 shrink-0 pr-2 text-right text-sm whitespace-nowrap text-ink-muted tabular-nums">
          {runLesson ? `L${runLesson}` : ''}
          {total && !overview && !intro ? `${runLesson ? ' · ' : ''}${Math.min(index + 1, total)}/${total}` : ''}
        </span>
      </header>

      {/* A pravda/nepravda card and the matching chips fill the screen; everything else leaves room for the feedback sheet. */}
      <main className={`px-4 pt-4 ${(task?.kind === 'truefalse' || task?.kind === 'matching') && !grade && !finished && !overview && !intro ? 'pb-4' : 'pb-80'}`}>
        {locked ? (
          <div className="pt-10 text-center">
            <p className="font-serif text-2xl font-semibold">{text.locked}</p>
            <p className="mt-2 text-ink-muted">{text.lockedHint}</p>
            <Button variant="secondary" onClick={exit} className="mt-6">
              {dictionary.common.back}
            </Button>
          </div>
        ) : tasks === null ? null : total === 0 ? (
          <div className="pt-10 text-center">
            <p className="font-serif text-2xl font-semibold">{fromMistakes ? text.noMistakes : text.noTasks}</p>
            <p className="mt-2 text-ink-muted">
              {fromMistakes
                ? text.noMistakesHint
                : text.noTasksHint}
            </p>
            <Button variant="secondary" onClick={exit} className="mt-6">
              {dictionary.common.back}
            </Button>
          </div>
        ) : intro && pathStep ? (
          intro === 'meet' ? (
            <MeetCards words={stepNewWords(pathStep.unit, pathStep.step)} onDone={() => setIntro(null)} />
          ) : (
            <TipIntro unit={pathStep.unit} onDone={() => setIntro(null)} />
          )
        ) : overview && runLesson !== undefined ? (
          <LessonOverview lessonNumber={runLesson} label={filterLabel(filter)} record={overview} tasks={tasks} />
        ) : finished ? (
          <>
            {pathStep && (
              <LevelOffer unit={pathStep.unit} step={pathStep.step} firstRound={round === 'full'} score={solved.size} total={lessonTotal} />
            )}
            {firstLesson && <SaveProgressCard />}
            <LessonResult
              answers={answers}
              fromMistakes={fromMistakes}
              lessonNumber={runLesson}
              lessonScore={scored ? { score: solved.size, total: lessonTotal } : undefined}
              isRetry={round === 'fix'}
              verdictsWaited={flow}
              totalLessons={totalLessons}
              step={
                pathStep && {
                  name: pathText.steps[pathStep.step],
                  next: nextPathStep && {
                    name: pathText.steps[nextPathStep],
                    onGo: () => void navigate(stepHref(pathStep.unit, nextPathStep), { replace: true }),
                  },
                }
              }
              onRetryMistakes={() => {
                start(retryTasks(answers.filter((a) => !a.correct).map((a) => a.task)), runLesson, 'fix')
              }}
              onRepeatAll={() => {
                if (lessonNumber !== undefined || pathStep) {
                  void buildLesson(filter, fromMistakes, lessonNumber, null, pathStep).then((next) => {
                    start(next, lessonNumber)
                    trackStart(next.length)
                  })
                } else if (tasks) {
                  start(retryTasks(tasks))
                  trackStart(tasks.length)
                }
              }}
              onNewLesson={() => {
                void buildLesson(filter, fromMistakes, lessonNumber, prepareKey).then((next) => {
                  start(next, lessonNumber)
                  trackStart(next.length)
                })
              }}
              onNextLesson={() => {
                if (runLesson === undefined) return
                void navigate(`/practice/lesson?${filterToParams(filter)}&lesson=${runLesson + 1}`, { replace: true })
              }}
              onExit={exit}
            />
          </>
        ) : (
          task && (
            <>
              <p className="text-xs font-semibold tracking-widest text-ink-muted uppercase">
                {fromMistakes
                  ? `${dictionary.archive.tabs.mistakes} · `
                  : pathStep
                    ? `${pathText.unit(pathUnit?.number ?? 1)} · ${pathText.steps[pathStep.step]}${round === 'fix' ? ` · ${text.fixing}` : round === 'resume' ? ` · ${text.resuming}` : ''} · `
                    : mixing ? `${dictionary.practice.mixed} · ` : preparing ? `${dictionary.tests.preparing} · ` : runLesson ? `${dictionary.practice.lesson(runLesson)}${round === 'fix' ? ` · ${text.fixing}` : round === 'resume' ? ` · ${text.resuming}` : ''} · ` : ''}
                {exerciseInfo(task.kind).instruction}
              </p>
              <div className="mt-4">
                <TaskView key={`${index}-${task.itemId}`} task={task} answer={answer} onAnswer={setAnswer} onSubmit={check} onSkipRest={skipRest} onRecordingChange={setRecording} grade={grade} hint={hint} flow={flow} />
              </div>
            </>
          )
        )}
      </main>

      {!locked && task && !finished && !intro && (
        <div className="fixed inset-x-0 bottom-0 z-20">
          <div className="mx-auto max-w-[480px]">
            {overview ? (
              <div className="flex gap-3 border-t border-line bg-bg/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
                <Button variant="secondary" onClick={exit}>
                  {dictionary.common.back}
                </Button>
                <Button
                  icon={Repeat}
                  onClick={() => {
                    setOverview(null)
                    trackStart(total)
                  }}
                  className="flex-1"
                  autoFocus
                >
                  {text.repeat}
                </Button>
              </div>
            ) : confirmExit ? (
              <div className="animate-sheet-up rounded-t-3xl border-t border-line bg-surface px-5 pt-5 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgb(0_0_0/0.08)]">
                <p className="text-lg font-semibold">{text.quitQuestion}</p>
                <p className="mt-1 text-sm text-ink-muted">{text.quitHint}</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <Button variant="secondary" onClick={() => setConfirmExit(false)} autoFocus>
                    {text.carryOn}
                  </Button>
                  <Button variant="danger" onClick={exit}>
                    {text.quitShort}
                  </Button>
                </div>
              </div>
            ) : grade ? (
              <FeedbackSheet
                task={task}
                grade={grade}
                onContinue={() => next()}
                onOverride={task.kind === 'translation' || task.kind === 'vocab' || task.kind === 'speaking' ? () => next({ override: true, resolve: fromMistakes }) : undefined}
                mistakeChoice={fromMistakes ? { onKeep: () => next(), onResolve: () => next({ resolve: true }) } : undefined}
                why={taskTip && { label: tipLabel(taskTip), onOpen: () => showTip(taskTip.tip.id) }}
                learnerAnswer={learnerAnswerText(task, answer)}
                askSomo={
                  somoAvailable
                    ? {
                        label: dictionary.assistant.askWhy,
                        onOpen: () => {
                          askInNewChat(explainQuestion(task, learnerAnswerText(task, answer), grade))
                          openSomo()
                        },
                      }
                    : undefined
                }
              />
            ) : AUTO_SUBMIT.includes(task.kind) ? null : (
              // Rides on top of the open phone keyboard and drops back to the bottom without it (src/lib/keyboard.ts).
              <div className="flex gap-3 border-t border-line bg-bg/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
                {canRetry(task) && (
                  <Button variant="secondary" onClick={giveUp}>
                    {text.giveUp}
                  </Button>
                )}
                {/* preventDefault keeps the focus (and the phone keyboard) in the answer field for a second try. */}
                <Button onPointerDown={(e) => e.preventDefault()} onClick={() => check()} disabled={!canCheck || recording} className="flex-1">
                  {text.check}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      <SomoHost />

      {shownTip && (
        <TipSheet key={shownTip.id} label={localizedTip(shownTip).title} onClose={closeTip}>
          <TipContent
            tip={shownTip}
            // The task's own reason only in the task's own tip, not in one reached through "Pozri aj".
            here={isTaskTip && task && taskTip?.because ? { because: taskTip.because, rule: taskTip.rule, asked: askedIn(task) } : undefined}
            onOpenTip={setOpenTip}
          />
        </TipSheet>
      )}
    </div>
  )
}
