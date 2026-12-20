import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { copyToTrash } from "./lib/deletion-guard.mjs";
import { appendManifestEntry } from "./lib/deletion-manifest-io.mjs";
import { recordPreferenceCandidate } from "./lib/preference-learning.mjs";
import { ensureProjectGuidelines } from "./lib/project-guidelines.mjs";
import {
  activateSession,
  addPendingDelete,
  deactivateSession,
  getSessionMetadata,
  getSessionMode,
} from "./lib/session-store.mjs";

const sessionHook = fileURLToPath(new URL("./kodaelus-session.mjs", import.meta.url));

let tempHome;
let tempProject;

test.beforeEach(() => {
  tempHome = mkdtempSync(join(tmpdir(), "kodaelus-session-home-"));
  tempProject = mkdtempSync(join(tmpdir(), "kodaelus-session-project-"));
  process.env.CURSOR_HOME = tempHome;
});

test.afterEach(() => {
  delete process.env.CURSOR_HOME;
  delete process.env.KODAELUS_RECORD_PREFERENCE;
  rmSync(tempHome, { recursive: true, force: true });
  rmSync(tempProject, { recursive: true, force: true });
});

/**
 * @param {Record<string, unknown>} input
 */
function runSessionHook(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [sessionHook], {
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code, stdout: stdout.trim(), stderr });
    });
    child.stdin.write(JSON.stringify(input));
    child.stdin.end();
  });
}

test("bootstraps project guidelines on Kodaelus activation", async () => {
  await runSessionHook({
    hook_event_name: "beforeSubmitPrompt",
    conversation_id: "conv-bootstrap",
    prompt: "use kodaelus main",
    workspace_roots: [tempProject],
  });

  const guidelinesPath = join(tempProject, ".kodaelus", "instructions.md");
  assert.ok(existsSync(guidelinesPath));
  assert.match(readFileSync(guidelinesPath, "utf8"), /Project guidelines/);
});

test("restores file when prompt says restore <path>", async () => {
  writeFileSync(join(tempProject, "removed.ts"), "original\n", "utf8");
  const { backupPath, timestamp } = copyToTrash(tempProject, "removed.ts");
  appendManifestEntry(tempProject, {
    path: "removed.ts",
    reason: "test",
    confidence: 100,
    backup: backupPath,
    timestamp,
    entryPointCheck: "Pass",
  });
  rmSync(join(tempProject, "removed.ts"));

  activateSession("conv-restore");
  const { stderr } = await runSessionHook({
    hook_event_name: "beforeSubmitPrompt",
    conversation_id: "conv-restore",
    prompt: "restore removed.ts",
    workspace_roots: [tempProject],
  });

  assert.match(stderr, /restored removed\.ts/i);
  assert.match(readFileSync(join(tempProject, "removed.ts"), "utf8"), /original/);
  deactivateSession("conv-restore");
});

test("appends preference on third explicit record via env", async () => {
  ensureProjectGuidelines(tempProject);
  activateSession("conv-pref");

  for (let i = 0; i < 2; i++) {
    process.env.KODAELUS_RECORD_PREFERENCE = "use vitest for all tests";
    await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-pref",
      prompt: "continue",
      workspace_roots: [tempProject],
    });
  }

  process.env.KODAELUS_RECORD_PREFERENCE = "use vitest for all tests";
  const { stderr } = await runSessionHook({
    hook_event_name: "beforeSubmitPrompt",
    conversation_id: "conv-pref",
    prompt: "continue",
    workspace_roots: [tempProject],
  });

  const guidelines = readFileSync(join(tempProject, ".kodaelus", "instructions.md"), "utf8");
  assert.match(guidelines, /source: repeated request \| use vitest for all tests/);
  assert.match(stderr, /appended preference/i);

  const direct = recordPreferenceCandidate(tempProject, "use vitest for all tests");
  assert.equal(direct.count, 1);

  deactivateSession("conv-pref");
});

