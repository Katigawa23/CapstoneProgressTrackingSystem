"use client"

import { useEffect, useState, type ReactNode } from "react"

export function DelayedLoading({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 180)
    return () => window.clearTimeout(timer)
  }, [])

  return visible ? children : null
}
