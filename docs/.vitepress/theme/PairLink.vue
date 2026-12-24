<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'

const { page, theme } = useData()

// Language switcher for the filename-pair scheme (no locale routing,
// URLs unchanged). Which languages the current page exists in comes
// from theme.langMap, which config.mts builds from the actual source
// files — only languages whose file is really there are offered, so a
// page with no pair (the study notes, architecture-spec and measured,
// Japanese only) shows its own language alone instead of a dead link.
// The entrance exception (index.md EN <-> README.ja.md JA) is folded
// into one map entry in config.mts. Map values are served paths, so
// the rewritten docs (architecture-spec / measured / missing) are
// matched through theme.sourceMap when relativePath is still the
// source path.
type LangMap = Record<string, { en?: string; ja?: string }>
const LABELS = { en: 'English', ja: '日本語' } as const

const entries = computed(() => {
  const rel = page.value.relativePath
  const t = theme.value as {
    langMap?: LangMap
    sourceMap?: Record<string, string>
  }
  const map = t.langMap ?? {}
  const servedRel = t.sourceMap?.[rel] ?? rel
  for (const langs of Object.values(map)) {
    for (const lang of ['en', 'ja'] as const) {
      if (langs[lang] === servedRel || langs[lang] === rel) {
        return (['en', 'ja'] as const)
          .filter((l) => langs[l])
          .map((l) => ({
            lang: l,
            label: LABELS[l],
            current: l === lang,
            href: withBase(
              langs[l] === 'index.md'
                ? '/'
                : '/' + (langs[l] as string).replace(/\.md$/, '.html')
            )
          }))
      }
    }
  }
  return []
})
</script>

<template>
  <p v-if="entries.length" class="pair-link">
    <template v-for="(e, i) in entries" :key="e.lang">
      <span v-if="i"> · </span
      ><b v-if="e.current">{{ e.label }}</b
      ><a v-else :href="e.href">{{ e.label }}</a>
    </template>
  </p>
</template>
