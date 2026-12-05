import type { Metadata } from "next"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { AdminRecoveryForm } from "./reset-form"

export const metadata: Metadata = {
  title: "Admin account recovery",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
}

export default async function AdminRecoveryPage({ searchParams }: {
  searchParams: Promise<{ mode?: string; status?: string }>
}) {
  const { mode, status } = await searchParams
  const verified = status === "verified"
  const reset = status === "reset"

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
        <h1 className="font-display text-xl font-semibold">
          {mode === "verify" || verified ? "Verify recovery email" : "Reset admin password"}
        </h1>
        {verified || reset ? (
          <>
            <p role="status" className="text-sm">{verified ? "Your recovery email is verified." : "Password updated. Sign in again with your new password."}</p>
            <Button asChild variant="outline"><Link href="/">Back to home</Link></Button>
          </>
        ) : mode === "verify" || mode === "reset" ? <AdminRecoveryForm mode={mode} /> : (
          <>
            <p role="alert" className="text-sm text-destructive">This link is invalid, expired, or already used.</p>
            <Button asChild variant="outline"><Link href="/">Back to home</Link></Button>
          </>
        )}
      </section>
    </main>
  )
}
