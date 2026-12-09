import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as crypto from 'node:crypto'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../lib/task-survey.ts', import.meta.url), 'utf8')
const sandbox = { exports: {}, URL, Map }
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, sandbox)
const { readSurveyDefinition, nextSurveySection, validateSurveyResponse, surveyCsv } = sandbox.exports

function load(path, imports) {
    const context = { exports: {}, URL, Buffer, process: { env: { AUTH_SECRET: 'survey-test-secret' } }, require: (name) => imports[name] }
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, context)
    return context.exports
}

test('survey sign-in uses a signed, survey-scoped session without registering an account', async () => {
  const session = load('../../backend/auth/session.ts', { crypto })
  const token = '10000000-0000-4000-8000-000000000001'
  const otherToken = '10000000-0000-4000-8000-000000000002'
  const user = { id: 'survey-student', email: 'student@alabang.sti.edu.ph' }
  const location = `/survey/${token}?respondent=sti`
  const redirect = (url) => ({ url, cookies: new Map() })
  const fail = () => assert.fail('Survey sign-in must not touch dashboard accounts or sessions')
  const respondent = load('../lib/server-survey-respondent.ts', {
    'next/headers': {},
    '@backend/auth/session': session,
    '@/lib/server-auth': {},
    '@/lib/task-survey': sandbox.exports,
  })
  const { GET } = load('../app/api/auth/microsoft/callback/route.ts', {
    'next/server': { NextResponse: { redirect } },
    '@backend/auth/microsoft': { redeemMicrosoftCode: async () => ({ user }) },
    '@backend/auth/session': session,
    '@backend/repositories/users-repository': { getStoredUserRole: fail, saveMicrosoftAccountLogin: fail },
    '@/lib/server-active-session': { createActiveSession: fail },
    '@/lib/server-survey-respondent': respondent,
    '@/lib/task-survey': sandbox.exports,
  })
  const cookies = new Map([
    [session.AUTH_STATE_COOKIE, session.createStateCookieValue('state')],
    ['redirect_after_login', location],
  ])
  const response = await GET({
    url: 'https://example.test/api/auth/microsoft/callback?code=code&state=state',
    cookies: { get: (key) => ({ value: cookies.get(key) }) },
  })
  assert.equal(response.url.pathname + response.url.search, location)
  assert.equal(response.cookies.has(session.AUTH_USER_COOKIE), false)
  const value = response.cookies.get(session.SURVEY_RESPONDENT_COOKIE)
  assert.equal(session.readSurveyRespondentCookie(value, token).id, user.id)
  assert.equal(session.readSurveyRespondentCookie(value, otherToken), null)
  assert.equal(session.readSurveyRespondentCookie(value.split('.')[0], token), null)
})

