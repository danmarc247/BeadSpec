import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { cn } from '../../lib/cn'

const Root = TabsPrimitive.Root

const List = forwardRef<
  ElementRef<typeof TabsPrimitive.List>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    // Sideways only: with overflow-y left out it is auto too, and Windows shows a scrollbar for one pixel.
    className={cn('flex items-center gap-5 border-b border-(--color-border) overflow-x-auto overflow-y-hidden', className)}
    {...props}
  />
))
List.displayName = 'Tabs.List'

const Trigger = forwardRef<
  ElementRef<typeof TabsPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      '-mb-px inline-flex h-9 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-1 text-sm font-medium whitespace-nowrap text-(--color-fg-subtle) transition-colors duration-(--dur-1)',
      'hover:text-(--color-fg)',
      'data-[state=active]:border-(--color-accent) data-[state=active]:text-(--color-fg)',
      'focus-visible:outline-offset-[-2px]',
      className,
    )}
    {...props}
  />
))
Trigger.displayName = 'Tabs.Trigger'

const Content = forwardRef<
  ElementRef<typeof TabsPrimitive.Content>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn('focus-visible:outline-offset-[-2px]', className)}
    {...props}
  />
))
Content.displayName = 'Tabs.Content'

export const Tabs = {
  Root,
  List,
  Trigger,
  Content,
}
