import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import HomeLanding from './components/HomeLanding.vue'
import InteractiveDemo from './components/InteractiveDemo.vue'
import FactoryFitQuiz from './components/FactoryFitQuiz.vue'
import './design-system.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('HomeLanding', HomeLanding)
    app.component('InteractiveDemo', InteractiveDemo)
    app.component('FactoryFitQuiz', FactoryFitQuiz)
  },
} satisfies Theme
