import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildFiles } from "../scripts/build-plugin-openai.mjs";
import { automaticUse } from "./testing/automatic-use.js";

const recording = new URL(randomUUID(), "https://example.invalid").href;
const cases = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    description: `Scenario ${i}`,
    prompt: `Request ${i}`,
  }));
const sample = {
  shortDescription: "a".repeat(30),
  longDescription: "b".repeat(4000),
  defaultPrompt: ["A".repeat(128), "B", "C"],
  test_cases: {
    positive: cases(5).map((item) => ({
      ...item,
      tools_triggered: "project_list",
      expected_behavior: "List projects",
    })),
    negative: cases(3),
  },
  release_notes: "Sample release",
};

function run(dir: string, contents: string, url = recording) {
  const file = join(dir, "input.json");
  writeFileSync(file, contents);
  return spawnSync(
    process.execPath,
    ["scripts/build-plugin-openai.mjs", file],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        TMPDIR: dir,
        DEEMUS_DEMO_RECORDING_URL: url,
        DEEMUS_REVIEW_PASSWORD: "private-marker",
      },
    },
  );
}

describe("OpenAI submission ZIP", () => {
  it("contains only the four skills and approved non-executable files, with the Codex manifests", ({
    onTestFinished,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), "openai-test-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const result = run(dir, JSON.stringify(sample));
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).not.toContain(recording);
    const zip = result.stdout.trim();
    const unzip = (...args: string[]) => execFileSync("unzip", args);
    const paths = unzip("-Z1", zip).toString().trim().split("\n");
    const skills = ["publish-prep", "record", "scope", "work-principles"].map(
      (name) => `skills/${name}/SKILL.md`,
    );
    expect(paths.sort()).toEqual(
      [
        ".codex-plugin/plugin.json",
        ".mcp.json",
        "LICENSE.txt",
        "README.md",
        "assets/icon.png",
        ...skills,
      ].sort(),
    );
    const modes = unzip("-Z", "-l", zip)
      .toString()
      .match(/^[-dl]\S{9}/gm);
    expect(modes).toEqual(paths.map(() => "-rw-------"));
    const read = (path: string) => unzip("-p", zip, path);
    const source = (path: string) => {
      if (path === "LICENSE.txt") return path;
      const dir =
        path === "skills/record/SKILL.md" ? "plugin-claude" : "plugin";
      return join("src", dir, path);
    };
    for (const path of [...skills, "assets/icon.png", "LICENSE.txt"]) {
      expect(read(path).equals(readFileSync(source(path))), path).toBe(true);
    }
    for (const path of paths.filter((path) => !path.endsWith(".png"))) {
      expect(automaticUse(read(path).toString()), path).toEqual([]);
    }
    expect(read("README.md").toString()).not.toMatch(
      /\bimport\b|prep\.mjs|session files/i,
    );
    expect(unzip("-p", zip).includes("private-marker")).toBe(false);

    const manifest = JSON.parse(read(".codex-plugin/plugin.json").toString());
    expect(manifest).toEqual({
      name: "deemus",
      version: JSON.parse(readFileSync("package.json", "utf8")).version,
      description: sample.shortDescription,
      author: { name: "mizulba LLC" },
      license: "MIT",
      skills: "./skills/",
      mcpServers: "./.mcp.json",
      interface: {
        capabilities: [],
        displayName: "Deemus",
        developerName: "mizulba LLC",
        category: "Developer Tools",
        shortDescription: sample.shortDescription,
        longDescription: sample.longDescription,
        defaultPrompt: sample.defaultPrompt,
        websiteURL: "https://deemus.app",
        supportURL: "https://deemus.app/contact",
        privacyPolicyURL: "https://deemus.app/privacy",
        termsOfServiceURL: "https://deemus.app/terms",
        composerIcon: "./assets/icon.png",
        logo: "./assets/icon.png",
      },
      extensions: {
        "com.openai": {
          review: {
            test_cases: sample.test_cases,
            demo_recording_url: recording,
          },
          publication: { release_notes: sample.release_notes },
        },
      },
    });
    expect(JSON.parse(read(".mcp.json").toString())).toEqual({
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
    });
  });

  it.each([
    ["31-character shortDescription", { shortDescription: "x".repeat(31) }],
    ["multiline subtitle", { shortDescription: "X\nY" }],
    ["4001-character description", { longDescription: "x".repeat(4001) }],
    ["four default prompts", { defaultPrompt: ["A", "B", "C", "D"] }],
    ["two default prompts", { defaultPrompt: ["A", "B"] }],
    ["long starter", { defaultPrompt: ["A", "B", "x".repeat(129)] }],
    ["duplicate starters", { defaultPrompt: ["Ａ B", "A  B", "C"] }],
    ["mention", { defaultPrompt: ["@deemus", "B", "C"] }],
    ["blank release notes", { release_notes: " " }],
    ["extra fields", { test_credentials: "private-marker" }],
    [
      "four positive cases",
      {
        test_cases: {
          ...sample.test_cases,
          positive: sample.test_cases.positive.slice(1),
        },
      },
    ],
    [
      "four negative cases",
      { test_cases: { ...sample.test_cases, negative: cases(4) } },
    ],
    [
      "incomplete positives",
      { test_cases: { ...sample.test_cases, positive: cases(5) } },
    ],
    [
      "long positive description",
      {
        test_cases: {
          ...sample.test_cases,
          positive: sample.test_cases.positive.map((c) => ({
            ...c,
            description: "a".repeat(4001),
          })),
        },
      },
    ],
    [
      "unexpected case fields",
      {
        test_cases: {
          ...sample.test_cases,
          negative: cases(3).map((c) => ({ ...c, password: "private-marker" })),
        },
      },
    ],
  ])("rejects %s", (_, change) => {
    expect(() => buildFiles({ ...sample, ...change }, recording)).toThrow(
      "Invalid submission field",
    );
  });

  it("never prints invalid input or credentials", ({ onTestFinished }) => {
    const dir = mkdtempSync(join(tmpdir(), "openai-test-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    for (const [contents, url] of [
      ["{private-marker", recording],
      [JSON.stringify(sample), ""],
      [JSON.stringify(sample), "https://private-marker@example.invalid/"],
      [JSON.stringify(sample), "http://example.invalid/private-marker"],
      [JSON.stringify({ ...sample, "private-marker": recording }), recording],
    ]) {
      const result = run(dir, contents, url);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).not.toContain(recording);
      expect(result.stderr).not.toContain("private-marker");
    }
  });
});
