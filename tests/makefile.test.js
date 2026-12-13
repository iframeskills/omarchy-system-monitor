const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { performance } = require("node:perf_hooks")

const root = path.join(__dirname, "..")
const STEPS = [
  "bash tests/discovery.test.sh",
  "bash tests/no-comments.test.sh",
  "bash tests/qml-smoke.test.sh",
  "jq empty manifest.json",
  "jsv-file-length run .",
  "node --test"
]

test("make test completes in under two seconds", { skip: process.env.SYSMON_TIMING_RUN === "1" }, () => {
  const env = { ...process.env, SYSMON_TIMING_RUN: "1" }
  for (const name of ["MAKEFLAGS", "MFLAGS", "MAKELEVEL", "MAKEOVERRIDES", "GNUMAKEFLAGS"]) delete env[name]
  const start = performance.now()
  const result = spawnSync("make", ["-C", root, "test"], { env, encoding: "utf8", timeout: 2000 })
  const elapsed = performance.now() - start
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.ok(elapsed < 2000, `make test took ${elapsed.toFixed(0)} ms; limit is 2000 ms`)
})

function runMake(t, stepBody) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "system-monitor-make-"))
  t.after(() => fs.rmSync(work, { recursive: true, force: true }))
  const bin = path.join(work, "bin")
  const started = path.join(work, "started")
  fs.mkdirSync(bin)
  for (const name of ["bash", "jq", "jsv-file-length", "node"]) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nprintf '%s\\n' "${name} $*" >>"$STARTED"\n${stepBody}\n`, { mode: 0o755 })
  }
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, STARTED: started }
  for (const name of ["MAKEFLAGS", "MFLAGS", "MAKELEVEL", "MAKEOVERRIDES", "GNUMAKEFLAGS"]) delete env[name]
  const result = spawnSync("make", ["-C", root, "test"], { env, encoding: "utf8", timeout: 20000 })
  const commands = fs.readFileSync(started, "utf8").trim().split("\n").sort()
  return { ...result, commands }
}

test("make test runs all its steps at the same time", t => {
  const waitForAll = `tries=0
while [ "$(wc -l <"$STARTED")" -lt ${STEPS.length} ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 500 ] || { echo "no other step started: $*"; exit 1; }
  sleep 0.01
done`
  const result = runMake(t, waitForAll)
  assert.equal(result.commands.length, STEPS.length, result.commands.join("\n"))
  STEPS.forEach((step, index) => assert.ok(result.commands[index].startsWith(step), result.commands[index]))
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.doesNotMatch(result.stdout, /no other step started/)
})

for (const step of STEPS.filter(name => !name.startsWith("jsv-file-length"))) {
  test(`make test fails and shows the output when "${step}" fails`, t => {
    const result = runMake(t, `case "\${0##*/} $*" in "${step}"*) echo "broken step"; exit 1 ;; esac`)
    assert.notEqual(result.status, 0)
    assert.match(result.stdout, /broken step/)
  })
}

test("make test passes when only the file length report fails", t => {
  const result = runMake(t, `case "\${0##*/}" in jsv-file-length) exit 1 ;; esac`)
  assert.equal(result.status, 0, result.stdout + result.stderr)
})
