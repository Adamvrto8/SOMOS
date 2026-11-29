import { tipById, verbById, words } from '../data'
import { t } from '../i18n'
import type { Cloze, Grammar, Person, Sentence, Tip, TipRule, Verb } from '../data/types'
import type { Meaning } from './checkAnswer'
import { isIrregular, type DrillPerson, type TableTense } from './conjugate'
import type { Grade, Task } from './lesson'
import { localizedTip } from './localized'
import { fold } from './text'
import { bare } from './verbForms'

// Grammar tips ("Prečo?"): which tip explains a task that was answered wrong, which of its rules
// applies there, and why in this very task. Without the last two the tip is just a handbook page.

export interface TaskTip {
  tip: Tip
  rule?: TipRule // the rule of the tip that makes the answer what it is
  because?: string // … said for this task: "tener má v pretérite nepravidelný kmeň…"
  /** The tip is about the very thing that was asked ("Prečo?"), not just the sentence's topic. */
  targeted: boolean
}

/** A rule of the tip (by id) and the reason, for one task. */
interface Why {
  rule: string
  because: string
}

// A sentence can carry several tags; the one a learner most needs explained comes first.
const TAG_PRIORITY: Grammar[] = [
  'ser-estar',
  'ser-estar-meaning',
  'cambio',
  'por-para',
  'verb-prep',
  'gustar',
  'hay-estar',
  'relatives',
  'relatives-prep',
  'relatives-mood',
  'passive-se',
  'ser-passive',
  'comparisons',
  'obligation',
  'periphrases',
  'object-pronouns',
  'negation',
  'personal-a',
  // a si-sentence is about the si-clause before its tenses
  'si-clauses',
  'subjuntivo-aunque',
  'cond-connectors',
  'subjuntivo-clauses',
  'temporal',
  'cause',
  'reported',
  'subjuntivo-wishes',
  'doubt',
  'subj-imperfecto',
  'conditional-perfect',
  'subjuntivo',
  'condicional',
  'pluscuamperfecto',
  'imperativo',
  'imperfecto',
  'preterito',
  'ir-a',
  'futuro',
  'progresivo',
  'interrogatives',
  'possessives',
  'demonstratives',
  'gender',
  'articles',
  'presente',
]

const HINT_TENSES: Record<string, TableTense> = {
  presente: 'presente',
  pretérito: 'preterito',
  imperfecto: 'imperfecto',
  futuro: 'futuro',
  subjuntivo: 'subjuntivo',
  'subjuntivo imperfecto': 'subjImperfecto',
  condicional: 'condicional',
  imperativo: 'imperativo',
}

/** A tense's tip has the tense's id, except subjImperfecto (tip ids are kebab-case). */
export const tipIdOfTense = (tense: TableTense) => (tense === 'subjImperfecto' ? 'subj-imperfecto' : tense)

// Irregular in the subjunctive beyond the yo stem of the present (src/lib/verbForms.ts).
const SUBJ_IRREGULAR = new Set(['ser', 'ir', 'estar', 'saber', 'dar', 'haber'])
const HINT_PERSONS: Record<string, Person> = {
  yo: 'yo',
  tú: 'tu',
  él: 'el',
  ella: 'el',
  usted: 'el',
  nosotros: 'nosotros',
  ellos: 'ellos',
  ellas: 'ellos',
  ustedes: 'ellos',
}

/**
 * The stored person whose reason holds for Spain's vosotros: like nosotros it keeps the stem (pensáis, dormís) and takes
 * the subjunctive's nosotros stem; an irregular pretérito, futuro… stem is the same in every person.
 */
const whyPerson = (person: DrillPerson): Person => (person === 'vosotros' ? 'nosotros' : person)

const targeted = (id: string, why?: Why): TaskTip | undefined => {
  const tip = tipById.get(id)
  return tip && { tip, rule: tip.rules.find((r) => r.id === why?.rule), because: why?.because, targeted: true }
}

// ---------- verbs: which rule makes this form ----------

const groupRule = (verb: Verb) => (verb.group === 'ar' ? 'ar' : 'er-ir')

