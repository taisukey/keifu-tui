<script setup lang="ts">
import { computed, inject } from 'vue'
import { useData, withBase } from 'vitepress'

const props = defineProps<{
  enText: string
  jaText: string
  enLink: string
  jaLink: string
  screenMenu?: boolean
}>()

const { page, theme } = useData()
const closeScreen = inject<(() => void) | null>('close-screen', null)

// Route-aware nav link for the filename-pair scheme, rendered through
// the nav's component slot (themeConfig.nav in config.mts) in both the
// desktop bar and the mobile screen menu. The current page's language
// is looked up in theme.langMap exactly as PairLink does, so the label
// and the target follow the page's language on direct load and after
// SPA navigation alike — no DOM patching.
type LangMap = Record<string, { en?: string; ja?: string }>

const lang = computed<'en' | 'ja'>(() => {
  const rel = page.value.relativePath
  const t = theme.value as {
    langMap?: LangMap
    sourceMap?: Record<string, string>
  }
  const map = t.langMap ?? {}
  const servedRel = t.sourceMap?.[rel] ?? rel
  for (const langs of Object.values(map)) {
    for (const l of ['en', 'ja'] as const) {
      if (langs[l] === servedRel || langs[l] === rel) return l
    }
  }
  return 'en'
})

const text = computed(() =>
  lang.value === 'ja' ? props.jaText : props.enText
)
const href = computed(() =>
  withBase((lang.value === 'ja' ? props.jaLink : props.enLink) + '.html')
)
</script>

<template>
  <a
    :class="screenMenu ? 'lang-nav-screen-link' : 'lang-nav-bar-link'"
    :href="href"
    @click="closeScreen?.()"
    ><span>{{ text }}</span></a
  >
</template>
