import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { strFromU8, unzipSync, zipSync, strToU8 } from 'fflate'

function loadRoute(path, imports) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  const context = {
    exports: {},
    URL,
    Error,
    require(name) {
      if (name === 'next/server') return {
        NextResponse: { json: (body, init) => init?.status ? { ...body, status: init.status } : body },
      }
      if (name === 'next/cache' && !(name in imports)) return { revalidatePath() {}, revalidateTag() {} }
      if (!(name in imports)) throw new Error(`Missing import mock for ${name}`)
      return imports[name]
    },
  }
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, context)
  return context.exports
}

test('student spreadsheet import checks CSV headers, row numbers, and limits and exports an XLSX template', async () => {
  const { readStudentImportFile, createStudentExcelTemplate } = loadRoute('../lib/student-import-spreadsheet.ts', {
    fflate: { strFromU8, unzipSync, zipSync, strToU8 },
    '@/lib/student-email-import': loadRoute('../lib/student-email-import.ts', {}),
  })
  const csv = (content) => new File([content], 'students.csv')
  const rows = await readStudentImportFile(csv('\uFEFFName,Microsoft Email\r\n"Student, One", first@alabang.sti.edu.ph \r\n\r\n"Student\r\nTwo",second@alabang.sti.edu.ph'))
  assert.deepEqual([...rows].map(({ row, email }) => [row, email]), [[2, 'first@alabang.sti.edu.ph'], [4, 'second@alabang.sti.edu.ph']])
  await assert.rejects(readStudentImportFile(csv('Email\nstudent@example.com')), /Microsoft Email column/)
  await assert.rejects(readStudentImportFile(csv('Microsoft Email\n' + 'student@example.com\n'.repeat(251))), /250 student rows/)
  const template = unzipSync(createStudentExcelTemplate())
  assert.match(strFromU8(template['xl/worksheets/sheet1.xml']), /Microsoft Email.*sample\.student\.000001@alabang\.sti\.edu\.ph/)
  assert.match(strFromU8(template['xl/_rels/workbook.xml.rels']), /Target="worksheets\/sheet1\.xml"/)
})

test('archive access follows the current coordinator program assignment', async () => {
  let user = { id: 'new-coordinator', role: 'faculty' }
  const calls = []
  const { GET } = loadRoute('../app/api/projects/archive/route.ts', {
    '@/lib/server-auth': { requireAuthenticatedUser: async () => user },
    '@/lib/server-coordinator-assignments': {
      listCoordinatorArchivePrograms: async ({ id }) => id === 'new-coordinator' ? ['bs information technology'] : [],
    },
    '@backend/repositories/projects-repository': {
      listArchivedProjects: async (programs) => {
        calls.push(programs)
        return [{ id: 'previous-year-group', failureRemarks: 'Final defense not passed' }]
      },
    },
  })
  assert.equal((await GET()).projects[0].id, 'previous-year-group')
  user = { id: 'former-coordinator', role: 'faculty' }
  assert.equal((await GET()).status, 403)
  assert.deepEqual(calls, [['bs information technology']])
})

test('marking a project failed requires remarks and uses the coordinator program scope', async () => {
  const calls = []
  let notificationSchemaReady = false
  const { POST } = loadRoute('../app/api/projects/[id]/archive/route.ts', {
    'next/cache': { revalidateTag() {} },
    '@/lib/server-auth': { requireAuthenticatedUser: async () => ({ id: 'coordinator', role: 'faculty' }) },
    '@/lib/server-coordinator-assignments': { listCoordinatorArchivePrograms: async () => ['bsit'] },
    '@/lib/server-notification-repository': { ensureNotificationSchema: async () => { notificationSchemaReady = true } },
    '@backend/repositories/projects-repository': {
      archiveProject: async (...args) => {
        assert.equal(notificationSchemaReady, true)
        calls.push(args)
        return { id: args[0], failureRemarks: args[3] }
      },
    },
  })
  const request = (remarks) => POST(new Request('https://tracksphere.example', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'fail', remarks }),
  }), { params: Promise.resolve({ id: 'group' }) })
  assert.equal((await request('  ')).status, 400)
  assert.equal(notificationSchemaReady, false)
  assert.equal((await request(' Defense not passed ')).project.failureRemarks, 'Defense not passed')
  assert.deepEqual(calls, [['group', 'coordinator', ['bsit'], 'Defense not passed']])
})

