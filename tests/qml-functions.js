const fs = require("node:fs")
const path = require("node:path")
const Model = require("../Metrics.js")

function extractFunction(text, file, name) {
  const header = "\n  function " + name + "("
  const start = text.indexOf(header)
  if (start < 0) throw new Error(name + " is not a top-level function in " + file)
  if (text.indexOf(header, start + 1) >= 0) throw new Error(name + " is defined twice in " + file)
  const end = text.indexOf("\n  }\n", start)
  return text.slice(start + 1, end + 4)
}

/**
 * Loads top-level functions of a QML file so that node can run them.
 * Names that are not JavaScript globals resolve to `state`, so writes to undeclared names land there too.
 * The loaded functions can call each other.
 * @param {string} file QML file relative to the repository root
 * @param {string[]} names functions to load, each declared at two-space indentation
 * @param {object} state properties and objects that the functions use
 * @returns {{ scope: object, fns: object }} the mutable state and the loaded functions
 */
function loadQmlFunctions(file, names, state) {
  const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  const body = names.map((name) => extractFunction(text, file, name)).join("\n")
  const scope = Object.assign({ Model }, state)
  let fns = null
  const proxy = new Proxy(scope, {
    has: (target, key) => key in target || names.includes(key) || !(key in globalThis),
    get: (target, key) => key === Symbol.unscopables ? undefined : key in target ? target[key] : fns[key],
    set: (target, key, value) => { target[key] = value; return true }
  })
  fns = new Function("scope", "with (scope) { " + body + "\nreturn {" + names.join(",") + "} }")(proxy)
  return { scope, fns }
}

module.exports = { loadQmlFunctions }
