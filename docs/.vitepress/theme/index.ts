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
      // The Portal link (the family book's cover) and the language
      // switcher sit at the top of the sidebar, so every page that has
      // a sidebar offers the cover and the languages it exists in.
      // The Portal link lives here, not in the sidebar data: a linked
      // sidebar item would enter VitePress's flat prev/next list and
      // surface as a "next" pager on pages the sidebar does not list.
      'sidebar-nav-before': () => [
        h(
          'a',
          {
            class: 'side-portal',
            href: 'https://taisukey.github.io/',
            target: '_self'
          },
          'Portal'
        ),
        h('div', { class: 'side-lang' }, [h(PairLink)])
      ]
    })
  },
  enhanceApp({ app }) {
    app.component('PairLink', PairLink)
    app.component('LangNavLink', LangNavLink)
    app.component('PageScript', PageScript)
  }
}
