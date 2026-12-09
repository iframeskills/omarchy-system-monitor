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

function readonlyProperties(text) {
  const properties = {}
  for (const match of text.matchAll(/^  readonly property (\w+) (\w+): (.+)$/gm)) {
    properties[match[2]] = { type: match[1], expression: match[3] }
  }
  return properties
}

/**
 * Loads top-level functions of a QML file so that node can run them.
 * Every top-level `readonly property real|int NAME: <number>` of the file and each requested binding come from the file, so `state` must not set them.
 * Each binding is a single-line top-level `readonly property` whose expression is evaluated in the scope at each read.
 * Any other name that is not a JavaScript global resolves to `state`, writes to undeclared names land there too, and reading a name that `state` does not give throws a ReferenceError.
 * The loaded functions can call each other.
 * @param {string} file QML file relative to the repository root
 * @param {string[]} names functions to load, each declared at two-space indentation
 * @param {object} state properties and objects that the functions use
 * @param {string[]} [bindings] readonly properties to evaluate from their QML expressions
 * @returns {{ scope: object, fns: object }} the mutable state and the loaded functions
 */
function loadQmlFunctions(file, names, state, bindings = []) {
  const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  const body = names.map((name) => extractFunction(text, file, name)).join("\n")
  const properties = readonlyProperties(text)
  const constants = Object.keys(properties).filter((name) =>
    /^(real|int)$/.test(properties[name].type) && /^-?\d+(\.\d+)?$/.test(properties[name].expression))
  for (const name of bindings) {
    if (!(name in properties)) throw new Error(name + " is not a single-line top-level readonly property in " + file)
  }
  for (const name of Object.keys(state)) {
    if (constants.includes(name) || bindings.includes(name)) throw new Error(name + " is declared in " + file + ", so the test must not set it")
  }
  const scope = Object.assign({ Model }, state)
  const proxy = new Proxy(scope, {
    has: (target, key) => key in target || !(key in globalThis),
    get: (target, key) => {
      if (key === Symbol.unscopables) return undefined
      if (key in target) return target[key]
      throw new ReferenceError(String(key) + " is not defined in the scope of " + file)
    },
    set: (target, key, value) => { target[key] = value; return true }
  })
  for (const name of constants) scope[name] = Number(properties[name].expression)
  for (const name of bindings) {
    const evaluate = new Function("scope", "with (scope) { return (" + properties[name].expression + ") }")
    Object.defineProperty(scope, name, { enumerable: true, get: () => evaluate(proxy) })
  }
  const fns = new Function("scope", "with (scope) { " + body + "\nreturn {" + names.join(",") + "} }")(proxy)
  return { scope, fns }
}

module.exports = { loadQmlFunctions }
