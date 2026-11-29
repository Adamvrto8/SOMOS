import { Dumbbell, MessageCircleQuestion, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { SpeakButton } from '../../components/SpeakButton'
import { useT } from '../../i18n'
import { useLanguage } from '../../lib/language'
import type { Mistake } from '../../lib/db'
import { matchingTopics, taskFromItem, type ExerciseType, type Task } from '../../lib/lesson'
import { clearMistakes, removeMistake } from '../../lib/mistakes'
import { askInNewChat } from '../../lib/assistant/history'
import { explainQuestion } from '../assistant/explainTask'
import { useOpenSomo, useSomoAvailable } from '../assistant/somoVisibility'
import { exerciseInfo } from '../exercises/exercises'
import { taskSummary } from '../exercises/taskSummary'
import { ArchiveFilters, NoMatches } from './ArchiveFilters'
import { EmptyState } from './EmptyState'
import { useArchiveFilter } from './useArchiveFilter'

const taskTopics = (task: Task): string[] => {
  if (task.kind === 'conjugation') return []
  if (task.kind === 'vocab') return task.word.topics
  if (task.kind === 'matching') return matchingTopics(task)
  if (task.kind === 'gist') return task.gist.topics
  return task.sentence.topics
}

/** "Chyby": exercises answered wrong, kept until the learner removes them. */
export function MistakesTab({ mistakes }: { mistakes: Mistake[] }) {
  const [confirmClear, setConfirmClear] = useState(false)
  const dictionary = useT()
  const text = dictionary.archive
  const language = useLanguage()
  const somoAvailable = useSomoAvailable()
  const openSomo = useOpenSomo()

  // The clear-all confirmation expires so a later stray tap can't wipe the list.
  useEffect(() => {
    if (!confirmClear) return
    const timer = setTimeout(() => setConfirmClear(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmClear])

  const rows = mistakes.flatMap((m) => {
    const task = taskFromItem(m.exercise as ExerciseType, m.itemId)
    return task ? [{ mistake: m, task, ...taskSummary(task) }] : []
  })
  const topicIds = new Set(rows.flatMap(({ task }) => taskTopics(task)))
  const filter = useArchiveFilter(topicIds)

  if (rows.length === 0) {
    return (
      <EmptyState
        title={text.mistakesEmptyTitle}
        text={text.mistakesEmptyText}
      />
    )
  }

  const visible = rows.filter(
    ({ task, prompt, answer }) =>
      (!filter.topic || taskTopics(task).includes(filter.topic)) && filter.matches([prompt, answer]),
  )

  return (
    <>
      <Link
        to="/practice/lesson?mistakes=1"
        className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-brick px-5 font-semibold text-on-accent transition duration-150 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brick"
      >
        <Dumbbell size={18} strokeWidth={1.75} aria-hidden />
        {dictionary.home.practiceMistakes}
      </Link>

      <ArchiveFilters filter={filter} />

      {visible.length === 0 ? (
        <NoMatches />
      ) : (
        <ul className="divide-y divide-line">
          {visible.map(({ mistake, task, prompt, answer }) => {
            const isSlovakAnswer = task.kind === 'vocab' && task.direction === 'es-sk'
            return (
              <li key={`${mistake.exercise}:${mistake.itemId}`} className="flex items-start gap-1 py-3">
                <div className="min-w-0 flex-1 pt-1">
                  <p className="text-xs text-ink-muted">
                    {exerciseInfo(task.kind).label} · {text.timesWrong(mistake.wrongCount)}
                  </p>
                  <p className="text-sm text-ink-muted">{prompt}</p>
                  <p lang={isSlovakAnswer ? language : 'es'} className="font-serif text-lg leading-snug">
                    {answer}
                  </p>
                </div>
                <SpeakButton text={task.kind === 'vocab' ? task.word.es : answer} />
                {somoAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      askInNewChat(explainQuestion(task))
                      openSomo()
                    }}
                    aria-label={dictionary.assistant.askAbout(answer)}
                    title={dictionary.assistant.askAbout(answer)}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full text-brick transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brick"
                  >
                    <MessageCircleQuestion size={18} strokeWidth={1.75} aria-hidden />
                  </button>
                )}
                <button
                type="button"
                onClick={() => void removeMistake(mistake.exercise, mistake.itemId)}
                aria-label={`${text.removeMistake}: ${answer}`}
                title={text.removeMistake}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-brick"
              >
                <X size={18} strokeWidth={1.75} aria-hidden />
              </button>
            </li>
          )
        })}
        </ul>
      )}

      <Button
        variant={confirmClear ? 'danger-solid' : 'danger'}
        icon={Trash2}
        onClick={() => (confirmClear ? void clearMistakes() : setConfirmClear(true))}
        className="w-full"
      >
        {confirmClear ? text.clearAllConfirm : text.clearAll}
      </Button>
    </>
  )
}
