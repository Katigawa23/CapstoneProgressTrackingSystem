import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"
import { getDb } from "@/lib/server-db"
import { isNewAdminPassword, minAdminPasswordLength, maxAdminPasswordLength } from "@/lib/admin-password-policy"
import { SUPER_ADMIN_VIEWER_ID } from "@backend/auth/access-control"
import { ensureActiveSessionSchema } from "@/lib/server-active-session"

const deriveKey = promisify(scrypt)
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,39}$/
let schemaReady: Promise<void> | undefined

function ensureSchema() {
  schemaReady ??= getDb().query(`
    create schema if not exists tracksphere_private;
    create table if not exists tracksphere_private.admin_credentials (
      id boolean primary key default true check (id),
      username text not null,
      password_hash text not null,
      failed_attempts integer not null default 0,
      locked_until timestamptz
    );
    alter table tracksphere_private.admin_credentials
      add column if not exists recovery_email text,
      add column if not exists pending_recovery_email text,
      add column if not exists recovery_token_hash text,
      add column if not exists recovery_expires_at timestamptz,
      add column if not exists reset_token_hash text,
      add column if not exists reset_expires_at timestamptz;
  `).then(() => undefined).catch((error) => {
    schemaReady = undefined
    throw error
  })
  return schemaReady
}

export function normalizeAdminUsername(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : ""
}

export function isAdminUsername(value: string) {
  return usernamePattern.test(value)
}

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex")
  const key = await deriveKey(password, salt, 64) as Buffer
  return `${salt}:${key.toString("hex")}`
}

async function matchesPassword(password: string, hash: string) {
  const [salt, digest] = hash.split(":")
  const expected = Buffer.from(digest, "hex")
  const supplied = await deriveKey(password, salt, expected.length) as Buffer
  return timingSafeEqual(expected, supplied)
}

async function provisionCredentials() {
  await ensureSchema()
  const exists = await getDb().query("select 1 from tracksphere_private.admin_credentials where id")
  if (exists.rowCount) return true
  const username = normalizeAdminUsername(process.env.SUPER_ADMIN_INITIAL_USERNAME)
  const password = process.env.SUPER_ADMIN_INITIAL_PASSWORD
  if (!isAdminUsername(username) || !password ||
      password.length < minAdminPasswordLength || password.length > maxAdminPasswordLength) return false
  await getDb().query(`insert into tracksphere_private.admin_credentials (username, password_hash)
    values ($1, $2) on conflict (id) do nothing`, [username, await hashPassword(password)])
  return true
}

