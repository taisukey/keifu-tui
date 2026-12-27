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
// The sidebar is the family's book tree (the Rex-docs shape): a Portal
// link at the very top (the cover), then one chapter per tool in
// family order — keifu · ohgi · holon · keifu-3d · keifu-tui ·
// keifu-balloon · chatmap. The Portal link is rendered by the theme's
// sidebar-nav-before slot (see theme/index.ts), not by an item in
// this data: a linked item here would enter VitePress's flat prev/next
// list and surface as a new-tab "next" pager on every page the
// sidebar does not list. The keifu-tui chapter is expanded and holds this
// site's own sections and their pages exactly as before, nested one
// level in; each sibling chapter is collapsed and lists only that
// tool's principal pages (its guide and headline samples, in the
// labels its own sidebar uses), at the version in this sidebar's
// language where one exists.
// Family links carry target: '_self' on the item itself: VPLink honours
// an item's own target over its external-link default, so moving
// between chapters stays in the same tab with no theme override.
const FAM = 'https://taisukey.github.io'
const famPage = (text: string, path: string) => ({
  text,
  link: FAM + path,
  target: '_self'
})
const famChapter = (
  text: string,
  path: string,
  items: ReturnType<typeof famPage>[]
) => ({
  text,
  link: FAM + path,
  target: '_self',
  collapsed: true,
  items
})
const sidebarEn = [
  famChapter('keifu', '/keifu/', [
    famPage('Guide', '/keifu/guide.html'),
    famPage('Grammar', '/keifu/grammar.html'),
    famPage('Converters', '/keifu/converters.html'),
    famPage('Performance', '/keifu/performance.en.html'),
    famPage('Samples', '/keifu/samples.en.html')
  ]),
  famChapter('ohgi', '/ohgi/', [
    famPage('Demo', '/ohgi/demo.en.html'),
    famPage('Showcase', '/ohgi/sample-showcase.en.html'),
    famPage('Meeting sample', '/ohgi/sample-meeting.en.html'),
    famPage('Gauge sample', '/ohgi/sample-gauge.en.html'),
    famPage('Missing values', '/ohgi/docs/missing.en.html')
  ]),
  famChapter('holon', '/holon/', [
    famPage('Demo', '/holon/demo.en.html'),
    famPage('Photo demo', '/holon/demo-photo.en.html'),
    famPage('Meeting sample', '/holon/sample-meeting.en.html'),
    famPage('Fridge sample', '/holon/sample-fridge.en.html'),
    famPage('CSV format', '/holon/docs/csv-format.html'),
    famPage('Measured, not promised', '/holon/docs/measured.html')
  ]),
  famChapter('keifu-3d', '/keifu-3d/index.en.html', [
    famPage('Viewer', '/keifu-3d/proto3d2.en.html'),
    famPage('README', '/keifu-3d/README.html'),
    famPage('SKILL', '/keifu-3d/skills/keifu-3d/SKILL.html')
  ]),
  {
    text: 'keifu-tui',
    collapsed: false,
    items: [
      { text: 'Top — README', link: '/' },
      { text: 'Camp-gear sample', link: '/sample-camp-gear.en' },
      { text: 'Meeting-ledger sample', link: '/sample-meeting.en' },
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
  },
  famChapter('keifu-balloon', '/keifu-balloon/index.en.html', [
    famPage(
      'Sample: morning standup',
      '/keifu-balloon/sample-standup.en.html'
    ),
    famPage(
      'Sample: family video call',
      '/keifu-balloon/sample-family.en.html'
    ),
    famPage('Playground', '/keifu-balloon/playground.en.html'),
    famPage(
      'Playback from audio',
      '/keifu-balloon/whisper-proto/balloon.en.html'
    ),
    famPage('Embed — the embed player', '/keifu-balloon/EMBED.en.html'),
    famPage('Skin specification', '/keifu-balloon/SKIN.en.html')
  ]),
  famChapter('chatmap', '/chatmap/', [
    famPage('Examples', '/chatmap/examples/'),
    famPage('Chat map (English)', '/chatmap/examples/chat-en.html'),
    famPage('Parts list (English)', '/chatmap/examples/bom-en.html'),
    famPage(
      'Cross-meeting search (English)',
      '/chatmap/sample-meeting-search.en.html'
    ),
    famPage('Quote drawer (English)', '/chatmap/sample-quote-drawer.en.html')
  ])
]
const sidebarJa = [
  famChapter('keifu', '/keifu/index.ja.html', [
    famPage('ガイド', '/keifu/guide.ja.html'),
    famPage('文法', '/keifu/grammar.ja.html'),
    famPage('変換', '/keifu/converters.ja.html'),
    famPage('性能', '/keifu/performance.html'),
    famPage('見本', '/keifu/samples.html')
  ]),
  famChapter('ohgi', '/ohgi/README.ja.html', [
    famPage('デモ（日本語）', '/ohgi/demo.html'),
    famPage('見本帳', '/ohgi/sample-showcase.html'),
    famPage('会議の見本', '/ohgi/sample-meeting.html'),
    famPage('計器の見本', '/ohgi/sample-gauge.html'),
    famPage('欠けの文法', '/ohgi/docs/missing.html')
  ]),
  famChapter('holon', '/holon/README.ja.html', [
    famPage('デモ', '/holon/demo.html'),
    famPage('写真デモ', '/holon/demo-photo.html'),
    famPage('会議の見本', '/holon/sample-meeting.html'),
    famPage('冷蔵庫の見本', '/holon/sample-fridge.html'),
    famPage('CSV形式', '/holon/docs/csv-format.ja.html'),
    famPage('実測の記録', '/holon/docs/measured.ja.html')
  ]),
  famChapter('keifu-3d', '/keifu-3d/', [
    famPage('ビューア', '/keifu-3d/proto3d2.html'),
    famPage('日本語 README', '/keifu-3d/README.ja.html'),
    famPage('SKILL', '/keifu-3d/skills/keifu-3d/SKILL.ja.html')
  ]),
  {
    text: 'keifu-tui',
    collapsed: false,
    items: [
      { text: '日本語 README', link: '/README.ja' },
      { text: 'キャンプ道具の見本', link: '/sample-camp-gear' },
      { text: '会議台帳の見本', link: '/sample-meeting' },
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
  },
  famChapter('keifu-balloon', '/keifu-balloon/', [
    famPage('見本：朝のスタンドアップ', '/keifu-balloon/sample-standup.html'),
    famPage('見本：家族のビデオ通話', '/keifu-balloon/sample-family.html'),
    famPage('プレイグラウンド', '/keifu-balloon/playground.html'),
    famPage('音声からの再生', '/keifu-balloon/whisper-proto/balloon.html'),
    famPage('埋め込み版の案内', '/keifu-balloon/EMBED.html'),
    famPage('スキン仕様', '/keifu-balloon/SKIN.html')
  ]),
  famChapter('chatmap', '/chatmap/index-ja.html', [
    famPage('作例一覧', '/chatmap/examples/index-ja.html'),
    famPage('チャット地図（日本語）', '/chatmap/examples/chat-ja.html'),
    famPage('部品表（日本語）', '/chatmap/examples/bom-ja.html'),
    famPage('発話の横断検索', '/chatmap/sample-meeting-search.html'),
    famPage('引用ドロワー', '/chatmap/sample-quote-drawer.html')
  ])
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
  // Body links into the family (anything under taisukey.github.io)
  // open in the same tab. VitePress's link plugin adds target="_blank"
  // to every external link that carries no target yet, and its client
  // router leaves any link that HAS a target attribute alone -- so
  // pre-setting target="_self" on family links before that rule
  // renders them gives same-tab navigation with no router hijack.
  // Links anywhere else keep the default new-tab behaviour.
  markdown: {
    config(md) {
      const renderLinkOpen = md.renderer.rules.link_open
      md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
        const token = tokens[idx]
        const href = token.attrGet('href') ?? ''
        if (
          href === 'https://taisukey.github.io' ||
          href.startsWith('https://taisukey.github.io/')
        ) {
          token.attrSet('target', '_self')
        }
        return renderLinkOpen
          ? renderLinkOpen(tokens, idx, options, env, self)
          : self.renderToken(tokens, idx, options)
      }
    }
  },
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
      { text: 'Home', link: 'https://taisukey.github.io/', target: '_self' },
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
