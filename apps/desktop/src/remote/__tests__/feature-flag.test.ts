import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { RemoteFeatureFlag } from "../feature-flag.ts";

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "picode-remote-flag-"));
}

function createFlag(stateDir: string): RemoteFeatureFlag {
  return new RemoteFeatureFlag(stateDir);
}

test("clean lifecycle keeps remote enabled and crash counter at zero", (t) => {
  const stateDir = createTempDir();
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const flag = createFlag(stateDir);
  flag.load();
  flag.setEnabled(true);
  flag.markStarting();
  flag.markRunning();

  assert.deepEqual(flag.evaluateAtBoot(), { enabled: true, reason: "ok" });
  assert.equal(flag.snapshot().consecutiveUncleanStarts, 0);

  flag.markStopped();

  const restarted = createFlag(stateDir);
  restarted.load();
  assert.deepEqual(restarted.evaluateAtBoot(), { enabled: true, reason: "ok" });
  assert.equal(restarted.snapshot().consecutiveUncleanStarts, 0);
});

test("one unclean shutdown is forgiven", (t) => {
  const stateDir = createTempDir();
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const firstBoot = createFlag(stateDir);
  firstBoot.load();
  firstBoot.setEnabled(true);
  firstBoot.markStarting();

  const secondBoot = createFlag(stateDir);
  secondBoot.load();

  assert.deepEqual(secondBoot.evaluateAtBoot(), { enabled: true, reason: "ok" });
  assert.equal(secondBoot.getEnabled(), true);
  assert.equal(secondBoot.snapshot().consecutiveUncleanStarts, 1);
});

test("two consecutive unclean shutdowns disable the feature flag", (t) => {
  const stateDir = createTempDir();
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const firstBoot = createFlag(stateDir);
  firstBoot.load();
  firstBoot.setEnabled(true);
  firstBoot.markStarting();

  const secondBoot = createFlag(stateDir);
  secondBoot.load();
  assert.deepEqual(secondBoot.evaluateAtBoot(), { enabled: true, reason: "ok" });
  assert.equal(secondBoot.snapshot().consecutiveUncleanStarts, 1);

  const thirdBoot = createFlag(stateDir);
  thirdBoot.load();
  assert.deepEqual(thirdBoot.evaluateAtBoot(), { enabled: false, reason: "disabled_by_crash_loop" });
  assert.equal(thirdBoot.getEnabled(), false);
});

test("re-enabling after a crash loop resets the counter", (t) => {
  const stateDir = createTempDir();
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const firstBoot = createFlag(stateDir);
  firstBoot.load();
  firstBoot.setEnabled(true);
  firstBoot.markStarting();

  const secondBoot = createFlag(stateDir);
  secondBoot.load();
  assert.deepEqual(secondBoot.evaluateAtBoot(), { enabled: true, reason: "ok" });

  const thirdBoot = createFlag(stateDir);
  thirdBoot.load();
  assert.deepEqual(thirdBoot.evaluateAtBoot(), { enabled: false, reason: "disabled_by_crash_loop" });

  thirdBoot.setEnabled(true);
  assert.equal(thirdBoot.snapshot().consecutiveUncleanStarts, 0);

  const recoveredBoot = createFlag(stateDir);
  recoveredBoot.load();
  assert.deepEqual(recoveredBoot.evaluateAtBoot(), { enabled: true, reason: "ok" });
  assert.equal(recoveredBoot.snapshot().consecutiveUncleanStarts, 0);
});

test("PI_REMOTE=off disables remote regardless of persisted state", (t) => {
  const stateDir = createTempDir();
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const previous = process.env.PI_REMOTE;
  t.after(() => {
    if (previous === undefined) {
      delete process.env.PI_REMOTE;
      return;
    }
    process.env.PI_REMOTE = previous;
  });

  const flag = createFlag(stateDir);
  flag.load();
  flag.setEnabled(true);

  process.env.PI_REMOTE = "off";
  assert.deepEqual(flag.evaluateAtBoot(), { enabled: false, reason: "disabled_by_env" });
  assert.equal(flag.getEnabled(), true);
});
