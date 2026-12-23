import { clsx } from 'clsx'

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={clsx(
        'rounded-sm bg-(--color-surface-hi)',
        className,
      )}
    />
  )
}

export function TaskRowSkeleton() {
  return (
    <div
      className="flex items-center gap-2.5 border-b border-(--color-border) px-(--gutter)"
      style={{ height: 'var(--row2-h, 52px)' }}
    >
      <Skeleton className="h-4 w-4 shrink-0 rounded-full" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Skeleton className="h-3 w-3/5" />
        <Skeleton className="h-2.5 w-3/10" />
      </div>
    </div>
  )
}

export function TaskListSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="flex flex-col" aria-busy="true">
      {Array.from({ length: count }).map((_, i) => (
        <TaskRowSkeleton key={i} />
      ))}
    </div>
  )
}

export function DetailPanelSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-6" aria-busy="true">
      <Skeleton className="h-6 w-2/3" />
      <div className="flex gap-2">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-5 w-16" />
      </div>
      <Skeleton className="h-32 w-full rounded-lg" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  )
}
