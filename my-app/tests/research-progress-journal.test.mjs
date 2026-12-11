import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const calendarSource = fs.readFileSync(new URL('../lib/capstone-calendar.ts', import.meta.url), 'utf8')
const calendarModule = { exports: {} }
vm.runInNewContext(ts.transpileModule(calendarSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, calendarModule)

test('survey tasks can move to In Progress without task resources', async () => {
  const source = fs.readFileSync(new URL('../app/api/backlog-items/[id]/route.ts', import.meta.url), 'utf8')
  let surveyEnabled = true
  let locked = false
  let resourceLookups = 0
  const workflow = { revision: 0, boardColumns: [], transitions: [] }
  const imports = {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    'next/cache': { revalidateTag() {} },
    '@/lib/task-assignees': { parseTaskAssigneeIds: () => [], taskAssigneeIds: () => [] },
    '@/lib/server-project-access': { canAccessTask: async () => true },
    '@/lib/server-auth': { requireAuthenticatedUser: async () => ({ id: 'student', role: 'student' }) },
    '@/lib/server-admin-viewer': { rejectSuperAdminMutation: () => null },
    '@/lib/server-project-workflow': { canPersistProjectWorkflow: () => true, getProjectWorkflow: async () => workflow },
    '@/lib/task-status-transitions': { canTransitionTaskStatus: () => true },
    '@/lib/server-research-progress': { getResearchProgress: async () => surveyEnabled ? { target: 1 } : null },
    '@backend/repositories/attachments-repository': {
      listBacklogSubmissions: async () => { resourceLookups++; return [] },
      listBacklogWebLinks: async () => { resourceLookups++; return [] },
    },
    '@backend/repositories/tasks-repository': {
      getBacklogCompletionLock: async () => ({ status: 'todo', projectId: 'project', ancestorCompleted: locked }),
      updateBacklogItem: async (_id, _user, updates) => updates,
    },
  }
  const context = { exports: {}, require: (name) => imports[name] ?? {}, console }
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  const move = () => context.exports.PATCH({ json: async () => ({ status: 'inprogress' }) },
    { params: Promise.resolve({ id: 'task' }) })
  assert.equal((await move()).status, 200)
  assert.equal(resourceLookups, 0)
  surveyEnabled = false
  assert.equal((await move()).status, 409)
  assert.equal(resourceLookups, 2)
  surveyEnabled = true
  locked = true
  assert.equal((await move()).status, 409)
})

test('Capstone break freezes week 12 and resuming starts week 13', () => {
  const { journalCalendar } = calendarModule.exports
  const created = '2026-01-05T00:00:00+08:00'
  const endedAt = '2026-03-30T00:00:00+08:00'
  const resumedAt = '2026-06-01T09:00:00+08:00'
  const paused = journalCalendar(created, { endedAt, resumedAt: null }, Date.parse('2026-05-25'))
  assert.equal(paused.count, 12)
  assert.equal(paused.nextWeekAt, null)
  assert.equal(paused.weekAt(Date.parse(endedAt) - 1), 12)
  assert.equal(paused.weekAt(Date.parse(endedAt)), null)
  const resumed = journalCalendar(created, { endedAt, resumedAt }, Date.parse(resumedAt))
  assert.equal(resumed.count, 13)
  assert.equal(resumed.weekAt(Date.parse(resumedAt) - 1), null)
  assert.equal(resumed.weekAt(Date.parse(resumedAt)), 13)
  assert.equal(resumed.window(13).phase, 'Capstone 2')
  assert.equal(resumed.weekAt(Date.parse('2026-06-08T00:00:00+08:00')), 14)
  const laterGroup = journalCalendar('2026-01-19T00:00:00+08:00', { endedAt, resumedAt }, Date.parse(resumedAt))
  assert.equal(laterGroup.count, 11)
})

test('an existing task without research tracking cannot enable surveys from the task modal', async () => {
  const id = '10000000-0000-4000-8000-000000000001'
  const source = fs.readFileSync(new URL('../app/api/backlog-items/[id]/research-progress/route.ts', import.meta.url), 'utf8')
  let progress = null
  let writes = 0
  let project = { id: 'thesis', researchApproach: 'Quantitative' }
  const projectSource = fs.readFileSync(new URL('../lib/projects.ts', import.meta.url), 'utf8')
  const projectAst = ts.createSourceFile('projects.ts', projectSource, ts.ScriptTarget.Latest, true)
  const eligibility = projectAst.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'supportsResearchTracking')
  assert.ok(eligibility)
  const projectContext = { exports: {} }
  vm.runInNewContext(ts.transpileModule(eligibility.getText(projectAst), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, projectContext)
  const imports = {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    '@backend/repositories/tasks-repository': { getBacklogCompletionLock: async () => ({ projectId: 'thesis' }) },
    '@/lib/server-auth': { readAuthenticatedUser: async () => ({ id: 'student', role: 'student' }) },
    '@/lib/projects': projectContext.exports,
    '@/lib/server-project-repository': { listProjects: async () => [project] },
    '@/lib/server-research-progress': {
      getResearchProgress: async () => progress,
      saveResearchProgress: async () => { writes++; return progress },
    },
    '@/lib/server-task-survey': {
      getTaskSurveyAccess: async () => ({ hasSurvey: true }),
      listTaskSurveys: async () => [{ title: 'Existing survey' }],
    },
  }
  const context = { exports: {}, URL, require: (name) => imports[name] }
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  const params = { params: Promise.resolve({ id }) }
  const get = () => context.exports.GET(null, params)
  const update = (revision) => context.exports.PUT(new Request('https://example.test', {
    method: 'PUT', headers: { origin: 'https://example.test' },
    body: JSON.stringify({ revision, target: 50, completed: 0 }),
  }), params)
  const untracked = await get()
  assert.equal(untracked.body.canAccessSurveys, false)
  assert.equal(untracked.body.surveys.length, 0)
  assert.equal((await update(null)).status, 409)
  assert.equal(writes, 0)
  progress = { revision: '5', target: 50, completed: 0 }
  const tracked = await get()
  assert.equal(tracked.body.canAccessSurveys, true)
  assert.equal(tracked.body.surveys[0].title, 'Existing survey')
  assert.equal((await update('5')).status, 200)
  assert.equal(writes, 1)

  project = { id: 'thesis', projectType: 'Capstone' }
  const capstone = await get()
  assert.equal(capstone.body.canAccessSurveys, true)
  assert.equal(capstone.body.approach, null)
  for (const projectType of ["Thesis", "Research", ""]) {
    project = { id: "thesis", projectType }
    const legacyGroup = await get()
    assert.equal(legacyGroup.body.canAccessSurveys, true)
    assert.equal(legacyGroup.body.approach, null)
    assert.equal(legacyGroup.body.surveys[0].title, "Existing survey")
  }
  progress = null
  assert.equal((await get()).body.canAccessSurveys, false)
})

test('task creation initializes a research count in the task insert only when a target is provided', async () => {
  const source = fs.readFileSync(new URL('../../backend/repositories/tasks-repository.ts', import.meta.url), 'utf8')
  const ast = ts.createSourceFile('tasks-repository.ts', source, ts.ScriptTarget.Latest, true)
  const create = ast.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'createBacklogItem')
  assert.ok(create)
  const inserts = []
  let schemaChecks = 0
  const context = {
    exports: {},
    withBacklogStore: (databaseAction) => databaseAction(),
    ensureProjectExists: async () => true,
    taskAssigneeIds: (task) => task.assigneeIds ?? [],
    ensureResearchProgressSchema: async () => { schemaChecks++ },
    getDb: () => ({
      query: async (sql, parameters) => {
        if (!sql.includes('insert into backlog')) return { rowCount: 0, rows: [] }
        inserts.push({ sql, parameters })
        return { rows: [{ id: 'task', parent_id: null }] }
      },
    }),
    mapRecord: (row) => ({ id: row.id, parentId: row.parent_id }),
    syncBacklogMirrorItems: async () => {},
    randomUUID: () => 'task',
    uppercaseFirstCharacter: (title) => title,
    normalizeItemNameForComparison: (title) => title.toLowerCase(),
    validateTaskDates: () => {},
  }
  vm.runInNewContext(ts.transpileModule(create.getText(ast), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  const task = {
    projectId: 'thesis', parentId: null, title: 'Interview participants', status: 'todo',
    assigneeId: 'student', assigneeIds: ['student', 'teammate'],
  }
  assert.equal((await context.exports.createBacklogItem(task, 'student')).surveyEnabled, false)
  assert.equal((await context.exports.createBacklogItem({ ...task, researchTarget: 50 }, 'student')).surveyEnabled, true)
  assert.equal(schemaChecks, 1)
  assert.doesNotMatch(inserts[0].sql, /insert into task_research_progress/)
  for (const { sql, parameters } of inserts) {
    assert.match(sql, /\$11,\s*\$14::text\[\],\s*\$12/)
    assert.deepEqual(parameters[13], task.assigneeIds)
  }
  assert.match(inserts[1].sql, /insert into task_research_progress[\s\S]*select id, \$15, 0, \$4 from created/)
  assert.equal(inserts[1].parameters[14], 50)
})

test('research progress is grouped by week without counting ongoing work as a completed task', async () => {
  const source = fs.readFileSync(new URL('../lib/server-weekly-journal-repository.ts', import.meta.url), 'utf8')
  const simulateUpdate = (completed, difference, recorded_at) => ({
    task_id: 'interviews', title: 'Interview participants', target: 50, completed, difference, recorded_at,
  })
  const events = [
    simulateUpdate(10, 10, '2026-11-29T02:00:00Z'),
    simulateUpdate(18, 8, '2026-12-01T02:00:00Z'),
    simulateUpdate(32, 14, '2026-12-05T02:00:00Z'),
  ]
  const context = {
    exports: {},
    require(name) {
      if (name === '@/lib/server-research-progress') return { listResearchProgressEvents: async () => events }
      if (name === '@backend/repositories/tasks-repository') return { ensureBacklogSchema: async () => {} }
      if (name === '@/lib/server-db') return {
        getDb: () => ({
          query: async (sql) => ({
            rows: sql.trimStart().startsWith('select created_at from projects') ? [{ created_at: '2026-11-28T02:00:00Z' }] : [],
          }),
        }),
      }
      if (name === '@/lib/capstone-calendar') return calendarModule.exports
      throw new Error(`Unexpected import: ${name}`)
    },
  }
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  const summaries = await context.exports.listWeeklyJournalAutoSummaries('thesis')
  assert.match(summaries.find((week) => week.weekNumber === 1).workCompleted, /18 added this week · 18\/50 total/)
  assert.match(summaries.find((week) => week.weekNumber === 2).workCompleted, /14 added this week · 32\/50 total/)
  assert.ok(summaries.every((week) => week.tasksCompleted === 0))
})

test('weekly objectives omit completed tasks and completed work follows the completion week', async () => {
  const source = fs.readFileSync(new URL('../lib/server-weekly-journal-repository.ts', import.meta.url), 'utf8')
  const task = { created_at: '2026-11-28T03:00:00Z', due_date: '2026-11-30T03:00:00Z', priority: 'High', assignee_name: 'Student' }
  const tasks = [
    { ...task, id: 'open', title: 'Draft chapter', status: 'todo' },
    { ...task, id: 'finished', title: 'Submit proposal', status: 'completed' },
    { ...task, id: 'legacy', title: 'Finalize introduction', status: 'completed' },
  ]
  const events = [
    { event_type: 'status', new_value: 'completed', occurred_at: '2026-12-06T12:00:00Z', task_id: 'finished', title: 'Submit proposal', assignee_name: 'Student' },
    { event_type: 'status', new_value: 'inprogress', occurred_at: '2026-11-29T12:00:00Z', task_id: 'legacy' },
  ]
  const context = {
    exports: {},
    require(name) {
      if (name === '@/lib/server-research-progress') return { listResearchProgressEvents: async () => [] }
      if (name === '@backend/repositories/tasks-repository') return { ensureBacklogSchema: async () => {} }
      if (name === '@/lib/server-db') return { getDb: () => ({ query: async (sql) => ({
        rows: sql.includes('select created_at from projects') ? [{ created_at: task.created_at }]
          : sql.includes('select b.*') ? tasks : sql.includes('from task_activity_events e join') ? events : [],
      }) }) }
      if (name === '@/lib/capstone-calendar') return calendarModule.exports
      throw new Error(`Unexpected import: ${name}`)
    },
  }
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  const summaries = await context.exports.listWeeklyJournalAutoSummaries('thesis')
  const first = summaries.find((week) => week.weekNumber === 1)
  const second = summaries.find((week) => week.weekNumber === 2)
  assert.match(first.weeklyObjectives, /Draft chapter/)
  assert.doesNotMatch(first.weeklyObjectives, /Submit proposal|Finalize introduction/)
  assert.match(first.workCompleted, /Finalize introduction/)
  assert.doesNotMatch(first.workCompleted, /Submit proposal/)
  assert.match(second.workCompleted, /Submit proposal/)
})
