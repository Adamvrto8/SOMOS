import { personLabel, TENSE_LABELS } from '../../../lib/conjugate'
import { useT } from '../../../i18n'
import { useLanguage } from '../../../lib/language'
import type { Answer, Grade, Task } from '../../../lib/lesson'
import { clozeHint, sentenceTranslation, verbTranslations } from '../../../lib/localized'
import { ChoiceOptions } from './ChoiceOptions'
import { DictationView } from './DictationView'
import { FindMistakeView } from './FindMistakeView'
import { GistView } from './GistView'
import { SentenceWithBlank } from './SentenceWithBlank'
import { MatchingView } from './MatchingView'
import { SpeakingView } from './SpeakingView'
import { statusOf } from './status'
import { TileBuilder } from './TileBuilder'
import { TrueFalseView } from './TrueFalseView'
import { TypedAnswer } from './TypedAnswer'

interface TaskViewProps {
  task: Task
  answer: Answer
  onAnswer: (answer: Answer) => void
  onSubmit: (value?: Answer) => void
  /** "Teraz nemôžem hovoriť": end the lesson here (Vyslovovanie). */
  onSkipRest?: () => void
  onRecordingChange?: (recording: boolean) => void
  grade: Grade | null
  /** A wrong try the learner may still fix. */
  hint?: Grade | null
  /** Pravda/nepravda cards follow each other without a verdict (a lesson of only them). */
  flow?: boolean
}

const Pill = ({ children }: { children: string }) => (
  <span className="rounded-full bg-surface-2 px-3 py-1 text-sm font-medium">{children}</span>
)

export function TaskView({ task, answer, onAnswer, onSubmit, onSkipRest, onRecordingChange, grade, hint, flow }: TaskViewProps) {
  const dictionary = useT()
  const labels = dictionary.lesson.task
  const language = useLanguage()
  const status = statusOf(grade)
  const text = typeof answer === 'string' ? answer : ''

  switch (task.kind) {
    case 'cloze':
      return (
        <div className="space-y-5">
          <div className="space-y-3">
            <SentenceWithBlank tokens={task.sentence.tokens} blankIndex={task.cloze.tokenIndex} filled={text} status={status} />
            <p className="text-ink-muted">{sentenceTranslation(task.sentence)}</p>
            {task.cloze.hint && <Pill>{clozeHint(task.sentence, task.cloze) ?? task.cloze.hint}</Pill>}
          </div>
          <TypedAnswer value={text} onChange={onAnswer} onSubmit={onSubmit} status={status} hint={hint} label={labels.missingWordLabel} placeholder={labels.typeWord} />
        </div>
      )

    case 'choice':
      return (
        <div className="space-y-6">
          <div className="space-y-3">
            <SentenceWithBlank tokens={task.sentence.tokens} blankIndex={task.cloze.tokenIndex} filled={text} status={status} />
            <p className="text-ink-muted">{sentenceTranslation(task.sentence)}</p>
          </div>
          <ChoiceOptions options={task.options} selected={text} onSelect={onAnswer} correctAnswer={grade ? task.cloze.answer : undefined} hint={hint} />
        </div>
      )

    case 'conjugation':
      return (
        <div className="space-y-5">
          <div className="rounded-card border border-line bg-surface p-5 text-center">
            <p lang="es" className="font-serif text-4xl font-semibold">
              {task.verb.id}
            </p>
            <p className="mt-1 text-ink-muted">{verbTranslations(task.verb).join(', ')}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Pill>{personLabel(task.tense, task.person)}</Pill>
              <Pill>{TENSE_LABELS[task.tense]}</Pill>
            </div>
            {task.verb.reflexive && <p className="mt-3 text-sm text-ink-muted">{labels.reflexiveHint}</p>}
          </div>
          <TypedAnswer
            value={text}
            onChange={onAnswer}
            onSubmit={onSubmit}
            status={status}
            hint={hint}
            label={labels.verbForm}
            placeholder={task.tense === 'progresivo' ? labels.typeProgresivo : labels.typeForm}
          />
        </div>
      )

    case 'builder':
      return (
        <div className="space-y-5">
          <p className="text-xl leading-snug font-medium">{sentenceTranslation(task.sentence)}</p>
          <TileBuilder tiles={task.tiles} placed={Array.isArray(answer) ? answer : []} onChange={onAnswer} status={status} hint={hint} />
        </div>
      )

    case 'translation':
      return (
        <div className="space-y-5">
          <p className="text-2xl leading-snug font-medium">{sentenceTranslation(task.sentence)}</p>
          <TypedAnswer
            value={text}
            onChange={onAnswer}
            onSubmit={onSubmit}
            status={status}
            hint={hint}
            label={dictionary.lesson.toSpanish}
            placeholder={labels.inSpanish}
            multiline
          />
        </div>
      )

    case 'dictation':
      return <DictationView task={task} answer={text} onAnswer={onAnswer} onSubmit={onSubmit} status={status} hint={hint} />

    case 'speaking':
      return (
        <SpeakingView
          task={task}
          onAnswer={onAnswer}
          onSubmit={onSubmit}
          onSkipRest={onSkipRest}
          onRecordingChange={onRecordingChange}
          status={status}
        />
      )

    case 'truefalse':
      return <TrueFalseView task={task} onAnswer={onAnswer} onSubmit={onSubmit} status={status} flow={flow} />

    case 'findmistake':
      return <FindMistakeView task={task} onSubmit={onSubmit} status={status} />

    case 'matching':
      return <MatchingView task={task} onAnswer={onAnswer} onSubmit={onSubmit} status={status} />

    case 'gist':
      return <GistView task={task} selected={text} onSelect={onAnswer} graded={grade !== null} />

    case 'vocab': {
      const isToSpanish = task.direction === 'sk-es'
      return (
        <div className="space-y-5">
          <div className="rounded-card border border-line bg-surface p-5 text-center">
            <p lang={isToSpanish ? language : 'es'} className="font-serif text-3xl font-semibold">
              {task.prompt}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Pill>{isToSpanish ? dictionary.lesson.toSpanish : dictionary.lesson.toNative}</Pill>
              {task.word.pos && <Pill>{dictionary.word.pos[task.word.pos] ?? task.word.pos}</Pill>}
              {task.word.gender && <Pill>{dictionary.word.gender[task.word.gender]}</Pill>}
            </div>
          </div>
          <TypedAnswer
            value={text}
            onChange={onAnswer}
            onSubmit={onSubmit}
            status={status}
            hint={hint}
            lang={isToSpanish ? 'es' : language}
            label={isToSpanish ? dictionary.lesson.toSpanish : dictionary.lesson.toNative}
            placeholder={isToSpanish ? labels.inSpanish : labels.inNative}
          />
        </div>
      )
    }
  }
}
