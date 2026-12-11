"use client"

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { availableProjectTypes, readAdminProjectFilters, type AdminProjectProgram } from "@/lib/admin-project-filters"

export type AdminProjectFilters = {
  programs: AdminProjectProgram[]
  programId: string
  type: string
  ids: string[] | null
}

const storageKey = "tracksphere:admin-project-filters"

export function useAdminProjectFilters(initial?: AdminProjectFilters) {
  const params = useSearchParams()
  const { programId, type } = initial ? readAdminProjectFilters(new URLSearchParams(params), initial.programs) : { programId: "", type: "" }
  const key = `${programId}/${type}`
  const [result, setResult] = useState({ key: `${initial?.programId ?? ""}/${initial?.type ?? ""}`, ids: initial?.ids ?? null })
  const [failedKey, setFailedKey] = useState("")
  const viewAll = Boolean(initial && params.get("view") === "all")

  useEffect(() => {
    if (!initial) return
    if (params.has("program") || params.has("type")) {
      sessionStorage.setItem(storageKey, new URLSearchParams({ program: programId, type }).toString())
      return
    }
    const saved = sessionStorage.getItem(storageKey)
    if (!saved) return
    const restored = readAdminProjectFilters(new URLSearchParams(saved), initial.programs)
    const url = new URL(window.location.href)
    if (restored.programId) url.searchParams.set("program", restored.programId)
    if (restored.type) url.searchParams.set("type", restored.type)
    if (restored.programId || restored.type) window.history.replaceState(null, "", url)
  }, [initial, params, programId, type])

  useEffect(() => {
    if (!initial || key === result.key || (!programId && !type)) return
    const controller = new AbortController()
    const query = new URLSearchParams({ program: programId, type })
    void fetch(`/api/projects/admin-filter?${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Project filters could not be loaded.")
        const ids: string[] | null = await response.json()
        if (!controller.signal.aborted) setResult({ key, ids })
      })
      .catch(() => { if (!controller.signal.aborted) setFailedKey(key) })
    return () => controller.abort()
  }, [initial, key, programId, result.key, type])

  function select(nextProgram: string, nextType: string) {
    if (!initial) return
    setFailedKey("")
    const url = new URL(window.location.href)
    const query = new URLSearchParams()
    if (nextProgram) query.set("program", nextProgram)
    if (availableProjectTypes(initial.programs, nextProgram).has(nextType)) query.set("type", nextType)
    for (const key of ["program", "type"]) {
      const value = query.get(key)
      if (value) url.searchParams.set(key, value)
      else url.searchParams.delete(key)
    }
    sessionStorage.setItem(storageKey, query.toString())
    window.history.replaceState(null, "", url)
  }

  const alternateView = new URLSearchParams(params)
  if (viewAll) alternateView.delete("view")
  else alternateView.set("view", "all")
  return {
    programId, type, viewAll, select,
    alternateHref: alternateView.size ? `/dashboard?${alternateView}` : "/dashboard",
    types: availableProjectTypes(initial?.programs ?? [], programId),
    ids: key === result.key ? result.ids : null,
    pending: Boolean((programId || type) && key !== result.key && failedKey !== key),
    failed: failedKey === key && key !== result.key,
  }
}