test('Microsoft student sign-in requires an authorized email before creating a session', async () => {
  const session = load('../../backend/auth/session.ts', { crypto })
  const calls = []
  let permitted = false
  let activated = true
  const user = { id: 'microsoft-student', email: 'student@alabang.sti.edu.ph', name: 'Student', role: 'student' }
  const { GET } = load('../app/api/auth/microsoft/callback/route.ts', {
    'next/server': { NextResponse: { redirect: (url) => ({ url, cookies: new Map() }) } },
    '@backend/auth/microsoft': { redeemMicrosoftCode: async () => ({ user }), getMicrosoftTenantId: () => 'tenant' },
    '@backend/auth/session': session,
    '@backend/repositories/users-repository': {
      getStoredUserRole: async () => null,
      saveMicrosoftAccountLogin: async () => { calls.push('save') },
    },
    '@/lib/server-active-session': { createActiveSession: async () => { calls.push('session'); return 'session-id' } },
    '@/lib/server-survey-respondent': { getSurveySignInToken: () => null },
    '@/lib/task-survey': {},
    '@/lib/server-authorized-students': {
      hasAuthorizedStudentAccess: async (candidate, allowUnlinked) => {
        assert.equal(candidate.email, user.email)
        assert.equal(allowUnlinked, true)
        return permitted
      },
      activateAuthorizedStudent: async () => { calls.push('activate'); return activated },
    },
  })
  const signIn = () => GET({
    url: 'https://example.test/api/auth/microsoft/callback?code=code&state=state',
    cookies: { get: (key) => key === session.AUTH_STATE_COOKIE ? { value: session.createStateCookieValue('state') } : undefined },
  })
  const denied = await signIn()
  assert.equal(denied.url.pathname, '/student-access-restricted')
  assert.equal(denied.cookies.get(session.AUTH_USER_COOKIE), '')
  const proof = denied.cookies.get(session.STUDENT_ACCESS_COOKIE)
  assert.equal(session.readStudentAccessCookie(proof).email, user.email)
  assert.equal(session.readUserCookieValue(proof), null)
  assert.deepEqual(calls, [])
  permitted = true
  const allowed = await signIn()
  assert.equal(allowed.url.pathname, '/dashboard')
  assert.equal(session.readUserCookieValue(allowed.cookies.get(session.AUTH_USER_COOKIE)).id, user.id)
  assert.deepEqual(calls, ['save', 'activate', 'session'])
  calls.length = 0
  activated = false
  assert.equal((await signIn()).url.pathname, '/student-access-restricted')
  assert.deepEqual(calls, ['save', 'activate'])
})

test('student access recheck uses the signed Microsoft identity and only grants authorized access', async () => {
  const session = load('../../backend/auth/session.ts', { crypto })
  const identity = { id: 'student-id', name: 'Student', email: 'student@alabang.sti.edu.ph', tenantId: 'tenant' }
  const proof = session.createStudentAccessCookie(identity)
  let cookie = proof.split('.')[0]
  let status = 'disabled'
  const calls = []
  const { POST } = load('../app/api/auth/student-access/route.ts', {
    'next/headers': { cookies: async () => ({ get: () => ({ value: cookie }) }) },
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200, cookies: new Map() }) } },
    '@backend/auth/session': session,
    '@backend/repositories/users-repository': {
      saveMicrosoftAccountLogin: async () => { calls.push('save') },
      getStoredUserRole: async () => 'student',
    },
    '@/lib/server-auth': { readAuthenticatedUser: async () => null },
    '@/lib/server-active-session': { createActiveSession: async () => { calls.push('session'); return 'session-id' } },
    '@/lib/server-authorized-students': {
      getAuthorizedStudentAccess: async (student) => {
        assert.equal(student.email, identity.email)
        return status
      },
      activateAuthorizedStudent: async () => { calls.push('activate'); return true },
    },
  })
  assert.equal((await POST()).status, 401)
  cookie = proof
  assert.equal((await POST()).body.status, 'disabled')
  status = 'unavailable'
  assert.equal((await POST()).body.status, 'unavailable')
  assert.deepEqual(calls, [])
  status = 'authorized'
  const allowed = await POST()
  assert.equal(allowed.body.status, 'authorized')
  assert.equal(session.readUserCookieValue(allowed.cookies.get(session.AUTH_USER_COOKIE)).id, identity.id)
  assert.deepEqual(calls, ['save', 'activate', 'session'])
})

test('survey response targets must be whole numbers within the supported range', () => {
  const survey = { title: 'Feedback', questions: [{ label: 'Comments', type: 'text' }] }
  assert.equal(readSurveyDefinition({ ...survey, settings: { responseTarget: 25 } }).settings.responseTarget, 25)
  for (const responseTarget of [0, 1.5, 1_000_001, '25', null]) {
    assert.equal(readSurveyDefinition({ ...survey, settings: { responseTarget } }), null)
  }
  assert.equal(readSurveyDefinition(survey).settings.responseTarget, undefined)
})

