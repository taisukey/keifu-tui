<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'

const { page, theme } = useData()

// The counting note follows the page's language, resolved from
// theme.langMap exactly as PairLink and LangNavLink look it up, so
// the footer follows the language on direct load and after SPA
// navigation alike.
type LangMap = Record<string, { en?: string; ja?: string }>
const NOTES = {
  en: 'Visits are counted without cookies or personal data.',
  ja: '訪問者数は、クッキーも個人情報も使わずに数えています。'
} as const

const note = computed(() => {
  const rel = page.value.relativePath
  const t = theme.value as {
    langMap?: LangMap
    sourceMap?: Record<string, string>
  }
  const map = t.langMap ?? {}
  const servedRel = t.sourceMap?.[rel] ?? rel
  for (const langs of Object.values(map)) {
    for (const l of ['en', 'ja'] as const) {
      if (langs[l] === servedRel || langs[l] === rel) return NOTES[l]
    }
  }
  return NOTES.en
})
</script>

<template>
<footer class="st-foot">
        <div class="frow">
          <span class="muted">© 2026 Studio Tico</span>
        </div>
        <div class="frow">
          <span class="ckglyph" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="9" r="1.7" fill="currentColor"/><circle cx="15" cy="11" r="1.7" fill="currentColor"/><circle cx="10.5" cy="15.5" r="1.7" fill="currentColor"/></svg></span><span class="muted cknote">{{ note }}</span>
        </div>
              <div class="frow">
          <span class="ficons"><a href="mailto:info@studiotico.com" aria-label="Email"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3.4 6.2 12 12.4l8.6-6.2 1.1 1.7L12 15.2 2.3 7.9z"/></svg></a><a href="https://www.linkedin.com/in/taisukeyanase" target="_blank" rel="noopener" aria-label="LinkedIn"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M6.6 2h10.8A4.6 4.6 0 0 1 22 6.6v10.8A4.6 4.6 0 0 1 17.4 22H6.6A4.6 4.6 0 0 1 2 17.4V6.6A4.6 4.6 0 0 1 6.6 2zM5.7 5.5h2.8v2.8H5.7zM5.7 10.1h2.8v7.4H5.7zM10.8 17.5v-7.4h2.6v1.2c.7-.9 1.7-1.3 2.9-1.3 2.4 0 3.9 1.6 3.9 4.4v3.1h-2.8v-3c0-1.4-.6-2.1-1.7-2.1-1.2 0-1.9.8-1.9 2.2v2.9z"/></svg></a><a href="https://github.com/taisukey" target="_blank" rel="noopener" aria-label="GitHub"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="nonzero" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg></a><a href="https://zenn.dev/taisukey" target="_blank" rel="noopener" aria-label="Zenn"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M.264 23.771h4.984c.264 0 .498-.147.645-.352L19.614.874c.176-.293-.029-.645-.381-.645h-4.72c-.235 0-.44.117-.557.323L.03 23.361c-.088.176.029.41.234.41zM17.445 23.419l6.479-10.408c.205-.323-.029-.733-.41-.733h-4.691c-.176 0-.352.088-.44.235l-6.655 10.643c-.176.264.029.616.352.616h4.779c.234-.001.468-.118.586-.353z"/></svg></a><a href="https://ko-fi.com/taisukey" target="_blank" rel="noopener" aria-label="Ko-fi"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="nonzero" d="M11.351 2.715c-2.7 0-4.986.025-6.83.26C2.078 3.285 0 5.154 0 8.61c0 3.506.182 6.13 1.585 8.493 1.584 2.701 4.233 4.182 7.662 4.182h.83c4.209 0 6.494-2.234 7.637-4a9.5 9.5 0 0 0 1.091-2.338C21.792 14.688 24 12.22 24 9.208v-.415c0-3.247-2.13-5.507-5.792-5.87-1.558-.156-2.65-.208-6.857-.208m0 1.947c4.208 0 5.09.052 6.571.182 2.624.311 4.13 1.584 4.13 4v.39c0 2.156-1.792 3.844-3.87 3.844h-.935l-.156.649c-.208 1.013-.597 1.818-1.039 2.546-.909 1.428-2.545 3.064-5.922 3.064h-.805c-2.571 0-4.831-.883-6.078-3.195-1.09-2-1.298-4.155-1.298-7.506 0-2.181.857-3.402 3.012-3.714 1.533-.233 3.559-.26 6.39-.26m6.547 2.287c-.416 0-.65.234-.65.546v2.935c0 .311.234.545.65.545 1.324 0 2.051-.754 2.051-2s-.727-2.026-2.052-2.026m-10.39.182c-1.818 0-3.013 1.48-3.013 3.142 0 1.533.858 2.857 1.949 3.897.727.701 1.87 1.429 2.649 1.896a1.47 1.47 0 0 0 1.507 0c.78-.467 1.922-1.195 2.623-1.896 1.117-1.039 1.974-2.364 1.974-3.897 0-1.662-1.247-3.142-3.039-3.142-1.065 0-1.792.545-2.338 1.298-.493-.753-1.246-1.298-2.312-1.298"/></svg></a></span>
        </div>
      </footer>
</template>
