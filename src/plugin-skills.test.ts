import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SCOPE_DESCRIPTION,
  judgmentAddTool,
} from "./handlers/judgment_add/tool.js";

const skillsRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "plugin/skills",
);

const SHARED_SECTIONS = [
  "### Scope",
  "### Fields",
  "### Workstreams",
  "### Judgments about another product",
  "### Skills",
  "### Secrets and personal information",
];

function section(markdown: string, heading: string): string | null {
  const lines = markdown.split("\n");
  const start = lines.indexOf(heading);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,3} /.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
}

function read(skill: string): string {
  return readFileSync(join(skillsRoot, skill, "SKILL.md"), "utf8");
}

describe("record and import skills", () => {
  it.each(SHARED_SECTIONS)("share the same %s section", (heading) => {
    const imported = section(read("import"), heading);
    const recorded = section(read("record"), heading);
    expect(imported, `import: ${heading}`).not.toBeNull();
    expect(recorded).toBe(imported);
  });

  it("detects a drifted section", () => {
    const a = "### Skills\n\none\n\n### Next\n";
    const b = "### Skills\n\ntwo\n";
    expect(section(a, "### Skills")).toBe("one");
    expect(section(b, "### Skills")).not.toBe(section(a, "### Skills"));
    expect(section(a, "### Missing")).toBeNull();
  });
});

function extractBullet(
  scopeBody: string,
  label: "direction" | "local",
): string {
  const lines = scopeBody.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`- \`${label}\``));
  expect(start, `missing - \`${label}\` bullet`).toBeGreaterThanOrEqual(0);
  const collected = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*$/.test(lines[i]) || /^- `/.test(lines[i])) break;
    collected.push(lines[i]);
  }
  return collected.join(" ").replace(/\s+/g, " ");
}

describe("judgment scope small-polish classification consistency", () => {
  const skillScopeHeadings: Record<string, string> = {
    record: "### Scope",
    import: "### Scope",
    scope: "### Judgment scope (`direction` or `local`)",
  };

  it.each(Object.entries(skillScopeHeadings))(
    "%s skill classifies small polish as local and keeps direction for core design",
    (skill, heading) => {
      const scopeBody = section(read(skill), heading);
      expect(scopeBody, `${skill}: ${heading}`).not.toBeNull();
      const body = scopeBody!;

      const directionBullet = extractBullet(body, "direction");
      expect(directionBullet).toContain(
        "shapes later implementation or the product itself",
      );
      expect(directionBullet).toContain("information design");
      expect(directionBullet).toContain("technical spikes or prototypes");

      const localBullet = extractBullet(body, "local");
      expect(localBullet).toContain("small polish");
      expect(localBullet).toContain(
        "does not set a design policy or screen structure",
      );
      expect(localBullet).toContain("changing a single button label");
      expect(localBullet).toContain("tweaking accent colors on one screen");
      expect(localBullet).toContain("hiding a single badge on a row");

      expect(body.replace(/\s+/g, " ")).toContain(
        "do not mark small polish `direction`",
      );
    },
  );

  it("keeps SCOPE_DESCRIPTION and judgment_add tool description consistent with the small-polish rule", () => {
    const scopeDirectionMatch = SCOPE_DESCRIPTION.match(
      /direction:(.*?)local:/s,
    );
    expect(scopeDirectionMatch).not.toBeNull();
    expect(scopeDirectionMatch![1]).toContain(
      "shapes later implementation or the product itself",
    );
    expect(scopeDirectionMatch![1]).toContain("technical spikes or prototypes");

    const scopeLocalMatch = SCOPE_DESCRIPTION.match(
      /local:(.*?)If unsure, direction/s,
    );
    expect(scopeLocalMatch).not.toBeNull();
    expect(scopeLocalMatch![1]).toContain("small polish");
    expect(scopeLocalMatch![1]).toContain(
      "does not set a design policy or screen structure",
    );
    expect(scopeLocalMatch![1]).toContain("single wording change");
    expect(scopeLocalMatch![1]).toContain("tweaking colors on one screen");
    expect(scopeLocalMatch![1]).toContain(
      "showing or hiding a single label or badge",
    );

    const toolDesc = judgmentAddTool.definition.description;
    const toolLocalMatch = toolDesc.match(
      /local when (.*?); if unsure, direction/s,
    );
    expect(toolLocalMatch).not.toBeNull();
    expect(toolLocalMatch![1]).toContain("small polish");
    expect(toolLocalMatch![1]).toContain(
      "does not set a design policy or screen structure",
    );
    expect(toolLocalMatch![1]).toContain("single wording change");
    expect(toolLocalMatch![1]).toContain("one-screen color tweak");
    expect(toolLocalMatch![1]).toContain("single label or badge");
  });
});

describe("skills on project_limit and read_only", () => {
  it.each(["record", "import"])(
    "%s tells the user what was not recorded and does not retry or redirect",
    (skill) => {
      const text = read(skill).replace(/\s+/g, " ");
      expect(text).toContain("`project_limit`");
      expect(text).toContain("`read_only`");
      expect(text).toContain("keeps the ones it had already saved");
      expect(text).toContain("Tell the user in one line");
      expect(text).toContain(
        "Do not put the judgments into another project instead",
      );
      expect(text).toContain("do not send them again in this conversation");
    },
  );

  it("record says it even when the user's own rules started the skill", () => {
    const text = read("record").replace(/\s+/g, " ");
    expect(text).toContain(
      "Do this even when the user's own rules started this skill",
    );
    expect(text).toContain("stop silently (the failure in step 5");
  });

  it("no skill mentions plans, prices, payments or URLs for upgrading", () => {
    const names = readdirSync(skillsRoot);
    expect(names).toEqual(expect.arrayContaining(["record", "import"]));
    for (const name of names) {
      expect(read(name), name).not.toMatch(
        /\bPro\b|upgrade|payment|billing|subscri|\bprices?\b|https?:|プラン|料金|支払い|アップグレード/i,
      );
    }
  });
});
