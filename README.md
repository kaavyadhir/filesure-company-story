# Filings Story
## Live Demo

[View the deployed application](https://filesure-company-story-lac.vercel.app/)
Turns a company's corporate filings into a story a business owner can read in
about a minute — and shows every data-quality problem in the file rather than
quietly smoothing it over.

Built with React, TypeScript, Vite and Recharts. No backend, no database, no
authentication, no external APIs. Everything runs in the browser.

---

## Running it

Requires Node 18 or newer (developed on Node 22).

```bash
npm install
npm run dev          # http://localhost:5173
```

Other scripts:

```bash
npm test             # run the test suite once
npm run test:watch   # watch mode
npm run typecheck    # tsc --noEmit
npm run build        # typecheck, then production build into dist/
npm run preview      # serve the production build locally
```

The sample dataset is bundled, so the app has something to show on first load.
Use **Change dataset** in the header to upload a `.json` file, paste JSON, or
reset back to the sample.

---

## The idea

Two rules shape every decision in this codebase.

**Nothing is silently changed.** The source JSON is imported read-only and
never written to. Where the pipeline transforms something — a date format, a
unit, a duplicate — it records an `Issue` describing what it found and what it
did. Those issues are rendered, not logged. If the dashboard did something to
your data, the dashboard tells you.

**Missing is not zero.** A year with no filing carries `null`, breaks the chart
line, and reads as "no filing is present in this dataset". It never becomes a
bar of height zero, and it never gets interpolated.

A third distinction follows from the first: **a transformation is not a
defect.** Converting crores to lakhs and sorting records by filing date are
things this application does to make the data comparable. They are disclosed,
but they are counted and listed separately from problems with the filings, so
the real findings stay easy to see.

---

## How the data is read

### Chart axis units

Figures are normalised to lakhs, but a chart axis picks its own unit from
its own largest value — lakh, crore, or thousand crore — so ticks stay about
four characters wide and the gutter is sized to the widest label rather than
fixed. Each chart captions the unit it chose, and the two charts choose
independently. The thresholds are deliberately slack: a company peaking at
₹1,124 lakh stays in lakh, because switching unit when the labels already
read cleanly is its own kind of confusion.

### Comparisons across a missing year

Only adjacent years can be compared year on year. Where a year has no figures,
the pair either side of it is a multi-year change and is described as one —
"FY2019-20 to FY2021-22 is a two-year change ... It is not a year-on-year
comparison." Those pairs are excluded from the rise-and-fall count entirely.

On the supplied dataset that means six year-on-year comparisons, not seven:
eight years carry a revenue figure, but FY2020-21 is a gap.

### Financial year vs filing date

These are different facts and the interface keeps them apart everywhere.

- `financial_year` (`"2018-19"`) is the period the money belongs to — 1 April
  2018 to 31 March 2019. Financial charts plot against this.
- `filed` is the day the document was submitted, typically about 210 days after
  the year end. The timeline orders by this.

So revenue of ₹214.70 L is FY2018-19 money even though the filing is dated
October 2019. The timeline puts that entry in 2019 and labels the period it
reports on separately.

### Units

Accounts records in the sample use three different units — rupees, lakhs and
crores. Everything is normalised to **lakhs** for comparison, but no figure
loses its original: each `Money` value carries `raw`, `rawUnit` and `lakh`
together, and the year-wise table shows all three.

An unrecognised unit produces `lakh: null` rather than a guess. The figure is
still displayed as filed; it is simply left off the chart.

### Amendments and conflicts

A later Accounts filing supersedes an earlier one **only when it carries an
explicit revision marker** (`revised`, `amended`, `corrected`). The superseded
figures stay visible behind a "Show original" control.

Two differing filings for the same year with no marker are left **unresolved**.
No figure is shown, both versions are listed side by side, and the finding says
so. Recency on its own does not establish which filing is authoritative, and
picking the later one would be a guess dressed up as an answer.

### Suspected unit problems

If a year's revenue collapses by more than 10× against the previous year and
then rebounds by more than 10× into the next, and reading it one step up or
down the unit ladder would place it between its neighbours, the year is flagged
as a **suspected** unit problem.

It is never corrected. The filed figure is what the charts and table show. An
opt-in control offers the alternative reading, labelled "hypothetical"
everywhere it appears — including in the warning's own heading, which states
which of the two figures is currently on screen rather than assuming the
default.

The rule is keyed on the shape of the series, not on any particular company or
year. Detection runs on the filed figures rather than the displayed ones, so
switching the alternative reading on does not erase its own warning.

> One caution worth recording: the profit margin is identical under either
> reading, because a margin is a ratio and ratios are scale-invariant. Only the
> magnitude of the figure is evidence. A margin that "still looks right" proves
> nothing here.

### Chronology

A closing event dated before its opening event — a loan repaid before it was
registered — is reported as an **apparent** inconsistency, not a proven
impossibility. The dataset carries filing dates, a lender and an amount, but no
facility reference and no transaction dates, so a mis-keyed date, two separate
facilities of the same size, or paperwork filed out of order are all live
explanations. Neither date is altered.

### Filing lag

Each Accounts filing's gap from year end is compared against **the dataset's
own median**, not against any statutory deadline. A filing well outside that
pattern is noted as later than this company's usual practice. The application
holds no filing deadlines and makes no legal claim.

### Profit

Labelled **Profit** throughout. The dataset does not say whether it is before
or after tax, so neither does the dashboard.

### Directors

Filings record the board as at the last change that was filed. They do not
establish who sits on it today, so the interface says "Latest recorded
directors" and dates the claim to that filing, rather than "Directors now".

### Record counts

The header states both numbers: how many records the file contains and how
many unique filings remain after identical records are collapsed. On the
supplied dataset that is 19 records and 18 unique filings. Records that could
not be read at all are counted separately from duplicates, because those are
different problems.

---

## Architecture

```
src/
  data/filings.json          the supplied dataset, imported read-only
  domain/
    types.ts                 discriminated union on `form`; Money; Issue
    parseDate.ts             explicit ISO + DD/MM parsing, calendar-validated
    units.ts                 unit ladder, conversion, Indian-format display
    financialYear.ts         FY label parsing, year axis, period text
    parseFilings.ts          stage 1 — validation, per-record
    normalise.ts             stage 2 — dedupe, ordering, cross-record checks
    buildFinancials.ts       stage 3 — year rows, amendments, gaps, anomalies
    buildTimeline.ts         stage 4 — chronology, director roster
    buildStory.ts            stage 5 — the one-minute summary
    pipeline.ts              the single entry point
  hooks/useFilings.ts        dataset + overrides; everything else is derived
  components/                presentation only
  test/                      124 tests
```

The pipeline is a pure function: `runPipeline(input, overrides) → view model`.
It allocates new objects and never mutates its argument, which is asserted by
test rather than left as a promise. Because it is pure, a `useMemo` is all the
state management the app needs.

Validation is kept separate from interpretation on purpose. `parseFilings`
answers "is this record well formed?" one record at a time. `normalise` and
`buildFinancials` answer "what do these records mean together?". Mixing the two
is what makes this kind of code impossible to test.

### Notable choices

- **`id` is not a key.** The sample contains two records sharing `S1081`, so
  every record also gets a `rowKey` that is unique within a parse run.
- **No `new Date(string)`.** It reads `"29/10/2019"` as Invalid Date and rolls
  `2019-02-30` forward into March. Both formats are matched explicitly and every
  date is round-trip checked against a real calendar.
- **Unknown filing types survive.** A `form` the pipeline does not recognise
  becomes a dated timeline entry with its fields listed, plus a finding. It is
  not used in calculations and it is not thrown away.
- **Numeric strings are reported, not coerced.** `"214.7"` where a number
  belongs usually signals a problem upstream; converting it hides that.
- **Error boundaries per section.** A rendering fault degrades one panel rather
  than the page.

### Responsive behaviour

Single-column below 1040px. Below 760px the ten-column year-wise table is
replaced by one card per year — a horizontal scrollbar is not a mobile layout.
Metric tiles reflow from three columns to two.

### Input handling

| Input | Behaviour |
|---|---|
| Empty filings list | Empty state, with a route back to the sample |
| Invalid JSON | Error beside the input; the loaded dataset is kept |
| Root not an object / `filings` not an array | Reported as a finding |
| One malformed record | Skipped with a finding; valid records still render |
| Missing or non-numeric figures | Shown as "not reported", never as zero |
| Very long strings | Truncated for display only |
| Over 20,000 records | First 20,000 processed, with a finding saying so |
| File over 12 MB | Rejected with a message; dataset kept |

---

## Tests

191 tests across seven files. Run with `npm test`.

| File | Covers |
|---|---|
| `parseDate.test.ts` | Both formats, invalid calendar dates (30 Feb, 13th month, 29 Feb in a non-leap year), month-first rejection, junk input |
| `units.test.ts` | Three-way conversion, round-trip, unknown units, refusal to coerce strings, overrides preserving the filed value, axis scale selection and tick formatting at every magnitude |
| `pipeline.test.ts` | Conflicting unmarked accounts, explicit revisions, duplicates, missing years, negative profit, suspected units, chronology, order-independence, malformed input, immutability, 10,000-record performance |
| `suppliedDataset.test.ts` | Characterisation of the supplied file, so a pipeline change cannot quietly alter how it reads |
| `components.test.tsx` | Gap rendering, conflict rendering, expandable originals, the override toggle both ways, invalid paste recovery, empty state, reset, record counts, disclaimer, director labelling, processing-step grouping |
| `largeInput.test.ts` | A ~1,150-record dataset with 2,000-character unbreakable names: processing time, summary length bounded by shape rather than volume, name trimming, no mutation at scale |
| `regressions.test.ts` | Defects found in manual review: year-on-year counting across a gap, record-count reporting, transformation-versus-defect separation, director wording, dataset note |

The general rules are tested against purpose-built fixtures rather than the
supplied file. A test that only passes on one company's data proves very little.

---

## Stress testing

`fixtures/generate-large-dataset.mjs` writes a deterministic synthetic
dataset for manual testing:

```bash
node fixtures/generate-large-dataset.mjs   # writes fixtures/large-dataset.json
```

1,040 records, 0.68 MB, spanning 250 financial years, and deliberately
hostile: names 2,000 characters long with no space to wrap at, three units
mixed, invalid calendar dates, numeric strings, unknown forms, duplicates,
unmarked conflicts, a closing event before its opening event, emoji, and six
structurally broken entries. Load it through **Change dataset → Paste JSON**
or the file picker. It never touches `src/data/filings.json`.

Measured on the production build in headless Chrome, before and after the
fixes that this testing prompted:

| | before | after |
|---|---|---|
| Page height, desktop 1360px | 105,127 px | 21,726 px |
| Page height, mobile 390px | 297,936 px | 34,793 px |
| DOM nodes | 18,471 | 3,872 |
| Load and render | 1,438 ms | 1,120 ms |
| Horizontal overflow | yes (scrollWidth 17,143) | none |
| Console or page errors | none | none |

Three things were wrong and are fixed:

- **Text overflow.** A 2,000-character name with no spaces stretched its grid
  track and scrolled the whole page sideways. `overflow-wrap: anywhere` plus
  `min-width: 0` on the flex and grid children that needed it; pills and
  reference chips truncate with an ellipsis instead.
- **The summary enumerated.** The funding paragraph emitted a clause per loan
  and per allotment, the profit paragraph named every loss year, and a
  sentence was added per gap. On 1,000 records the "one-minute summary" was
  52,000 px tall on desktop and 188,000 px on mobile. It now counts and
  aggregates past a small threshold, so its length is bounded by the shape of
  the data rather than its volume. A test asserts it grows less than twofold
  between a small dataset and one 65× larger.
- **Unbounded lists.** The timeline rendered all 939 dated filings and the
  table all 250 years. Both now cap — 120 filings, 40 years, 25 findings per
  group — with a control that states exactly how many are held back and shows
  them on one click. Nothing is hidden silently, every record is still parsed
  and counted, and a short dataset such as the supplied one shows no cap at
  all.

## Known limits

- **Recharts is most of the bundle** (≈539 kB raw, ≈154 kB gzipped) and is split
  into its own chunk. A lighter chart library or hand-rolled SVG would cut this
  substantially if bundle size mattered more than development time here.
- **People are matched by name.** The dataset carries no director identifiers,
  so a spelling variation would break the board reconstruction. An unmatched
  departure is flagged rather than ignored.
- **The 31 March year end is a convention**, used only to measure filing lag
  against the dataset's own median. A dataset on a different financial calendar
  would need that constant changed in `financialYear.ts`.
- **Light theme only.** A dark theme would be straightforward — the palette is
  already a flat set of custom properties in `styles/global.css` — but a
  half-finished one is worse than none.
- **The year-wise table scrolls sideways** inside its own box rather than
  compressing ten columns of figures. An edge shadow and a line of text
  appear only when there is more to reach, and the box is focusable so it
  can be scrolled from the keyboard.
- **Capping, not virtualisation.** Long lists are truncated with a "show all"
  control rather than windowed. Clicking "show all" on a very large dataset
  rebuilds the full list and will stutter; a windowed list is the right fix
  past a few thousand records.
- **Mobile pages stay long.** At 390px the stress dataset is still ~35,000 px
  tall, because 40 year-cards and 120 timeline entries are simply a lot of
  content. Acceptable, but a dataset this size wants filtering rather than
  scrolling.
- **Filing dates before 1800 are rejected** as implausible by `parseDate.ts`
  (`MIN_YEAR`). Reasonable for company filings, wrong for anything older.
- **The gap shading reads the chart's axis scale.** Recharts' `ReferenceArea`
  anchors to category centres, so a band drawn between two categories covers
  two whole intervals and looks like three missing years. `GapColumns` in
  `FinancialCharts.tsx` draws one category slot instead, which means it depends
  on the axis scale object Recharts exposes to `Customized`. It is guarded and
  degrades to drawing nothing, but it is the one place that leans on a library
  internal.
- **Suspect-unit thresholds are judgement calls.** `COLLAPSE_RATIO`,
  `REBOUND_RATIO` and the plausibility band in `buildFinancials.ts` were chosen
  against this dataset and the fixtures. They are constants at the top of the
  file, meant to be argued with.
