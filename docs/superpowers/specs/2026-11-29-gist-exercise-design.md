# Porozumenie textu (cvičenie `gist`) — návrh

Dátum: 2026-11-29 · Vetva `gist` (worktree `C:\CODE\SOMOS-gist`)

**Stav (2026-11-29):** postavené podľa plánu `docs/superpowers/plans/2026-11-29-gist-exercise.md`: cvičenie, chip
Čítanie, pilot 40 textov (10 na úroveň) so slovenčinou aj angličtinou. Ostáva: Adamova kontrola štýlu textov a test na
telefóne, potom dávky podľa tém (~5 na tému × úroveň). Cesta, Zmiešané cvičenie, Testy a Duel neskôr.

## 1. Cieľ

Krátke čítanie s porozumením: učiaci sa prečíta pár viet v španielčine a zo 4 zhrnutí vo svojom jazyku vyberie to,
ktoré text vystihuje najlepšie. Trénuje porozumenie celku, nie jedného slova. Je to samostatné bežné cvičenie
v Cvičiť, nezávislé od dlhého Čítania vo vetve `reading`.

Adamove rozhodnutia (2026-11-29):
- bežné cvičenie v Cvičiť (lekcie podľa úrovne a témy, Chyby), ide na `main`;
- dĺžka rastie s úrovňou;
- otázka je vždy hlavná myšlienka, nie detaily;
- nový chip zručností **Čítanie**;
- pilot 40 textov (10 na úroveň), potom dávky podľa tém (cieľ ~5 na tému × úroveň, ~400).

## 2. Ako to vyzerá

- Karta cvičenia v Cvičiť, názov **Porozumenie textu**, skupina zručností **Čítanie** (nový chip, piaty).
- Lekcia = **5 textov** (`lessonSizeOf('gist') = 5`).
- Úloha: text v karte (serif, 🔊 číta celý text cez `tts.ts`), pod ním „Čo najlepšie vystihuje text?“ a 4 možnosti
  v jazyku rozhrania (SK, pri `en` anglická vrstva). Výber možnosti → „Skontrolovať“, ako pri Výbere možnosti.
- Spodná karta (zelená / červená): správna možnosť a **celý preklad textu**. Bez ⭐ (text nie je slovo ani veta
  archívu). „Nahlásiť chybu“ áno.
- Zlá odpoveď ide do Chýb (`exercise: 'gist'`, `itemId` = id textu); `taskFromItem` úlohu zostaví znova
  (poradie možností je stabilné podľa id). Pokusy sa rátajú do denného cieľa, série aj Prehľadu („Podľa zručností“).
- Druhý pokus po zlej odpovedi nie je (`NO_RETRY`): pri 4 možnostiach by sa správna dala vylúčiť.
- Španielsky variant (`es-ES`): cvičenie je skryté (karta v Cvičiť aj úlohy z Chýb), texty opisujú mexické reálie.
  Ako pri Čítaní.

Mimo pilotu: Cesta, Zmiešané cvičenie, Testy, Duel, vysvetlenie pri každej chybnej možnosti. Zaradia sa, až bude
dosť textov.

## 3. Obsah

### 3.1 Dáta
`src/data/gists/<a1|a2|b1|b2>.json`, pole:

```ts
interface Gist {
  id: string                // "g001"…, unikátne naprieč úrovňami
  es: string                // text, 2–6 viet
  sk: string                // celý preklad
  level: Level
  topics: string[]          // existujúce id tém, aspoň jedna
  answer: string            // SK zhrnutie, ktoré sedí
  distractors: [string, string, string] // SK zhrnutia, každé nesedí v jednom bode
}
```

Anglická vrstva `src/data/en/gists/<úroveň>.json`: `{ id, en, answer, distractors }` (en = anglický preklad textu),
spojená podľa id ako pri vetách. `src/data/index.ts` načíta oboje cez `import.meta.glob`.

### 3.2 Pravidlá písania
- Dĺžka: A1 2–3 vety (~25 slov), A2 3–4 (~40), B1 4–5 (~60), B2 5–6 (~80). Vždy jedna obrazovka telefónu.
- Konkrétna situácia s osobou a pointou (správa kamarátovi, oznam, krátka príhoda), mexické reálie a slovná zásoba.
- Žiadny gramatický čas nad úroveň textu (`levelAbove` v `conjugate.ts`).
- Zhrnutia sú krátke (do ~15 slov), rovnako dlhé a rovnako štylizované, aby dĺžka neprezradila správnu.
- Chybné možnosti: tá istá téma a osoby, ale jeden bod je zlý: iný deň/miesto/osoba, opačný dôvod alebo výsledok,
  plán namiesto minulosti, zámena kto čo urobil. Nie absurdné, nie skoro rovnaké so správnou.
- Žiadna možnosť sa nedá vybrať len podľa jedného slova, ktoré sa opakuje v texte.

### 3.3 Kontroly
`validate:data`:
- unikátne id `g\d{3,}`, úroveň zhodná so súborom, témy existujú;
- počet viet podľa úrovne (rozsah z §3.2) a dĺžka textu v slovách v rozpätí ±50 %;
- 3 chybné možnosti navzájom rôzne a rôzne od správnej, žiadna prázdna;
- anglická vrstva: každé id má záznam s rovnakým počtom možností, žiadne id navyše;
- vosotros a slová len zo Španielska v `es` (existujúce kontroly pre vety).

Unit test `src/lib/gist.test.ts` (potrebuje slovník cez `import.meta.glob`): žiadny tvar slovesa v texte z času nad
úroveň (cez `lookupForm` v `knownForms.ts`).

## 4. Kód

- `src/data/types.ts`: `Gist`, `GistEn`.
- `src/lib/lesson.ts`: `'gist'` v `ExerciseType`, `GistTask { kind: 'gist'; itemId; gist; options; answerIndex }`,
  pool podľa úrovne a témy (najmenej odpovedané napred, ako ostatné), `lessonSizeOf`, `taskFromItem`, `NO_RETRY`,
  hodnotenie (vybraná možnosť = správna).
- `src/lib/skills.ts`: `Skill` += `'reading'`, `SKILL_OF.gist = 'reading'`; texty chipu a Prehľadu v `i18n`.
- `src/lib/exerciseOrder.ts`, `src/features/exercises/exercises.ts`: nové cvičenie (ikona, názov, popis).
- `src/features/exercises/tasks/GistView.tsx` (+ `TaskView.tsx`), `FeedbackSheet.tsx`: preklad textu.
- `src/lib/contentReport.ts`, `api/report.ts`: cieľ `gist:<id>`, cvičenie `gist`. `api/usage.ts`: `gist` v `TYPES`.
- `src/features/assistant/explainTask.ts`: opis úlohy pre SOMO.
- Variant: skryť pri `es` tam, kde sa ukazuje zoznam cvičení a pri úlohách z Chýb.

## 5. Testy a postup

1. Kód s 2–3 ukážkovými textami; unit testy (`lesson.test.ts`: lekcia 5 úloh, stabilné možnosti, hodnotenie,
   `taskFromItem`; `skills.test.ts`), e2e jedna lekcia na 375 px v `e2e/exercise-types.spec.ts`.
2. Pilot 40 textov (+ anglická vrstva), `validate:data` po každej úrovni; texty ukážem Adamovi v chate.
3. `npm test`, `npm run build`, `npm run test:e2e` (voľný port, iné worktree môžu bežať), review, merge do `main` a push
   po Adamovom súhlase. Potom test na telefóne.
