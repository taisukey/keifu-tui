import { defineConfig } from 'vitepress'
import { readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// keifu-tui Pages, built with VitePress (migration branch).
// Language scheme: filename pairs, no locale routing —
// sample-camp-gear.md -> sample-camp-gear.html (JA),
// sample-camp-gear.en.md -> sample-camp-gear.en.html (EN),
// so every URL stays exactly as it was before the migration.

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// The repo's docs/ documents sit at the root of this VitePress
// tree (the tree root is docs/ itself); rewrites keep their pages
// at the long-standing /docs/ URLs without moving the sources.
const REWRITES: Record<string, string> = {
  'architecture-spec.md': 'docs/architecture-spec.md',
  'measured.md': 'docs/measured.md',
  'missing.md': 'docs/missing.md',
  'architecture-spec.ja.md': 'docs/architecture-spec.ja.md',
  'measured.ja.md': 'docs/measured.ja.md',
  'missing.ja.md': 'docs/missing.ja.md'
}
const servedPath = (rel: string) => REWRITES[rel] ?? rel

// --- language pair map ---------------------------------------------------
// A page's language is derived from the actual set of source files,
// never from the filename alone: in this site's pairs the bare stem
// is Japanese and its ".en" sibling is English. A bare file with no
// pair is English, except the pages listed in LANG_OVERRIDE, which
// exist in Japanese only (the two study notes). Values in the map
// are served paths (rewrites applied), so
// PairLink links and sidebar keys use the URLs the pages are
// actually on. PairLink reads this map to offer only the languages
// a page exists in.
const EXCLUDED_DIRS = new Set(['public', '.vitepress', 'node_modules'])
const LANG_OVERRIDE: Record<string, 'en' | 'ja'> = {
  'study/ink-preview': 'ja',
  'study/tui-experimental-concept': 'ja'
}

function scanMarkdown(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (EXCLUDED_DIRS.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) scanMarkdown(full, out)
    else if (name.endsWith('.md'))
      out.push(relative(srcDir, full).split('\\').join('/'))
  }
  return out
}

type LangMap = Record<string, { en?: string; ja?: string }>
const langMap: LangMap = {}
const bareFiles: string[] = []
for (const rel of scanMarkdown(srcDir)) {
  const suffixed = rel.match(/^(.*)\.(ja|en)\.md$/)
  if (suffixed) {
    ;(langMap[suffixed[1]] ??= {})[suffixed[2] as 'en' | 'ja'] =
      servedPath(rel)
  } else {
    bareFiles.push(rel)
  }
}
for (const rel of bareFiles) {
  const stem = rel.replace(/\.md$/, '')
  const entry = (langMap[stem] ??= {})
  // A bare file next to a ".en" sibling is the Japanese page; a bare
  // file with no pair takes LANG_OVERRIDE, else English.
  if (entry.en && !entry.ja) entry.ja = servedPath(rel)
  else if (!entry.en && !entry.ja) {
    entry[LANG_OVERRIDE[stem] ?? 'en'] = servedPath(rel)
  } else if (!entry.en) {
    entry.en = servedPath(rel)
  }
}
// The entrance exception: index.md (EN) and README.ja.md (JA) are one
// pair across two stems. Fold them into a single entry so the switcher
// offers both on both pages; the sidebar keys below are generated from
// the entry's values, so both URLs still resolve to their sidebars.
if (langMap['index']?.en && langMap['README']?.ja) {
  langMap['index'].ja = langMap['README'].ja
  delete langMap['README']
}

// PairLink matches page.relativePath (a source path) against the map's
// served paths; this source -> served table bridges the rewritten docs.
const sourceMap: Record<string, string> = { ...REWRITES }

// --- per-language sidebars -----------------------------------------------
// The same sections and items as the old single sidebar, split by
// language: a page lists only pages of its own language. Until
// 2026-12-26 the two study notes were Japanese-only and the docs
// under /docs/ English-only; both now exist in both languages and
// both sidebars list the full set.
// VitePress resolves the multi-sidebar object by '/'-segment count and,
// among keys of equal length, in config order (first prefix match wins),
// so keys are emitted longest-first within each segment group: suffixed
// keys ('/sample-camp-gear.en') precede the bare stem keys they would
// also prefix-match.
const sidebarEn = [
  {
    text: 'keifu-tui',
    items: [
      { text: 'Top — README', link: '/' },
      { text: 'Camp-gear sample', link: '/sample-camp-gear.en' },
      { text: 'Meeting-ledger sample', link: '/sample-meeting.en' }
    ]
  },
  {
    text: 'Docs',
    items: [
      { text: 'Missing quantities', link: '/docs/missing' },
      { text: 'Architecture spec', link: '/docs/architecture-spec' },
      { text: 'Measured', link: '/docs/measured' },
      { text: 'Decision: TUI renderer', link: '/DECISION-tui-renderer' },
      { text: 'Changelog', link: '/CHANGELOG' },
      { text: 'Security', link: '/SECURITY' },
      { text: 'SKILL', link: '/skills/keifu-tui/SKILL' },
      { text: 'Study: Ink preview', link: '/study/ink-preview.en' },
      { text: 'Study: TUI experimental concept', link: '/study/tui-experimental-concept.en' }
    ]
  }
]
const sidebarJa = [
  {
    text: 'keifu-tui',
    items: [
      { text: '日本語 README', link: '/README.ja' },
      { text: 'キャンプ道具の見本', link: '/sample-camp-gear' },
      { text: '会議台帳の見本', link: '/sample-meeting' }
    ]
  },
  {
    text: 'ドキュメント',
    items: [
      { text: '欠けの個数', link: '/docs/missing.ja' },
      { text: '設計仕様', link: '/docs/architecture-spec.ja' },
      { text: '実測', link: '/docs/measured.ja' },
      { text: '決定：TUI レンダラー', link: '/DECISION-tui-renderer.ja' },
      { text: '変更履歴', link: '/CHANGELOG.ja' },
      { text: 'セキュリティ', link: '/SECURITY.ja' },
      { text: 'SKILL', link: '/skills/keifu-tui/SKILL.ja' },
      { text: '予習：Ink', link: '/study/ink-preview' },
      { text: '構想：TUI experimental', link: '/study/tui-experimental-concept' }
    ]
  }
]

