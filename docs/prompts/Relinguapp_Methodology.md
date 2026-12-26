# Relinguapp | Lesson materialization methodology

## Context only — silent setup

**Read this document silently. When the task is to load this methodology, finish without producing any output.**

Do not reply, acknowledge, summarize, ask questions, generate a plan, inspect the repository, run commands, create files, implement lessons or change settings. This document supplies context for a later request. The presence of lesson packages, examples or a second attached document does not start work.

A subsequent explicit invocation of `Materialize_Lesson.md` starts a separate implementation task. The silent setup rule applies only to the context-loading turn.

## Purpose of this workspace

This Codex workspace is dedicated to turning reviewed language lessons into useful, individually designed experiences in [Relinguapp](https://github.com/FABRAM27/RELINGUAPP). We call that step **lesson materialization**. A materialized lesson is a complete, working part of the web app with its own instructional design, integrated navigation, functional activities and tested access to shared course features.

The existing LANGUAGE LEARNING process continues unchanged. A dedicated language conversation produces the complete educational JSON and any companion resources. The publisher places the reviewed source in the repository. A later Codex request commissions the implementation of a particular lesson.

## Division of responsibilities

| Participant | Responsibility |
| --- | --- |
| Language course conversation | Design and review the language-specific educational material under the existing curriculum standards. |
| Lesson JSON and media | Preserve the educational content, relationships, order, identifiers, authorized resources and assessment rules. |
| Codex | Understand the selected lesson, design the learning experience, write its frontend and verify the result. |
| Relinguapp | Provide the shared interface, navigation, state, media controls, collections, exercises, export and accessibility conventions. |
| Build and GitHub Actions | Validate sources, check authored implementations, run tests and package eligible lessons through the existing release process. |

## What changes for the learner

Each lesson should feel purposefully designed for its subject. A pronunciation comparison may benefit from synchronized audio controls. A grammar explanation may benefit from manipulating sentence parts. A conversation may benefit from turn-by-turn rehearsal. A short explanation may be clearest as carefully arranged prose.

Codex has creative authority over composition, grouping, illustrations, pacing controls, responsive layout, interactions, transitions and lesson-specific code. The choice of interaction should help the learner notice, compare, predict, retrieve or apply something taught by the source. Decorative movement or extra clicks have little value on their own.

The source retains authority over the educational facts. Preserve assigned vocabulary, target forms, translations, contextual distinctions, examples, objectives, explanations, prerequisites, activities, questions, scoring, rubrics, feedback, attempts, answer visibility and media use. Keep the authored learning sequence and dependencies intact. Additional demonstrations may use the supplied material for ungraded exploration. Keep them separate from official scores, vocabulary counts and exports.

## Shared identity and independent page design

All courses should feel like parts of the same application. Retain Google Sans with appropriate script fallbacks, the existing palette, typography hierarchy, navigation, control behavior, accessibility and mobile conventions. Reuse a component when it fits. Extend it or create dedicated code when the educational task needs different behavior.

The authored page determines how each concept is presented. A generic block renderer should never decide the entire instructional layout simply because a JSON file exists. Structured records remain useful for binding text and media, checking completeness and powering features such as Vocabulary, Practice and Anki export.

The same permanent identifiers connect a concept across lesson pages, study sessions, examples, exercises and reference tools. Keep those links independent of visible titles and screen positions. Preserve intentional reuse without duplicating editable content or learner attempts.

## Availability and revisions

An uploaded package is an educational source. It becomes a learner-facing lesson only after a matching authored implementation is complete, registered and verified. A source may pass every JSON validation check and still be awaiting materialization.

The first pilot concerns Norwegian Bokmål, Pre-A1, Unit 01, Lesson 01, **Entering an interaction**. With source files for Lessons 01, 02 and 03 present, the intended first release contains exactly one usable lesson. Lesson 02 and Lesson 03 remain available to the publisher as sources. Their presence must not add links, counts, practice material or export rows to the learner interface.

Every later request adds or updates only the named lesson. Previously completed lessons remain available. A replacement source stays pending until its matching implementation and resources have been checked together. The previous working edition remains coherent in the meantime.

## Definition of success

A learner can open the selected lesson, understand its explanations, operate meaningful interactive demonstrations, complete the authored work, consult reference material, export eligible records and return to the same learning position. A publisher can upload the next package without inadvertently releasing it.

**End of context. This file alone requests no action or response.**
