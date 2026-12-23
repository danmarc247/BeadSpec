import type { IntroductionId } from '../../lib/learn'
import { isSample } from '../../lib/learn/sample'
import { openIntroduction } from '../../stores/learn'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** Opens the introduction to the tool whose view is on screen. */
export function LearnButton({ id }: { id: IntroductionId }) {
  if (isSample()) return null
  return (
    <Button variant="ghost" size="xs" leadingIcon={<Icon name="GraduationCap" size="sm" />} onClick={() => openIntroduction(id)}>Introduction</Button>
  )
}
