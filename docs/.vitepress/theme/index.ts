import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import './custom.css'
import Footer from './Footer.vue'
import PairLink from './PairLink.vue'
import PageScript from './PageScript.vue'
export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'doc-after': () => h(Footer)
    })
  },
  enhanceApp({ app }) {
    app.component('PairLink', PairLink)
    app.component('PageScript', PageScript)
  }
}
