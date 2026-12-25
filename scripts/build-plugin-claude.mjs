import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src/plugin");
export const target = join(root, "src/plugin-claude");

const SKILLS = ["publish-prep", "record", "scope", "work-principles"];

const INSTALL = `## Install

Add Deemus from the plugin directory in Claude, then connect it: sign in to Deemus and approve access.

`;

const README_EDITS = [
  [/## Install\n[\s\S]*?(?=## Record judgments\n)/, INSTALL],
  [/To record past Claude Code or Codex sessions,[^\n]*\n\n/, ""],
  [
    "### Record and look back automatically in Claude Code, Codex, and Antigravity",
    "### Record and look back automatically in Claude Code",
  ],
  [
    /Paste this into your global rules \([^\n]*\):/,
    "If you want this, paste the following into your own `~/.claude/CLAUDE.md`. The plugin does not change that file.",
  ],
  [
    / The one bundled script, [^\n]*? like the rest of your conversation\./,
    " It contains no scripts: only instructions for Claude, this connection and an icon.",
  ],
];

export function applyEdits(text, edits) {
  return edits.reduce((result, [from, to]) => {
    const count =
      typeof from === "string"
        ? result.split(from).length - 1
        : [...result.matchAll(new RegExp(from.source, "g"))].length;
    if (count !== 1)
      throw new Error(`expected exactly one match for ${from}, got ${count}`);
    return result.replace(from, () => to);
  }, text);
}

export function buildFiles() {
  const read = (path) => readFileSync(join(source, path));
  const json = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  const manifest = JSON.parse(read(".claude-plugin/plugin.json"));

  return new Map([
    [
      ".claude-plugin/plugin.json",
      json({
        ...manifest,
        icon: "./assets/icon.png",
        documentationUrl:
          "https://github.com/mizulba-dev/deemus-mcp/tree/main/src/plugin-claude",
        termsOfServiceUrl: "https://deemus.app/terms",
      }),
    ],
    ["mcp/claude.json", read("mcp/claude.json")],
    ["LICENSE.txt", readFileSync(join(root, "LICENSE.txt"))],
    [
      "README.md",
      Buffer.from(applyEdits(read("README.md").toString(), README_EDITS)),
    ],
    ["assets/icon.png", read("assets/icon.png")],
    ...SKILLS.map((name) => {
      const path = `skills/${name}/SKILL.md`;
      return [path, read(path)];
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
