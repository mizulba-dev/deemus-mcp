import { readFileSync } from "node:fs";
import { join } from "node:path";

export const root = join(import.meta.dirname, "..");
export const read = (path) => readFileSync(join(root, "src/plugin", path));
export const json = (value) =>
  Buffer.from(`${JSON.stringify(value, null, 2)}\n`);

const SKILLS = ["publish-prep", "record", "scope", "work-principles"];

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

export function pluginFiles(edits, { icon = "assets/icon.png" } = {}) {
  return [
    ["LICENSE.txt", readFileSync(join(root, "LICENSE.txt"))],
    ["README.md", Buffer.from(applyEdits(read("README.md").toString(), edits))],
    [icon, read("assets/icon.png")],
    ...SKILLS.map((name) => {
      const path = `skills/${name}/SKILL.md`;
      const source = read(path);
      return [
        path,
        name === "record"
          ? Buffer.from(applyEdits(source.toString(), RECORD_EDITS))
          : source,
      ];
    }),
  ];
}
