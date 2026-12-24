import type { PublishRequest } from '../bindings'
import { hoursAgo } from './data'
import { fail, type CommandHandlers } from './ipc'

const REQUESTS: PublishRequest[] = [
  { id: 'req-2', name: 'harbor/harbor-watch', version: '1.1.0', status: 'pending', next_step: 'respond_to_feedback', repository: 'harbor/packs', commit: '4c1d9e07b3f2', reason: null, validation_error: null, unread: true, updated_at: hoursAgo(5), comments: [] },
  { id: 'req-1', name: 'harbor/harbor-watch', version: '1.0.0', status: 'approved', next_step: 'published', repository: 'harbor/packs', commit: '9e07b34c1da8', reason: null, validation_error: null, unread: false, updated_at: hoursAgo(200), comments: [] },
]

/** The account and the publish requests of the invented team. Nothing is sent. */
export const publishHandlers: Pick<CommandHandlers, 'previewPackPublish' | 'submitPackPublish' | 'getRegistryAccount' | 'getPublishRequest'> = {
  getRegistryAccount: () => ({ handle: 'harbor', requests: REQUESTS, unread: 1, problem: null }),
  getPublishRequest: id => ({ ...REQUESTS.find(request => request.id === id)!, comments: id === 'req-2' ? [{ author: 'registry', text: 'Please say in the readme which logs the agent reads.', at: hoursAgo(5) }] : [] }),
  previewPackPublish: ({ name, version, registry_url: url }) => [
    `Registry: ${url ?? 'https://registry.gascity.com'}`, 'Repository: https://github.com/harbor/packs', 'Commit: 4c1d9e07b34c1d9e07b34c1d9e07b34c1d9e07b3', `Pack: ${name ?? 'harbor/harbor-watch'} ${version ?? '1.1.0'}`,
    'Dry run: publish request was not submitted.',
  ].join('\n'),
  submitPackPublish: () => fail('The demo submits nothing.'),
}
