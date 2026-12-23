<script setup lang="ts">
import { onMounted } from 'vue'
import { withBase } from 'vitepress'

// Loads a migrated page's original scripts (extracted verbatim into
// public/page-js/) after the page mounts, in dependency order.
// Deps (keifu.js, keifu-flow.js) load once; the page script itself is
// re-run on every mount so SPA revisits re-initialise the page.
const props = defineProps<{
  src: string
  deps?: string[]
}>()

function load(src: string, once: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    if (once && document.querySelector(`script[data-pgsrc="${src}"]`)) {
      resolve()
      return
    }
    const s = document.createElement('script')
    s.src = src
    if (once) s.dataset.pgsrc = src
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('failed to load ' + src))
    document.body.appendChild(s)
  })
}

onMounted(async () => {
  for (const d of props.deps ?? []) await load(withBase(d), true)
  await load(withBase(props.src), false)
})
</script>

<template>
  <span hidden></span>
</template>
