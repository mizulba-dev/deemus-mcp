import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { json, pluginFiles, read } from "./plugin-files.mjs";

const text = z
  .string()
  .refine(
    (s) =>
      s.trim() &&
      !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s.replace(/\r?\n/g, "")),
  );
const limited = (max) => text.refine((s) => [...s].length <= max);
const line = (max) => limited(max).refine((s) => !s.includes("\n"));
const prompt = line(128).refine((s) => !/@\w/u.test(s.normalize("NFKC")));
const prompts = z
  .array(prompt)
  .length(3)
  .refine((items) => {
    const normalized = items.map((s) =>
      s.normalize("NFKC").trim().replace(/\s+/gu, " "),
    );
    return new Set(normalized).size === items.length;
  });
const negative = z.strictObject({ description: text, prompt: text });
const positive = negative.extend({
  description: limited(4000),
  tools_triggered: text,
  expected_behavior: text,
});
const input = z.strictObject({
  shortDescription: line(30),
  longDescription: limited(4000),
  defaultPrompt: prompts,
  test_cases: z.strictObject({
    positive: z.array(positive).length(5),
    negative: z.array(negative).length(3),
  }),
  release_notes: text,
});

function recordingUrl(value) {
  if (
    value &&
    /^https:\/\/[^/]/i.test(value) &&
    !/[\s\\]/u.test(value) &&
    text.safeParse(value).success &&
    URL.canParse(value)
  ) {
    const url = new URL(value);
    if (!url.username && !url.password) return value;
  }
  throw new Error("Invalid DEEMUS_DEMO_RECORDING_URL");
}

const README_EDITS = [
  [
    /## Install\n[\s\S]*?(?=## Record judgments\n)/,
    "## Install\n\nAdd Deemus from the plugin directory in ChatGPT or Codex. Sign in to Deemus and approve access.\n\n",
  ],
  [/To record past Claude Code or Codex sessions,[^\n]*\n\n/, ""],
  [/### Record and look back automatically[\s\S]*?(?=## Examples\n)/, ""],
  [/ The one bundled script, [^\n]*? like the rest of your conversation\./, ""],
];

const mcp = {
  mcpServers: {
    deemus: {
      url: "https://mcp.deemus.app/mcp",
      extensions: {
        "com.openai": {
          auth: {
            type: "oauth",
            authorizationUrl: "https://api.deemus.app/oauth/authorize",
            tokenUrl: "https://api.deemus.app/oauth/token",
            registrationUrl: "https://api.deemus.app/oauth/register",
            client: { mode: "dcr" },
          },
        },
      },
    },
  },
};

export function buildFiles(data, recording) {
  const result = input.safeParse(data);
  if (!result.success) {
    const field = result.error.issues[0].path.join(".");
    throw new Error(`Invalid submission field: ${field || "root"}`);
  }
  const { test_cases, release_notes, ...listing } = result.data;
  const { name, version } = JSON.parse(read(".codex-plugin/plugin.json"));
  const developerName = "mizulba LLC";
  const manifest = {
    name,
    version,
    description: listing.shortDescription,
    author: { name: developerName },
    license: "MIT",
    skills: "./skills/",
    mcpServers: "./.mcp.json",
    interface: {
      capabilities: [],
      displayName: "Deemus",
      developerName,
      category: "Developer Tools",
      websiteURL: "https://deemus.app",
      supportURL: "https://deemus.app/contact",
      privacyPolicyURL: "https://deemus.app/privacy",
      termsOfServiceURL: "https://deemus.app/terms",
      composerIcon: "./assets/icon.png",
      logo: "./assets/icon.png",
      ...listing,
    },
    extensions: {
      "com.openai": {
        review: { test_cases, demo_recording_url: recordingUrl(recording) },
        publication: { release_notes },
      },
    },
  };
  return new Map([
    [".codex-plugin/plugin.json", json(manifest)],
    [".mcp.json", json(mcp)],
    ...pluginFiles(README_EDITS),
  ]);
}

function archive(files) {
  const dir = mkdtempSync(join(tmpdir(), "deemus-openai-"));
  const cwd = join(dir, "plugin");
  const zip = join(dir, "deemus.zip");
  try {
    for (const [path, content] of files) {
      const file = join(cwd, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content, { mode: 0o600 });
    }
    execFileSync("zip", ["-Xq", zip, ...files.keys()], {
      cwd,
      env: { PATH: process.env.PATH },
      stdio: "ignore",
    });
    return zip;
  } catch {
    rmSync(dir, { recursive: true, force: true });
    throw new Error("Cannot create archive. Check zip and temporary storage.");
  }
}

function loadInput() {
  if (process.argv.length !== 3)
    throw new Error("Usage: npm run build:plugin-openai -- <submission.json>");
  try {
    return JSON.parse(readFileSync(process.argv[2], "utf8"));
  } catch {
    throw new Error("Cannot read submission JSON");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(
      archive(buildFiles(loadInput(), process.env.DEEMUS_DEMO_RECORDING_URL)),
    );
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
