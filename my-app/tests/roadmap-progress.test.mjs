import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"

const source = readFileSync(new URL("../lib/roadmap-progress.ts", import.meta.url), "utf8")
const sandbox = { exports: {}, Date }
runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, sandbox)
const { buildRoadmapMonths } = sandbox.exports

test("Roadmap accepts PostgreSQL DATE objects and falls back when a date is invalid", () => {
  const months = buildRoadmapMonths([
    { id: "due", dueDate: new Date(2027, 0, 1), status: "todo" },
    { id: "start", dueDate: new Date(NaN), startDate: new Date(2027, 1, 1), status: "completed" },
    { id: "string", dueDate: "2027-01-01", status: "revision" },
  ], "2027-01-01T00:00:00+08:00")
  assert.equal(months.find(({ key }) => key === "2027-01").total, 2)
  assert.equal(months.find(({ key }) => key === "2027-02").statuses[3].tasks[0].id, "start")
})

test("each month uses its own denominator and rounded percentages sum to 100", () => {
  const months = buildRoadmapMonths([
    { id: "a", dueDate: "2026-12-01", status: "todo" },
    { id: "b", dueDate: "2026-12-04", status: "inreview" },
    { id: "c", dueDate: "2026-12-11", status: "completed" },
    { id: "d", dueDate: "2027-01-01", status: "revision" },
    { id: "e", dueDate: "2026-12-05", status: "completed", parentId: "c" },
  ], "2026-12-01T00:00:00+08:00")
  const december = months.find(({ key }) => key === "2026-12")
  assert.equal(december.total, 3)
  assert.equal(december.statuses.reduce((total, { percent }) => total + Math.round(percent * 10), 0), 1000)
  assert.equal(december.statuses.find(({ id }) => id === "inprogress").tasks[0].id, "b")
  assert.equal(months.find(({ key }) => key === "2027-01").statuses.find(({ id }) => id === "revision").percent, 100)
  assert.equal(months.find(({ key }) => key === "2027-02").total, 0)
})

test("due dates take precedence, then start dates, then Manila creation date", () => {
  const months = buildRoadmapMonths([
    { id: "due", dueDate: "2027-07-01", startDate: "2026-12-20", status: "todo" },
    { id: "start", startDate: "2027-01-01", createdAt: "2026-12-01T09:00:00Z", status: "revision" },
    { id: "created", createdAt: "2026-12-31T17:00:00Z", status: "custom-legacy" },
    { id: "archived", dueDate: "2027-01-01", status: "completed", archived: true },
  ], "2026-12-31T17:00:00Z")
  assert.equal(months[0].key, "2027-01")
  assert.equal(months[0].total, 2)
  assert.equal(months.find(({ key }) => key === "2027-07").statuses[0].tasks[0].id, "due")
})