const sidebarByKey: Record<string, typeof sidebarEn> = {}
{
  const entries: [string, typeof sidebarEn][] = []
  for (const langs of Object.values(langMap)) {
    if (langs.en) entries.push(['/' + langs.en.replace(/\.md$/, ''), sidebarEn])
    if (langs.ja) entries.push(['/' + langs.ja.replace(/\.md$/, ''), sidebarJa])
  }
  // The entrance's route is '/', which no stem key prefix-matches; the
  // bare '/' key is its catch-all and sorts last (fewest segments).
  entries.push(['/', sidebarEn])
  entries.sort((a, b) => {
    const seg = b[0].split('/').length - a[0].split('/').length
    return seg !== 0 ? seg : b[0].length - a[0].length
  })
  for (const [key, sidebar] of entries) sidebarByKey[key] = sidebar
}

// --- per-page <html lang> -------------------------------------------------
// The generated <html lang> must match each page's real language.
// VitePress stamps the SSR shell with the site-wide lang and
// transformPageData cannot reach that attribute without locale
// routing, so transformHtml rewrites it per page at build time,
// resolving the language from the same pair map, through the same
// rewrite table PairLink and LangNavLink consult via sourceMap.
function pageLang(relativePath: string): 'en' | 'ja' | undefined {
  const served = servedPath(relativePath)
  for (const langs of Object.values(langMap)) {
    if (langs.en === served) return 'en'
    if (langs.ja === served) return 'ja'
  }
  return undefined
}

export default defineConfig({

  // Replace the default theme's sidebar with a copy whose
  // visually-hidden aria label follows the page language
  // (see theme/VPSidebar.vue and theme/page-lang.ts).
  vite: {
    resolve: {
      alias: [
        {
          find: /^.*\/VPSidebar\.vue$/,
          replacement: fileURLToPath(
            new URL('./theme/VPSidebar.vue', import.meta.url)
          )
        }
      ]
    }
  },
  base: '/keifu-tui/',
  title: 'keifu-tui',
  description: 'The terminal layer for keifu.',
  // Markdown under public/ is verbatim cargo (it preserves the .md
  // URLs), never a page source.
  srcExclude: ['public/**/*.md'],
  rewrites: REWRITES,
  transformHtml(code, _id, ctx) {
    const lang = pageLang(ctx.pageData.relativePath)
    if (lang) return code.replace('<html lang="en-US"', `<html lang="${lang}"`)
  },
  head: [
    ['link', { rel: 'icon', href: '/keifu-tui/docs/logo-light.svg' }],
    // Cloudflare Web Analytics: the family shares one beacon
    // (same token as the portal entrance, taisukey.github.io).
    [
      'script',
      {
        type: 'module',
        src: 'https://static.cloudflareinsights.com/beacon.min.js',
        'data-cf-beacon': '{"token": "19c172fd8ada47ccb23fe0aa09e2aa4d"}'
      }
    ]
  ],
  themeConfig: {
    logo: { light: '/docs/logo-light.svg', dark: '/docs/logo-dark.svg' },
    search: { provider: 'local' },
    // Custom fields: the language pair map and the source -> served
    // path table, built above and read by PairLink.
    langMap,
    sourceMap,
    // The two sample items go through the LangNavLink component so
    // their label and target follow the current page's language
    // (English pages get the .en samples, Japanese pages the bare
    // ones); Home and studiotico.com are language-neutral externals.
    nav: [
      { text: 'Home', link: 'https://taisukey.github.io/' },
      {
        component: 'LangNavLink',
        props: {
          enText: 'Camp-gear sample',
          jaText: 'キャンプ道具の見本',
          enLink: '/sample-camp-gear.en',
          jaLink: '/sample-camp-gear'
        }
      },
      {
        component: 'LangNavLink',
        props: {
          enText: 'Meeting-ledger sample',
          jaText: '会議の見本',
          enLink: '/sample-meeting.en',
          jaLink: '/sample-meeting'
        }
      },
      { text: 'studiotico.com', link: 'https://studiotico.com' }
    ],
    sidebar: sidebarByKey
  }
})