test('unassigned coordinator tester gets no selectable programs', async () => {
  const options = [{ category: 'program', label: 'BSIT' }, { category: 'year_level', label: '4th Year' }]
  const { GET } = loadRoute('../app/api/project-configuration/route.ts', {
    '@/lib/server-auth': { requireAuthenticatedUser: async () => ({ id: 'tester-coordinator' }) },
    '@/lib/server-project-configuration': { listProjectConfigurationOptions: async () => options },
    '@/lib/server-coordinator-assignments': { listAssignedCoordinatorProgramLabels: async () => [] },
    '@/lib/projects': {},
  })
  const result = await GET()
  assert.deepEqual(result.options, [options[1]])
})

test('only Super Admin can configure a program group type, and new programs require one', async () => {
  let userId = 'coordinator'
  const calls = []
  const { POST, PATCH } = loadRoute('../app/api/project-configuration/route.ts', {
    '@/lib/server-auth': { requireAuthenticatedUser: async () => ({ id: userId }) },
    '@/lib/server-project-configuration': {
      createProjectConfigurationOption: async (category, label, types) => {
        const programGroupTypes = Array.from(types)
        calls.push([category, label, programGroupTypes])
        return { programGroupTypes }
      },
      updateProjectConfigurationOption: async (id, label, types) => {
        const programGroupTypes = Array.from(types)
        calls.push([id, label, programGroupTypes])
        return { programGroupTypes }
      },
    },
    '@/lib/server-coordinator-assignments': {},
    '@/lib/projects': {
      PROJECT_METADATA_MAX_LENGTH: 60,
      isProgramGroupType: (value) => ['Capstone', 'Thesis', 'Research'].includes(value),
    },
  })
  const request = (body) => ({ json: async () => ({ label: 'BS Computer Science', ...body }) })
  assert.equal((await POST(request({ category: 'program', programGroupTypes: [{ label: 'Capstone', workflow: 'Capstone' }, { label: 'Feasibility Study', workflow: 'Capstone' }] }))).status, 403)
  userId = 'tester-admin'
  assert.equal((await POST(request({ category: 'program' }))).status, 400)
  assert.equal((await POST(request({ category: 'program', programGroupTypes: ['Invalid'] }))).status, 400)
  const duplicateTypes = [
    { label: 'Field Study', workflow: 'Research' },
    { label: ' field study ', workflow: 'Research' },
  ]
  assert.equal((await POST(request({ category: 'program', programGroupTypes: duplicateTypes }))).status, 400)
  assert.equal((await PATCH(request({ id: 'program-id', programGroupTypes: duplicateTypes }))).status, 400)
  assert.equal((await POST(request({ category: 'program', programGroupTypes: [{ label: 'Capstone', workflow: 'Capstone' }, { label: 'Feasibility Study', workflow: 'Capstone' }] }))).status, 201)
  assert.deepEqual((await PATCH(request({ id: 'program-id', programGroupTypes: [{ label: 'Field Study', workflow: 'Research' }] }))).option.programGroupTypes.map(({ label, workflow }) => [label, workflow]), [['Field Study', 'Research']])
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['program', 'BS Computer Science', [{ label: 'Capstone', workflow: 'Capstone' }, { label: 'Feasibility Study', workflow: 'Capstone' }]], ['program-id', 'BS Computer Science', [{ label: 'Field Study', workflow: 'Research' }]]])
})

