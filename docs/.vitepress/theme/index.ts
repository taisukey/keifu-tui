import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import './custom.css'
import Footer from './Footer.vue'
import PairLink from './PairLink.vue'
import LangNavLink from './LangNavLink.vue'
import PageScript from './PageScript.vue'
export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'doc-after': () => h(Footer),
      // The language switcher sits at the top of the sidebar, so every
      // page that has a sidebar offers the languages it exists in.
      'sidebar-nav-before': () =>
        h('div', { class: 'side-lang' }, [h(PairLink)])
    })
  },
  enhanceApp({ app }) {
    app.component('PairLink', PairLink)
    app.component('LangNavLink', LangNavLink)
    app.component('PageScript', PageScript)
  }
}
