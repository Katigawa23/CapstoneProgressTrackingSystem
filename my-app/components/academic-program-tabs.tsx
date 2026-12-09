"use client"

import { useCallback, useId, useLayoutEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { Button } from "@/components/ui/button"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
}

export function AcademicProgramTabs({ programs, selected, onSelect }: {
  programs: readonly string[]
  selected: string
  onSelect: (program: string) => void
}) {
  const id = useId()
  const container = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [position, setPosition] = useState({ left: false, right: false, step: 0 })

  const measure = useCallback(() => {
    const outer = container.current
    const scroller = viewport.current
    const list = scroller?.firstElementChild
    if (!outer || !scroller || !list) return

    setOverflow(list.scrollWidth > outer.clientWidth)
    const width = scroller.clientWidth
    const total = scroller.scrollWidth
    if (!total) return
    const max = Math.max(0, total - width)
    // Safari can report positions outside the range while the scroll view bounces.
    const offset = Math.min(max, Math.max(0, scroller.scrollLeft))
    const left = offset > 1
    const right = max - offset > 1
    const tabs = Array.from(list.children)
    let step = left && !right ? Math.max(0, tabs.length - 1) : 0
    if (left && right) {
      const center = scroller.getBoundingClientRect().left + width / 2
      let nearest = Infinity
      tabs.forEach((tab, index) => {
        const bounds = tab.getBoundingClientRect()
        const distance = Math.abs(bounds.left + bounds.width / 2 - center)
        if (distance < nearest) {
          nearest = distance
          step = index
        }
      })
    }
    const next = { left, right, step }
    setPosition((current) => current.left === next.left && current.right === next.right &&
      current.step === next.step ? current : next)
  }, [])

  useLayoutEffect(() => {
    const outer = container.current
    const scroller = viewport.current
    const list = scroller?.firstElementChild
    if (!outer || !scroller || !list) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    observer.observe(scroller)
    observer.observe(list)
    return () => observer.disconnect()
  }, [measure])

  const revealSelected = useCallback(() => {
    const scroller = viewport.current
    const active = scroller?.querySelector('[role="tab"][aria-selected="true"]')
    if (!scroller || !active || !overflow) return
    const visible = scroller.getBoundingClientRect()
    const tab = active.getBoundingClientRect()
    const offset = tab.width >= visible.width
      ? tab.left - visible.left
      : tab.left + tab.width / 2 - (visible.left + visible.width / 2)
    if (Math.abs(offset) > 1) scroller.scrollBy({ left: offset, behavior: scrollBehavior() })
  }, [overflow])

  useLayoutEffect(() => {
    revealSelected()
  }, [selected, revealSelected])

  function scrollTabs(direction: -1 | 1) {
    const scroller = viewport.current
    if (scroller) scroller.scrollBy({ left: direction * scroller.clientWidth * 0.8, behavior: scrollBehavior() })
  }

  return (
    <div ref={container} className="mt-3 w-full min-w-0 max-w-full">
      <div className="flex min-w-0 items-start">
        {overflow && (
          <Button type="button" size="icon-sm" variant="ghost"
            className={position.left ? "h-9 shrink-0" : "invisible h-9 shrink-0"}
            aria-label="Scroll programs left" aria-controls={id} onClick={() => scrollTabs(-1)}>
            <ChevronLeft aria-hidden="true" />
          </Button>
        )}
        <div className="relative min-w-0 flex-1">
          <div ref={viewport} id={id} onScroll={measure}
            className="snap-x snap-proximity overflow-x-auto overscroll-x-contain pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <TabsList variant="line" aria-label="Assigned programs" aria-describedby={overflow ? `${id}-hint` : undefined} className="w-max shrink-0">
              {programs.map((program) => (
                <TabsTrigger key={program} value={program} className="shrink-0 snap-center whitespace-nowrap">{program}</TabsTrigger>
              ))}
            </TabsList>
          </div>
          {overflow && position.left && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-linear-to-r from-background/85 to-transparent" />}
          {overflow && position.right && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-3 bg-linear-to-l from-background/85 to-transparent" />}
        </div>
        {overflow && (
          <Button type="button" size="icon-sm" variant="ghost"
            className={position.right ? "h-9 shrink-0" : "invisible h-9 shrink-0"}
            aria-label="Scroll programs right" aria-controls={id} onClick={() => scrollTabs(1)}>
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </div>
      {overflow && (
        <div className="mt-1 flex flex-col items-center text-center">
          <div role="group" aria-label="Jump to program" className="flex w-full max-w-72 justify-center">
            {programs.map((program, index) => (
              <button key={program} type="button" aria-label={`Select ${program}`} aria-pressed={selected === program}
                title={program} className="group flex h-7 min-w-0 max-w-8 flex-1 cursor-pointer items-center rounded px-0.5 focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => selected === program ? revealSelected() : onSelect(program)}>
                <span aria-hidden="true" className={`h-1 w-full rounded-full ${position.step === index
                  ? "bg-[var(--brand-primary-fixed)]"
                  : "bg-muted-foreground/30 group-hover:bg-muted-foreground/60"}`} />
              </button>
            ))}
          </div>
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">Swipe horizontally to view more programs</p>
        </div>
      )}
    </div>
  )
}