test("same-turn: prompt session upgrades to main on contaminated main paste", async () => {
  activateSession("conv-sticky-upgrade", "prompt");
  assert.equal(getSessionMode("conv-sticky-upgrade"), "prompt");

  const contaminated = [
    "use kodaelus main",
    "Prior Recommended prompt said use kodaelus 1 and kodaelus prompt mode.",
    "# Bugfix",
    "Ship the sticky upgrade fix.",
  ].join("\n");

  await runSessionHook({
    hook_event_name: "beforeSubmitPrompt",
    conversation_id: "conv-sticky-upgrade",
    prompt: contaminated,
    workspace_roots: [tempProject],
  });

  assert.equal(getSessionMode("conv-sticky-upgrade"), "main");
  deactivateSession("conv-sticky-upgrade");
});

test("subagentStart maps kodaelus, kodaelus-bug, and kodaelus-prompt when inactive", async () => {
  const cases = [
    ["kodaelus", "main"],
    ["kodaelus-bug", "bug"],
    ["kodaelus-prompt", "prompt"],
  ];
  for (const [subagentType, mode] of cases) {
    const conversationId = `conv-sub-${subagentType}`;
    await runSessionHook({
      hook_event_name: "subagentStart",
      conversation_id: conversationId,
      subagent_type: subagentType,
      workspace_roots: [tempProject],
    });
    assert.equal(getSessionMode(conversationId), mode, subagentType);
    deactivateSession(conversationId);
  }
});

test("subagentStart does not overwrite an active session with a different mode", async () => {
  activateSession("conv-sub-keep", "main");
  const { stderr } = await runSessionHook({
    hook_event_name: "subagentStart",
    conversation_id: "conv-sub-keep",
    subagent_type: "kodaelus-bug",
    workspace_roots: [tempProject],
  });
  assert.equal(getSessionMode("conv-sub-keep"), "main");
  assert.match(stderr, /not overwriting/i);
  deactivateSession("conv-sub-keep");
});

test("subagentStart ignores types that only contain the kodaelus letters", async () => {
  await runSessionHook({
    hook_event_name: "subagentStart",
    conversation_id: "conv-sub-unknown",
    subagent_type: "kodaelus-lite",
    workspace_roots: [tempProject],
  });
  assert.equal(getSessionMode("conv-sub-unknown"), null);
});

test("activation bootstraps guidelines in every root, including the cwd root", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-second-"));
  try {
    await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-bootstrap-multi",
      prompt: "use kodaelus main",
      workspace_roots: [tempProject, secondRoot],
      cwd: secondRoot,
    });

    assert.ok(existsSync(join(tempProject, ".kodaelus", "instructions.md")));
    assert.ok(existsSync(join(secondRoot, ".kodaelus", "instructions.md")));
    assert.match(
      readFileSync(join(secondRoot, ".kodaelus", "instructions.md"), "utf8"),
      /Project guidelines/,
    );
  } finally {
    deactivateSession("conv-bootstrap-multi");
    rmSync(secondRoot, { recursive: true, force: true });
  }
});

test("later active prompts bootstrap guidelines in the second root", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-later-"));
  try {
    activateSession("conv-later-multi");
    await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-later-multi",
      prompt: "continue",
      workspace_roots: [tempProject, secondRoot],
      cwd: secondRoot,
    });
    assert.ok(existsSync(join(secondRoot, ".kodaelus", "instructions.md")));
  } finally {
    deactivateSession("conv-later-multi");
    rmSync(secondRoot, { recursive: true, force: true });
  }
});

