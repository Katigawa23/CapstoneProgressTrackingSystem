export function duplicateGroupTypeRows(options: readonly { label: string }[]) {
  const keys = options.map(({ label }) => label.trim().toLowerCase())
  const duplicateKeys = new Set(keys.filter((key, index) => key && keys.indexOf(key) !== index))
  return new Set(keys.flatMap((key, index) => duplicateKeys.has(key) ? [index] : []))
}
