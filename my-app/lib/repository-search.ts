const commonWords = new Set("a an and are by for from how in is me of on or projects show that the to with".split(" "))
const wordPattern = /[\p{L}\p{N}]+/gu

function words(text: string) {
  return (text.toLowerCase().match(wordPattern) ?? [])
}

function matches(term: string, word: string) {
  if (word === term || (term.length >= 3 && word.startsWith(term))) return true
  if (term.length < 4 || Math.abs(term.length - word.length) > 1) return false
  let i = 0
  let j = 0
  while (i < term.length && j < word.length && term[i] === word[j]) {
    i++
    j++
  }
  if (term.length < word.length) return term.slice(i) === word.slice(j + 1)
  if (term.length > word.length) return term.slice(i + 1) === word.slice(j)
  return term.slice(i + 1) === word.slice(j + 1) ||
    (term[i] === word[j + 1] && term[i + 1] === word[j] && term.slice(i + 2) === word.slice(j + 2))
}

export function searchRepository<T extends {
  title: string; type: string; groupTypeLabel?: string | null; keywords?: string[]; abstract?: string | null
}>(projects: T[], query: string, type: string) {
  const phrase = words(query).join(" ")
  const terms = [...new Set(words(query).filter((word) => !commonWords.has(word)))].slice(0, 24)
  const results = projects.filter((project) => !type || project.type === type || project.groupTypeLabel === type).map((project) => {
    const title = words(project.title)
    const keywords = words([project.type, project.groupTypeLabel, ...(project.keywords ?? [])].join(" "))
    const abstract = project.abstract ?? ""
    const abstractWords = words(abstract)
    const titleHits = terms.filter((term) => title.some((word) => matches(term, word))).length
    const indexedWords = [...title, ...keywords, ...abstractWords]
    const matched = terms.filter((term) => indexedWords.some((word) => matches(term, word))).length
    const tier = phrase && title.join(" ") === phrase ? 3 : titleHits ? 2 : matched ? 1 : 0
    const firstMatch = [...abstract.matchAll(wordPattern)].find(([word]) => terms.some((term) => matches(term, word.toLowerCase())))
    const start = firstMatch ? Math.max(0, (firstMatch.index ?? 0) - 45) : 0
    const snippet = firstMatch ? `${start ? "…" : ""}${abstract.slice(start, start + 155)}${abstract.length > start + 155 ? "…" : ""}` : ""
    const excerpt = snippet.split(/([\p{L}\p{N}]+)/gu).filter(Boolean).map((text) => ({
      text, highlight: terms.some((term) => matches(term, text.toLowerCase())),
    }))
    return { project, tier, matched, titleHits, excerpt }
  })
  return results.filter(({ tier }) => !terms.length || tier > 0)
    .sort((a, b) => b.tier - a.tier || b.matched - a.matched || b.titleHits - a.titleHits)
}
