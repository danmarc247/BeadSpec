import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// Match resolved packages, including transitive installs and npm aliases.
// Optional peer declarations (for example Vitest's tracing API) install no code.
function telemetryPackages(file, lock) {
  const pattern = file.endsWith('Cargo.lock')
    ? /^name = "([^"]+)"/gm
    : /^\s*"[^"]+":\s*\[\s*"(@?[^"@]+)@/gm
  const scoped = /^@(?:(?:sentry|amplitude|datadog|segment|mixpanel|rudderstack)\/|vercel\/analytics$|opentelemetry\/exporter-)/
  const unscoped = /^(?:sentry|posthog|mixpanel|applicationinsights|google-analytics|react-ga4?|opentelemetry-otlp|plausible-tracker|analytics-node)(?:$|-)/
  return Array.from(lock.matchAll(pattern), match => match[1]).filter(name => scoped.test(name) || unscoped.test(name))
}

it.each(['bun.lock', 'docs-site/bun.lock', 'src-tauri/Cargo.lock'])('checks %s for known telemetry SDKs', file => {
  expect(telemetryPackages(file, readFileSync(file, 'utf8'))).toEqual([])
})

it('detects aliased SDKs and Rust exporters while ignoring uninstalled peers', () => {
  expect(telemetryPackages('bun.lock', `
    "alias": ["@sentry/browser@1.2.3", "", {}],
    "nested/posthog-js": ["posthog-js@1.0", "", {}],
    "runner": ["runner@1.0", "", { "optionalPeers": ["@sentry/browser"] }],
  `)).toEqual(['@sentry/browser', 'posthog-js'])
  expect(telemetryPackages('Cargo.lock', 'name = "opentelemetry-otlp"')).toEqual(['opentelemetry-otlp'])
})