test("restore <path> restores in the second root when cwd is there", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-restore-"));
  try {
    writeFileSync(join(secondRoot, "removed.ts"), "second-root\n", "utf8");
    const { backupPath, timestamp } = copyToTrash(secondRoot, "removed.ts");
    appendManifestEntry(secondRoot, {
      path: "removed.ts",
      reason: "test",
      confidence: 100,
      backup: backupPath,
      timestamp,
      entryPointCheck: "Pass",
    });
    rmSync(join(secondRoot, "removed.ts"));

    activateSession("conv-restore-multi");
    const { stderr } = await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-restore-multi",
      prompt: "restore removed.ts",
      workspace_roots: [tempProject, secondRoot],
      cwd: secondRoot,
    });

    assert.match(stderr, /restored removed\.ts/i);
    assert.match(readFileSync(join(secondRoot, "removed.ts"), "utf8"), /second-root/);
    assert.equal(existsSync(join(tempProject, "removed.ts")), false);
  } finally {
    deactivateSession("conv-restore-multi");
    rmSync(secondRoot, { recursive: true, force: true });
  }
});

test("restore of a path in neither root fails without writing the first root", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-restore-miss-"));
  const outside = mkdtempSync(join(tmpdir(), "kodaelus-session-restore-out-"));
  try {
    writeFileSync(join(tempProject, "keep.ts"), "first-root\n", "utf8");
    activateSession("conv-restore-miss");
    const outsider = join(outside, "missing.ts");
    const { stderr } = await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-restore-miss",
      prompt: `restore ${outsider}`,
      workspace_roots: [tempProject, secondRoot],
      cwd: secondRoot,
    });

    assert.match(stderr, /restore failed/i);
    assert.equal(existsSync(join(tempProject, "missing.ts")), false);
    assert.match(readFileSync(join(tempProject, "keep.ts"), "utf8"), /first-root/);
  } finally {
    deactivateSession("conv-restore-miss");
    rmSync(secondRoot, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("undo last delete tries the cwd root before the other roots", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-undo-"));
  try {
    writeFileSync(join(secondRoot, "undo.ts"), "undo-second\n", "utf8");
    const { backupPath, timestamp } = copyToTrash(secondRoot, "undo.ts");
    appendManifestEntry(secondRoot, {
      path: "undo.ts",
      reason: "test",
      confidence: 100,
      backup: backupPath,
      timestamp,
      entryPointCheck: "Pass",
    });
    rmSync(join(secondRoot, "undo.ts"));

    activateSession("conv-undo-multi");
    const { stderr } = await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-undo-multi",
      prompt: "undo last delete",
      workspace_roots: [tempProject, secondRoot],
      cwd: secondRoot,
    });

    assert.match(stderr, /restored undo\.ts/i);
    assert.match(readFileSync(join(secondRoot, "undo.ts"), "utf8"), /undo-second/);
    assert.equal(existsSync(join(tempProject, "undo.ts")), false);
  } finally {
    deactivateSession("conv-undo-multi");
    rmSync(secondRoot, { recursive: true, force: true });
  }
});

test("preference recording writes instructions in the cwd-owning root", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-pref-"));
  try {
    ensureProjectGuidelines(tempProject);
    ensureProjectGuidelines(secondRoot);
    activateSession("conv-pref-multi");

    for (let i = 0; i < 3; i++) {
      process.env.KODAELUS_RECORD_PREFERENCE = "use vitest for all tests";
      await runSessionHook({
        hook_event_name: "beforeSubmitPrompt",
        conversation_id: "conv-pref-multi",
        prompt: "continue",
        workspace_roots: [tempProject, secondRoot],
        cwd: secondRoot,
      });
    }

    const secondGuidelines = readFileSync(join(secondRoot, ".kodaelus", "instructions.md"), "utf8");
    const firstGuidelines = readFileSync(join(tempProject, ".kodaelus", "instructions.md"), "utf8");
    assert.match(secondGuidelines, /source: repeated request \| use vitest for all tests/);
    assert.doesNotMatch(firstGuidelines, /use vitest for all tests/);
  } finally {
    deactivateSession("conv-pref-multi");
    rmSync(secondRoot, { recursive: true, force: true });
  }
});

