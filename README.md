# deemus-mcp

Deemus is a remote MCP server and plugin that keeps the judgments you make with Claude Code, Codex and Antigravity. Ask your AI to "record to Deemus" to save your design decisions, the options you turned down and the reasons you gave, for your judgment portfolio and work principles.

## Live demo and links

- [Sample public page](https://deemus.app/p/demo) (no sign-up needed)
- [deemus.app](https://deemus.app): free for up to 2 projects, with every feature included

## Quick install

**Claude:** add [Deemus from the Claude plugin directory](https://claude.ai/customize/plugins/id/b24322f0-96fa-4551-8d3d-8fc0995b1657%40anthropic-plugin-directory?via=directory) (connector and plugin), then sign in to Deemus and approve access.

**Claude Code without a Claude account** (for example, with an API key):

```
/plugin marketplace add mizulba-dev/deemus-mcp
/plugin install deemus@deemus
```

**Other MCP clients:** connect to the remote server at `https://mcp.deemus.app/mcp` (OAuth).

For Codex, Antigravity and more details, see the [plugin README](src/plugin/README.md).

## Privacy boundary

The plugin does not upload your source files or full conversation logs; your AI sends what it writes into each Deemus tool call, such as a judgment's situation, options, decision and reasons, up to three short quotes of your own words, and project and workstream names. Everything is private by default, and your public page holds only what you chose, as it was when you pressed "Publish" or "Update public page". See [data and privacy](src/plugin/README.md#data-and-privacy) and the [Privacy Policy](https://deemus.app/privacy).

## Tools

The server speaks Streamable HTTP (stateless, `POST /mcp`) and forwards the client's OAuth bearer token to the Deemus API. Authentication is handled by the MCP client's OAuth flow.

| Tool                       | Purpose                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `project_list`             | List your projects. Match `repo_names` with the repository you work in.                                                                     |
| `project_create`           | Create a project with an optional kind, role, scale and start and end months. A project with the same name is returned unchanged.           |
| `project_context`          | Get a project's workstreams, your skill names and the workstream granularity rule.                                                          |
| `project_merge`            | Merge one project into another (cannot be undone).                                                                                          |
| `project_update`           | Change a project's name, summary, repository names, kind, role, scale or start and end months (YYYY-MM).                                    |
| `project_delete`           | Delete a project that has no judgments left.                                                                                                |
| `workstream_update`        | Rename a workstream, rewrite its summary, or change its scope.                                                                              |
| `workstream_merge`         | Merge one workstream into another of the same project.                                                                                      |
| `workstream_scope_set`     | Set the scope (major or minor) of up to 100 workstreams; scopes you set yourself are kept.                                                  |
| `judgment_add`             | Record up to 20 judgments for a project.                                                                                                    |
| `judgment_search`          | Search the judgments of a project, including the options you rejected.                                                                      |
| `judgment_get`             | Get one judgment with every field, including quotes and skills.                                                                             |
| `judgment_update`          | Fix a recorded judgment (title, details, quotes, skills, workstream), add an outcome or your reason, or link the judgment that replaced it. |
| `judgment_discard`         | Discard a recorded judgment, such as a duplicate.                                                                                           |
| `judgment_scope_list`      | List the judgments of a project whose scope (direction or local) is not set yet.                                                            |
| `judgment_scope_set`       | Set the scope of up to 100 judgments; scopes you set yourself are kept.                                                                     |
| `skill_list`               | List your skill names and the suggested names waiting to be added.                                                                          |
| `skill_add`                | Add a tech or domain name to your skill list (links judgments that suggested it).                                                           |
| `skill_update`             | Rename or hide a skill.                                                                                                                     |
| `skill_merge`              | Merge one skill into another of the same kind.                                                                                              |
| `skill_suggestion_discard` | Drop a suggested name without adding it.                                                                                                    |
| `work_principles_context`  | Get your judgments that set a direction (with what you chose and what you turned down) and existing work principles.                        |
| `work_principles_propose`  | Send up to 5 work principle candidates, each backed by 2 to 10 judgments.                                                                   |
| `work_principles_update`   | Rewrite the title, body or area of a work principle when you ask.                                                                           |
| `work_principles_adopt`    | Adopt a candidate work principle when you ask, optionally rewording it in the same call.                                                    |
| `work_principles_discard`  | Delete a candidate or adopted work principle when you ask.                                                                                  |
| `publish_context`          | Get your projects and the judgments that could be suggested to show on your page, when you ask.                                             |
| `publish_suggest`          | Send suggestions of what to show, one project per call; you adopt or turn down each one in Deemus. Nothing is shown by the call.            |
| `publish_page_get`         | Get your page as others see it now, and whether your current marks differ from it, when you ask.                                            |

Call `project_context` before `judgment_add`, and pick each judgment's workstream from the returned list. If `judgment_add` returns `needs_workstream_choice`, choose from the candidates and resend only that judgment.

To sum up your work principles, call `work_principles_context`, then send criteria that run through judgments from different situations with `work_principles_propose`. The user adopts them in Deemus, or asks the AI to rewrite, adopt or delete them with `work_principles_update`, `work_principles_adopt` and `work_principles_discard`.

To get suggestions of what to show on your page, ask the AI; it reads `publish_context` one project at a time and sends that project's suggestions with `publish_suggest`. You adopt or turn down each one in Deemus, and the call changes no mark.

To review your page with the AI, ask it to read the page; it calls `publish_page_get`, which returns your public page as others see it now and changes nothing.

## Development

```
npm ci
npm run dev        # starts the server on 127.0.0.1
npm run build && npm test
npm run type-check
```

`MCP_API_URL` points the server at the Deemus API. `MCP_PUBLIC_ORIGIN` and `MCP_ALLOWED_ORIGINS` configure the public origin and the allowed origins.

Leave `POSTHOG_PROJECT_TOKEN` empty to disable analytics (the default). When enabled, the server sends the registered tool name, success or failure, and duration to `POSTHOG_HOST` (default `https://us.i.posthog.com`), using the opaque user identifier from the API session. It skips analytics if the identifier is absent. Tool arguments and results are excluded.

Set `SERVICE_STATUS_URL` to a service status JSON endpoint over HTTPS (HTTP is allowed on localhost). The server checks it before listening and every 10 seconds. An unset URL or a 404 means normal operation. Other failures keep the last valid status.

During maintenance, `GET /healthz` returns 200 with `maintenance: true`. Clients with a bearer token can still initialize and list tools. Calls return a `maintenance` error without contacting the API. Requests without a bearer token get 503 with `Retry-After`. Before maintenance, a successful `judgment_add` may include a one-line `maintenance_notice` for the user.

## Plugin

The plugin lives in `src/plugin`, and the marketplace definition in `.claude-plugin/marketplace.json`. Antigravity reads `src/plugin/.antigravity-plugin/plugin.json` and `src/plugin/mcp_config.json`. See `src/plugin/README.md`.

`src/plugin-claude` is the version for the Claude plugin directory. It is generated from `src/plugin`: edit the files there, then run `npm run build:plugin-claude`.

## License

MIT

## Build the OpenAI submission ZIP

Use Node.js and Info-ZIP (`zip` to build, `unzip` for tests). Keep the submission JSON outside the repository. Supply these fields only:

| Field                 | Value                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `shortDescription`    | One line, up to 30 characters                                                                                                             |
| `longDescription`     | Up to 4,000 characters                                                                                                                    |
| `defaultPrompt`       | Three distinct single-line strings, up to 128 characters each, without server mentions                                                    |
| `test_cases.positive` | Five objects with `description` (up to 4,000 characters), `prompt`, `tools_triggered` (a comma-separated string), and `expected_behavior` |
| `test_cases.negative` | Three objects with `description` (include the reason and expected response) and `prompt`                                                  |
| `release_notes`       | Changes in this version                                                                                                                   |

All text fields must be nonempty. Set `DEEMUS_DEMO_RECORDING_URL` privately in the environment to the HTTPS walkthrough link. Enter reviewer credentials and login instructions only in the dashboard's **Review details**. Keep secrets out of the input text.

```sh
npm run build:plugin-openai -- /path/to/submission.json
```

The command builds the Codex format with `.codex-plugin/plugin.json` and `.mcp.json` at the expected paths and prints the ZIP path. Its sibling `plugin/` contains the unpacked files. Both contain the recording link. Keep them private and remove the temporary directory after use. See [submission](https://developers.openai.com/plugins/deploy/submission) and [validation errors](https://developers.openai.com/plugins/deploy/submission-errors).
