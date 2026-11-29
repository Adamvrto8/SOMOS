import { afterEach, describe, expect, it } from 'vitest'
import { gists } from '../data'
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