test("sessionEnd deletion checks use the owning root of each pending path", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-end-"));
  try {
    writeFileSync(join(secondRoot, "gone.ts"), "gone\n", "utf8");
    const { backupPath, timestamp } = copyToTrash(secondRoot, "gone.ts");
    appendManifestEntry(secondRoot, {
      path: "gone.ts",
      reason: "test",
      confidence: 100,
      backup: backupPath,
      timestamp,
      entryPointCheck: "Pass",
    });
    rmSync(join(secondRoot, "gone.ts"));

    activateSession("conv-end-multi");
    addPendingDelete("conv-end-multi", {
      path: "gone.ts",
      backupPath,
      manifestWrittenAt: timestamp,
      verified: false,
    });

    const { stderr } = await runSessionHook({
      hook_event_name: "sessionEnd",
      conversation_id: "conv-end-multi",
      workspace_roots: [tempProject, secondRoot],
      cwd: secondRoot,
    });

    assert.doesNotMatch(stderr, /missing manifest entry or backup/i);
  } finally {
    rmSync(secondRoot, { recursive: true, force: true });
  }
});

test("pathless bootstrap keeps the first-root fallback when cwd is outside every root", async () => {
  const secondRoot = mkdtempSync(join(tmpdir(), "kodaelus-session-fallback-"));
  const outside = mkdtempSync(join(tmpdir(), "kodaelus-session-outside-"));
  try {
    await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-fallback-multi",
      prompt: "use kodaelus main",
      workspace_roots: [tempProject, secondRoot],
      cwd: outside,
    });
    assert.ok(existsSync(join(tempProject, ".kodaelus", "instructions.md")));
    assert.ok(existsSync(join(secondRoot, ".kodaelus", "instructions.md")));
  } finally {
    deactivateSession("conv-fallback-multi");
    rmSync(secondRoot, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("nested workspace roots still pick the longest match for restore", async () => {
  const parent = mkdtempSync(join(tmpdir(), "kodaelus-session-nested-"));
  const outer = join(parent, "mono");
  const inner = join(outer, "packages", "app");
  mkdirSync(inner, { recursive: true });
  try {
    writeFileSync(join(inner, "nested.ts"), "nested\n", "utf8");
    const { backupPath, timestamp } = copyToTrash(inner, "nested.ts");
    appendManifestEntry(inner, {
      path: "nested.ts",
      reason: "test",
      confidence: 100,
      backup: backupPath,
      timestamp,
      entryPointCheck: "Pass",
    });
    rmSync(join(inner, "nested.ts"));

    activateSession("conv-restore-nested");
    const { stderr } = await runSessionHook({
      hook_event_name: "beforeSubmitPrompt",
      conversation_id: "conv-restore-nested",
      prompt: "restore nested.ts",
      workspace_roots: [outer, inner],
      cwd: inner,
    });

    assert.match(stderr, /restored /i);
    assert.match(readFileSync(join(inner, "nested.ts"), "utf8"), /nested/);
    assert.equal(existsSync(join(outer, "nested.ts")), false);
  } finally {
    deactivateSession("conv-restore-nested");
    rmSync(parent, { recursive: true, force: true });
  }
});

test("beforeSubmitPrompt records Suggest mode, issues sub-mode, and the prompt-chain flag", async () => {
  await runSessionHook({
    hook_event_name: "beforeSubmitPrompt",
    conversation_id: "conv-suggest-chain-hook",
    prompt: "use kodaelus suggest issues prompt",
    workspace_roots: [tempProject],
  });

  assert.equal(getSessionMode("conv-suggest-chain-hook"), "suggest");
  assert.equal(getSessionMetadata("conv-suggest-chain-hook")?.suggestSubMode, "issues");
  assert.equal(getSessionMetadata("conv-suggest-chain-hook")?.suggestPromptChain, true);

  await runSessionHook({
    hook_event_name: "beforeSubmitPrompt",
    conversation_id: "conv-suggest-chain-hook",
    prompt: "continue the scan notes",
    workspace_roots: [tempProject],
  });
  assert.equal(getSessionMode("conv-suggest-chain-hook"), "suggest");
  assert.equal(getSessionMetadata("conv-suggest-chain-hook")?.suggestPromptChain, false);

  deactivateSession("conv-suggest-chain-hook");
});
