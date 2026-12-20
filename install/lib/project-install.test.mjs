import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { installProject } from "./project-install.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const installCli = join(repoRoot, "install", "install.mjs");
const hooksTemplate = JSON.parse(
  readFileSync(join(repoRoot, "install", "templates", "hooks.json"), "utf8"),
);

function runProjectInstall(args) {
  return spawnSync(process.execPath, [installCli, "--project", ...args], {
    encoding: "utf8",
    cwd: repoRoot,
  });
}

function expectedProjectHooks() {
  const rewritten = JSON.parse(JSON.stringify(hooksTemplate));
  for (const entries of Object.values(rewritten.hooks)) {
    for (const entry of entries) {
      entry.command = String(entry.command).replace("node ./hooks/", "node .cursor/hooks/");
    }
  }
  return rewritten;
}

function collectCommands(hooksJson) {
  const commands = [];
  for (const entries of Object.values(hooksJson.hooks ?? {})) {
    for (const entry of entries) {
      if (entry?.command) commands.push(entry.command);
    }
  }
  return commands;
}

test("installProject drops an alwaysApply rule, AGENTS.md snippet, and core.md", () => {
  const target = mkdtempSync(join(tmpdir(), "kodaelus-project-"));
  writeFileSync(join(target, "AGENTS.md"), "# Existing\n\nKeep me.\n", "utf8");

  installProject({ repoRoot, targetRoot: target });

  const rule = readFileSync(join(target, ".cursor", "rules", "kodaelus-load.mdc"), "utf8");
  assert.match(rule, /alwaysApply:\s*true/);
  const body = rule.split("---").slice(2).join("---").trim();
  assert.match(body, /^First tool call:/);
  assert.match(body, /\.cursor\/kodaelus\/core\.md/);
  assert.match(body, /modes\/<active>\.md/);
  assert.match(body, /Work done without that read is invalid/);

  const agents = readFileSync(join(target, "AGENTS.md"), "utf8");
  assert.match(agents, /^# Kodaelus\n\nFirst tool call:/);
  assert.match(agents, /Work done without that read is invalid/);
  assert.match(agents, /# Existing\n\nKeep me\./);

  const core = readFileSync(join(target, ".cursor", "kodaelus", "core.md"), "utf8");
  assert.match(core, /# Kodaelus core policy/);
  const mode = readFileSync(join(target, ".cursor", "kodaelus", "modes", "main.md"), "utf8");
  assert.match(mode, /# Main mode/);

  installProject({ repoRoot, targetRoot: target });
  const again = readFileSync(join(target, "AGENTS.md"), "utf8");
  assert.equal(again.split("First tool call:").length - 1, 1);

  rmSync(target, { recursive: true, force: true });
});

test("installProject creates AGENTS.md when the target has none", () => {
  const target = mkdtempSync(join(tmpdir(), "kodaelus-project-empty-"));
  installProject({ repoRoot, targetRoot: target });
  const agents = readFileSync(join(target, "AGENTS.md"), "utf8");
  assert.match(agents, /^# Kodaelus\n\nFirst tool call:/);
  rmSync(target, { recursive: true, force: true });
});

test("default installProject stays policy-only and does not write project hooks", () => {
  const target = mkdtempSync(join(tmpdir(), "kodaelus-project-policy-"));
  installProject({ repoRoot, targetRoot: target });

  assert.equal(existsSync(join(target, ".cursor", "kodaelus", "core.md")), true);
  assert.equal(existsSync(join(target, ".cursor", "rules", "kodaelus-load.mdc")), true);
  assert.equal(existsSync(join(target, "AGENTS.md")), true);
  assert.equal(existsSync(join(target, ".cursor", "hooks.json")), false);
  assert.equal(existsSync(join(target, ".cursor", "hooks")), false);

  rmSync(target, { recursive: true, force: true });
});

test("installProject with hooks copies scripts and writes rewritten project hooks.json", () => {
  const target = mkdtempSync(join(tmpdir(), "kodaelus-project-hooks-"));
  installProject({ repoRoot, targetRoot: target, hooks: true });

  assert.equal(existsSync(join(target, ".cursor", "hooks", "kodaelus-session.mjs")), true);
  assert.equal(existsSync(join(target, ".cursor", "hooks", "lib", "session-store.mjs")), true);
  assert.equal(existsSync(join(target, ".cursor", "kodaelus", "core.md")), true);

  const written = JSON.parse(readFileSync(join(target, ".cursor", "hooks.json"), "utf8"));
  const expected = expectedProjectHooks();
  assert.equal(written.version, expected.version);
  assert.deepEqual(written.hooks, expected.hooks);

  const commands = collectCommands(written);
  assert.ok(commands.length > 0);
  for (const command of commands) {
    assert.match(command, /^node \.cursor\/hooks\/.+\.mjs$/);
    assert.doesNotMatch(command, /node \.\/hooks\//);
  }

  const stopDash = written.hooks.stop.find(
    (entry) => entry.command === "node .cursor/hooks/dash-guard.mjs",
  );
  assert.equal(stopDash?.failClosed, true);
  assert.equal(stopDash?.loop_limit, 3);
  const delivery = written.hooks.stop.find(
    (entry) => entry.command === "node .cursor/hooks/delivery-structure-guard.mjs",
  );
  assert.equal(delivery?.failClosed, true);
  assert.equal(delivery?.loop_limit, 2);
  const coreRead = written.hooks.preToolUse.find(
    (entry) => entry.command === "node .cursor/hooks/core-read-guard.mjs",
  );
  assert.equal(coreRead?.matcher, "Read|Write|StrReplace|Delete|ApplyPatch");

  rmSync(target, { recursive: true, force: true });
});

test("project hooks merge keeps foreign commands and replaces prior Kodaelus path styles", () => {
  const target = mkdtempSync(join(tmpdir(), "kodaelus-project-merge-"));
  mkdirSync(join(target, ".cursor"), { recursive: true });
  writeFileSync(
    join(target, ".cursor", "hooks.json"),
    `${JSON.stringify(
      {
        version: 1,
        hooks: {
          beforeShellExecution: [
            { command: "node ./hooks/custom.mjs" },
            { command: "node ./hooks/block-git-when-kodaelus.mjs" },
            { command: "node .cursor/hooks/block-readonly-shell.mjs" },
          ],
          stop: [{ command: "node tools/keep-me.mjs", loop_limit: 1 }],
        },
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  installProject({ repoRoot, targetRoot: target, hooks: true });
  const merged = JSON.parse(readFileSync(join(target, ".cursor", "hooks.json"), "utf8"));
  const shellCommands = merged.hooks.beforeShellExecution.map((entry) => entry.command);
  assert.ok(shellCommands.includes("node ./hooks/custom.mjs"));
  assert.equal(shellCommands.includes("node ./hooks/block-git-when-kodaelus.mjs"), false);
  assert.ok(shellCommands.includes("node .cursor/hooks/block-git-when-kodaelus.mjs"));
  assert.equal(
    shellCommands.filter((command) => command === "node .cursor/hooks/block-readonly-shell.mjs")
      .length,
    1,
  );
  assert.ok(merged.hooks.stop.some((entry) => entry.command === "node tools/keep-me.mjs"));

  rmSync(target, { recursive: true, force: true });
});

test("re-running project hooks install is idempotent", () => {
  const target = mkdtempSync(join(tmpdir(), "kodaelus-project-idempotent-"));
  installProject({ repoRoot, targetRoot: target, hooks: true });
  const first = readFileSync(join(target, ".cursor", "hooks.json"), "utf8");
  installProject({ repoRoot, targetRoot: target, hooks: true });
  const second = JSON.parse(readFileSync(join(target, ".cursor", "hooks.json"), "utf8"));
  const expected = expectedProjectHooks();
  assert.deepEqual(second.hooks, expected.hooks);
  assert.equal(readFileSync(join(target, ".cursor", "hooks.json"), "utf8"), first);

  rmSync(target, { recursive: true, force: true });
});

test("CLI accepts --hooks before or after the target path", () => {
  const after = mkdtempSync(join(tmpdir(), "kodaelus-cli-hooks-after-"));
  const before = mkdtempSync(join(tmpdir(), "kodaelus-cli-hooks-before-"));

  const afterRun = runProjectInstall([after, "--hooks"]);
  assert.equal(afterRun.status, 0, afterRun.stderr);
  assert.equal(existsSync(join(after, ".cursor", "hooks.json")), true);
  assert.equal(existsSync(join(after, ".cursor", "hooks", "core-read-guard.mjs")), true);

  const beforeRun = runProjectInstall(["--hooks", before]);
  assert.equal(beforeRun.status, 0, beforeRun.stderr);
  assert.equal(existsSync(join(before, ".cursor", "hooks.json")), true);

  const policyOnly = mkdtempSync(join(tmpdir(), "kodaelus-cli-policy-"));
  const policyRun = runProjectInstall([policyOnly]);
  assert.equal(policyRun.status, 0, policyRun.stderr);
  assert.equal(existsSync(join(policyOnly, ".cursor", "hooks.json")), false);
  assert.equal(existsSync(join(policyOnly, ".cursor", "hooks")), false);

  rmSync(after, { recursive: true, force: true });
  rmSync(before, { recursive: true, force: true });
  rmSync(policyOnly, { recursive: true, force: true });
});

test("CLI exits 1 with usage when the target path is missing", () => {
  const missingPath = runProjectInstall([]);
  assert.equal(missingPath.status, 1);
  assert.match(missingPath.stderr, /usage: node install\/install\.mjs --project <path>/);

  const hooksOnly = runProjectInstall(["--hooks"]);
  assert.equal(hooksOnly.status, 1);
  assert.match(hooksOnly.stderr, /usage: node install\/install\.mjs --project <path>/);
});

test("installProject with hooks fails closed when hook sources or the template are missing", () => {
  const fakeRoot = mkdtempSync(join(tmpdir(), "kodaelus-fake-root-"));
  cpSync(join(repoRoot, "kodaelus"), join(fakeRoot, "kodaelus"), { recursive: true });
  const target = mkdtempSync(join(tmpdir(), "kodaelus-missing-hooks-"));

  assert.throws(
    () => installProject({ repoRoot: fakeRoot, targetRoot: target, hooks: true }),
    /Missing install\/hooks|Missing install\/templates\/hooks\.json/,
  );

  mkdirSync(join(fakeRoot, "install", "hooks"), { recursive: true });
  writeFileSync(join(fakeRoot, "install", "hooks", "kodaelus-session.mjs"), "", "utf8");
  assert.throws(
    () => installProject({ repoRoot: fakeRoot, targetRoot: target, hooks: true }),
    /Missing install\/templates\/hooks\.json/,
  );

  rmSync(fakeRoot, { recursive: true, force: true });
  rmSync(target, { recursive: true, force: true });
});
