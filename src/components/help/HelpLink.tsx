import { cn } from '../../lib/cn'
import { findTopic, type TopicId } from '../../lib/help'
import { openHelp, topicPage } from '../../stores/help'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useHelpAudience } from './useHelp'

/** "What is this?" next to a difficult term. Absent when the topic is not meant for this reader. */
export function HelpLink({ topic, text, label }: { topic: TopicId; text?: string; label?: string }) {
  const entry = findTopic(topic, useHelpAudience())
  if (!entry) return null
  const open = () => openHelp(topicPage(topic))
  if (text) return <Button variant="link" aria-label={label} className={cn('border-0 font-normal', label ? 'text-xs' : 'text-sm')} onClick={open}>{text}</Button>
  return (
    <IconButton size="sm" label={`Help: ${entry.topic.title}`} onClick={open}>
      <Icon name="CircleHelp" size="sm" />
    </IconButton>
  )
}
