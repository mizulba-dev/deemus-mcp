# Deemus Plugin

Deemus keeps the judgments you make when you work with AI, and shows the ones you choose. It records what you decided, what you adopted from the AI, and what you delegated.

The plugin bundles the skills below and the connection to the Deemus MCP server (`https://mcp.deemus.app/mcp`). On first use, your client opens the browser to sign in to Deemus and approve access.

## Install

### Claude

Add [Deemus from the Claude plugin directory](https://claude.ai/customize/plugins/id/b24322f0-96fa-4551-8d3d-8fc0995b1657%40anthropic-plugin-directory?via=directory), then connect it: sign in to Deemus and approve access. The plugin is saved to your Claude account. Claude Code signed in to the same account downloads it the next time it starts.

If you use Claude Code without signing in to a Claude account (for example, with an API key), run these instead:

```
/plugin marketplace add mizulba-dev/deemus-mcp
/plugin install deemus@deemus
```

Claude Code uses this copy instead of the directory version when both are installed. To switch to the directory version, run `/plugin uninstall deemus@deemus`.

### Codex

```
codex plugin marketplace add mizulba-dev/deemus-mcp
codex plugin add deemus@deemus
```

### Antigravity

```
agy plugin install https://github.com/mizulba-dev/deemus-mcp/tree/main/src/plugin
```

After installing, open `/plugin` in `agy`, expand deemus under Installed, and choose Sign in.

## Record judgments

When a piece of work is done, ask the AI to "record to Deemus". With this plugin installed, the `record` skill looks back over the conversation and records the judgments you made. In clients without the skill, the Deemus tools describe the essentials of what to record.

## Set the scope of your judgments

Ask the AI to "set the scope of my judgments in Deemus". The `scope` skill reads the judgments that have no scope yet and marks each as a direction (it still holds after the work) or a local choice (for that piece of work only). Deemus shows the directions first. A scope you change yourself is never overwritten.

## Sum up your work principles

Ask the AI to "sum up my work principles in Deemus". The `work-principles` skill reads your recorded judgments and proposes the criteria that run through judgments made in different situations, each backed by those judgments. Adopt the ones you agree with in Deemus.

## Get suggestions of what to show

Ask the AI to "suggest what to show on my page in Deemus". The `publish-prep` skill reads your projects and judgments and sends suggestions of which ones to show and which to highlight, each with a reason. Adopt or turn down each suggestion in Deemus; the AI changes no mark, and you update the page yourself.

### Record and look back automatically in Claude Code, Codex, and Antigravity

Paste this into your global rules (`~/.claude/CLAUDE.md` for Claude Code, `~/.codex/AGENTS.md` for Codex, `~/.gemini/GEMINI.md` for Antigravity):

```
## Deemus

When you finish a piece of work (a feature, a fix, or something the user decided), use the Deemus record skill to record the judgments the user made since the last recording, without asking first. Do nothing when there is no judgment worth recording.

Before proposing a design, an implementation approach, or a refactoring direction, use Deemus's judgment_search to check the past judgments and rejected options of this repository's project, and do not propose anything that contradicts them. If the project cannot be determined, do not search.
```

## Examples

- "Record my judgments to Deemus": the `record` skill picks out what you decided in this conversation, saves it, and tells you how many were recorded.
- "What did I decide about session storage in this project?": the AI searches your past judgments, including the options you rejected.
- "Sum up my work principles in Deemus": the `work-principles` skill proposes criteria backed by your recorded judgments.

## What the tools can do

The tools of the Deemus MCP server act on your own Deemus account. Besides reading your records, they can:

- **Create and update** projects, workstreams, judgments, skills and work principles, including adopting a proposed principle, and save suggestions of what to show. An update replaces the previous value, and new suggestions replace the ones you have not decided on.
- **Delete** a project that has no judgments, together with its workstreams (`project_delete`), or a work principle (`work_principles_discard`).
- **Merge** projects, workstreams or skills (`project_merge`, `workstream_merge`, `skill_merge`). The one merged into the other is deleted.
- **Discard** a judgment (`judgment_discard`), or remove a suggested skill name from your judgments (`skill_suggestion_discard`).

Deleting, merging and discarding cannot be undone. The tool descriptions tell the AI to do these only when you have asked or decided.

**Your public page.** No tool publishes or updates your page, and `publish_suggest` only saves private suggestions. Changes made with the tools reach the page only when you next update it in Deemus. That includes edits, merges, discards and deletions of things already on it. Moving a judgment marked to show into another project, or merging a shown project into one that is not shown, also sets the destination project to be shown.

No tool makes payments, sends email or messages to anyone, or changes account access or permissions.

## Data and privacy

- **What runs.** The plugin has no hooks and starts nothing in the background. The only MCP server it connects to is `https://mcp.deemus.app/mcp`, and signing in opens Deemus in your browser. It contains no scripts: only instructions for the AI, this connection and an icon.
- **What is sent to Deemus.** When a Deemus tool is called, your AI client sends the content of that call. For a judgment, the AI writes a summary: for example its title, the situation, the options, what you decided or asked for, what the AI proposed or decided, the reasons, what you checked and the outcome. It also sends up to three short quotes of your own words, the project (repository) and workstream names and summaries, skill names, the date, and the client name and session ID. The plugin does not upload your source files or full conversation logs. The skills tell the AI to leave out keys, tokens, passwords, email addresses and the names of people and customers.
- **Who can see it.** Records are saved privately. Nothing is shown to others until you choose to publish it in Deemus.
- **Your control.** You can edit, delete and export your records, disconnect a client, or delete your account in Deemus.

See the [Privacy Policy](https://deemus.app/privacy) for how data is used, shared and retained.

## Troubleshooting and support

- **The tools do not appear, or a call fails with `unauthorized`:** sign in to Deemus again from your client's plugin or MCP settings, then start a new conversation.
- **The AI asks which project to use:** name the project. You can also ask the AI to add the repository name to that project so it is matched next time.

For questions, or to report a security issue, write to [info@deemus.app](mailto:info@deemus.app). Do not include passwords, tokens or private records.