const regularWhy = (verb: Verb): Why => ({
  rule: groupRule(verb),
  because: verb.regular
    ? t().tips.regularVerb(verb.id, verb.group)
    : t().tips.regularForm(verb.id, verb.group),
})

function gerundWhy(verb: Verb, regularRule: 'form' | 'gerund'): Why {
  if (verb.gerundIrregular) return { rule: 'irregular', because: t().tips.gerundIrregular(verb.id, verb.gerund) }
  if (regularRule === 'form') return { rule: 'form', because: t().tips.gerundForm(verb.id, verb.gerund) }
  const ending = verb.group === 'ar' ? '-ando' : '-iendo'
  return { rule: 'gerund', because: t().tips.gerundRegular(verb.id, verb.group, ending, verb.gerund) }
}

function presenteWhy(verb: Verb, person: Person): Why {
  if (!isIrregular(verb, 'presente', person)) return regularWhy(verb)
  if (verb.irregularForms?.includes('presente.*') || verb.id === 'estar') {
    return { rule: 'irregular', because: t().tips.presenteIrregular(verb.id) }
  }
  // tengo, digo, conozco, doy… but not sigo or juego, where the g belongs to the stem and the vowel changed.
  const onlyYo = !isIrregular(verb, 'presente', 'tu')
  const specialYo = /(go|zco|oy)$/.test(verb.presente.yo) && !/gu?(ar|er|ir)(se)?$/.test(verb.id)
  if (person === 'yo' && (onlyYo || specialYo)) return { rule: 'yo', because: t().tips.presenteYo(verb.id, verb.presente.yo) }
  return { rule: 'stem', because: t().tips.presenteStem(verb.id) }
}

function preteritoWhy(verb: Verb, person: Person): Why {
  if (verb.id === 'ser' || verb.id === 'ir') return { rule: 'ser-ir', because: t().tips.preteritoSerIr }
  if (!isIrregular(verb, 'preterito', person)) return regularWhy(verb)
  if (verb.irregularForms?.includes('preterito.*')) {
    return { rule: 'stems', because: t().tips.preteritoStems(verb.id) }
  }
  if (person === 'yo' && /[cgz]ar(se)?$/.test(verb.id)) {
    return { rule: 'spelling', because: t().tips.preteritoSpelling(verb.id) }
  }
  const thirdOnly = isIrregular(verb, 'preterito', 'el') && isIrregular(verb, 'preterito', 'ellos') && !isIrregular(verb, 'preterito', 'yo')
  if (thirdOnly && (person === 'el' || person === 'ellos')) {
    return { rule: 'third', because: t().tips.preteritoThird(verb.id) }
  }
  // leíste, vi: the endings of the group, only an accent more or less.
  return { rule: groupRule(verb), because: t().tips.preteritoAccent(verb.id) }
}

/** The rule behind one conjugated form. */
function verbWhy(verb: Verb, tense: TableTense, person: Person): Why {
  switch (tense) {
    case 'presente':
      return presenteWhy(verb, person)
    case 'preterito':
      return preteritoWhy(verb, person)
    case 'imperfecto':
      return isIrregular(verb, 'imperfecto', person)
        ? { rule: 'irregular', because: t().tips.imperfectoIrregular(verb.id) }
        : regularWhy(verb)
    case 'futuro':
      return isIrregular(verb, 'futuro', person)
        ? { rule: 'stems', because: t().tips.futuroStems(verb.id) }
        : { rule: 'endings', because: t().tips.futuroEndings(verb.id) }
    case 'progresivo':
      return gerundWhy(verb, 'form')
    case 'subjuntivo':
      return subjuntivoWhy(verb, person)
    case 'subjImperfecto':
      return { rule: 'formation', because: t().tips.subjImperfecto(verb.id, verb.preterito.ellos) }
    case 'condicional':
      return isIrregular(verb, 'condicional', person)
        ? { rule: 'stems', because: t().tips.condicionalStems(verb.id) }
        : { rule: 'endings', because: t().tips.condicionalEndings(verb.id) }
    case 'imperativo':
      if (verb.reflexive) return { rule: 'pronouns', because: t().tips.imperativoPronoun(verb.id) }
      if (person !== 'tu') return { rule: 'usted', because: t().tips.imperativoUsted(verb.id) }
      // piensa is just él of the present; ten, mantén are short forms of their own
      return verb.imperativo.tu !== bare(verb.presente.el)
        ? { rule: 'tu-irregular', because: t().tips.imperativoShort(verb.id, verb.imperativo.tu) }
        : { rule: 'tu', because: t().tips.imperativoTu(verb.id) }
    case 'perfecto':
    case 'pluscuamperfecto':
      return participleWhy(verb, tense)
  }
}

