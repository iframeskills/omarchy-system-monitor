const test = require("node:test")
const assert = require("node:assert/strict")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { performance } = require("node:perf_hooks")
const limits = require("./limits.json")

const root = path.join(__dirname, "..")
const { limit, runs, deviceProfile } = limits["make-test-time"]
const cpus = os.availableParallelism()
const skip = cpus < deviceProfile.minCpus && `this host has ${cpus} CPUs; the limit applies to ${deviceProfile.description}`

function timeMakeTest() {
  const env = { ...process.env }
  for (const name of ["MAKEFLAGS", "MFLAGS", "MAKELEVEL", "MAKEOVERRIDES", "GNUMAKEFLAGS"]) delete env[name]
  const start = performance.now()
  const result = spawnSync("make", ["-C", root, "test"], { env, encoding: "utf8", timeout: 20000 })
  const elapsed = performance.now() - start
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  return elapsed
}

test(`make test takes a median of less than ${limit} ms over ${runs} runs`, { skip }, () => {
  timeMakeTest()
  const times = Array.from({ length: runs }, timeMakeTest).sort((a, b) => a - b)
  const median = times[Math.floor(runs / 2)]
  const shown = times.map(time => time.toFixed(0)).join(", ")
  assert.ok(median < limit, `make test took a median of ${median.toFixed(0)} ms (${shown} ms); limit is ${limit} ms`)
})
