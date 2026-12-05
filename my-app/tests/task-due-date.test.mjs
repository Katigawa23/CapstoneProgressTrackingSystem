import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"

const source = readFileSync(new URL("../lib/task-due-date.ts", import.meta.url), "utf8")
const sandbox = { exports: {}, Date }
runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, sandbox)
const { taskDueDateBounds, isTaskDueDateAllowed, taskDueDateCalendar } = sandbox.exports

test("deadlines are inclusive from start through one calendar month later", () => {
  assert.equal(isTaskDueDateAllowed("2026-12-05", "2026-12-05"), true)
  assert.equal(isTaskDueDateAllowed("2026-12-05", "2027-01-05"), true)
  assert.equal(isTaskDueDateAllowed("2026-12-05", "2027-01-06"), false)
  assert.equal(isTaskDueDateAllowed("2026-12-05", "2028-09-05"), false)
  assert.equal(isTaskDueDateAllowed("2026-12-05", "2026-12-04"), false)
})

test("month-end deadlines clamp to February", () => {
  assert.equal(taskDueDateBounds("2027-01-31").end, "2027-02-28")
  assert.equal(taskDueDateBounds("2028-01-31").end, "2028-02-29")
  assert.equal(isTaskDueDateAllowed("2026-04-01", "2026-04-31"), false)
})

test("the picker opens inside its limits even for an old out-of-range date", () => {
  const calendar = taskDueDateCalendar(new Date(2026, 11, 5), "2028-09-05")
  assert.equal(calendar.defaultMonth.getMonth(), 11)
  assert.equal(calendar.endMonth.getFullYear(), 2027)
  assert.equal(calendar.endMonth.getDate(), 5)
  assert.equal(taskDueDateBounds(null, new Date("2026-12-04T16:00:00Z")).start, "2026-12-05")
})

