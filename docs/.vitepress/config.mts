import { defineConfig } from 'vitepress'

// keifu-tui Pages, built with VitePress (migration branch).
// Language scheme: filename pairs, no locale routing —
// sample-camp-gear.md -> sample-camp-gear.html (JA),
// sample-camp-gear.en.md -> sample-camp-gear.en.html (EN),
// so every URL stays exactly as it was before the migration.
export default defineConfig({
  base: '/keifu-tui/',
  title: 'keifu-tui',
  description: 'The terminal layer for keifu.',
  // Markdown under public/ is verbatim cargo (it preserves the .md
  // URLs), never a page source.
  srcExclude: ['public/**/*.md'],
  // The repo's docs/ documents sit at the root of this VitePress
  // tree (the tree root is docs/ itself); rewrites keep their pages
  // at the long-standing /docs/ URLs without moving the sources.
  rewrites: {
    'architecture-spec.md': 'docs/architecture-spec.md',
    'measured.md': 'docs/measured.md',
    'missing.md': 'docs/missing.md'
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
    nav: [
      { text: 'Home', link: 'https://taisukey.github.io/' },
      { text: 'Camp-gear sample', link: '/sample-camp-gear.en' },
      { text: '会議の見本', link: '/sample-meeting' },
      { text: 'studiotico.com', link: 'https://studiotico.com' }
    ],
    sidebar: [
      {
        text: 'keifu-tui',
        items: [
          { text: 'Top — README', link: '/' },
          { text: '日本語 README', link: '/README.ja' },
          { text: 'Camp-gear sample', link: '/sample-camp-gear.en' },
          { text: 'キャンプ道具の見本', link: '/sample-camp-gear' },
          { text: 'Meeting-ledger sample', link: '/sample-meeting.en' },
          { text: '会議台帳の見本', link: '/sample-meeting' }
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
          { text: 'Study: Ink preview', link: '/study/ink-preview' },
          { text: 'Study: TUI experimental concept', link: '/study/tui-experimental-concept' }
        ]
      }
    ]
  }
})
