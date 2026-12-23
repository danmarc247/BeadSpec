import { Badge } from './ui/Badge'

/** Shown in the app that `bun run dev:test-data` starts. That script sets the variable. */
export function TestDataBadge() {
  if (!import.meta.env.VITE_TEST_DATA) return null
  return (
    <Badge className="fixed bottom-2 left-2 z-50 border-(--color-border-strong) bg-(--color-surface) pointer-events-none">
      Test data
    </Badge>
  )
}
