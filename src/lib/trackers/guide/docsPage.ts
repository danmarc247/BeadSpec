import { TRACKERS } from '../trackers'
import type { HelpCommand } from '../../help/types'
import {
  COMPARED, completePlace, COPY_INTRO, COPY_VARIABLES, copyTokenText, enterToken, GUIDE_CHECKED, GUIDES, NETWORK, SYSTEMS, TEST_STEPS, TOKEN_KEPT, tokenPage,
  type GuideVariant, type TrackerGuide,
} from './index'

const EMPTY = { address: '', project: '', account: '' }
const list = (items: readonly string[]) => items.map(item => `- ${item}`)
const steps = (items: readonly string[]) => items.map((item, index) => `${index + 1}. ${item}`)
/** `<bead>` would be a tag of its own outside code. In a table, a line break is one too. */
const command = ({ command, does, changes }: HelpCommand) =>
  ['', does + (changes ? ` **Changes data:** ${changes}` : ' Only reads.'), '', '```bash', command, '```']

function variantPart({ kind, name, question }: TrackerGuide, variant: GuideVariant): string[] {
  const level = question ? '####' : '###'
  const page = tokenPage(kind, variant, EMPTY)
  const place = completePlace(kind, variant, EMPTY)
  const copy = variant.copy(place)
  return [
    ...(question ? ['', `### ${variant.name}`, '', `${variant.hint}.`] : ['', `${variant.hint}.`]),
    '', `${level} What you need`, '', ...list(variant.needs),
    '', `${level} Create the token`, '', ...steps(variant.token.steps),
    '', page ? `Page: <${page}>` : `The page on your server: \`${variant.token.page(variant.exampleAddress, '')}\``,
    '', `- **Rights:** ${variant.token.rights}`, `- **Expiry:** ${variant.token.expires}`,
    '', `${level} Enter in BeadSpec+`,
    '', '| Field | Example | Where to find it |', '|---|---|---|',
    ...variant.fields.map(field => `| ${field.label} | \`${field.example}\` | ${field.where} |`),
    '', `The environment variable for the token is \`${TRACKERS[kind].tokenVariable}\`. See [Keep the token](#keep-the-token).`,
    '', `${level} Copy issues with bd`, '', copy.rights,
    '', copyTokenText(copy.variables[0].name), '', '```bash', enterToken(copy.variables[0].name), '```',
    ...(copy.variables.length > 1 ? [
      '', COPY_VARIABLES,
      '', ...copy.variables.flatMap(({ name, value }) => (value ? [`- \`${name}\`: \`${value}\``] : [])),
    ] : []),
    ...copy.commands.flatMap(command),
    '', ...list(copy.cautions),
    '', `${level} Problems with ${question ? variant.name : name}`,
    '', '| Message | Status | Cause and fix |', '|---|---|---|',
    ...variant.problems.map(problem => `| ${problem.message} | ${problem.status ?? ''} | ${problem.causes.join('<br>')} |`),
    '', `Documentation: ${variant.sources.map(({ label, url }) => `[${label}](${url})`).join(', ')}`,
  ]
}

/** The page of the user docs, made from the same texts as the guide in the app. */
export function guidePage(): string {
  return [
    '<!-- Made from src/lib/trackers/guide/. Change it there, then run: bunx vitest run src/lib/trackers -u -->',
    '', '# Connect an Issue Tracker',
    '', 'Steps for Linear, Jira, GitHub and GitLab, in the cloud and on your own server. The same guide is in BeadSpec+ under **Settings → Task source → Open the guide**. What the view shows is described in [Issue Trackers](./issue-trackers.md).',
    '', `The menus, permissions and limits were checked in the documentation of each service on ${GUIDE_CHECKED}.`,
    ...Object.values(GUIDES).flatMap(guide => ['', `## ${guide.name}`, ...guide.variants.flatMap(variant => variantPart(guide, variant))]),
    '', '## Keep the token', '', TOKEN_KEPT.replace('below', 'of your tracker'),
    ...SYSTEMS.flatMap(system => [
      '', `### ${system.name}`, '', ...steps(system.steps.map(step => step.replace(/\{variable\}/g, 'GITHUB_TOKEN'))),
      ...(system.command ? ['', '```bash', system.command('GITHUB_TOKEN'), '```'] : []),
      '', system.note.replace(/\{variable\}/g, 'GITHUB_TOKEN'),
    ]),
    '', 'The examples use GitHub. The other names are `LINEAR_API_KEY`, `JIRA_API_TOKEN` and `GITLAB_TOKEN`.',
    '', '## Test the connection', '', ...steps(TEST_STEPS.map(step => step.replace('{tracker}', 'GitHub'))),
    '', '## What is compared', '', ...list(COMPARED),
    ...Object.values(GUIDES).flatMap(({ name, compared }) => ['', `**${name}:** ${compared.join(' ')}`]),
    '', '## Own servers, certificates and proxies', '', ...list(NETWORK),
    '', '## How copying works', '', COPY_INTRO, '',
  ].join('\n')
}
