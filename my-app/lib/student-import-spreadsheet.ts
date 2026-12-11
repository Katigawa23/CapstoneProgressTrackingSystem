import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { studentFileBytes, studentFileMaxMb, studentImportLimit, type StudentImportRow } from "@/lib/student-email-import"

type SheetRow = { row: number; cells: string[] }
const header = "Microsoft Email"

function parseCsv(text: string): SheetRow[] {
  const rows: SheetRow[] = []
  let cells: string[] = []
  let field = ""
  let quoted = false
  let closed = false
  let line = 1
  let row = 1
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quoted && char === '"' && text[index + 1] === '"') {
      field += '"'
      index++
    } else if (quoted && char === '"') {
      quoted = false
      closed = true
    } else if (quoted) {
      field += char
      if (char === "\n" || (char === "\r" && text[index + 1] !== "\n")) line++
    } else if (char === "," || char === "\n" || char === "\r") {
      cells.push(field)
      field = ""
      closed = false
      if (char !== ",") {
        rows.push({ row, cells })
        cells = []
        if (char === "\r" && text[index + 1] === "\n") index++
        row = ++line
      }
    } else if (char === '"' && !field.trim() && !closed) {
      field = ""
      quoted = true
    } else if (closed && (char === " " || char === "\t")) {
      continue
    } else {
      if (closed || char === '"') throw new Error(`Invalid CSV quoting on row ${row}.`)
      field += char
    }
  }
  if (quoted) throw new Error(`Unclosed CSV field on row ${row}.`)
  rows.push({ row, cells: [...cells, field] })
  return rows
}

function parseWorkbook(data: Uint8Array): SheetRow[] {
  let size = 0
  const files = unzipSync(data, { filter({ name, originalSize }) {
    if (!/^xl\/.*\.(xml|rels)$/i.test(name)) return false
    size += originalSize
    if (size > 2 * studentFileBytes) throw new Error("This workbook is too large after unpacking.")
    return true
  } })
  function xml(path: string) {
    const bytes = files[path]
    if (!bytes) throw new Error("This file is missing required Excel workbook data.")
    const content = strFromU8(bytes)
    if (/<!DOCTYPE/i.test(content)) throw new Error("Unsupported Excel workbook.")
    const doc = new DOMParser().parseFromString(content, "application/xml")
    if (doc.getElementsByTagName("parsererror").length) throw new Error("This workbook contains invalid XML.")
    return doc
  }
  const sheet = xml("xl/workbook.xml").getElementsByTagNameNS("*", "sheet")[0]
  const relationId = sheet?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id")
    ?? sheet?.getAttribute("r:id")
  const relationships = Array.from(xml("xl/_rels/workbook.xml.rels").getElementsByTagNameNS("*", "Relationship"))
  const relation = relationships.find((item) => item.getAttribute("Id") === relationId)
  const target = relation?.getAttribute("Target")
  if (!target || relation?.getAttribute("TargetMode") === "External") throw new Error("This workbook has no readable first worksheet.")
  const sheetPath = new URL(target, "https://workbook.invalid/xl/workbook.xml").pathname.slice(1)
  const sharedRelation = relationships.find((item) => item.getAttribute("Type")?.endsWith("/sharedStrings"))
  const sharedTarget = sharedRelation?.getAttribute("Target")
  const sharedPath = sharedTarget ? new URL(sharedTarget, "https://workbook.invalid/xl/workbook.xml").pathname.slice(1) : "xl/sharedStrings.xml"
  const text = (element: Element) => Array.from(element.getElementsByTagNameNS("*", "t")).map((node) => node.textContent ?? "").join("")
  const shared = files[sharedPath] ? Array.from(xml(sharedPath).getElementsByTagNameNS("*", "si"), text) : []
  return Array.from(xml(sheetPath).getElementsByTagNameNS("*", "row"), (node, index) => {
    const cells: string[] = []
    let column = 0
    for (const cell of Array.from(node.getElementsByTagNameNS("*", "c"))) {
      const address = cell.getAttribute("r")?.match(/^([A-Z]+)\d+$/)
      if (address) column = [...address[1]].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1
      if (column > 16_383) throw new Error("This workbook contains an invalid column.")
      const raw = cell.getElementsByTagNameNS("*", "v")[0]?.textContent ?? ""
      const type = cell.getAttribute("t")
      cells[column++] = cell.getElementsByTagNameNS("*", "f").length ? "(formula)" :
        type === "s" ? shared[Number(raw)] ?? "" : type === "inlineStr" ? text(cell) : raw
    }
    return { row: Number(node.getAttribute("r")) || index + 1, cells }
  })
}

export async function readStudentImportFile(file: File): Promise<StudentImportRow[]> {
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error("Choose an .xlsx or .csv file.")
  if (!file.size || file.size > studentFileBytes) throw new Error(`Choose a file between 1 byte and ${studentFileMaxMb} MB.`)
  let sheet: SheetRow[]
  if (/\.xlsx$/i.test(file.name)) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("The selected file is not an Excel workbook.")
    sheet = parseWorkbook(bytes)
  } else {
    const text = await file.text()
    if (text.includes("\0")) throw new Error("The selected file is not a text CSV.")
    sheet = parseCsv(text.replace(/^\uFEFF/, ""))
  }
  const nonempty = sheet.filter(({ cells }) => cells.some((cell) => cell?.trim()))
  const column = nonempty[0]?.cells.findIndex((cell) => cell?.trim().toLowerCase() === header.toLowerCase()) ?? -1
  if (column < 0) throw new Error("The first non-empty row must include a Microsoft Email column.")
  const rows = nonempty.slice(1).map(({ row, cells }) => ({ row, email: (cells[column] ?? "").trim().slice(0, 255) }))
  if (!rows.length) throw new Error("The file contains no student rows.")
  if (rows.length > studentImportLimit) throw new Error(`Import up to ${studentImportLimit} student rows at a time.`)
  return rows
}

export function createStudentExcelTemplate() {
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  const packageNs = "http://schemas.openxmlformats.org/package/2006"
  const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
  const rows = [header, "sample.student.000001@alabang.sti.edu.ph", "sample.student.000002@alabang.sti.edu.ph"]
  return zipSync({
    "[Content_Types].xml": strToU8(`<Types xmlns="${packageNs}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    "_rels/.rels": strToU8(`<Relationships xmlns="${packageNs}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<workbook xmlns="${spreadsheet}" xmlns:r="${office}"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="${packageNs}/relationships"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet xmlns="${spreadsheet}"><sheetData>${rows.map((value, index) => `<row r="${index + 1}"><c r="A${index + 1}" t="inlineStr"><is><t>${value}</t></is></c></row>`).join("")}</sheetData></worksheet>`),
  })
}
