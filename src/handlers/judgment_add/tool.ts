import type { ToolHandler } from "../../schemas/tool.js";
import { handleJudgmentAdd } from "./handler.js";

const DETAIL_DESCRIPTION =
  "Content of the judgment. Keys depend on involvement; keys that do not belong to it are rejected. Every string is up to 2000 characters and required keys must not be blank. " +
  "self: situation (required), decision (required), options (up to 6 items of {label, by_ai, adopted}; label 1-300 characters, by_ai true when the AI proposed the option, adopted true for the option the user chose), reason (optional), hard_part (optional). " +
  "adopted: situation (required), ai_proposal (required), ai_reason (optional), own_reason (optional). " +
  "delegated: request (required), why_needed (optional), conditions (optional), verified (optional), ai_decisions (up to 10 strings of 1-300 characters). " +
  "Leave an optional key empty or omit it when the record does not state it.";

export const SCOPE_DESCRIPTION =
  "How long the judgment holds. direction: it still holds after the work is done and shapes later implementation or the product itself (mechanisms, how data is kept, information design or screen structure, pricing or limits, how things are published, and approach or design findings from technical spikes or prototypes that later implementation builds on). " +
  "local: a choice for that piece of work only (the steps of that time, now or later, the scope of the task, a temporary switch in operation) or small polish that does not set a design policy or screen structure (a single wording change, tweaking colors on one screen, showing or hiding a single label or badge); its effect ends with the work or touches only a minor detail. If unsure, direction.";

export const SCOPE_PROPERTY = {
  type: "string",
  enum: ["direction", "local"],
  description: SCOPE_DESCRIPTION,
};

export const WORKSTREAM_SCOPE_DESCRIPTION =
  "Size of the workstream. major: a main effort, core pillar, shared foundation, or substantial technical spike of the project. " +
  "minor: a small improvement, narrow adjustment, or minor cleanup task. If unsure, major.";

export const WORKSTREAM_SCOPE_PROPERTY = {
  type: "string",
  enum: ["major", "minor"],
  description: WORKSTREAM_SCOPE_DESCRIPTION,
};

export const SKILL_NAME_PROPERTIES = {
  tech: {
    type: "array",
    items: { type: "string" },
    description:
      "Technology names. A name that is not in the list is kept as a suggestion, up to 10 per judgment; names over 40 characters and further new names are ignored.",
  },
  domain: {
    type: "array",
    items: { type: "string" },
    description: "Domain names. A name that is not in the list is ignored.",
  },
};

export const DETAIL_PROPERTIES = {
  situation: {
    type: "string",
    maxLength: 2000,
    description:
      "self, adopted: what the situation was and what had to be decided.",
  },
  options: {
    type: "array",
    maxItems: 6,
    description: "self: the options that were weighed.",
    items: {
      type: "object",
      properties: {
        label: {
          type: "string",
          minLength: 1,
          maxLength: 300,
          description: "The option in short.",
        },
        by_ai: {
          type: "boolean",
          description: "true when the AI proposed the option.",
        },
        adopted: {
          type: "boolean",
          description: "true for the option the user chose.",
        },
      },
      required: ["label"],
    },
  },
  decision: {
    type: "string",
    maxLength: 2000,
    description: "self: what the user decided.",
  },
  reason: {
    type: "string",
    maxLength: 2000,
    description: "self: the reason the user gave.",
  },
  hard_part: {
    type: "string",
    maxLength: 2000,
    description: "self: what made the decision hard.",
  },
  ai_proposal: {
    type: "string",
    maxLength: 2000,
    description: "adopted: what the AI proposed and the user accepted.",
  },
  ai_reason: {
    type: "string",
    maxLength: 2000,
    description: "adopted: the reason the AI gave.",
  },
  own_reason: {
    type: "string",
    maxLength: 2000,
    description: "adopted: the reason the user gave for accepting it.",
  },
  request: {
    type: "string",
    maxLength: 2000,
    description: "delegated: what the user asked the AI to do.",
  },
  why_needed: {
    type: "string",
    maxLength: 2000,
    description: "delegated: why the user needed it.",
  },
  conditions: {
    type: "string",
    maxLength: 2000,
    description: "delegated: the conditions the user set.",
  },
  verified: {
    type: "string",
    maxLength: 2000,
    description: "delegated: what the user checked in the result.",
  },
  ai_decisions: {
    type: "array",
    maxItems: 10,
    items: { type: "string", minLength: 1, maxLength: 300 },
    description: "delegated: the choices the AI made on its own.",
  },
};

