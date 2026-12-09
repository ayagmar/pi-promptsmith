// Preloaded into every test process (see the test script in package.json), before
// any test module runs. Code that reaches for the real machine, such as pi's
// getAgentDir() or os.homedir(), lands in a throwaway directory instead of the
// developer's ~/.pi, and every temporary file the tests create goes with it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "promptsmith-test-host-"));
for (const name of ["HOME", "USERPROFILE", "PI_CODING_AGENT_DIR", "TMPDIR", "TEMP", "TMP"]) {
  process.env[name] = name === "PI_CODING_AGENT_DIR" ? join(root, ".pi", "agent") : root;
}
for (const name of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"]) {
  delete process.env[name];
}
process.on("exit", () => {
  rmSync(root, { recursive: true, force: true });
});
