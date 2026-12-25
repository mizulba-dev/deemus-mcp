---
name: publish-prep
description: Suggest which of the user's Deemus projects and judgments to show on their page. Use only when the user asks for it ("公開の案を作って", "公開するものを選んで").
---

# Deemus Publish Prep

Read the user's projects and judgments in Deemus and send suggestions of which
to show on their page, which to highlight, and which already shown ones to
hide or stop highlighting. The user adopts or turns down
each suggestion in Deemus and updates the page themselves. You never set a
mark and never show anything.

Run this only when the user asks. Do not run it after recording judgments, and
do not offer it on your own.

Reply to the user in the user's language, and write each reason in the user's
language too.

## Tools

This skill uses the Deemus MCP tools whose names end in `publish_context` and
`publish_suggest`. The prefix depends on how the server
was connected; match on the end of the name only.

If these tools are not available, tell the user that the Deemus MCP server is
not connected and stop.

## Steps

Work through the projects one at a time: read one project, choose, send its
suggestions, then go on to the next. Each project's suggestions are saved by
its own call, so nothing is lost when the conversation gets long.

1. **List the projects.** Call `publish_context` with `view` set to
   `projects`. It returns only projects: `kind`, `summary`, `shown`,
   `candidate_count`, `needs_reason_count`, `shown_count`,
   `highlighted_count` and `previously`.
2. **Decide which projects to go through.** When the user named projects, take
   only those. Otherwise take every project whose `candidate_count`,
   `needs_reason_count` or `shown_count` is above 0, projects that are already `shown` first.
   Skip the others.
3. **For each project, in turn:**
   1. Read its candidates: call `publish_context` with `project_id`, and
      while `next_before_id` is not null call it again with the same
      `project_id` and `before_id` set to that value. If a call returns the
      same `next_before_id` as the one you sent, stop reading. If a call
      fails, wait a minute and retry with the same arguments; if it fails
      again, go on with what you read and tell the user at the end.
   2. Choose up to 10 judgments to suggest (see "Choosing" below), and decide
      whether to suggest showing the project itself.
   3. When `needs_reason_count` is above 0, read them the same way with
      `view` set to `needs_reason`, and choose at most 3 that would be worth
      showing once the user writes their own reason. These count toward the 10.
   4. Read what is shown now the same way with `view` set to `shown` (it needs
      `project_id`). Treat the shown judgments and the candidates as one set
      and choose again from all of it: what to keep, what to add, what to
      take off. A shown judgment you would not keep gets `hide`; to swap a
      highlight, send `unhighlight` for the old one and `highlight` for the
      new one in the same call; if the old one should also come off the
      page, send only `hide` for it. One item per judgment. Up to 10 judgments to take off per project,
      on top of the 10 to show. Do not send `hide` or `unhighlight` for a
      judgment whose `previously` is `dismissed`.
   5. Write one `reason` per item (1 to 200 characters), one sentence taken
      from what the record says. Do not fill gaps with guesses. For a
      `needs_reason` judgment, say what makes it worth a reason; do not write
      the reason for them. For `hide` and `unhighlight`, say from the record
      why it should come off; they do not need the user's own reason to be
      filled.
   6. Call `publish_suggest` once with `project_id` and everything for that
      project. Suggestions the user has not decided on for that project are
      replaced by this call; suggestions for other projects stay. When
      nothing qualifies in a project, do not call it for that project.
   7. Read the results, which come back in input order: `saved`, `skipped`
      (`skip_reason`, including `already_hidden`) or `invalid` (`errors`). Fix an `invalid` item and
      resend everything for that project in one call, including the saved
      ones.
4. **Summarize to the user**, in this order:
   - What you suggested, per project (how many judgments, with a few titles,
     and whether you suggested showing the project).
   - What you suggested taking off, one line per judgment (`hide` or
     `unhighlight`) with its reason.
   - What needs their check: judgments that need a reason, and what you
     suggested from projects of kind work (ask them to check that nothing
     their employer or customers would mind is shown).
   - What you did not suggest, one line per kind (already shown, turned down
     before, mostly about a procedure), and any project you could not read
     to the end.
   - Finish with: "公開準備で採用か外すかを決め、公開ページを更新してください" (in
     the user's language).

## Choosing

- Prefer judgments the user decided themselves (`involvement` self), those
  with both a reason and rejected options, those whose `outcome` shows what
  came of it, and those whose `previously` is null.
- Spread the suggestions over the project's workstreams rather than taking
  many from one.
- Highlight 1 or 2 judgments per project (`highlight` true): the ones that
  best show how the user weighs choices in that project. A project can have
  at most 3 highlights, counting `highlighted_count`.
- Suggest showing a project when it has several judgments worth showing.
- Projects of kind `work` and their judgments are suggested like the others.
  Read them more strictly for the next rule, since they come from the user's
  job.
- Leave out judgments that are mostly about a procedure, and anything that
  reads as a company name, a customer, or an internal circumstance.
- Hide a shown judgment only when the record gives a reason (replaced by a
  later decision, mostly about a procedure, reads as an internal circumstance).
  Do not take things off just to make room.
- Do not send what `previously` marks as `dismissed`. Send `show` only for
  a judgment not shown yet and `highlight` only for one not highlighted
  yet; `hide` is for a shown one and `unhighlight` for a highlighted one.

## Rules

- Use only what the recorded judgments show.
- Never write keys, tokens, passwords, email addresses, or names of people or
  customers in a reason.
- Do not change marks or the page; the tools only suggest.