/** tengo → tenga (the yo stem differs from él: tiene), pienso → piense (a stem change), busco → busque (spelling). */
function subjuntivoWhy(verb: Verb, person: Person): Why {
  if (SUBJ_IRREGULAR.has(verb.id)) return { rule: 'irregular', because: t().tips.subjuntivoIrregular(verb.id) }
  const yo = bare(verb.presente.yo)
  if (yo.slice(0, -1) !== bare(verb.presente.el).slice(0, -1)) return { rule: 'yo-stem', because: t().tips.subjuntivoYo(verb.id, yo) }
  if (isIrregular(verb, 'presente', 'yo')) return { rule: 'stem', because: t().tips.subjuntivoStem(verb.id) }
  if (isIrregular(verb, 'subjuntivo', person)) return { rule: 'spelling', because: t().tips.subjuntivoSpelling(verb.id) }
  return { rule: groupRule(verb), because: t().tips.subjuntivoEndings(verb.id, verb.group) }
}

function participleWhy(verb: Verb, tense: 'perfecto' | 'pluscuamperfecto' = 'pluscuamperfecto'): Why {
  return verb.participleIrregular
    ? { rule: 'participle', because: t().tips.participleIrregular(verb.id, verb.participle) }
    : { rule: 'form', because: t().tips[tense](verb.id, verb.participle) }
}

// ---------- articles, adjectives, accents ----------

/** el agua: a feminine noun that takes el. The gender tip explains it, not the one about articles. */
function feminineWithEl(sentence: Sentence, cloze: Cloze): TaskTip | undefined {
  const next = sentence.tokens[cloze.tokenIndex + 1]?.toLowerCase()
  if (cloze.answer.toLowerCase() !== 'el' || !words.some((w) => w.pos === 'noun' && w.gender === 'f' && w.es === next)) return undefined
  return targeted('gender', { rule: 'a-tonica', because: t().tips.feminineWithEl(next ?? '') })
}

function articleWhy(answer: string): Why | undefined {
  const article = answer.toLowerCase()
  if (article === 'al') return { rule: 'contractions', because: t().tips.contraction('a', 'al') }
  if (article === 'del') return { rule: 'contractions', because: t().tips.contraction('de', 'del') }
  const form = t().tips.articleForms[article]
  if (!form) return undefined
  return { rule: article.startsWith('u') ? 'indefinite' : 'definite', because: t().tips.article(article, form) }
}

/** "prídavné meno: cansado" → cansados */
function adjectiveWhy(hint: string, answer: string): Why | undefined {
  const base = hint.split(': ')[1]
  if (!base) return undefined
  const form = answer.toLowerCase()
  const plural = form.endsWith('s') && !base.endsWith('s')
  if (!base.endsWith('o')) return { rule: plural ? 'plural' : 'same', because: t().tips.adjectiveNoGender(form, plural) }
  return { rule: plural ? 'plural' : 'o-a', because: t().tips.adjective(form, /as?$/.test(form), plural) }
}

const SHORT_PAIRS = new Set(['el', 'tu', 'mi', 'si', 'te', 'se', 'mas', 'de'])
const QUESTION_WORDS = new Set(['que', 'como', 'donde', 'adonde', 'cuando', 'quien', 'quienes', 'cual', 'cuanto', 'cuanta', 'cuantos', 'cuantas'])

