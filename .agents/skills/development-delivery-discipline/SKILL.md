---
name: development-delivery-discipline
description: Plan and deliver FamSPI implementation changes as small, evidence-backed, verifiable slices. Use for every task that changes application behavior; do not use for read-only questions or reviews.
---

# Development delivery discipline

## Purpose

Turn a requested implementation into a change that is understandable, testable, reviewable, and safe to integrate. This skill complements the module and transversal skills; it does not replace their domain rules.

## Required use

Before changing application behavior, define the delivery slice: one user-visible outcome or one tightly coupled technical outcome. Read the applicable module `CONTEXT.md` and any required transversal skill before editing.

Do not combine unrelated requests, exploratory cleanup, generated artifacts, or repository hygiene with the functional slice. Handle them separately.

## Work sequence

1. State the outcome, affected module(s), interfaces, data impact, and validation needed.
2. Verify the existing behavior in the real module code. When the change involves data, verify the live Neon schema before planning a migration.
3. Implement only the files required for that slice. Preserve existing API contracts, route prefixes, error handling, RBAC, and patterns unless the request explicitly changes them.
4. Add or adapt focused tests for changed decisions, state transitions, permissions, or regressions. UI work must also cover the relevant loading, empty, error, validation, and success behavior.
5. Run the smallest relevant validation, then the project checks required by the affected area when proportionate. Report commands and results; never claim validation that was not run.
6. Update module context or user-facing documentation only when the delivered behavior changes material project knowledge.

## Integration boundaries

- Treat DB + backend + frontend, route/RBAC changes, workflow state changes, notifications, auditing, documents, signatures, or two or more business modules as a coordinated change. Use the orchestrator and the relevant specialized skills.
- Justify edits to global files such as `app.js`, route registration, shared contracts, or `AppRoutes.jsx`.
- Keep temporary browser captures, generated output, broad formatting, and line-ending normalization out of a functional delivery unless explicitly requested.
- Do not create commits, alter production data, or deploy unless the user explicitly authorizes that action.

## Completion standard

At handoff, identify the delivered slice, the evidence used, files changed by category, validation actually run and its outcome, plus any remaining dependency or risk. The working tree should be easy to split into small, coherent commits; when it is not, explain why before proceeding with more scope.
