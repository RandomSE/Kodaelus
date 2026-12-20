import { restoreDeletedFile, undoLastDeletion } from "./restore.mjs";

/**
 * @param {string} prompt
 * @returns {{ type: 'last' } | { type: 'path', path: string } | null}
 */
export function parseRestorePrompt(prompt) {
  if (typeof prompt !== "string" || !prompt.trim()) return null;
  if (/\bundo\s+last\s+delete\b/i.test(prompt)) {
    return { type: "last" };
  }

  const match = prompt.match(/^\s*restore\s+(\S+)\s*$/im);
  if (match?.[1]) {
    return { type: "path", path: match[1].trim() };
  }

  return null;
}

/**
 * @param {{ path: string, backup: string, restoredAt: string }} result
 */
function logRestored(result) {
  console.error(
    `[kodaelus] restored ${result.path} from ${result.backup} at ${result.restoredAt}`,
  );
}

/**
 * @param {string} projectRoot
 * @param {string} prompt
 * @param {string[]} [fallbackRoots]
 * @returns {{ path: string, backup: string, restoredAt: string } | null}
 */
export function tryRestoreFromPrompt(projectRoot, prompt, fallbackRoots = []) {
  const parsed = parseRestorePrompt(prompt);
  if (!parsed) return null;

  if (parsed.type === "last") {
    const roots = [projectRoot, ...fallbackRoots].filter(
      (root, index, all) => typeof root === "string" && root && all.indexOf(root) === index,
    );
    let lastError = "No restorable deletions in manifest";
    for (const root of roots) {
      try {
        const result = undoLastDeletion(root);
        logRestored(result);
        return result;
      } catch (err) {
        lastError = err instanceof Error ? err.message : "restore failed";
      }
    }
    console.error(`[kodaelus] restore failed: ${lastError}`);
    return null;
  }

  try {
    const result = restoreDeletedFile(projectRoot, parsed.path);
    logRestored(result);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : "restore failed";
    console.error(`[kodaelus] restore failed: ${message}`);
    return null;
  }
}
