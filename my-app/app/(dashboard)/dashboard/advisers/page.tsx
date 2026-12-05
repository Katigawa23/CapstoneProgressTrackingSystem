import { redirect } from "next/navigation"

export default async function AdvisersPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId } = await searchParams
  const query = new URLSearchParams({ tab: "adviser" })
  if (typeof projectId === "string" && projectId) query.set("projectId", projectId)
  redirect(`/dashboard/members?${query}`)
}
