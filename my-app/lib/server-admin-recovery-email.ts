import { createTrackSphereMailTransport, getTaskEmailConfiguration } from "@/lib/server-notification-email"

export function normalizeRecoveryEmail(value: FormDataEntryValue | null) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : ""
  return email.length <= 254 && /^[^\s@<>,;:"()\\]+@[^\s@<>,;:"()\\]+\.[^\s@<>,;:"()\\]+$/.test(email) ? email : null
}

export function getAdminRecoveryMailConfiguration() {
  const config = getTaskEmailConfiguration()
  if (config.missing.length) throw new Error("Recovery email is unavailable.")
  const origin = new URL(config.appUrl)
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password ||
      (process.env.NODE_ENV === "production" && origin.protocol !== "https:")) {
    throw new Error("Recovery email is unavailable.")
  }
  return { ...config, origin: origin.origin }
}

export async function sendAdminRecoveryEmail(config: ReturnType<typeof getAdminRecoveryMailConfiguration>,
  email: string, token: string, mode: "verify" | "reset") {
  const link = new URL("/admin-recovery", config.origin)
  link.searchParams.set("mode", mode)
  link.hash = token
  const subject = mode === "verify" ? "Verify your recovery email" : "Reset your admin password"
  const transport = createTrackSphereMailTransport(config)
  const receipt = await transport.sendMail({
    from: { name: "TrackSphere", address: config.user },
    to: { address: email, name: "" },
    subject: `[TrackSphere] ${subject}`,
    text: `${subject}\n\n${link.href}\n\nThis link expires in 30 minutes and can be used once. If you did not request this, you can ignore this message.`,
  })
  if (!receipt.accepted.length) throw new Error("Recovery email delivery failed.")
}