test('respondent settings validate custom fields and include their answers in CSV', () => {
  const { isStiSurveyRespondent, validateRespondentInfo } = sandbox.exports
  const age = '10000000-0000-4000-8000-000000000001'
  const school = '10000000-0000-4000-8000-000000000002'
  const definition = {
    title: 'Feedback', questions: [{ label: 'Comments', type: 'text' }],
    settings: { respondentAccess: 'mixed', limitOne: true },
    respondentFields: [
      { id: age, label: 'Age', type: 'number', required: true },
      { id: school, label: 'School', type: 'dropdown', required: false, options: ['STI', 'Other'] },
    ],
  }
  const survey = readSurveyDefinition(definition)
  assert.ok(survey)
  assert.equal(survey.settings.collectEmail, true)
  assert.equal(survey.settings.requireSignIn, false)
  assert.equal(survey.settings.limitOne, false)
  assert.equal(readSurveyDefinition({ ...definition, settings: { respondentAccess: 'sti' } }).settings.requireSignIn, true)
  assert.equal(isStiSurveyRespondent({ id: 'student', email: 'student@ALABANG.STI.EDU.PH' }), true)
  assert.equal(isStiSurveyRespondent({ id: 'tester-coordinator', email: 'tester@alabang.sti.edu.ph' }), false)
  assert.equal(isStiSurveyRespondent({ id: 'guest', email: 'student@gmail.com' }), false)
  assert.ok(validateRespondentInfo(survey.respondentFields, { [age]: '0x10', [school]: 'Unknown' }).errors[age])
  const { values, errors } = validateRespondentInfo(survey.respondentFields, { [age]: '20', [school]: 'Other', extra: 'ignore' })
  assert.equal(Object.keys(errors).length, 0)
  assert.equal(values.extra, undefined)
  assert.match(surveyCsv(survey, [{ submittedAt: '2026-11-30', email: 'guest@example.com',
    answers: ['Good'], respondentInfo: values }]), /"Email","Age","School","Comments"\r\n.*"guest@example.com","20","Other","Good"/)
})

