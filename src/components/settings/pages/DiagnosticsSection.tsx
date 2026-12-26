import { useState } from 'react'
import type { DiagnosticsReport } from '../../../bindings'
import { commands } from '../../../ipc'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../../stores/toasts'
import { SettingRow, SettingsGroup } from '../parts'

function formatReport(report: DiagnosticsReport): string {
  const header = `BeadSpec+ ${report.app_version} (${report.os}/${report.arch})`
  const body = report.log_lines.length > 0 ? report.log_lines.join('\n') : 'No recent log entries.'
  return `${header}\n\n${body}\n`
}

export function DiagnosticsSection() {
  const { toast } = useToast()
  const [copying, setCopying] = useState(false)
  const [opening, setOpening] = useState(false)
  const [fallbackText, setFallbackText] = useState<string | null>(null)

  async function copyReport() {
    setCopying(true)
    try {
      const result = await commands.getDiagnosticsReport()
      if (result.status === 'error') {
        toast(result.error)
        return
      }
      const text = formatReport(result.data)
      try {
        await navigator.clipboard.writeText(text)
        setFallbackText(null)
        toast('Diagnostics report copied')
      } catch {
        setFallbackText(text)
        toast('Could not copy automatically. Copy the text below.')
      }
    } finally {
      setCopying(false)
    }
  }

  async function openFolder() {
    setOpening(true)
    try {
      const result = await commands.openLogFolder()
      if (result.status === 'error') {
        toast(result.error)
      }
    } finally {
      setOpening(false)
    }
  }

  return (
    <SettingsGroup title="Error log & diagnostics">
      <SettingRow
        label="Diagnostics report"
        description="Version, system and recent log lines. Personal paths and tokens are removed."
      >
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            size="sm"
            leadingIcon={<Icon name="Copy" size="sm" />}
            loading={copying}
            onClick={() => void copyReport()}
          >
            Copy report
          </Button>
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<Icon name="FolderOpen" size="sm" />}
            loading={opening}
            onClick={() => void openFolder()}
          >
            Open log folder
          </Button>
        </div>
      </SettingRow>
      {fallbackText !== null && (
        <div className="py-3">
          <pre className="max-h-48 overflow-auto rounded-md bg-(--color-bg) p-3 font-mono text-xs whitespace-pre-wrap text-(--color-fg-muted)">
            {fallbackText}
          </pre>
        </div>
      )}
    </SettingsGroup>
  )
}