test('assigning the same faculty to two programs preserves both assignments', async () => {
  const assignments = new Map()
  const notifications = []
  const db = {
    async query(sql, args) {
      if (!args) {
        assert.match(sql, /drop index if exists program_coordinator_one_program_per_faculty_idx/i)
        assert.doesNotMatch(sql, /delete from program_coordinator_assignments/i)
        return { rows: [] }
      }
      if (sql.includes('as valid_program')) {
        assert.doesNotMatch(sql, /assigned_elsewhere/i)
        return { rows: [{ valid_program: true, valid_faculty: true }] }
      }
      return { rows: [...assignments].filter(([, faculty]) => faculty === args[0]).map(([label]) => ({ label })) }
    },
    async connect() {
      return {
        async query(sql, args) {
          if (sql.includes('select label')) return { rows: [{ label: args[0] }] }
          if (sql.includes('select faculty_user_id')) return { rows: [] }
          if (sql.includes('insert into program_coordinator_assignments')) {
            assignments.set(args[0], args[1])
            return { rows: [{ updated_at: '2026-12-04T00:00:00Z' }] }
          }
          return { rows: [] }
        },
        release() {},
      }
    },
  }
  const { assignProgramCoordinator, listAssignedCoordinatorProgramLabels } = loadRoute('../lib/server-coordinator-assignments.ts', {
    '@/lib/server-db': { getDb: () => db },
    '@/lib/server-project-configuration': { listProjectConfigurationOptions: async () => [] },
    '@backend/repositories/users-repository': { ensureMicrosoftLoginSchema: async () => undefined },
    '@/lib/server-notification-repository': { createNotification: async (notification) => notifications.push(notification) },
  })

  await assignProgramCoordinator('BSIT', 'faculty-1', 'admin')
  await assignProgramCoordinator('BSHM', 'faculty-1', 'admin')
  assert.deepEqual(await listAssignedCoordinatorProgramLabels('faculty-1'), ['BSIT', 'BSHM'])
  assert.equal(notifications.length, 2)
  assert.ok(notifications.every(({ recipientUserId }) => recipientUserId === 'faculty-1'))
})

test('group creation reports expired sessions and invalid form data accurately', async () => {
  let authenticated = false
  let programs = []
  const { POST } = loadRoute('../app/api/projects/route.ts', {
    'node:crypto': { randomUUID: () => 'test-request-id' },
    'next/cache': {},
    '@/lib/server-student-program-access': {},
    '@/lib/server-db': {},
    '@/lib/server-auth': { requireAuthenticatedUser: async () => {
      if (!authenticated) throw new Error('Unauthorized')
      return { id: 'coordinator', role: 'faculty' }
    } },
    '@/lib/projects': {},
    '@/lib/rbac': { isUserRole: () => true, canCreateProject: () => true },
    '@/lib/server-project-configuration': {},
    '@/lib/server-coordinator-assignments': { listAssignedCoordinatorProgramLabels: async () => programs },
    '@/lib/text-validation': {},
    '@/lib/server-project-email-events': {},
    '@/lib/capstone-calendar': { isCapstoneProject: (value) => /\bcapstone\b/i.test(value) },
    '@backend/repositories/projects-repository': {},
  })
  assert.equal((await POST({})).status, 401)
  authenticated = true
  assert.equal((await POST({})).status, 403)
  programs = ['BSIT']
  assert.equal((await POST({ json: async () => { throw new SyntaxError('invalid JSON') } })).status, 400)
})

