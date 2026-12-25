import { computed } from 'vue'
import { useData } from 'vitepress'

// The current page's language, derived from theme.langMap — the pair
// map the config builds by scanning the source files (the same source
// PairLink uses). On sites with rewrites the map values are served
// paths, so matching goes through theme.sourceMap when the page's
// relativePath is still the source path. Pages with no pair fall back
// to English, the site's default face.
type LangMap = Record<string, { en?: string; ja?: string; it?: string }>

export function usePageLang() {
  const { page, theme } = useData()
  return computed<'en' | 'ja'>(() => {
    const rel = page.value.relativePath
    const t = theme.value as {
      langMap?: LangMap
      sourceMap?: Record<string, string>
    }
    const map = t.langMap ?? {}
    const servedRel = t.sourceMap?.[rel] ?? rel
    for (const langs of Object.values(map)) {
      if (langs.ja === rel || langs.ja === servedRel) return 'ja'
      if (langs.en === rel || langs.en === servedRel) return 'en'
    }
    return 'en'
  })
}
