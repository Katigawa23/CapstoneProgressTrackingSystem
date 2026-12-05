import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import vm from "node:vm"
import ts from "typescript"

function load(path, imports) {
  const context = { exports: {}, URL, process: { env: { NODE_ENV: "production" } }, console,
    require: (name) => imports[name] }
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  return context.exports
}

test("recovery emails use the configured HTTPS origin and keep tokens out of the request URL", async () => {
  const messages = []
  const recovery = load("../lib/server-admin-recovery-email.ts", {
    "@/lib/server-notification-email": {
      getTaskEmailConfiguration: () => ({ user: "sender@example.com", pass: "test", appUrl: "https://tracksphere.example", missing: [] }),
      createTrackSphereMailTransport: () => ({ sendMail: async (message) => { messages.push(message); return { accepted: [message.to.address] } } }),
    },
  })
  assert.equal(recovery.normalizeRecoveryEmail(" Admin@Example.com "), "admin@example.com")
  assert.equal(recovery.normalizeRecoveryEmail("admin@example.com,other@example.com"), null)
  const config = recovery.getAdminRecoveryMailConfiguration()
  await recovery.sendAdminRecoveryEmail(config, "admin@example.com", "a".repeat(64), "reset")
  const link = new URL(messages[0].text.split("\n\n")[1])
  assert.equal(link.origin, "https://tracksphere.example")
  assert.equal(link.pathname, "/admin-recovery")
  assert.equal(link.search, "?mode=reset")
  assert.equal(link.hash, "#" + "a".repeat(64))
})

test("reset requests only use the verified mailbox stored by the server", async () => {
  const sent = []
  let verified = true
  const admin = load("../app/admin-recovery/actions.ts", {
    "next/navigation": {},
    "@/lib/server-admin-credentials": {
      prepareAdminPasswordReset: async (...args) => {
        assert.equal(args.length, 0)
        return verified ? { email: "verified@example.com", token: "token" } : null
      },
    },
    "@/lib/admin-password-policy": {},
    "@/lib/server-admin-recovery-email": {
      getAdminRecoveryMailConfiguration: () => ({}),
      sendAdminRecoveryEmail: async (_config, email) => { sent.push(email) },
    },
  })
  const recognized = await admin.requestAdminPasswordReset()
  verified = false
  const unknown = await admin.requestAdminPasswordReset()
  assert.equal(recognized.sent, true)
  assert.deepEqual(recognized, unknown)
  assert.deepEqual(sent, ["verified@example.com"])
})