test('a failed group sync rolls back the project insert on the same database connection', async () => {
  const source = fs.readFileSync(new URL('../lib/server-project-repository.ts', import.meta.url), 'utf8')
  const ast = ts.createSourceFile('repository.ts', source, ts.ScriptTarget.Latest, true)
  const names = ['createProject', 'resolveProjectTerm', 'syncProjectGroupFromProject', 'insertProjectMemberAccessRecords']
  const functions = ast.statements.filter((node) => ts.isFunctionDeclaration(node) && names.includes(node.name?.text))
  assert.equal(functions.length, names.length)
  const calls = []
  const failure = Object.assign(new Error('test group sync failure'), { code: '23503' })
  const client = {
    async query(sql) {
      const statement = sql.trim().replace(/\s+/g, ' ')
      calls.push(statement)
      if (statement.startsWith('update groups')) throw failure
      if (statement.startsWith('select id, label from project_configuration_options')) {
        return { rowCount: 1, rows: [{ id: 'term-id', label: 'First term' }] }
      }
      return { rowCount: 0, rows: [] }
    },
    release() { calls.push('release') },
  }
  const context = {
    exports: {},
    console: { error() {} },
    getDb: () => ({ connect: async () => client }),
    withProjectStore: (databaseAction) => databaseAction(),
    normalizeProject: () => ({
      id: 'group-id', name: 'Test', members: [], advisers: [], program: 'BSIT',
      yearLevel: '4', syTerm: 'First term', projectType: 'Capstone',
    }),
    normalizeProjectNameForComparison: (name) => name.toLowerCase(),
    ProjectNameConflictError: class extends Error {},
    StudentAlreadyAssignedError: class extends Error {},
  }
  vm.runInNewContext(ts.transpileModule(functions.map((node) => node.getText(ast)).join('\n'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, context)
  await assert.rejects(context.exports.createProject({ memberUserIds: [], syTerm: 'First term', syTermId: 'term-id' }, 'coordinator'), (error) => error === failure)
  assert.equal(calls[0], 'begin')
  assert.ok(calls.some((statement) => statement.startsWith('insert into projects')))
  assert.deepEqual(calls.slice(-2), ['rollback', 'release'])
  assert.ok(!calls.includes('commit'))
})

test('coordinator group type follows the assigned program and enforces each type?s research approach setting', async () => {
  const candidates = []
  const { POST } = loadRoute('../app/api/projects/route.ts', {
    'node:crypto': { randomUUID: () => 'test-request-id' },
    'next/cache': { revalidateTag() {} },
    '@/lib/server-student-program-access': { canAssignStudentsToProgram: async () => true },
    '@/lib/server-db': { getDb: () => ({ query: async () => ({ rows: [] }) }) },
    '@/lib/server-auth': { requireAuthenticatedUser: async () => ({ id: 'coordinator', role: 'faculty' }) },
    '@/lib/projects': {
      PROJECT_METADATA_MAX_LENGTH: 200,
      PROJECT_TITLE_MAX_LENGTH: 40,
      isResearchApproach: (value) => ['Quantitative', 'Qualitative', 'Mixed Methods'].includes(value),
      isThesisGroupType: (value) => /\bthesis\b/i.test(value),
      getProgramOptionWorkflow: loadRoute('../lib/projects.ts', { '@/lib/text-validation': {} }).getProgramOptionWorkflow,
    },
    '@/lib/rbac': { isUserRole: () => true, canCreateProject: () => true },
    '@/lib/server-coordinator-assignments': {
      isAssignedCoordinator: async () => true,
      listAssignedCoordinatorProgramLabels: async () => ['HM', 'BS Information Technology', 'BS Computer Science', 'Unconfigured'],
    },
    '@/lib/text-validation': { hasInvalidTaskTitleCharacters: () => false, validateDisplayName: () => null },
    '@/lib/server-project-email-events': { notifyProjectEmailEvent: async () => {} },
    '@/lib/server-project-configuration': {
      getProgramGroupTypes: async (program) => ({ HM: [{ label: 'Thesis', workflow: 'Thesis' }], 'BS Information Technology': [{ label: 'Capstone', workflow: 'Capstone' }], 'BS Computer Science': [{ label: 'Feasibility Study', workflow: 'Capstone', requiresResearchApproach: true }, { label: 'Thesis', workflow: 'Thesis', requiresResearchApproach: false }] }[program] ?? []),
    },
    '@/lib/capstone-calendar': loadRoute('../lib/capstone-calendar.ts', {}),
    '@backend/repositories/projects-repository': {
      createProject: async (input) => { candidates.push(input); return { id: 'group' } },
    },
  })
  const submit = (program, projectType, researchApproach) => POST({ json: async () => ({
    name: 'Study group', yearLevel: '4', syTerm: 'First term', members: ['Student'],
    program, projectType, researchApproach,
  }) })
  assert.equal((await submit('HM', 'Capstone')).status, 400)
  assert.equal((await submit('HM', 'Thesis', 'Quantitative')).status, 201)
  assert.equal((await submit('HM', undefined, 'Mixed Methods')).status, 400)
  assert.equal((await submit('BS Information Technology', 'Capstone')).status, 201)
  assert.equal((await submit('BS Computer Science', 'Thesis')).status, 201)
  assert.equal((await submit('BS Computer Science', 'Feasibility Study')).status, 400)
  assert.equal((await submit('BS Computer Science', 'Feasibility Study', 'Mixed Methods')).status, 201)
  assert.equal((await submit('Unconfigured', 'Thesis')).status, 400)
  assert.equal((await submit('Unassigned', 'Capstone')).status, 403)
  assert.deepEqual(candidates.map((candidate) => candidate.researchApproach), ['Quantitative', undefined, undefined, 'Mixed Methods'])
  assert.deepEqual(candidates.map((candidate) => candidate.yearLevel), ['4', '3rd Year', '4', '4'])
  assert.equal(candidates.at(-1).groupTypeLabel, 'Feasibility Study')
  assert.deepEqual(candidates.map((candidate) => candidate.projectType), ['Thesis', 'Capstone', 'Thesis', 'Research'])
})

test('coordinator lookup passes the selected program and applies faculty filtering before pagination', async () => {
  const calls = []
  const user = { id: 'coordinator', role: 'faculty', tenantId: 'tenant', email: 'coordinator@example.test' }
  const { GET } = loadRoute('../app/api/registered-users/route.ts', {
    '@/lib/server-auth': { requireAuthenticatedUser: async () => user },
    '@/lib/server-coordinator-assignments': { isAssignedCoordinator: async () => true },
    '@/lib/server-student-program-access': { searchCoordinatorStudents: async (...args) => { calls.push(args); return [] } },
    '@backend/repositories/users-repository': {
      searchRegisteredMicrosoftUsers: async ({ role, query }) => { calls.push([role, query]); return [] },
    },
  })
  await GET({ url: 'http://localhost/api/registered-users?role=student&program=BSIT&q=Ana' })
  await GET({ url: 'http://localhost/api/registered-users?role=faculty&q=Reyes' })
  assert.deepEqual(calls, [['coordinator', 'tenant', 'Ana', 'BSIT'], ['faculty', 'Reyes']])
})

test('student management requests require one assigned program and pass it to every database action', async () => {
  const programId = '10000000-0000-4000-8000-000000000001'
  const otherProgram = '10000000-0000-4000-8000-000000000002'
  const unassigned = '10000000-0000-4000-8000-000000000003'
  const studentId = '10000000-0000-4000-8000-000000000004'
  const calls = []
  const { GET, POST, PATCH } = loadRoute('../app/api/authorized-students/route.ts', {
    '@/lib/server-auth': { readAuthenticatedUser: async () => ({ id: 'coordinator', role: 'faculty' }) },
    '@/lib/server-coordinator-assignments': { listAssignedCoordinatorPrograms: async () => [{ id: programId }, { id: otherProgram }] },
    '@/lib/coordinator-program-context': { coordinatorProgramParam: 'programId' },
    '@/lib/student-email-import': loadRoute('../lib/student-email-import.ts', {}),
    '@/lib/server-authorized-students': {
      listAuthorizedStudents: async (_actor, id) => { calls.push(['list', id]); return [] },
      addAuthorizedStudents: async (_actor, id) => { calls.push(['add', id]); return true },
      findExistingStudentEmails: async (_actor, id) => {
        calls.push(['preview', id]); return new Set(['existing@alabang.sti.edu.ph'])
      },
      importNewAuthorizedStudents: async (_actor, id, year, emails) => {
        calls.push(['import', id, year, ...emails]); return { allowed: true, validYear: true, added: emails.length }
      },
      setAuthorizedStudentStatus: async (_actor, id, ids) => {
        calls.push(['change', id, ...ids]); return 'forbidden'
      },
    },
  })
  const request = (id, body) => ({
    url: 'https://example.test/api/authorized-students' + (id ? '?programId=' + id : ''),
    json: async () => body,
  })
  assert.equal((await GET(request())).status, 403)
  assert.equal((await GET(request(unassigned))).status, 403)
  await GET(request(programId))
  assert.equal((await POST(request(programId, { programId: otherProgram }))).status, 403)
  assert.equal((await POST(request(programId, { yearLevel: '3rd Year', emails: ['student@alabang.sti.edu.ph'] }))).status, 201)
  assert.equal((await PATCH(request(programId, { ids: [studentId], status: 'disabled' }))).status, 403)
  const file = { mode: 'preview', rows: [
    { row: 2, email: ' Student@ALABANG.STI.EDU.PH ' },
    { row: 3, email: 'student@alabang.sti.edu.ph' },
    { row: 5, email: 'existing@alabang.sti.edu.ph' },
    { row: 6, email: 'student@example.com' },
  ] }
  assert.equal((await POST(request(unassigned, file))).status, 403)
  const preview = await POST(request(programId, file))
  assert.equal(preview.total, 4)
  assert.deepEqual([...preview.issues].map(({ row, kind }) => [row, kind]), [[3, 'duplicate'], [5, 'existing'], [6, 'invalid']])
  const result = await POST(request(programId, { mode: 'file', yearLevel: '3rd Year', emails: preview.emails }))
  assert.equal(result.status, 201)
  assert.equal(result.added, 1)
  assert.deepEqual(calls, [['list', programId], ['add', programId], ['change', programId, studentId],
    ['preview', programId], ['import', programId, '3rd Year', 'student@alabang.sti.edu.ph']])
})
