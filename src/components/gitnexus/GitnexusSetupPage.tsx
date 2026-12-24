import { useEffect, useState } from 'react'
import type { GitnexusState } from '../../bindings'
import { useToolsReport } from '../../hooks/useTools'
import type { TabKey } from '../../lib/tabs'
import { HelpLink } from '../help/HelpLink'
import { placeOf } from '../setup/place'
import { InstallStep, SetupNotice, SetupPage, SetupStep } from '../setup/SetupPage'
import { AnalyzeButton, AnalyzeFailure } from './AnalyzeButton'
import { useGitnexusStatus } from './useGitnexus'

/** For a project without a code index. Indexing is a button, so there is no command to copy for it. */
export function GitnexusSetupPage({ project, state, tab }: { project: string; state: GitnexusState | 'unsupported'; tab: TabKey }) {
  const status = useGitnexusStatus(project)
  const tool = useToolsReport(project).data?.tools.find(({ id }) => id === 'gitnexus')
  const page = { tool: 'gitnexus', topic: 'gitnexus.what', project, tab, 'data-tour': 'gitnexus-setup' } as const

  if (state === 'remote') {
    return (
      <SetupPage
        {...page} title="Not available for SSH projects"
        notice={<SetupNotice title="This project is on another computer">GitNexus reads the code on this computer. Open a local copy to see code flows and impact. <HelpLink topic="gitnexus.remote" text="More about WSL and SSH projects" /></SetupNotice>}
      />
    )
  }
  if (state === 'not_a_repository') {
    return (
      <SetupPage
        {...page} title="GitNexus needs a git repository"
        notice={<SetupNotice title="This project folder is not inside one">BeadSpec+ offers GitNexus only for projects with Git. After <code className="font-mono text-xs">git init</code> and a first commit, open the project again.</SetupNotice>}
      />
    )
  }

  const tooOld = state === 'unsupported' || tool?.status === 'outdated_unsupported' || status.data?.analyze_error?.kind === 'unsupported'
  const ready = state !== 'not_installed' && !tooOld
  const analyzing = !!status.data?.analyzing
  return (
    <SetupPage
      {...page} title={ready ? 'This project has no code index yet' : tooOld ? 'GitNexus is too old' : 'GitNexus is not installed'}
      where={placeOf(project).where}
      notice={(
        <SetupNotice title="Free for noncommercial use only.">
          Commercial use needs a licence from its authors. <HelpLink topic="gitnexus.licence" text="May I use it at work?" />
        </SetupNotice>
      )}
    >
      {ready
        ? <SetupStep number={1} done title={`GitNexus is installed${tool?.installed_version ? `, version ${tool.installed_version}` : ''}`} />
        : (
          <InstallStep number={1} id="gitnexus" name="GitNexus" project={project} tooOld={tooOld}>
            {tooOld && <p>BeadSpec+ needs GitNexus {tool?.min_supported_version} or newer. Older versions lack the option that leaves your own files unchanged.</p>}
          </InstallStep>
        )}
      <SetupStep number={2} title="Index this project">
        <p>
          GitNexus reads your source code and saves the map in the project.
          {status.data?.worktree && ' This is a git worktree, so it needs its own index.'}
        </p>
        <p>{sizeText(status.data?.files ?? null)}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <AnalyzeButton project={project} label="Index this project" analyzing={analyzing} disabled={!ready} size="lg" />
          {!ready && <span className="text-xs">This is possible once GitNexus {tooOld ? 'is updated' : 'is installed'}.</span>}
        </div>
        {analyzing && <AnalyzeTime key={status.dataUpdatedAt} seconds={status.data?.analyzing_seconds ?? 0} />}
        <AnalyzeFailure error={status.data?.analyze_error} />
      </SetupStep>
      <SetupStep number={3} title="Update it after changes">
        <p>The map describes one commit. When it is behind, a line above the results says so and has a button to update it.</p>
      </SetupStep>
    </SetupPage>
  )
}

/** Measured with GitNexus 1.6.12: 12 files and 601 files. Say nothing about sizes we did not try. */
function sizeText(files: number | null): string {
  const project = files === null ? '' : `This project has ${files.toLocaleString('en')} ${files === 1 ? 'file' : 'files'}. `
  const measured = 'In our tests, 600 files took up to 30 seconds, 61 MB of disk space and 1.8 GB of memory.'
  return project + measured + (files !== null && files > 1_000 ? ' Yours is larger, so expect more of each.' : '')
}

/** GitNexus does not say how far it is, so show what we do know. */
function AnalyzeTime({ seconds }: { seconds: number }) {
  const [shown, setShown] = useState(seconds)
  useEffect(() => {
    const timer = setInterval(() => setShown(value => value + 1), 1_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className="text-xs">
      Running for <span className="tabular-nums">{Math.floor(shown / 60)}:{String(shown % 60).padStart(2, '0')}</span>. You can keep
      working. A message appears when the map is ready.
    </p>
  )
}