const tallySource = fs.readFileSync(new URL('../lib/survey-tallies.ts', import.meta.url), 'utf8')
const tallySandbox = { exports: {}, require: () => sandbox.exports }
vm.runInNewContext(ts.transpileModule(tallySource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, tallySandbox)
const { buildSurveyTallies, combineSurveySelections, combineSurveyResults } = tallySandbox.exports

test('overall results combine every remaining question type with separate totals', () => {
  const questions = [
    { type: 'rating', max: 5 }, { type: 'rating', max: 10 }, { type: 'scale', max: 5 },
    { type: 'text' }, { type: 'text' }, { type: 'paragraph' }, { type: 'date' },
    { type: 'time' }, { type: 'time', duration: true }, { type: 'file', allowedTypes: ['text/plain'] },
  ]
  const values = ['3', '3', '4', 'Feedback', '12', 'Long feedback', '2026-11-20', '14:05', '0:05:00']
  const tallies = buildSurveyTallies(questions, 2, values.map((answer, question) => ({ question, answer, count: 2 })), [
    { question: 9, type: 'text/plain', count: 3, respondents: 2 },
  ])
  const byName = new Map(combineSurveyResults(questions, tallies).map((group) => [group.title, group]))
  assert.equal(byName.size, 9)
  assert.equal(byName.get('Rating').total, 4)
  assert.equal(byName.get('Rating').rows.find(({ label }) => label === '3 out of 10').count, 2)
  assert.equal(byName.get('Numeric short answer').rows[0].count, 2)
  assert.equal(byName.get('Paragraph').rows[0].label, 'Long feedback')
  assert.equal(byName.get('Time of day').rows[0].label, '14:00')
  assert.equal(byName.get('Duration').rows.find(({ count }) => count > 0).label, '5 to <15 min')
  assert.equal(byName.get('File upload').total, 3)
  assert.equal(byName.get('File upload').unit, 'files')
})

test('overall selections combine matching options across questions', () => {
  const questions = [{ type: 'choice' }, { type: 'checks' }, { type: 'rating' }]
  const { rows, total } = combineSurveySelections(questions, [
    { rows: [{ label: 'Banana', count: 2 }, { label: 'Avocado', count: 2 }, { label: 'Strawberry', count: 0 }] },
    { rows: [{ label: 'Banana', count: 1 }, { label: 'Mango', count: 1 }] },
    { rows: [{ label: '5', count: 4 }] },
  ])
  assert.equal(total, 6)
  assert.equal(rows.find(({ label }) => label === 'Banana').count, 3)
  assert.equal(rows.find(({ label }) => label === 'Banana').percent, 50)
  assert.equal(rows.find(({ label }) => label === 'Avocado').count, 2)
  assert.equal(rows.find(({ label }) => label === 'Mango').count, 1)
  assert.equal(rows.find(({ label }) => label === 'Strawberry').count, 0)
  assert.equal(rows.some(({ label }) => label === '5'), false)
})

test('overall written results include answers beyond one page of submissions', () => {
  const [paragraph, shortAnswer] = buildSurveyTallies([
    { label: 'Feedback', type: 'paragraph' },
    { label: 'Suggestion', type: 'text' },
  ], 25, [
    { question: 0, answer: 'Same answer', count: 23 },
    { question: 0, answer: 'Older answer', count: 1 },
    { question: 1, answer: 'Older suggestion', count: 1 },
  ], [])
  assert.equal(paragraph.answered, 24)
  assert.equal(paragraph.skipped, 1)
  assert.equal(paragraph.written[0].count, 23)
  assert.equal(paragraph.written[1].label, 'Older answer')
  assert.equal(shortAnswer.rows[0].label, 'Older suggestion')
  assert.equal(shortAnswer.skipped, 24)
})

test('branching skips validation and discards answers from unvisited sections', () => {
  const survey = readSurveyDefinition({
    title: 'Research questionnaire',
    sections: ['start', 'skipped', 'finish'].map((id) => ({ id, title: id, description: '' })),
    questions: [
      { section: 'start', label: 'Route', type: 'choice', options: ['Main route', 'Skip'], branches: { Skip: 'finish' } },
      { section: 'skipped', label: 'Required on normal route', type: 'file' },
      { section: 'finish', label: 'Final answer', type: 'text' },
    ],
  })
  assert.equal(nextSurveySection(survey, 'start', ['Skip']), 'finish')
  assert.ok(validateSurveyResponse(survey, ['Main route', null, null]).errors[1])
  const submitted = validateSurveyResponse(survey, ['Skip', 'Previous path answer', 'Done'])
  assert.equal(submitted.answers[1], null)
  assert.equal(submitted.answers[2], 'Done')
  assert.equal(Object.keys(submitted.errors).length, 0)
})

test('published surveys validate option settings and preserve legacy rating questions', () => {
  assert.equal(readSurveyDefinition({ title: 'Draft', questions: [{ label: '', type: 'dropdown' }] }), null)
  assert.ok(readSurveyDefinition({ title: '', questions: [{ label: '', type: 'dropdown' }] }, true))
  const legacy = readSurveyDefinition({ title: 'Original', purpose: 'Feedback', questions: [{ label: 'Rate us', type: 'rating' }] })
  assert.ok(legacy)
  assert.equal(validateSurveyResponse(legacy, ['5']).errors[0], undefined)
  assert.ok(validateSurveyResponse(legacy, ['6']).errors[0])
})

test('CSV quotes responses and neutralizes spreadsheet formulas', () => {
  const survey = readSurveyDefinition({ title: 'Export', questions: [{ label: 'Notes', type: 'paragraph' }] })
  const csv = surveyCsv(survey, [{ submittedAt: '2026-11-28T02:00:00Z', answers: ['=1+1\n"quoted"'] }])
  assert.match(csv, /"Submitted at","Notes"/)
  assert.match(csv, /"'=1\+1\n""quoted"""/)
})