export async function verifyAdminCredentials(username: unknown, password: unknown) {
  const login = normalizeAdminUsername(username)
  if (!isAdminUsername(login) || typeof password !== "string" || !password || password.length > maxAdminPasswordLength) return "invalid"
  if (!await provisionCredentials()) return "unconfigured"
  const client = await getDb().connect()
  try {
    await client.query("begin")
    const { rows: [row] } = await client.query<{ username: string; password_hash: string; locked: boolean }>(`
      select username, password_hash, coalesce(locked_until > now(), false) as locked
      from tracksphere_private.admin_credentials where id for update
    `)
    if (row.locked) {
      await client.query("commit")
      return "locked"
    }
    const valid = await matchesPassword(password, row.password_hash) && row.username === login
    await client.query(`
      update tracksphere_private.admin_credentials set
        failed_attempts = case when $1 then 0 when locked_until is not null then 1 else failed_attempts + 1 end,
        locked_until = case when not $1 and locked_until is null and failed_attempts >= 9
          then now() + interval '5 minutes' else null end where id
    `, [valid])
    await client.query("commit")
    return valid ? { passwordHash: row.password_hash } : "invalid"
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

export async function createVerifiedAdminSession(passwordHash: string) {
  await ensureActiveSessionSchema()
  const sessionId = randomUUID()
  const result = await getDb().query(`
    with credentials as (
      select id from tracksphere_private.admin_credentials where id and password_hash=$1 for update
    )
    update users set active_session_id=$2
    where microsoft_user_id=$3 and exists (select 1 from credentials)
  `, [passwordHash, sessionId, SUPER_ADMIN_VIEWER_ID])
  return result.rowCount ? sessionId : null
}

export async function getAdminAccount() {
  await ensureSchema()
  const { rows: [row] } = await getDb().query<{ username: string; recoveryEmail: string | null; pendingEmail: string | null }>(
    `select username, recovery_email as "recoveryEmail",
       case when recovery_expires_at > now() then pending_recovery_email end as "pendingEmail"
     from tracksphere_private.admin_credentials where id`
  )
  return row ?? { username: "", recoveryEmail: null, pendingEmail: null }
}

async function getVerifiedPasswordHash(currentPassword: string) {
  if (!currentPassword || currentPassword.length > maxAdminPasswordLength) return null
  await ensureSchema()
  const { rows: [row] } = await getDb().query<{ password_hash: string }>(
    "select password_hash from tracksphere_private.admin_credentials where id"
  )
  return row && await matchesPassword(currentPassword, row.password_hash) ? row.password_hash : null
}

export async function updateAdminCredentials(username: string, currentPassword: string, newPassword: string) {
  const hash = await getVerifiedPasswordHash(currentPassword)
  if (!hash) return false
  const result = await getDb().query(`update tracksphere_private.admin_credentials
    set username=$1, password_hash=$2, failed_attempts=0, locked_until=null, reset_token_hash=null, reset_expires_at=null
    where id and password_hash=$3`, [
    username,
    // Rotate the salt for either change so concurrent updates cannot overwrite each other.
    await hashPassword(newPassword || currentPassword),
    hash,
  ])
  return result.rowCount === 1
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")
const validToken = (token: string) => /^[a-f0-9]{64}$/.test(token)

export async function prepareRecoveryEmail(email: string, currentPassword: string) {
  const hash = await getVerifiedPasswordHash(currentPassword)
  if (!hash) return { error: "Check your current password and try again." }
  const token = randomBytes(32).toString("hex")
  const result = await getDb().query(`
    update tracksphere_private.admin_credentials set pending_recovery_email=$1,
      recovery_token_hash=$2, recovery_expires_at=now()+interval '30 minutes'
    where id and password_hash=$3 and recovery_email is distinct from $1
      and (recovery_expires_at is null or recovery_expires_at <= now()+interval '29 minutes')
  `, [email, hashToken(token), hash])
  return result.rowCount ? { token } : { error: "Use a different email or wait a minute before requesting another link." }
}

export async function confirmRecoveryEmail(token: string) {
  if (!validToken(token)) return false
  await ensureSchema()
  const result = await getDb().query(`
    update tracksphere_private.admin_credentials set recovery_email=pending_recovery_email,
      pending_recovery_email=null, recovery_token_hash=null, recovery_expires_at=null,
      reset_token_hash=null, reset_expires_at=null
    where id and recovery_token_hash=$1 and recovery_expires_at > now()
  `, [hashToken(token)])
  return result.rowCount === 1
}

export async function prepareAdminPasswordReset() {
  await ensureSchema()
  const token = randomBytes(32).toString("hex")
  const { rows: [row] } = await getDb().query<{ email: string }>(`
    update tracksphere_private.admin_credentials
    set reset_token_hash=$1, reset_expires_at=now()+interval '30 minutes'
    where id and recovery_email is not null
      and (reset_expires_at is null or reset_expires_at <= now())
    returning recovery_email as email
  `, [hashToken(token)])
  return row ? { email: row.email, token } : null
}

export async function resetAdminPassword(token: string, password: string) {
  if (!validToken(token) || !isNewAdminPassword(password)) return false
  await Promise.all([ensureSchema(), ensureActiveSessionSchema()])
  const db = getDb()
  const active = await db.query(`select 1 from tracksphere_private.admin_credentials
    where id and reset_token_hash=$1 and reset_expires_at > now()`, [hashToken(token)])
  if (!active.rowCount) return false
  const { rows: [row] } = await db.query<{ reset: boolean }>(`
    with changed as (
      update tracksphere_private.admin_credentials set password_hash=$2, failed_attempts=0, locked_until=null,
        reset_token_hash=null, reset_expires_at=null, pending_recovery_email=null,
        recovery_token_hash=null, recovery_expires_at=null
      where id and reset_token_hash=$1 and reset_expires_at > now()
      returning id
    ), invalidated as (
      update users set active_session_id=null
      where microsoft_user_id=$3 and exists (select 1 from changed)
    )
    select exists (select 1 from changed) as reset
  `, [hashToken(token), await hashPassword(password), SUPER_ADMIN_VIEWER_ID])
  return row?.reset === true
}
