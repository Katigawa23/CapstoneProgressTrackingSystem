import { revalidateTag } from "next/cache"
import { NextResponse } from "next/server"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { MAX_FINAL_PDF_BYTES } from "@/lib/final-materials"
import {
  completeFinalProject, FinalMaterialsError, readFinalPaper, reviewFinalMaterials, submitFinalMaterials,
} from "@/lib/server-final-materials"

type Context = { params: Promise<{ id: string }> }
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const privateHeaders = { "Cache-Control": "private, no-store" }

export async function GET(_request: Request, context: Context) {
  const user = await readAuthenticatedUser()
  if (!user) return NextResponse.json({ error: "Sign in to view the paper." }, { status: 401, headers: privateHeaders })
  const { id } = await context.params
  try {
    const pdf = uuid.test(id) ? await readFinalPaper(id, user) : null
    if (!pdf) return NextResponse.json({ error: "Paper unavailable." }, { status: 404, headers: privateHeaders })
    return new Response(new Uint8Array(pdf), { headers: {
      ...privateHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="final-paper.pdf"',
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    } })
  } catch (error) {
    console.error("Could not open final paper", error)
    return NextResponse.json({ error: "Could not open the final paper." }, { status: 500, headers: privateHeaders })
  }
}

export async function POST(request: Request, context: Context) {
  const fetchSite = request.headers.get("sec-fetch-site")
  const origin = request.headers.get("origin")
  if (!origin || (fetchSite ? fetchSite !== "same-origin" : origin !== new URL(request.url).origin)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: privateHeaders })
  }
  const user = await readAuthenticatedUser()
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401, headers: privateHeaders })
  const { id } = await context.params
  if (!uuid.test(id)) return NextResponse.json({ error: "Group unavailable." }, { status: 404, headers: privateHeaders })
  try {
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (Number(request.headers.get("content-length")) > MAX_FINAL_PDF_BYTES + 16 * 1024) {
        throw new FinalMaterialsError("The PDF must be 4 MB or smaller.", 413)
      }
      const form = await request.formData().catch(() => null)
      if (!form) throw new FinalMaterialsError("Could not read the uploaded materials.")
      await submitFinalMaterials(id, user, form)
    } else {
      const body = await request.json().catch(() => null)
      if (!body || typeof body !== "object") throw new FinalMaterialsError("Invalid request.")
      if (body.action === "complete") await completeFinalProject(id, user)
      else await reviewFinalMaterials(id, user, body)
      if (body.action === "complete" || body.action === "publish") revalidateTag("projects", { expire: 0 })
    }
    return NextResponse.json({ ok: true }, { headers: privateHeaders })
  } catch (error) {
    if (error instanceof FinalMaterialsError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: privateHeaders })
    }
    console.error("Could not update final materials", error)
    return NextResponse.json({ error: "Could not save the final materials. Please try again." }, { status: 500, headers: privateHeaders })
  }
}
