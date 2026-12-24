import { cn } from '../../lib/cn'
import logo from '../../assets/logo.svg'

/** The sign of the app. It stands next to the name, so screen readers skip it. */
export function Logo({ className }: { className?: string }) {
  return <img src={logo} alt="" draggable={false} className={cn('shrink-0', className)} />
}
