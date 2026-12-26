import type {
  GitnexusAnalyzeProgress,
  GitnexusImpact,
  GitnexusStatus,
  IssueMatch,
  MemoryEntry,
  MemoryLine,
  NotesPlace,
  ProcessDetail,
  ProcessSummary,
  ReviewEntry,
  ReviewScope,
  SessionSnapshot,
  SymbolDetail,
} from '../../bindings'
import { commands, unwrap } from './core'

export function getGitnexusStatus(projectPath: string): Promise<GitnexusStatus> {
  return unwrap(commands.getGitnexusStatus(projectPath))
}

export function runGitnexusAnalyze(projectPath: string, rebuild: boolean): Promise<GitnexusAnalyzeProgress> {
  return unwrap(commands.runGitnexusAnalyze(projectPath, rebuild))
}

export function listGitnexusProcesses(projectPath: string): Promise<ProcessSummary[]> {
  return unwrap(commands.listGitnexusProcesses(projectPath))
}

export function getGitnexusProcess(projectPath: string, processId: string): Promise<ProcessDetail> {
  return unwrap(commands.getGitnexusProcess(projectPath, processId))
}

export function findIssuesTouchingProcess(projectPath: string, processId: string): Promise<IssueMatch[]> {
  return unwrap(commands.findIssuesTouchingProcess(projectPath, processId))
}

export function getGitnexusSymbol(projectPath: string, symbolId: string): Promise<SymbolDetail> {
  return unwrap(commands.getGitnexusSymbol(projectPath, symbolId))
}

export function runGitnexusImpact(projectPath: string, symbol: string, symbolId: string | null): Promise<GitnexusImpact> {
  return unwrap(commands.runGitnexusImpact(projectPath, symbol, symbolId))
}

export function rufloMemoryList(projectPath: string, place: NotesPlace, limit: number): Promise<MemoryEntry[]> {
  return unwrap(commands.rufloMemoryList(projectPath, place, limit))
}

export function rufloMemoryFirstLines(projectPath: string, place: NotesPlace): Promise<MemoryLine[]> {
  return unwrap(commands.rufloMemoryFirstLines(projectPath, place))
}

export function rufloMemoryText(projectPath: string, place: NotesPlace, note: { key: string; namespace: string }): Promise<string> {
  return unwrap(commands.rufloMemoryText(projectPath, place, note.key, note.namespace))
}

export function rufloMemoryStore(projectPath: string, key: string, value: string): Promise<void> {
  return unwrap(commands.rufloMemoryStore(projectPath, key, value)).then(() => undefined)
}

export function rufloMemoryDelete(projectPath: string, place: NotesPlace, note: { key: string; namespace: string }): Promise<void> {
  return unwrap(commands.rufloMemoryDelete(projectPath, place, note.key, note.namespace)).then(() => undefined)
}

export function listSessionSnapshots(projectPath: string): Promise<SessionSnapshot[]> {
  return unwrap(commands.listSessionSnapshots(projectPath))
}

export function listReviews(projectPath: string, scope: ReviewScope): Promise<ReviewEntry[]> {
  return unwrap(commands.listReviews(projectPath, scope))
}
