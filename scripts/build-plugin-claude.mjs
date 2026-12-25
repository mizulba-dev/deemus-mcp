import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { json, pluginFiles, read, root } from "./plugin-files.mjs";

export { applyEdits } from "./plugin-files.mjs";
export const target = join(root, "src/plugin-claude");

const ICON = ".claude-plugin/icon.png";

const INSTALL = `## Install

Add Deemus from the plugin directory in Claude, then connect it: sign in to Deemus and approve access.

`;

const README_EDITS = [
  [/## Install\n[\s\S]*?(?=## Record judgments\n)/, INSTALL],
  [/To record past Claude Code or Codex sessions,[^\n]*\n\n/, ""],
  [/### Record and look back automatically[\s\S]*?(?=## Examples\n)/, ""],
  [
    / The one bundled script, [^\n]*? like the rest of your conversation\./,
    " It contains no scripts: only instructions for Claude, this connection and an icon.",
  ],
];

const RECORD_EDITS = [
  [
    ", or when the user's own rules say to record judgments after a piece of work",
    "",
  ],
  [
    " When the user's own rules started this skill,\n   stop silently (the failure in step 5 is the one exception).",
    "",
  ],
  [" Do this even when the user's own rules started this skill.", ""],
];

export function buildFiles() {
  const manifest = JSON.parse(read(".claude-plugin/plugin.json"));

  return new Map([
    [
      ".claude-plugin/plugin.json",
      json({
        ...manifest,
        keywords: [
          "deemus",
          "judgments",
          "decisions",
          "decision-log",
          "ai-collaboration",
        ],
        icon: `./${ICON}`,
        documentationUrl:
          "https://github.com/mizulba-dev/deemus-mcp/tree/main/src/plugin-claude",
        termsOfServiceUrl: "https://deemus.app/terms",
        supportUrl: "https://deemus.app/contact",
      }),
    ],
    ["mcp/claude.json", read("mcp/claude.json")],
    ...pluginFiles(README_EDITS, {
      icon: ICON,
      skillEdits: { record: RECORD_EDITS },
    }),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = buildFiles();
  rmSync(target, { recursive: true, force: true });
  for (const [path, content] of files) {
    mkdirSync(dirname(join(target, path)), { recursive: true });
    writeFileSync(join(target, path), content);
  }
  console.log(`wrote ${files.size} files to src/plugin-claude`);
}