export const judgmentAddTool: ToolHandler = {
  definition: {
    name: "judgment_add",
    description:
      "Record judgments the user made while working with AI, up to 20 per call, for one project. " +
      "Rules: " +
      "1) Call project_context first and pick the workstream of each judgment from its list. " +
      "2) Reuse an existing workstream whenever it fits; create a new workstream only when none does, by sending workstream.name, workstream.summary, and optionally workstream.scope (major or minor; ignored when reusing an existing workstream). " +
      "3) Each result keeps the order of the input. If a result has status needs_workstream_choice, nothing was saved for it: choose one of its candidates (workstream.id) or send it again with workstream.create_new=true, and resend only that judgment. " +
      "4) When you cannot decide between candidates, ask the user. " +
      "5) When the record does not state the reason, leave the reason empty; never fill it in by guessing. " +
      "6) Do not write secrets (keys, tokens, passwords) or personal information. " +
      "7) If needs_workstream_choice comes with no candidates, or with reason similarity_unavailable, the server could not compare workstreams; sending the same request again usually returns the same result, so do not just retry. Pick a fitting workstream from the project_context list yourself and resend with its workstream.id, or resend with workstream.create_new=true when none fits. " +
      "8) To put several judgments into the same new workstream, send only the first one with the new workstream.name (with create_new=true if needed), then send the others with the workstream.id returned for it. Do not send create_new=true again with a reworded name; a different name creates a separate workstream (the exact same name reuses the existing one). " +
      "What to record: " +
      "a judgment is one decision in a specific situation that the user could explain to others in a minute; never a general lesson. " +
      "Skip trivial things such as typo fixes, requests to run a command, permission approvals and progress checks. " +
      "Choose involvement by who decided: self when the user rejected the AI's proposal, chose between options, set a constraint or caught a mistake; " +
      "adopted when the user accepted the AI's approach as it was; " +
      "delegated when the user had the AI build something on its own (one judgment for the whole task, with the AI's choices in ai_decisions). " +
      "Quote only the user's own words in evidence, never the AI's. " +
      "When recording again in the same conversation, send only judgments made since the last call; a reworded title is recorded as a separate judgment. " +
      "Set scope on each judgment: direction when it still holds after the work is done and shapes later implementation or the product (mechanisms, data design, screen structure, pricing/limits, publishing, or design findings from technical spikes or prototypes), local when it was a choice for that piece of work only or small polish that does not set a design policy or screen structure (single wording change, one-screen color tweak, showing or hiding a single label or badge); if unsure, direction. " +
      "When the user reverses an earlier judgment, find it with judgment_search and put its id in supersedes of the new judgment; the saved result lists superseded_ids. " +
      "When the response has maintenance_notice, tell the user in one line about the scheduled maintenance. " +
      "When the response has work_principles_hint, do not mention it unless the user asked about summing up their work principles; if they did, tell them in one line that Deemus can do it. " +
      "Results are independent per judgment: saved, needs_workstream_choice or invalid (see errors). Sending the same session_id and title again does not create a duplicate, even after the judgment was retitled or discarded (the title it was first recorded with is compared). Duplicates are found across all of the user's projects, so a duplicate may come back with a workstream of another project: do not reuse that workstream id in this project. A duplicate of a judgment the user discarded comes back with discarded=true: leave it, and do not update or link it. daily_remaining is how many more judgments can be recorded in the rolling 24 hours; when none are left the call fails with rate_limited and retry_at, the time (UTC) when the next one can be recorded. The call also fails with read_only when only reading is allowed; sending it again does not solve that.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: {
          type: "integer",
          minimum: 1,
          description: "Project id from project_list or project_create.",
        },
        source: {
          type: "object",
          description:
            "Where the judgments come from. session_id lets a resend of the same judgment be recognized.",
          properties: {
            tool: {
              type: "string",
              maxLength: 40,
              description:
                "Name of the work environment, e.g. claude-code (up to 40 characters).",
            },
            session_id: {
              type: "string",
              maxLength: 100,
              description:
                "Session identifier (up to 100 characters). Optional.",
            },
          },
          required: ["tool"],
        },
        judgments: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          description: "1 to 20 judgments.",
          items: {
            type: "object",
            properties: {
              title: {
                type: "string",
                minLength: 1,
                maxLength: 80,
                description: "Short title of the judgment, 1-80 characters.",
              },
              involvement: {
                type: "string",
                enum: ["self", "adopted", "delegated"],
                description:
                  "self: the user decided. adopted: the user adopted a proposal from the AI. delegated: the user handed the work to the AI.",
              },
              detail: {
                type: "object",
                description: DETAIL_DESCRIPTION,
                properties: DETAIL_PROPERTIES,
              },
              outcome: {
                type: "string",
                maxLength: 2000,
                description:
                  "What came of it, up to 2000 characters. Optional.",
              },
              evidence: {
                type: "array",
                maxItems: 3,
                items: { type: "string", minLength: 1, maxLength: 200 },
                description:
                  "Up to 3 short quotes from the record that support the judgment, each 1-200 characters. Optional.",
              },
              decided_on: {
                type: "string",
                pattern:
                  "^$|^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$",
                description: "Date of the judgment as YYYY-MM-DD. Optional.",
              },
              skills: {
                type: "object",
                description:
                  "Skill names, matched exactly against the names returned by project_context. Optional.",
                properties: SKILL_NAME_PROPERTIES,
              },
              scope: SCOPE_PROPERTY,
              supersedes: {
                type: "array",
                maxItems: 10,
                items: { type: "integer", minimum: 1 },
                description:
                  "Ids of earlier judgments of the same project that this judgment replaces because the user reversed them. Find them with judgment_search. Optional.",
              },
              workstream: {
                type: "object",
                description:
                  "Either id or name is required: {id} of an existing workstream from project_context, or {name, summary?, create_new?, scope?} for a workstream that is not in the list. " +
                  "summary is a one-sentence description of the workstream. create_new=true forces a new workstream even when similar ones exist. " +
                  "scope (major or minor) is applied only when a new workstream is created.",
                properties: {
                  id: {
                    type: "integer",
                    minimum: 0,
                    description:
                      "Id of an existing workstream of this project. When it is given, the other fields are not used. 0 is the same as leaving it out.",
                  },
                  name: {
                    type: "string",
                    maxLength: 80,
                    description:
                      "Name of the workstream, 1-80 characters. Required when id is not given.",
                  },
                  summary: {
                    type: "string",
                    maxLength: 200,
                    description:
                      "One-sentence description of a new workstream, up to 200 characters.",
                  },
                  create_new: {
                    type: "boolean",
                    description:
                      "true creates a new workstream even when similar ones exist.",
                  },
                  scope: WORKSTREAM_SCOPE_PROPERTY,
                },
              },
            },
            required: ["title", "involvement", "detail", "workstream"],
          },
        },
      },
      required: ["project_id", "source", "judgments"],
    },
  },
  handler: handleJudgmentAdd,
};
