import { execFileSync } from "node:child_process";
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyEdits,
  buildFiles,
  target,
} from "../scripts/build-plugin-claude.mjs";

const ALLOWED_EXTENSIONS = [".md", ".txt", ".json", ".png"];
const LOADED_AS_INSTRUCTIONS = ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md"];
const REMOVED_SKILL =
  /\bimport(s|ed|ing)?\b|\b(past|earlier|previous) (Claude Code |Codex )?(sessions?|conversations?)\b|session (files?|logs?|records?|history)|transcripts?|prep\.mjs|\.claude\/projects/i;

const notAllowed = (paths: string[]) =>
  paths.filter(
    (path) =>
      !ALLOWED_EXTENSIONS.includes(extname(path)) ||
      LOADED_AS_INSTRUCTIONS.includes(basename(path)),
  );

const irregular = (dir: string, paths: string[]) =>
  paths.filter((path) => {
    const stat = lstatSync(join(dir, path));
    return !stat.isFile() || (stat.mode & 0o111) !== 0;
  });

const AUTOMATIC_USE = [
  /CLAUDE\.md/i,
  /without\s+asking\s+first/i,
  /user['’]s\s+own\s+rules/i,
];
const automaticUse = (text: string) =>
  AUTOMATIC_USE.filter((pattern) => pattern.test(text));

const headings = (markdown: string) =>
  markdown
    .replace(/^```[\s\S]*?^```$/gm, "")
    .split("\n")
    .filter((line) => line.startsWith("## "));

// 手元にあるファイルではなく、git がコミットするファイル。
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { cwd: target, encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean)
  .sort();
const read = (path: string) => readFileSync(join(target, path));

describe("plugin folder for the Claude directory", () => {
  it("is exactly what scripts/build-plugin-claude.mjs generates", () => {
    const built = buildFiles();
    expect(files).toEqual([...built.keys()].sort());
    for (const [path, content] of built) {
      expect(read(path).equals(content), `${path} is out of date`).toBe(true);
    }
  });

  it("holds only regular, non-executable files of the types the directory accepts", () => {
    expect(notAllowed(files)).toEqual([]);
    expect(irregular(target, files)).toEqual([]);
  });

  it("detects executable files and symbolic links", () => {
    const dir = mkdtempSync(join(tmpdir(), "plugin-claude-"));
    try {
      for (const name of ["plain.md", "exec.md"])
        writeFileSync(join(dir, name), "");
      chmodSync(join(dir, "plain.md"), 0o644);
      chmodSync(join(dir, "exec.md"), 0o755);
      symlinkSync("plain.md", join(dir, "link.md"));
      expect(irregular(dir, ["plain.md", "exec.md", "link.md"])).toEqual([
        "exec.md",
        "link.md",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps every section of the source README", () => {
    const source = join(dirname(target), "plugin/README.md");
    expect(headings(read("README.md").toString())).toEqual(
      headings(readFileSync(source, "utf8")),
    );
  });

  it("detects file types the directory refuses", () => {
    const refused = [
      "assets/icon.svg",
      "config.toml",
      "scripts/a.mjs",
      "scripts/a.ts",
      "data.jsonl",
      "VERSION",
      "AGENTS.md",
      "skills/x/CLAUDE.md",
    ];
    expect(notAllowed([...refused, "README.md", "assets/icon.png"])).toEqual(
      refused,
    );
  });

  it("does not mention the skill that is left out", () => {
    for (const path of files.filter((path) => extname(path) !== ".png")) {
      expect(read(path).toString(), path).not.toMatch(REMOVED_SKILL);
    }
    for (const text of [
      "ask the AI to import them",
      "record judgments from earlier sessions",
      "reads the session files on your machine",
      "look through past conversations",
    ]) {
      expect(text).toMatch(REMOVED_SKILL);
    }
  });

  it("does not tell the user to set up automatic recording", () => {
    for (const path of files.filter((path) => extname(path) !== ".png")) {
      expect(automaticUse(read(path).toString()), path).toEqual([]);
    }
    for (const text of [
      "paste this into ~/.claude/CLAUDE.md",
      "record the judgments without\n   asking first",
      "When the user's\n   own rules started this skill",
      "when the user’s own rules say so",
    ]) {
      expect(automaticUse(text), text).toHaveLength(1);
    }
  });

  it("connects to the same single server and uses files that exist", () => {
    const manifest = JSON.parse(read(".claude-plugin/plugin.json").toString());
    expect(manifest.mcpServers).toBe("./mcp/claude.json");
    expect(JSON.parse(read("mcp/claude.json").toString())).toEqual({
      mcpServers: {
        deemus: { type: "http", url: "https://mcp.deemus.app/mcp" },
      },
    });
    expect(manifest).not.toHaveProperty("hooks");
  });

  it("fills in the listing fields and keeps the icon next to the manifest", () => {
    const manifest = JSON.parse(read(".claude-plugin/plugin.json").toString());
    const source = join(dirname(target), "plugin");
    const antigravity = JSON.parse(
      readFileSync(join(source, ".antigravity-plugin/plugin.json"), "utf8"),
    );
    expect(manifest.keywords).toEqual(antigravity.keywords);
    expect(manifest.supportUrl).toBe("https://deemus.app/contact");
    expect(manifest.icon).toBe("./.claude-plugin/icon.png");
    expect(files.filter((path) => extname(path) === ".png")).toEqual([
      ".claude-plugin/icon.png",
    ]);
    expect(
      read(".claude-plugin/icon.png").equals(
        readFileSync(join(source, "assets/icon.png")),
      ),
    ).toBe(true);
  });
});

describe("applyEdits", () => {
  it("fails when the source text no longer matches exactly once", () => {
    expect(applyEdits("a b", [["b", "$&c"]])).toBe("a $&c");
    expect(() => applyEdits("a", [["b", "c"]])).toThrow("got 0");
    expect(() => applyEdits("b b", [[/b/, "c"]])).toThrow("got 2");
  });
});
