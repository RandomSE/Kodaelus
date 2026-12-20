#!/usr/bin/env node
/**
 * Cross-platform Kodaelus global installer.
 * Usage: node install/install.mjs [--uninstall]
 *        node install/install.mjs --project <path> [--hooks]
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  defaultCursorHome,
  installSessionRule,
  installUserHooks,
  uninstallSessionRule,
  uninstallUserHooks,
} from "./lib/user-hooks.mjs";
import { installProject } from "./lib/project-install.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const policySrc = join(repoRoot, "kodaelus");
const coreSrc = join(policySrc, "core.md");

const cursorHome = defaultCursorHome();
const globalKodaelus = join(cursorHome, "kodaelus");
const agentsDir = join(cursorHome, "agents");

const AGENT_TEMPLATES = [
  ["kodaelus.agent.md", "kodaelus.md"],
  ["kodaelus-bug.agent.md", "kodaelus-bug.md"],
  ["kodaelus-prompt.agent.md", "kodaelus-prompt.md"],
];

const SKILL_TEMPLATES = [
  ["kodaelus.skill.md", "kodaelus"],
  ["kodaelus-file-deletion.skill.md", "kodaelus-file-deletion"],
  ["kodaelus-refactor.skill.md", "kodaelus-refactor"],
  ["kodaelus-architecture-review.skill.md", "kodaelus-architecture-review"],
];

const projectArgs = process.argv.slice(2);
const wantsProject = projectArgs.includes("--project");
const wantsProjectHooks = projectArgs.includes("--hooks");
if (wantsProject || wantsProjectHooks) {
  const positional = projectArgs.filter((arg) => arg !== "--project" && arg !== "--hooks");
  const unknownFlags = positional.filter((arg) => arg.startsWith("-"));
  const paths = positional.filter((arg) => !arg.startsWith("-"));
  if (!wantsProject || unknownFlags.length > 0 || paths.length !== 1) {
    console.error("usage: node install/install.mjs --project <path> [--hooks]");
    process.exit(1);
  }
  const targetRoot = resolve(paths[0]);
  const installed = installProject({ repoRoot, targetRoot, hooks: wantsProjectHooks });
  console.log(`Kodaelus project install wrote policy, an alwaysApply rule, and an AGENTS.md snippet in ${targetRoot}`);
  console.log("  First tool call must Read .cursor/kodaelus/core.md, then the active mode file.");
  console.log("  Work done without that read is invalid.");
  if (wantsProjectHooks) {
    console.log(`  Project hooks: ${installed.hooksJsonDest}`);
    console.log(`  Hook scripts:  ${installed.hooksDestDir}`);
    console.log("  Commands use node .cursor/hooks/<script>.mjs from the project root.");
    console.log("  If global Kodaelus hooks are already installed, Cursor may load both sets.");
    console.log("  Copied hook sources stay under the Kodaelus LICENSE (no redistribution).");
  }
  process.exit(0);
}

const uninstall = process.argv.includes("--uninstall");

if (uninstall) {
  const removals = [
    globalKodaelus,
    ...AGENT_TEMPLATES.map(([, destName]) => join(agentsDir, destName)),
    ...SKILL_TEMPLATES.map(([, dirName]) => join(cursorHome, "skills", dirName)),
  ];
  for (const p of removals) {
    if (existsSync(p)) {
      rmSync(p, { recursive: true, force: true });
      console.log(`Removed: ${p}`);
    }
  }
  uninstallUserHooks({ cursorHome });
  uninstallSessionRule({ cursorHome });
  console.log("Kodaelus global install removed (including user hooks and session rule).");
  process.exit(0);
}

if (!existsSync(coreSrc)) {
  console.error(`Missing: ${coreSrc}`);
  process.exit(1);
}

mkdirSync(globalKodaelus, { recursive: true });
mkdirSync(agentsDir, { recursive: true });

for (const rel of ["core.md", "instructions.md", "policy-manifest.json"]) {
  cpSync(join(policySrc, rel), join(globalKodaelus, rel));
}
for (const dir of ["modes", "tasks", "fragments"]) {
  cpSync(join(policySrc, dir), join(globalKodaelus, dir), { recursive: true, force: true });
}
cpSync(
  join(__dirname, "templates", "project-instructions.template.md"),
  join(globalKodaelus, "project-instructions.template.md"),
);

for (const [templateName, destName] of AGENT_TEMPLATES) {
  const body = readFileSync(join(__dirname, "templates", templateName), "utf8");
  writeFileSync(join(agentsDir, destName), body, "utf8");
}

for (const [templateName, dirName] of SKILL_TEMPLATES) {
  const destDir = join(cursorHome, "skills", dirName);
  mkdirSync(destDir, { recursive: true });
  cpSync(join(__dirname, "templates", templateName), join(destDir, "SKILL.md"));
}

const { hooksJsonDest, hooksDestDir } = installUserHooks({ repoRoot, cursorHome });
const ruleDest = installSessionRule({ repoRoot, cursorHome });

console.log("Kodaelus installed for all Cursor projects.");
console.log("  Use is subject to the Kodaelus Proprietary License (LICENSE in this repo).");
console.log(`  Core:         ${join(globalKodaelus, "core.md")}`);
console.log(`  Manifest:     ${join(globalKodaelus, "policy-manifest.json")}`);
console.log(`  Modes:        ${join(globalKodaelus, "modes")}`);
console.log(`  Tasks:        ${join(globalKodaelus, "tasks")}`);
console.log(`  Stub:         ${join(globalKodaelus, "instructions.md")}`);
console.log(`  Subagents:    ${join(agentsDir, "kodaelus.md")}, kodaelus-bug.md, kodaelus-prompt.md`);
console.log(`  Skills:       kodaelus, kodaelus-file-deletion, kodaelus-refactor, kodaelus-architecture-review`);
console.log(`  Session rule: ${ruleDest}`);
console.log(`  User hooks:   ${hooksJsonDest}`);
console.log(`  Hook scripts: ${hooksDestDir}`);
console.log("");
console.log("In any project: ask the main agent to use Kodaelus.");
console.log("Say \"stop kodaelus\" to end session lock. Mutating git is hook-blocked while active (status/diff/log allowed).");
console.log("Re-run npm run install:global after editing kodaelus/core.md, modes/, tasks/, or policy-manifest.json.");
