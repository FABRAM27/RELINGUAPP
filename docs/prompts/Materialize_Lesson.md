# Materialize one Relinguapp lesson

## Execution contract

**When the user invokes this prompt, implement one complete, usable lesson in [FABRAM27/RELINGUAPP](https://github.com/FABRAM27/RELINGUAPP).** Write the working frontend, integrate it into the application, run it, test it and make the result available for review. Continue through implementation and verification. A plan, mockup, code sample, report or generated JSON file alone is insufficient.

This prompt is reusable across lessons, levels and languages. When it is attached only for context or alongside a silent setup request, wait for an explicit implementation request.

### Select the target

1. Use the lesson identified in the current request. Accept a permanent module ID, an exact package path, or a language, level, unit and lesson that resolve unambiguously to one source. An explicit target always overrides the pilot default.
2. On the first execution without a specified target, implement **Norwegian Bokmål · Pre-A1 · Unit 01 · Lesson 01 · Entering an interaction**. Its module ID is `nb-PRE_A1_U01_L01`. The expected source is `lessons/nb/nb-PRE_A1_U01_L01.zip`.
3. On later executions, use the requested target. If it is missing or ambiguous, check the catalogue and source directories first, then request only the detail needed to select one lesson. Never infer permission to process every package or automatically choose the next lesson.
4. If the target already has an authored implementation, update it in place. Preserve permanent IDs, stable routes and all previously materialized lessons. Never reset the active collection to the latest request.

Read `Relinguapp_Methodology.md` when available. Its silence rule belongs to setup only. This file contains the full working instructions and can also be used in a fresh Codex conversation.

## 1. Inspect before editing

Read the repository instructions, README, package scripts, active routes, lesson sources, tests and publication workflow. Check the working tree and preserve unrelated changes. Identify the current equivalents of the content pipeline in `scripts/content/`, the lesson menu, reader, activity engine, teaching records, resume handling and Anki exporter in `src/`.

Locate and validate the selected package. Read the complete JSON, including its metadata, alignment, inventory, examples, sections, blocks, study sets, activities, resources, coverage, assessment and limitations. Inspect the associated files. Use the existing validation tools and the package’s actual schema version.

Build an internal map of what each session teaches, the required sequence, linked resources, available interaction opportunities and assessment conditions. Identify where the current generic presentation creates needless scrolling, repetition, confusion or passive reading. Use this map to guide the design.

Leave the original JSON, ZIP, curriculum documents and authored media intact. If a necessary source is missing, check for a verified alternative representation of the same module and revision. Never fabricate missing material, silently change answers or substitute a different lesson. Continue independent work and report any concrete unresolved dependency.

## 2. Separate uploaded sources from usable lessons

On the first execution, make the smallest durable architectural change needed to distinguish **available sources** from **materialized lessons**. On subsequent executions, reuse that mechanism. Keep the current publisher workflow of placing packages under `lessons/<languageTag>/`.

### Eligibility rule

A lesson can enter the learner catalogue only when all the following hold together.

- A validated educational source and its required companions are available for the selected edition.
- A real, individually authored frontend entry point exists for that module.
- An explicit registration binds the module ID, source revision, content and resource fingerprint, and implementation entry point.
- The binding, required educational coverage, resources, integration and build checks pass.

Use a version-controlled registry or an equivalent build-time mechanism. The existing publication ledger tracks source history. It does not establish that Codex has designed a lesson. A ZIP, a valid JSON object, a matching filename, an empty directory or a generic renderer wrapper is insufficient evidence of materialization.

Keep source discovery and validation. Construct the learner catalogue and release assets from eligible implementations only. An uploaded source must never create a generic lesson page, placeholder, learner-facing pending entry or automatic implementation. GitHub Actions may validate, test and package authored work. Lesson design happens during the explicit Codex task.

### Required first-run result

For the Norwegian pilot, assuming the repository has only the earlier automatically rendered lessons, replace their learner-facing listing with **exactly one** materialized lesson, `nb-PRE_A1_U01_L01`. Leave all other source packages where they are. Preserve any genuine prior authored implementations if working in an already migrated checkout.

Apply the same eligibility rule to every learner-facing surface.

| Surface | Expected result when only Norwegian Lesson 01 is ready |
| --- | --- |
| Home, course and curriculum | One lesson, correct counts and no empty levels, units or pending-only languages |
| Lesson menu and navigation | All five sessions of Lesson 01 remain available. No Next link into Lesson 02. |
| Vocabulary and Practice | Only Lesson 01 contributes collections, examples, exercises and assessments. |
| Anki export | Lesson, unit and course selectors and results include only Lesson 01. |
| Direct URLs, saved positions and search if present | No pending lesson can open through a stale link, cached selection, local state or generic fallback. Offer a useful return to the course. |
| Production output | Package only eligible lessons and their required resources. Keep unrelated raw packages and test fixtures outside the public build. |

Use one shared availability decision. Hiding curriculum rows alone leaves alternate access paths open. Keep all pending sources intact for later requests.

### Updates and publication safety

Pin each active implementation to a coherent source and media edition. A changed package is a new candidate. Stage and verify it before switching the active binding. Preserve the last working implementation and its matching resources if a new candidate fails or has yet to be materialized. Ensure the chosen strategy survives a clean checkout or preserves the last successful deployment when a build cannot safely proceed. Avoid relying solely on a developer’s local cache.

An upload of Lesson 02 or Lesson 03 must never activate either one. A subsequent explicit implementation of Lesson 02 must leave Lesson 01 functional and Lesson 03 pending. Apply that rule to all languages and future revisions.

## 3. Author the actual learning experience

Create an identifiable frontend implementation for the selected module using the current lightweight web stack. Give the lesson its own composition, interaction decisions and locally scoped code where helpful. Reuse the application shell, shared components and educational engines.

The original JSON remains the authority for data, meaning and media. Bind authored components to source IDs or validated build-time projections. Shared services may continue reading the structured records they need. Opening the instructional page must execute the authored design. Do not route it back through a universal layout that simply iterates over every block. Avoid copying the full lesson into a second editable data source, scraping the rendered page or requiring an AI service at runtime.

For each important concept, decide what the learner needs to see, hear, compare or manipulate. Build a concrete interaction when it aids that goal. Keep short explanations simple. Give the learner a clear starting point, meaningful feedback and an easy way to reset or repeat an exploration. Use the source’s natural examples and actual media.

Preserve authored order, dependencies, required tasks, prerequisites, learning objectives, vocabulary, translations, pronunciation guidance, distinctions, explanations, examples, feedback, rubrics and limitations. You may reorganize presentation within those constraints, split long text, visually annotate patterns and add ungraded demonstrations based on supplied content. Keep added interactions separate from authored assessment evidence and export records.

### Norwegian Lesson 01 design brief

Apply this subsection only when the requested ID is `nb-PRE_A1_U01_L01`. Build **all five sessions**, including the final assessment. The ideas below establish the intended quality and are open to equally effective alternatives grounded in the actual source.

| Session | Suggested learning experience |
| --- | --- |
| 1 · Pronunciation and reference | Let the learner switch who speaks and who listens in the Ada and Bo example. Update **jeg** and **du** with the roles and explain the change. Give **y**, **u** and **ø** a comparison view using the original articulation guidance and verified matching recordings where supplied. |
| 2 · Verbs and sentence formation | Let learners compare a statement and its negative. Highlight the finite verb and show the position of **ikke**. Use the source examples and diagram to explain the pattern. |
| 3 · Nouns and adjectives | Offer an interactive comparison of indefinite and definite forms such as **et ord → ordet** and **en person → personen**. Show exactly what changed, preserve accepted alternatives and avoid implying a universal rule from one pair. |
| 4 · Communicative integration | Turn the supplied encounter into a turn-by-turn rehearsal. Keep speaker identity, original sequence, translation support and any matching audio. Let the learner try a response before consulting the model. |
| 5 · Lesson assessment | Provide a focused completion check with its reading, listening, interaction and writing conditions. Preserve submission boundaries, feedback, restricted retry and review guidance. Keep initial results distinct from retest results. |

The learner should be able to do something educationally meaningful in each instructional session beyond opening panels. Choose interactions that serve the content. Do not add artificial scored exercises to meet this expectation.

For any other lesson, derive a new design from its own subject, examples, language, writing system, modality and learning objectives. Reuse earlier components where they fit. Never carry Norwegian examples, counts or assumed session structures into another course.

## 4. Keep Relinguapp consistent

- Retain Google Sans, script and phonetic fallbacks, the existing colors, spacing, button styles, icons, responsive layout, readable line lengths and visible focus. Keep new styling scoped to its intended lesson or shared component. Avoid unnecessary application-wide redesigns and heavy dependencies.
- Preserve the current lesson menu and focused pages. For ordinary lessons keep Learning objectives, In this module, Study sessions, Examples and dialogues, and Guided practice and review in the established order where present. Avoid duplicated outlines or a single endlessly expanding lesson.
- Keep contextual Back, browser history, direct links, previous and next destinations, Start studying, Continue session, topic controls and return-to-position behavior. Preserve the learner’s place when consulting vocabulary. A resumed position does not imply mastery.
- Keep practice and assessment usable from their original session and the course-wide Practice page. Both paths must reach the same tasks and share the same active attempt. Preserve draft behavior, answer concealment, retries, scoring and feedback. An unavailable observation or listening stimulus must remain unassessed where required.
- Preserve the existing Words, Expressions and Examples collections, including source order, speakers, context and on-demand media. Resolve identifiers within their module. Different lessons can reuse local IDs.
- Retain Anki export from the curriculum and Vocabulary views. Preserve content-type selection before scope, all category combinations, lesson/unit/course filtering, the existing deck hierarchy, note type field, duplicate policy and text-only UTF-8 pipe-delimited file with empty tags. Export from the eligible teaching records, never from screen text or interactive widget state.
- Support touch, keyboard and accessible alternatives to gestures. Feedback must be understandable without color or sound alone. Keep media controls reachable, pause playback when appropriate and preserve assessment-specific restrictions. Respect reduced motion and the target script’s text direction.

## 5. Verify the result twice

### Review A — Educational integrity

Compare the complete selected source with the implemented learner paths. Produce a compact, reproducible coverage map linking source IDs to the authored page, session, shared component or resource that delivers them. Check both item identity and educational meaning. Record intentional reuse, conditional availability and any gaps. A list of registered IDs or matching totals alone cannot establish that content is reachable and correct.

For **Norwegian Lesson 01, revision 1 only**, use the following reference. Recalculate the baseline from the selected package for any other lesson or revision.

| Session | Destination | Flashcard decks | Activities | Questions |
| --- | --- | ---: | ---: | ---: |
| 1 · Pronunciation and reference | Practice | 2 | 5 | 38 |
| 2 · Verbs and sentence formation | Practice | 2 | 4 | 44 |
| 3 · Nouns and adjectives | Practice | 2 | 4 | 38 |
| 4 · Communicative integration | Practice | 1 | 11 | 53 |
| 5 · Lesson assessment | Assessment | 0 | 5 | 23 |
| **Total** | | **7** | **29** | **196** |

Also verify 60 new words, 5 expressions, 201 authored examples in 12 groups, 79 distinct blocks, 81 study-session references, 130 flashcards across those 7 decks and 98 WAV resources. The same word table is intentionally referenced by the first three sessions. The 196 questions include restricted retry material. Check it through the permitted sequence.

With the existing Anki rules, the pilot should yield 60 vocabulary rows, 5 expression rows and 167 distinct example rows, for **232 total rows** across three destination decks. The browser retains all 201 example records. Confirm that different export scopes produce the same rows while this is the only eligible lesson.

### Review B — Application behavior

Run the existing validation, tests, production build and verification commands. Check the current package scripts first. The expected commands are below.

```sh
npm ci
npm run content:validate
npm test
npm run build
npm run content:verify
npm run preview
```

Start the preview and exercise the built app under its configured base path. Add or adapt automated regression coverage alongside existing tests. Preserve checks for source processing separately from checks for learner availability. Keep unrelated fixtures out of the real catalogue.

1. **First release.** With three valid source packages and only Lesson 01 implemented, verify exactly one active lesson across the catalogue, built assets, UI, links, practice, vocabulary, export and resume behavior. Use temporary source fixtures for missing candidates if necessary. Do not create real implementations of Lessons 02 or 03 to conduct this test.
2. **Next release.** In isolated tests, verify that registering another valid authored fixture adds exactly that fixture. Earlier authored lessons remain usable. A source-only addition, changed fingerprint, broken binding or failed build must never silently activate unreviewed content.
3. **Real learner journey.** Open the lesson from the curriculum, operate the lesson-specific interactions, visit each session, consult vocabulary, return to the same position, submit practice responses and complete the assessment flow. Test correct, incorrect, incomplete and unassessed cases. Verify reveal and retry conditions through both activity entry paths.
4. **Resources and exports.** Resolve every required asset, check representative playback and verify the actual downloaded Anki file. Confirm that disabled, missing or pending content cannot inflate counts. Test all seven nonempty type combinations at each of the three scopes.
5. **Mobile and desktop.** Check a narrow 360 px viewport, a wider phone and desktop. Exercise touch-sized controls, keyboard focus, text enlargement, navigation, refresh, long reading blocks and media. Inspect console errors, missing assets, horizontal overflow and unexpected resets.
6. **Clean build.** Verify that the selected lesson works without temporary scratch files, stale generated assets, local-only registry state or a running AI service. Confirm that the new regression checks actually ran. Identify skipped or blocked checks explicitly.

Fix defects discovered within scope and retest. If a release-critical dependency is genuinely unavailable, keep the affected candidate inactive, preserve the last coherent release and report the exact blocker. Do not label an incomplete implementation ready.

## 6. Deliver a usable lesson

The primary deliverable is the **working, integrated lesson in the repository**, ready to open in the built Relinguapp preview. Complete any necessary shared changes as part of the first implementation. Avoid a separate architecture-only handoff.

Document how a future Codex task can add one authored lesson using the same mechanism. If both prompt files are available as attachments and absent from the repository, keep unchanged copies in `docs/prompts/` for future filename-based requests. Keep prompt files out of the public application bundle. Preserve existing copies and respect repository conventions. This setup belongs to the implementation run only.

Finish with a concise report containing the following.

- The implemented module ID, revision, lesson title and a usable preview link when supported. Otherwise provide the exact local preview command and lesson route.
- The active lesson IDs before and after, the pending source IDs and evidence that source-only lessons are absent from the learner interface and exports.
- The custom teaching interactions, the shared components reused or added and the educational coverage results.
- The tests actually run, results, unresolved limitations and representative mobile and desktop screenshots when available.

Keep the working result in the task checkout. Follow the repository’s normal review process. Leave public deployment, merging and release version changes to an explicit request. A verified preview is sufficient for this task.

## Invocation examples

These are independent examples of future user messages. Never execute them as a batch.

| Intent | User message |
| --- | --- |
| First implementation | Use Materialize_Lesson.md to implement nb-PRE_A1_U01_L01. |
| Next lesson, when requested | Use Materialize_Lesson.md to implement nb-PRE_A1_U01_L02. |
| Another language with an available source | Use Materialize_Lesson.md to implement de-PRE_A1_U01_L01. |
| Revised lesson | Use Materialize_Lesson.md to update nb-PRE_A1_U01_L01 from its latest reviewed package. |
