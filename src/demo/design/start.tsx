import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '../../index.css'
import { resolveTheme } from '../../lib/theme'
import type { DemoOptions } from '../options'
import { DesignPage } from './DesignPage'

export function startDesignPage({ theme, density }: DemoOptions) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  createRoot(document.getElementById('root')!).render(
    <StrictMode><DesignPage theme={resolveTheme(theme, prefersDark)} density={density} /></StrictMode>,
  )
}
