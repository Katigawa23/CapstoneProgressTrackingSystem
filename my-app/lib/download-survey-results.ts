import { formatPercentage, type TallyRow } from "./survey-tallies"

export async function downloadSurveyResults(
  title: string,
  responseCount: number,
  groups: { title: string; unit: string; total: number; rows: TallyRow[] }[],
  color: (index: number) => string,
) {
  const canvas = document.createElement("canvas")
  const renderingContext = canvas.getContext("2d")
  if (!renderingContext) throw new Error("Image rendering is unavailable.")
  const context = renderingContext
  const width = 960
  let y = 42
  const operations: (() => void)[] = []

  function write(text: string, x: number, maxWidth: number, size = 16, bold = false, ink = "#172033") {
    const font = `${bold ? 600 : 400} ${size}px system-ui, sans-serif`
    context.font = font
    let line = ""
    function finishLine() {
      const baseline = y
      const content = line
      operations.push(() => {
        context.font = font
        context.fillStyle = ink
        context.fillText(content, x, baseline)
      })
      y += size + 8
      line = ""
    }
    for (const char of text) {
      if (char === "\n" || context.measureText(line + char).width > maxWidth) finishLine()
      if (char !== "\n") line += char
    }
    finishLine()
  }

  write(title || "Survey", 36, 888, 25, true)
  write(`Overall Results · ${responseCount} total submissions`, 36, 888, 16, false, "#475569")

  for (const group of groups) {
    y += 30
    write(group.title, 36, 888, 20, true)
    const positive = group.rows.filter(({ count }) => count > 0)
    if (group.total && positive.length <= 8) {
      const centerY = y + 76
      operations.push(() => {
        let start = -Math.PI / 2
        group.rows.forEach(({ count }, index) => {
          if (!count) return
          const end = start + 2 * Math.PI * count / group.total
          context.beginPath()
          context.arc(width / 2, centerY, 77, start, end)
          context.lineWidth = 22
          context.strokeStyle = color(index)
          context.stroke()
          start = end
        })
        context.font = "600 25px system-ui, sans-serif"
        context.fillStyle = "#172033"
        context.textAlign = "center"
        context.fillText(String(group.total), width / 2, centerY + 8)
        context.textAlign = "left"
      })
      y += 188
    }
    if (!group.rows.length) write("No responses yet", 36, 888)
    else {
      const header = y
      operations.push(() => {
        context.font = "600 16px system-ui, sans-serif"
        context.fillStyle = "#172033"
        context.fillText("Count", 742, header)
        context.fillText("Share", 850, header)
      })
      write("Result", 36, 680, 16, true)
      group.rows.forEach(({ label, count, percent }, index) => {
        const baseline = y
        operations.push(() => {
          context.fillStyle = color(index)
          context.fillRect(36, baseline - 11, 10, 10)
          context.fillStyle = "#172033"
          context.font = "16px system-ui, sans-serif"
          context.fillText(String(count), 742, baseline)
          context.fillText(formatPercentage(percent ?? 0), 850, baseline)
          if (positive.length > 8 && count) {
            context.fillStyle = color(index)
            context.fillRect(56, baseline + 7, (percent ?? 0) * 5, 3)
          }
        })
        write(label, 56, 650)
      })
    }
    write(`Total ${group.unit}: ${group.total}`, 36, 888, 16, true)
  }

  const height = y + 16
  const scale = Math.min(2, 16000 / height, Math.sqrt(24_000_000 / (width * height)))
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  context.scale(scale, scale)
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, width + 1 / scale, height + 1 / scale)
  operations.forEach((draw) => draw())
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
  if (!blob) throw new Error("Could not create the results image.")
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `${title.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 70) || "survey"}-overall-results.png`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
