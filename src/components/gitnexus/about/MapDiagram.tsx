import { useState } from 'react'
import { Flow } from '../../explainer/Flow'
import { DiagramArrow, DiagramBox, DiagramCaption, DiagramPart, DiagramStep } from '../../explainer/parts'
import type { IconName } from '../../ui/Icon'

const PARTS = {
  code: { icon: 'FileCode', name: 'Your code', text: 'The source files of your project, without those that git ignores. GitNexus only reads them.' },
  parser: { icon: 'ScanText', name: 'Parser', text: 'Takes each file apart by the rules of its language and writes down every function and every call. It follows rules and does not guess like an AI model.' },
  map: { icon: 'Waypoints', name: 'Map', text: 'All functions and the calls between them, in a database in your project. It is also called the code index.' },
  views: { icon: 'Route', name: 'BeadSpec', text: 'Follows the lines on the map. Forwards, they show how the code runs. Backwards, they show what a change can affect.' },
} as const satisfies Record<string, { icon: IconName; name: string; text: string }>

type Part = keyof typeof PARTS

/** How code becomes a map. Choosing a part explains it below. */
export function MapDiagram() {
  const [selected, select] = useState<Part>('map')
  const part = (id: Part) => (
    <DiagramPart icon={PARTS[id].icon} name={PARTS[id].name} selected={selected === id} onSelect={() => select(id)} />
  )
  return (
    <figure className="rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel) p-4">
      <Flow className="grid items-center gap-3 @lg:grid-cols-[minmax(0,3fr)_auto_minmax(0,1fr)]">
        <DiagramBox active={selected === 'code' || selected === 'map'}>
          <p className="mb-3 text-xs text-(--color-fg-muted)">On your computer, in your project</p>
          <div className="grid items-center gap-2 @sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_minmax(0,1fr)]">
            <DiagramStep part={part('code')} active={selected === 'code'}>
              <code className="block font-mono text-2xs leading-4 whitespace-pre-wrap">{'function handlePost() {\n  createReservation()\n}'}</code>
            </DiagramStep>
            <DiagramArrow step={0}>read by</DiagramArrow>
            <div>{part('parser')}</div>
            <DiagramArrow step={1}>becomes</DiagramArrow>
            <DiagramStep part={part('map')} active={selected === 'map'}>
              <span className="font-mono text-2xs">handlePost</span> calls <span className="font-mono text-2xs">createReservation</span>
            </DiagramStep>
          </div>
        </DiagramBox>
        <DiagramArrow step={2} from="lg">shown by</DiagramArrow>
        <DiagramStep part={part('views')} active={selected === 'views'}>Code flows, and the Impact tab of an issue</DiagramStep>
      </Flow>
      <DiagramCaption icon={PARTS[selected].icon} name={PARTS[selected].name}>{PARTS[selected].text}</DiagramCaption>
    </figure>
  )
}
