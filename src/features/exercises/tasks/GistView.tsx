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
      <div role="group" aria-label={text.gistText} className="flex items-start gap-1 rounded-card border border-line bg-surface p-4">
        <p lang="es" className="min-w-0 flex-1 font-serif text-lg leading-relaxed">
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
              className={`min-h-12 w-full rounded-2xl border-2 px-4 py-2.5 text-left leading-snug transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brick ${style}`}
            >
              {summaries[index]}
            </button>
          )
        })}
      </div>
    </div>
  )
}
