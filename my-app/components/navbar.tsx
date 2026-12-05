"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { Menu } from "lucide-react"
import clsx from "clsx"

import { Button } from "@/components/ui/button"
import { ThemeSwitch } from "@/components/theme-switch"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import MicrosoftLoginButton from "@/components/microsoft-login-button"
import { AdminLoginForm } from "@/components/admin-login-form"
import { readClientAuthSession } from "@/lib/auth-client"

const navLinks = [
  { name: "Home", href: "/", sectionId: null },
  { name: "Features", href: "/#features", sectionId: "features" },
  { name: "How It Works", href: "/#how-it-works", sectionId: "how-it-works" },
  { name: "About", href: "/#about", sectionId: "about" },
]

export default function Navbar() {
  const pathname = usePathname()
  const router = useRouter()
  const [activeHref, setActiveHref] = useState("/")
  const [isLoginOpen, setIsLoginOpen] = useState(false)
  const [adminLogin, setAdminLogin] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isAuthenticated] = useState(() => !!readClientAuthSession())

  useEffect(() => {
    if (pathname !== "/") {
      return
    }

    const updateActiveLink = () => {
      const headerOffset = 96
      const activationLine = Math.max(
        headerOffset + 24,
        headerOffset + (window.innerHeight - headerOffset) * 0.45
      )
      const pageBottom = window.scrollY + window.innerHeight
      const pageHeight = document.documentElement.scrollHeight
      const sectionLinks = navLinks.filter(
        (link): link is (typeof navLinks)[number] & { sectionId: string } => Boolean(link.sectionId)
      )
      const footer = document.getElementById("site-footer")

      if (pageBottom >= pageHeight - 24) {
        setActiveHref(sectionLinks[sectionLinks.length - 1]?.href ?? "/")
        return
      }

      if (footer && footer.getBoundingClientRect().top <= window.innerHeight - 120) {
        setActiveHref("/#about")
        return
      }

      let nextActiveHref = "/"

      for (const link of sectionLinks) {
        const section = document.getElementById(link.sectionId)
        if (!section) continue

        if (section.getBoundingClientRect().top <= activationLine) {
          nextActiveHref = link.href
        }
      }

      setActiveHref(nextActiveHref)
    }

    updateActiveLink()
    window.addEventListener("scroll", updateActiveLink, { passive: true })
    window.addEventListener("hashchange", updateActiveLink)

    return () => {
      window.removeEventListener("scroll", updateActiveLink)
      window.removeEventListener("hashchange", updateActiveLink)
    }
  }, [pathname])

  const handleLogoClick = (e: React.MouseEvent) => {
    if (pathname === "/") {
      e.preventDefault()
      window.scrollTo({ top: 0, left: 0, behavior: "smooth" })
      window.history.replaceState(null, "", "/")
      setActiveHref("/")
      setIsMenuOpen(false)
      return
    }

    if (isAuthenticated) {
      e.preventDefault()
      router.push("/dashboard/board")
    }
  }

  useEffect(() => {
    const openLoginDialog = () => {
      setIsLoginOpen(true)
    }

    window.addEventListener("open-login-dialog", openLoginDialog)

    return () => {
      window.removeEventListener("open-login-dialog", openLoginDialog)
    }
  }, [])



  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/80 shadow-sm backdrop-blur-md dark:border-[var(--border)] dark:bg-[var(--background)] dark:shadow-none">
      <div className="mx-auto flex h-16 w-full max-w-[92rem] items-center justify-between gap-1 px-2 sm:px-6 xl:px-8">
        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          <Sheet open={isMenuOpen} onOpenChange={setIsMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="size-10 shrink-0 lg:hidden">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Open menu</span>
              </Button>
            </SheetTrigger>

              <SheetContent side="left" className="w-[85vw] max-w-sm overflow-y-auto border-border bg-background p-0">
              <SheetHeader className="border-b border-border px-5 py-5 text-left">
                <SheetTitle className="flex items-center gap-3 font-display text-xl">
                  <span>
                    <span style={{ color: "var(--logo-track)" }}>Track</span>
                    <span style={{ color: "var(--logo-sphere)" }}>Sphere</span>
                  </span>
                </SheetTitle>
              </SheetHeader>

              <div className="flex flex-col gap-2 px-4 py-4">
                {navLinks.map((link) => {
                  const isActive = pathname === "/" && activeHref === link.href

                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      onClick={() => {
                        setActiveHref(link.href)
                        setIsMenuOpen(false)
                      }}
                      className={clsx(
                        "rounded-xl px-4 py-3 text-sm font-medium transition-all duration-200",
                        "hover:bg-primary/10 hover:text-primary",
                        isActive && "bg-primary/15 text-primary"
                      )}
                    >
                      {link.name}
                    </Link>
                  )
                })}

                <div className="mt-2 flex items-center justify-between rounded-xl border border-border bg-muted/30 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-foreground">Theme</p>                   
                  </div>
                  <ThemeSwitch iconOnly />
                </div>
              </div>

            </SheetContent>
          </Sheet>

          <Link
            href="/"
            onClick={handleLogoClick}
            className="flex items-center font-display text-lg font-extrabold tracking-tight sm:text-2xl"
          >
            <span>
              <span style={{ color: "var(--logo-track)" }}>Track</span>
              <span style={{ color: "var(--logo-sphere)" }}>Sphere</span>
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 lg:gap-4">
          <nav className="hidden items-center gap-2 text-sm font-medium lg:flex xl:gap-3 xl:text-base">
            {navLinks.map((link) => {
              const isActive = pathname === "/" && activeHref === link.href

              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setActiveHref(link.href)}
                  className={clsx(
                    "rounded-lg px-3 py-2 transition-all duration-200 xl:px-4",
                    "hover:bg-primary/10 hover:text-primary",
                    isActive && "bg-primary/15 text-primary"
                  )}
                >
                  {link.name}
                </Link>
              )
            })}
          </nav>

          <Dialog open={isLoginOpen} onOpenChange={(open) => {
            setIsLoginOpen(open)
            if (!open) setAdminLogin(false)
          }}>
            <DialogTrigger asChild>
              <Button
                style={{
                  backgroundColor: "var(--brand-primary-fixed)",
                  color: "var(--brand-primary-fixed-foreground)",
                }}
                className="px-4 text-sm font-semibold transition-all duration-200 hover:scale-105 hover:opacity-90 hover:shadow-md sm:px-5 sm:text-base"
              >
                Login
              </Button>
            </DialogTrigger>

            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="font-display text-2xl tracking-tight">{adminLogin ? "Admin Login" : "Login"}</DialogTitle>
                <DialogDescription className="sr-only">
                  {adminLogin ? "Enter your admin username and password." : "Choose how to sign in to TrackSphere."}
                </DialogDescription>
              </DialogHeader>

              {adminLogin ? <AdminLoginForm /> : <div className="mt-4 flex flex-col gap-3">
                <MicrosoftLoginButton
                  onSuccess={() => setIsLoginOpen(false)}
                />

                <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  <span>Or</span>
                  <span className="h-px flex-1 bg-border" />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="w-full font-semibold"
                  onClick={() => setAdminLogin(true)}
                >
                  Admin Login
                </Button>

                <Button
                  variant="outline"
                  className="w-full font-semibold"
                  type="button"
                  onClick={() => {
                    setIsLoginOpen(false)
                    window.location.assign("/api/auth/tester/coordinator?redirect=/coordinator")
                  }}
                >
                  Coordinator Login
                </Button>

                <Button
                  variant="outline"
                  className="w-full font-semibold"
                  onClick={() => {
                    setIsLoginOpen(false)
                    window.location.assign("/api/auth/tester/faculty?redirect=/dashboard")
                  }}
                >
                  Adviser Tester
                </Button>
              </div>}
            </DialogContent>
          </Dialog>

          <div className="hidden lg:block">
            <ThemeSwitch iconOnly />
          </div>
        </div>
      </div>
    </header>
  )
}
