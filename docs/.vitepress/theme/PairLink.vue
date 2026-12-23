<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'

const { page } = useData()

// Filename-pair language scheme (no locale routing, URLs unchanged).
// keifu-tui's pairs: the samples are bare = JA <-> .en = EN, and the
// entrance pair is index.md (the EN README) <-> README.ja.md (JA).
const PAIRS: Record<string, { cur: 'en' | 'ja'; href: string }> = {
  'index.md': { cur: 'en', href: '/README.ja.html' },
  'README.ja.md': { cur: 'ja', href: '/' },
  'sample-camp-gear.md': { cur: 'ja', href: '/sample-camp-gear.en.html' },
  'sample-camp-gear.en.md': { cur: 'en', href: '/sample-camp-gear.html' },
  'sample-meeting.md': { cur: 'ja', href: '/sample-meeting.en.html' },
  'sample-meeting.en.md': { cur: 'en', href: '/sample-meeting.html' }
}

const pair = computed(() => {
  const p = PAIRS[page.value.relativePath]
  return p ? { current: p.cur, href: withBase(p.href) } : null
})
</script>

<template>
  <p class="pair-link" v-if="pair">
    <template v-if="pair.current === 'en'"><b>English</b> · <a :href="pair.href">日本語</a></template>
    <template v-else><a :href="pair.href">English</a> · <b>日本語</b></template>
  </p>
</template>
