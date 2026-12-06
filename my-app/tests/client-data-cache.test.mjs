import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import vm from "node:vm"
import ts from "typescript"

function setup() {
  let current = { user: { id: "student", role: "student" }, sessionId: "student-session" }
  let notify
  let now = 1000
  const context = {
    exports: {}, window: {}, Date: { now: () => now },
    require: () => ({
      readClientAuthSession: () => current,
      subscribeToAuthChange: (listener) => { notify = listener },
    }),
  }
  const source = readFileSync(new URL("../lib/client-data-cache.ts", import.meta.url), "utf8")
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  return {
    ...context.exports,
    advance: (milliseconds) => { now += milliseconds },
    signIn: (role) => { current = role ? { user: { id: role, role }, sessionId: role + "-session" } : null; notify?.() },
  }
}

test("coalesces reads and keeps empty results visible during a background refresh", async () => {
  const cache = setup()
  let finish
  let calls = 0
  const load = () => { calls++; return new Promise((resolve) => { finish = resolve }) }
  const first = cache.loadClientData("board:group-a", load, 100)
  assert.equal(cache.loadClientData("board:group-a", load, 100), first)
  const empty = []
  finish(empty)
  assert.equal(await first, empty)
  assert.equal(await cache.loadClientData("board:group-a", load, 100), empty)
  assert.equal(calls, 1)
  cache.advance(101)
  const refresh = cache.loadClientData("board:group-a", load, 100)
  assert.equal(cache.readClientData("board:group-a"), empty)
  const tasks = [{ id: "task" }]
  finish(tasks)
  assert.equal(await refresh, tasks)
  assert.equal(cache.readClientData("board:group-a"), tasks)
})

test("isolates project and role data and clears it when the session changes", async () => {
  const cache = setup()
  const url = "members:group-a"
  for (const role of ["student", "faculty", "coordinator", "admin"]) {
    cache.signIn(role)
    assert.equal(cache.readClientData(url), undefined)
    await cache.loadClientData(url, async () => role, 100)
    assert.equal(cache.readClientData(url), role)
    assert.equal(cache.readClientData("members:group-b"), undefined)
  }
  cache.signIn(null)
  assert.equal(cache.readClientData(url), undefined)
  cache.signIn("student")
  assert.equal(cache.readClientData(url), undefined)
})

test("invalidating a resource prevents an older response from repopulating it", async () => {
  const cache = setup()
  let finish
  const old = cache.loadClientData("tasks", () => new Promise((resolve) => { finish = resolve }), 100)
  cache.invalidateClientData("tasks")
  await cache.loadClientData("tasks", async () => "updated", 100)
  finish("old")
  await old
  assert.equal(cache.readClientData("tasks"), "updated")
})
