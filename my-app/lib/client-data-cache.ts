"use client"

import { readClientAuthSession, subscribeToAuthChange } from "@/lib/auth-client"

type Entry = { value?: unknown; updatedAt: number; pending?: Promise<unknown> }
export class ClientDataError extends Error {
  constructor(readonly status: number) {
    super(`Unable to load data (${status})`)
  }
}

export function isClientDataUnavailable(error: unknown) {
  return error instanceof ClientDataError && [401, 403, 404].includes(error.status)
}
const entries = new Map<string, Entry>()
let sessionKey: string | null = null
let subscribed = false

function getKey(resource: string) {
  const session = readClientAuthSession()
  const current = session ? JSON.stringify([session.user.id, session.sessionId ?? session.expiresAt]) : null
  if (current !== sessionKey) {
    entries.clear()
    sessionKey = current
  }
  return current ? JSON.stringify([current, resource]) : null
}

function clearOnAuthChange() {
  if (subscribed || typeof window === "undefined") return
  subscribed = true
  subscribeToAuthChange(() => { getKey("") })
}

export function readClientData<T>(resource: string): T | undefined {
  const key = getKey(resource)
  return key ? entries.get(key)?.value as T | undefined : undefined
}

export function invalidateClientData(resource: string) {
  const key = getKey(resource)
  if (key) entries.delete(key)
}

export function loadClientData<T>(resource: string, load: () => Promise<T>, maxAge: number, force = false): Promise<T> {
  clearOnAuthChange()
  const key = getKey(resource)
  if (!key) return load()
  const previous = entries.get(key)
  if (previous?.pending) return previous.pending as Promise<T>
  if (!force && previous?.value !== undefined && Date.now() - previous.updatedAt < maxAge) {
    return Promise.resolve(previous.value as T)
  }

  const entry = { value: previous?.value, updatedAt: previous?.updatedAt ?? 0 } as Entry
  entries.delete(key)
  entries.set(key, entry)
  if (entries.size > 100) {
    const oldest = entries.keys().next().value
    if (oldest) entries.delete(oldest)
  }
  const pending = load().then((value) => {
    if (getKey(resource) !== key) throw new Error("The session changed while loading data")
    if (entries.get(key) === entry) {
      entry.value = value
      entry.updatedAt = Date.now()
    }
    return value
  }).catch((error) => {
    if (isClientDataUnavailable(error) && entries.get(key) === entry) entries.delete(key)
    throw error
  }).finally(() => { entry.pending = undefined })
  entry.pending = pending
  return pending
}

export function fetchClientJson<T>(url: string, maxAge: number, force = false) {
  return loadClientData<T>(url, async () => {
    const response = await fetch(url, { cache: "no-store" })
    if (!response.ok) throw new ClientDataError(response.status)
    return await response.json() as T
  }, maxAge, force)
}
