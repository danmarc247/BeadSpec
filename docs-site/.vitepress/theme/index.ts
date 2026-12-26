import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import InteractiveDemo from './components/InteractiveDemo.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('InteractiveDemo', InteractiveDemo)
  },
} satisfies Theme
