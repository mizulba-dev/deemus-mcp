---
name: scope
description: Set the scope of recorded judgments (direction or local) and workstreams (major or minor) in Deemus. Use when the user asks to set, add, or review the scope of their recorded judgments or workstreams ("判断に大きさを付けて", "取り組みに大きさを付けて", "大きさを付け直して").
---

# Deemus Scope

Set the scope of recorded judgments and workstreams, project by project, so
Deemus can separate decisions that set a direction from one-off choices and main
workstreams from small improvements.

Reply to the user in the user's language.

## Tools

This skill uses the Deemus MCP tools whose names end in `project_list`,
`project_context`, `workstream_scope_set`, `workstream_update`,
`judgment_scope_list`, `judgment_scope_set`, `judgment_search` and
`judgment_update`. The prefix depends on how the server was connected; match
on the end of the name only.

If none of these tools is available, tell the user that the Deemus MCP server
is not connected and stop.

## What scope means

### Judgment scope (`direction` or `local`)

Choose one of two for each judgment:

- `direction` — it still holds after the work is done and shapes later
  implementation or the product itself: a mechanism, how data is kept,
  information design or the structure of a screen, pricing or limits, how
  something is published, and approach or design findings from technical
  spikes or prototypes that later implementation builds on (do not mark a
  spike's design choice `local` just because the prototype itself ended).
  Examples: "keep the refresh token in an HttpOnly cookie", "cap each user at
  50 API calls a day", "split the settings page into three tabs", "re-fetch
  current state from the API on webhook delivery after verifying event order in
  a prototype".
- `local` — a choice for that piece of work only (its effect ends with the
  work: the steps taken that time, doing it now or later, the scope of the
  task, a temporary switch in operation), or small polish that does not set a
  design policy or screen structure (a single wording change, tweaking colors
  on one screen, showing or hiding a single label or badge). Examples:
  "commit the generated mocks in this change", "leave the translation for a
  later change", "turn off the nightly job while the migration runs",
  "changing a single button label", "tweaking accent colors on one screen",
  "hiding a single badge on a row".

If you are unsure, choose `direction`. Judge from the title, situation,
decision and rejected options; do not guess beyond what they say, and do not
mark small polish `direction` merely because the change stays in the code.

### Workstream scope (`major` or `minor`)

Choose one of two for each workstream:

- `major` — a main effort, core pillar, shared foundation, or substantial
  technical spike of the project.
- `minor` — a small improvement task, narrow adjustment, or minor cleanup.

If you are unsure, choose `major`. Judge from the workstream's name, summary,
`judgment_count` and `front_count` in `project_context` (and, if needed,
matching judgments from `judgment_search`); do not guess beyond what they show.

## Which kind of request

Decide first what the user asked for, and do only that:

1. **Target** — whether to set `judgments`, `workstreams`, or both. When the
   user asks to set or review scope for a project (or all projects) without
   limiting to only judgments or only workstreams, handle both workstreams and
   judgments.
2. **Range** —
   - **Named items** — the user pointed at particular judgments or workstreams
     ("this one is only for that change", "mark that workstream as minor").
     Follow "Setting named items". Do not touch any other judgment or workstream,
     not even ones without a scope.
   - **A range in bulk** — the user asked to set the scope of a project, or of
     all their projects. Follow "Setting a range in bulk".

When the range is unclear, or a bulk request names no project, ask the user
before you change anything. Never widen a request to every project on your own.

## Setting named items

1. **For named judgments:**
   - Find each judgment with `judgment_search` (in the project the user meant)
     and confirm the ids from the titles. When a description fits several
     judgments and you cannot tell which, ask the user.
   - Decide `direction` or `local` for those judgments only, and send them with
     `judgment_scope_set` (`{judgment_id, scope}`, each judgment once).
   - Ids that come back in `skipped_user_set` are judgments whose scope the
     user set themselves. Change one of them only when the user asked for that
     judgment by name, with `judgment_update` and `scope` alone.
2. **For named workstreams:**
   - Call `project_context` for the project the user meant and confirm the
     workstream id from its name. When a description fits several workstreams
     and you cannot tell which, ask the user.
   - Decide `major` or `minor` for those workstreams only, and send them with
     `workstream_scope_set` (`{workstream_id, scope}`, each workstream once).
   - Ids that come back in `skipped_user_set` are workstreams whose scope the
     user set themselves (`scope_by_user: true`). Change one of them only when
     the user asked for that workstream by name, with `workstream_update` and
     `scope` alone.
3. Tell the user which judgments were set to `direction` / `local` and which
   workstreams were set to `major` / `minor`.

## Setting a range in bulk

1. **Fix the range.** Use the project the user named. When the user asked for
   all projects, call `project_list` and work through every project, one at a
   time. When no project was named and the user did not say all, ask which.

2. **Set workstream scopes** (unless the user asked for judgments only).
   - Call `project_context` with the project id. Read its `workstreams`
     (`id`, `name`, `summary`, `judgment_count`, `front_count`, `scope`,
     `scope_by_user`).
   - Collect the workstreams whose `scope` is `null` and `scope_by_user` is
     `false`.
   - Decide `major` or `minor` for each of them, then call
     `workstream_scope_set` with up to 100 items (`{workstream_id, scope}`),
     each workstream once (split larger sets into calls of up to 100). The
     result lists `updated`, `skipped_user_set` (the user set that scope
     themselves; never overwrite it in bulk) and `not_found` (leave it).

3. **Read and set judgment scopes** (unless the user asked for workstreams
   only).
   - Call `judgment_scope_list` with the project id (`limit` up to 100). It
     returns `judgments` (newest first), `remaining` (how many in the project
     still have no scope) and `next_before_id`.
   - Decide `direction` or `local` for every judgment of the page, then call
     `judgment_scope_set` with up to 100 items (`{judgment_id, scope}`), each
     judgment once. The result lists `updated`, `skipped_user_set` (the user
     set that scope themselves; it is never changed, so leave it) and
     `not_found` (discarded meanwhile; leave it).
   - While `next_before_id` is not null, call `judgment_scope_list` again with
     `before_id` set to it, and repeat. If a call returns the same
     `next_before_id` as the one you sent, stop reading that project. If a call
     fails, wait a minute and retry once; if it fails again, move on and tell
     the user.

4. **Report to the user**, per project, how many workstreams were set to `major`
   and to `minor`, how many judgments were set to `direction` and to `local`,
   and how many of each were skipped because the user had set them.

## Rules

- Change only the scope. Do not touch any other field of a judgment or
  workstream.
- Never write keys, tokens, passwords, email addresses, or names of people or
  customers in your report.