/** An accent that made another word: both words with what they mean. */
function accentWhy(meanings: Meaning[]): Why {
  const word = fold(meanings[0]?.word ?? '')
  const rule = SHORT_PAIRS.has(word) ? 'pairs' : QUESTION_WORDS.has(word) ? 'questions' : meanings.some((m) => m.gloss.includes(' · ')) ? 'verbs' : 'nouns'
  return { rule, because: t().tips.accent(meanings.map((m) => `${m.word} = ${m.gloss}`).join(', ')) }
}

// ---------- tasks ----------

/** The tip a blank practises: the usage tip it names ("por-para"), else the one its hint points at. */
export function tipForCloze(sentence: Sentence, cloze: Cloze): TaskTip | undefined {
  if (!cloze.tip) return tipForHint(sentence, cloze)
  const tip = tipById.get(cloze.tip)
  // The reason is said in the learner's language; the rule is found by its id in either.
  const rule = tip && localizedTip(tip).rules.find((r) => r.id === cloze.why)
  return targeted(cloze.tip, rule?.because ? { rule: rule.id, because: rule.because } : undefined)
}

/** The tip a blank's hint points at: "tener · yo · pretérito", "hacer · gerundio", "člen"… */
export function tipForHint(sentence: Sentence, cloze: Cloze): TaskTip | undefined {
  const hint = cloze.hint ?? ''
  if (hint.startsWith('ser/estar ·')) {
    const tip = tipById.get('ser-estar')
    // The reason is said in the learner's language; the rule is found by its id in either.
    const rule = tip && localizedTip(tip).rules.find((r) => r.id === cloze.why)
    return targeted('ser-estar', rule?.because ? { rule: rule.id, because: rule.because } : undefined)
  }
  const parts = hint.split(' · ')
  const verb = verbById.get(cloze.lemma) ?? verbById.get(parts[0])
  if (parts.length === 3 && HINT_TENSES[parts[2]]) {
    const tense = HINT_TENSES[parts[2]]
    const person = parts[1] === 'vosotros' || parts[1] === 'vosotras' ? 'nosotros' : HINT_PERSONS[parts[1]]
    return targeted(tipIdOfTense(tense), verb && person ? verbWhy(verb, tense, person) : undefined)
  }
  if (parts.length === 2 && parts[1] === 'gerundio') return targeted('progresivo', verb && gerundWhy(verb, 'gerund'))
  if (parts.length === 2 && parts[1] === 'participio') return targeted('pluscuamperfecto', verb && participleWhy(verb))
  if (hint === 'člen' || hint === 'neurčitý člen') return feminineWithEl(sentence, cloze) ?? targeted('articles', articleWhy(cloze.answer))
  if (hint.startsWith('prídavné meno')) return targeted('adjectives', adjectiveWhy(hint, cloze.answer))
  return undefined
}

function tipForSentence(sentence: Sentence): TaskTip | undefined {
  const tag = TAG_PRIORITY.find((t) => sentence.grammar?.includes(t))
  const tip = tag && tipById.get(tag)
  return tip ? { tip, targeted: false } : undefined
}

/** The tip to offer after a wrong answer, if there is one worth reading for this task. */
export function tipFor(task: Task, grade: Grade): TaskTip | undefined {
  // An accent that makes a different word (hablo / habló) is the mistake itself, whatever was asked.
  if (grade.check?.meanings) return targeted('accents', accentWhy(grade.check.meanings))
  switch (task.kind) {
    case 'cloze':
    case 'choice':
    case 'truefalse':
    case 'findmistake':
      return tipForCloze(task.sentence, task.cloze)
    case 'conjugation':
      return targeted(tipIdOfTense(task.tense), verbWhy(task.verb, task.tense, whyPerson(task.person)))
    case 'builder':
    case 'translation':
    case 'dictation':
    case 'speaking':
      return tipForSentence(task.sentence)
    case 'vocab':
    case 'matching':
    case 'gist':
      return undefined
  }
}

/** The link's text: "Prečo?" promises to explain the mistake, which only a targeted tip can. */
export const tipLabel = (found: TaskTip) => (found.targeted ? t().lesson.why : t().lesson.grammarOfSentence)
