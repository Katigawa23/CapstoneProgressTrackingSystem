import { Client } from "pg"

type Watcher = () => void
const watchers = new Map<string, Set<Watcher>>()
let listener: Client | null = null
let connected = false
let idleTimer: ReturnType<typeof setTimeout> | undefined

function dispatch(channel: string) {
  for (const watcher of watchers.get(channel) ?? []) watcher()
}

function stop(client: Client) {
  if (listener !== client) return
  listener = null
  connected = false
  void client.end().catch(() => {})
}

function start() {
  if (listener || !process.env.DATABASE_URL) return
  const connection = new URL(process.env.DATABASE_URL)
  if (connection.port === "6543") {
    if (!connection.hostname.endsWith(".pooler.supabase.com")) return
    connection.port = "5432"
    connection.searchParams.delete("pgbouncer")
  }

  const local = ["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname)
  const ca = process.env.SUPABASE_DB_CA_CERT?.replace(/\\n/g, "\n").trim()
  const sslEnabled = connection.searchParams.get("sslmode") !== "disable" && (!local || Boolean(ca))
  if (ca) connection.searchParams.delete("sslmode")
  const client = new Client({
    connectionString: connection.toString(),
    connectionTimeoutMillis: 5000,
    keepAlive: true,
    ssl: sslEnabled ? { ...(ca && { ca }) } : false,
  })
  listener = client
  client.on("notification", ({ payload }) => { if (payload) dispatch(payload) })
  client.on("error", () => stop(client))
  client.on("end", () => stop(client))
  void client.connect().then(() => client.query("LISTEN tracksphere_notifications")).then(() => {
    if (listener !== client) return
    connected = true
    for (const watcher of new Set([...watchers.values()].flatMap((set) => [...set]))) watcher()
  }).catch(() => stop(client))
}

export function watchNotificationChanges(userId: string, tenantId: string, onChange: Watcher) {
  const channels = [userId, "tenant:" + tenantId]
  clearTimeout(idleTimer)
  for (const channel of channels) {
    const callbacks = watchers.get(channel) ?? new Set()
    callbacks.add(onChange)
    watchers.set(channel, callbacks)
  }

  try { start() } catch { /* The SSE stream retains its snapshot fallback. */ }

  return {
    connected: () => connected,
    close() {
      for (const channel of channels) {
        const callbacks = watchers.get(channel)
        callbacks?.delete(onChange)
        if (!callbacks?.size) watchers.delete(channel)
      }
      if (!watchers.size) idleTimer = setTimeout(() => {
        if (!watchers.size && listener) stop(listener)
      }, 5000)
    },
  }
}

