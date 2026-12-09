import { readAuthenticatedUser } from "@/lib/server-auth"
import { isActiveSession } from "@/lib/server-active-session"
import { getNotificationSnapshot } from "@/lib/server-notification-state"
import { watchNotificationChanges } from "@/lib/server-notification-listener"
import { hasAuthorizedStudentAccess } from "@/lib/server-authorized-students"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(request: Request) {
  const identity = await readAuthenticatedUser(true)
  const user = identity?.role === "student" ? identity : await readAuthenticatedUser()
  if (!user) return new Response(null, { status: 204 })

  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop = () => {}
  let subscription: ReturnType<typeof watchNotificationChanges> | undefined
  const encoder = new TextEncoder()
  const deadline = Date.now() + 50_000
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      stop = () => {
        if (stopped) return
        stopped = true
        clearTimeout(timer)
        subscription?.close()
        request.signal.removeEventListener("abort", stop)
        controller.close()
      }
      request.signal.addEventListener("abort", stop, { once: true })
      if (request.signal.aborted) { stop(); return }

      controller.enqueue(encoder.encode("retry: 1500\n\n"))
      let previous = ""
      let first = true
      let sampling = false
      let pending = false
      function schedule(delay: number) {
        if (stopped) return
        clearTimeout(timer)
        timer = setTimeout(() => void sample(), delay)
      }
      async function sample() {
        if (stopped) return
        if (Date.now() >= deadline) { stop(); return }
        sampling = true
        try {
          if (!await isActiveSession(user!.id, user!.sessionId)) {
            if (!stopped) controller.enqueue(encoder.encode("event: signed-out\ndata: {}\n\n"))
            stop()
            return
          }
          if (user!.role === "student" && !await hasAuthorizedStudentAccess(user!)) {
            if (!stopped) controller.enqueue(encoder.encode("event: student-access-restricted\ndata: {}\n\n"))
            stop()
            return
          }
          const snapshot = JSON.stringify(await getNotificationSnapshot(user!.id, first))
          first = false
          if (stopped) return
          controller.enqueue(encoder.encode(snapshot === previous ? "event: heartbeat\ndata: {}\n\n" : "data: " + snapshot + "\n\n"))
          previous = snapshot
        } catch (error) {
          if (!stopped) console.error("Notification stream failed", error)
          stop()
          return
        } finally {
          sampling = false
        }
        schedule(pending ? 100 : subscription?.connected() ? 8000 : 4000)
        pending = false
      }
      subscription = watchNotificationChanges(user.id, user.tenantId, () => {
        if (sampling) pending = true
        else schedule(100)
      })
      void sample()
    },
    cancel() {
      // A client cancellation has already closed the underlying stream.
      stopped = true
      clearTimeout(timer)
      subscription?.close()
      request.signal.removeEventListener("abort", stop)
    },
  })
  return new Response(stream, { headers: {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "private, no-cache, no-store, no-transform",
    "X-Accel-Buffering": "no",
  } })
}

