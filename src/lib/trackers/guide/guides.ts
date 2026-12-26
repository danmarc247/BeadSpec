import type { TrackerKind } from '../../../bindings'
import type { HelpCommand } from '../../help/types'
import { COPY_CAUTIONS, PUSH_REPORT, syncCommands } from './copying'
import { commonProblems } from './shared'
import type { GuideProblem, GuideVariant, TrackerGuide } from './types'

// Menus, permissions and limits: from the documentation of each service, see `sources` and GUIDE_CHECKED.

const config = (key: string, value: string, does: string): HelpCommand =>
  ({ command: `bd config set ${key} "${value}"`, does, changes: 'Saves the setting for this project.' })

const github = (web: string, project: string) => {
  const [owner] = project.split('/')
  const target = project.includes('/') ? `&target_name=${encodeURIComponent(owner)}` : ''
  return `${web}/settings/personal-access-tokens/new?name=BeadSpec&issues=read${target}`
}

const GITHUB_STEPS = [
  'Open your profile picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens**.',
  'Select **Generate new token**. Enter a name and an expiration date.',
  'Under **Resource owner**, select the user or organization that owns the repository.',
  'Under **Repository access**, select **Only select repositories** and choose the repository.',
  'Under **Permissions**, add the repository permission **Issues** with **Read-only**. GitHub adds **Metadata** automatically.',
  'Select **Generate token** and copy it.',
]

const GITHUB_PROJECT = { label: 'Project', example: 'harbor-example/harbor', where: 'The two parts after the host name in the address of the repository: owner and name.' }

const GITHUB_NEEDS = [
  'An account that can read the issues of the repository.',
  'A fine-grained personal access token for the owner of the repository. If the organization requires approval, an owner of the organization has to approve the token first.',
]

const githubProblems = (limit: string): GuideProblem[] => [
  { message: 'GitHub does not accept the token', status: '401', causes: ['The token is incomplete, expired or revoked. Create a new one.', 'The token belongs to another GitHub. GitHub.com, `ghe.com` and your own server each have their own tokens.'] },
  { message: 'This organization uses single sign-on', status: '403', causes: ['A classic token needs an extra approval: **Settings** > **Developer settings** > **Personal access tokens** > **Tokens (classic)** > **Configure SSO** > **Authorize**. Fine-grained tokens are approved when they are created.'] },
  { message: 'The token may not read the issues', status: '403', causes: ['The permission **Issues: Read-only** is missing, or the organization blocks this kind of token.'] },
  {
    message: 'GitHub does not find this project',
    status: '404',
    causes: [
      'GitHub gives the same answer for a private repository that the token may not read. Check **Resource owner** and **Repository access** of the token, and whether its approval is pending.',
      'The name is wrong. Enter `owner/name`, without the address.',
      'You are an outside collaborator. Fine-grained tokens do not cover that. Use a classic token with the scope `repo`, which also allows changes.',
    ],
  },
  ...commonProblems('GitHub', limit),
]

const githubCopy = (api: string | null, project: string) => ({
  rights: 'To copy from GitHub, **Issues: Read-only** is enough. To copy to GitHub, the token needs **Issues: Read and write**.',
  variables: [{ name: 'GITHUB_TOKEN', value: null }, ...(api ? [{ name: 'GITHUB_API_URL', value: api }] : [])],
  commands: [
    ...(api ? [config('github.url', api, 'Sets the address of the API.')] : []),
    config('github.repository', project, 'Sets the repository.'),
    ...syncCommands('github', 'GitHub'),
  ],
  cautions: [
    ...(api ? ['Do not copy to this GitHub with bd 1.4.2 or older. It recognizes its own issues only on `github.com`, so each copy creates the same issue again. Copying from GitHub works.'] : []),
    ...COPY_CAUTIONS,
  ],
})

const GITHUB_TOKEN_DOCS = { label: 'GitHub: Managing your personal access tokens', url: 'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens' }

const GITHUB: TrackerGuide = {
  kind: 'github',
  name: 'GitHub',
  question: 'Which GitHub?',
  compared: ['GitHub has no priority, and does not record that work has started. BeadSpec+ does not report these as differences. The label `status::in_progress`, which `bd` sets, counts as started.', 'Pull requests are left out.'],
  variants: [
    {
      id: 'cloud',
      name: 'GitHub.com',
      hint: 'The address starts with github.com',
      exampleAddress: 'https://github.com',
      needs: GITHUB_NEEDS,
      token: {
        name: 'Fine-grained personal access token', steps: GITHUB_STEPS,
        rights: 'Repository permission **Issues: Read-only**, for this repository only.',
        expires: 'The default is 30 days. After that, create a new token.',
        page: github, pageLabel: 'Create the token on GitHub',
      },
      fields: [GITHUB_PROJECT],
      problems: githubProblems('GitHub allows 5,000 requests per hour and user. BeadSpec+ needs one request per 100 issues.'),
      copy: ({ project }) => githubCopy(null, project),
      sources: [
        GITHUB_TOKEN_DOCS,
        { label: 'GitHub: Tokens and single sign-on', url: 'https://docs.github.com/en/enterprise-cloud@latest/authentication/authenticating-with-single-sign-on/authorizing-a-personal-access-token-for-use-with-single-sign-on' },
        { label: 'GitHub: Rate limits', url: 'https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api' },
      ],
    },
    {
      id: 'residency',
      name: 'GitHub with data residency',
      hint: 'The address ends with ghe.com',
      exampleAddress: 'https://harbor.ghe.com',
      needs: GITHUB_NEEDS,
      token: {
        name: 'Fine-grained personal access token', steps: GITHUB_STEPS,
        rights: 'Repository permission **Issues: Read-only**, for this repository only.',
        expires: 'The default is 30 days. After that, create a new token.',
        page: github, pageLabel: 'Create the token on your GitHub',
      },
      fields: [
        { label: 'Address', example: 'https://harbor.ghe.com', where: 'The address of your GitHub in the browser, up to `ghe.com`. BeadSpec+ changes it to the address for programs, `https://api.harbor.ghe.com`.' },
        GITHUB_PROJECT,
      ],
      problems: githubProblems('GitHub limits the requests per hour and user. BeadSpec+ needs one request per 100 issues.'),
      copy: ({ address, project }) => githubCopy(address.replace('https://', 'https://api.'), project),
      sources: [
        { label: 'GitHub: REST API on ghe.com', url: 'https://docs.github.com/en/enterprise-cloud@latest/rest/using-the-rest-api/getting-started-with-the-rest-api' },
        GITHUB_TOKEN_DOCS,
      ],
    },
    {
      id: 'server',
      name: 'GitHub Enterprise Server',
      hint: 'Your company runs GitHub on its own address',
      exampleAddress: 'https://github.company.example',
      needs: [...GITHUB_NEEDS, 'A connection to the server, often through the VPN of the company.'],
      token: {
        name: 'Fine-grained personal access token', steps: GITHUB_STEPS,
        rights: 'Repository permission **Issues: Read-only**, for this repository only. If your server has no fine-grained tokens, use a classic token with the scope `repo`. That scope also allows changes.',
        expires: 'You choose the date. An administrator can set a maximum.',
        page: github, pageLabel: 'Create the token on your server',
      },
      fields: [
        { label: 'Address', example: 'https://github.company.example', where: 'The address of your GitHub in the browser, only up to the host name and port. BeadSpec+ adds `/api/v3`.' },
        GITHUB_PROJECT,
      ],
      problems: githubProblems('An administrator of the server sets the limit. BeadSpec+ needs one request per 100 issues.'),
      copy: ({ address, project }) => githubCopy(`${address}/api/v3`, project),
      sources: [
        { label: 'GitHub Enterprise Server: Personal access tokens', url: 'https://docs.github.com/en/enterprise-server@latest/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens' },
        { label: 'GitHub Enterprise Server: REST API for issues', url: 'https://docs.github.com/en/enterprise-server@latest/rest/issues/issues' },
      ],
    },
  ],
}

const GITLAB_PROJECT = { label: 'Project', example: 'harbor-example/apps/harbor', where: 'The path in the address of the project, with all groups and subgroups. The number of the project does not work.' }

const GITLAB_STEPS = [
  'Open your avatar > **Edit profile** > **Access** > **Personal access tokens**.',
  'Select **Generate token** > **Legacy token**. Older versions of GitLab have the button **Add new token**.',
  'Enter a name and an expiration date.',
  'Select the scope **read_api** only.',
  'Select **Generate token** and copy it.',
]

const gitlabPage = (web: string) => `${web}/-/user_settings/personal_access_tokens?name=BeadSpec&scopes=read_api`

const gitlabProblems = (limit: string): GuideProblem[] => [
  { message: 'GitLab does not accept the token', status: '401', causes: ['The token is incomplete, expired or revoked. Create a new one.', 'The token belongs to another GitLab. Each server has its own tokens.'] },
  { message: 'The token may not read the issues', status: '403', causes: ['The scope **read_api** is missing. The scopes `read_user` and `read_repository` are not enough.'] },
  {
    message: 'GitLab does not find this project',
    status: '404',
    causes: [
      'GitLab gives the same answer for a private project that the token may not read. Your account, or the project access token, needs at least the role Guest.',
      'The path is incomplete. Enter all groups and subgroups, such as `group/subgroup/name`.',
      'GitLab is in a folder of the server. Enter the address with that folder, such as `https://company.example/gitlab`.',
    ],
  },
  ...commonProblems('GitLab', limit),
]

const gitlabCopy = (address: string, project: string, isOwn: boolean) => ({
  rights: 'To copy from GitLab, the scope **read_api** is enough. To copy to GitLab, the token needs the scope **api**.',
  variables: [{ name: 'GITLAB_TOKEN', value: null }, ...(isOwn ? [{ name: 'GITLAB_URL', value: address }] : [])],
  commands: [
    config('gitlab.url', address, 'Sets the address, without a slash at the end.'),
    config('gitlab.project_id', project, 'Sets the project. Its path and its number both work.'),
    ...syncCommands('gitlab', 'GitLab'),
  ],
  cautions: [...COPY_CAUTIONS, PUSH_REPORT],
})

const GITLAB_SOURCES = [
  { label: 'GitLab: Personal access tokens', url: 'https://docs.gitlab.com/user/profile/personal_access_tokens/' },
  { label: 'GitLab: Project access tokens', url: 'https://docs.gitlab.com/user/project/settings/project_access_tokens/' },
  { label: 'GitLab: Permissions', url: 'https://docs.gitlab.com/user/permissions/' },
]

const GITLAB: TrackerGuide = {
  kind: 'gitlab',
  name: 'GitLab',
  question: 'Which GitLab?',
  compared: ['GitLab has no priority that BeadSpec+ compares, and does not record that work has started. BeadSpec+ does not report these as differences. The label `status::in_progress`, which `bd` sets, counts as started.'],
  variants: [
    {
      id: 'cloud',
      name: 'GitLab.com',
      hint: 'The address starts with gitlab.com',
      exampleAddress: 'https://gitlab.com',
      needs: ['An account with at least the role Guest in the project. Confidential issues need the role Planner or higher.', 'A personal access token. With GitLab Premium or Ultimate, a project access token works too. A Maintainer creates it in the project under **Settings** > **Access tokens**.'],
      token: {
        name: 'Personal access token', steps: GITLAB_STEPS,
        rights: 'Scope **read_api**. It allows reading everything that your account can read. A project access token is limited to one project.',
        expires: 'Without a date, the token expires after 365 days.',
        page: gitlabPage, pageLabel: 'Create the token on GitLab.com',
      },
      fields: [GITLAB_PROJECT],
      problems: gitlabProblems('GitLab.com limits the requests per minute and user. BeadSpec+ needs one request per 100 issues.'),
      copy: ({ project }) => gitlabCopy('https://gitlab.com', project, false),
      sources: [...GITLAB_SOURCES, { label: 'GitLab.com: Rate limits', url: 'https://docs.gitlab.com/user/gitlab_com/rate_limits/' }],
    },
    {
      id: 'server',
      name: 'Self-managed or Dedicated',
      hint: 'The address belongs to your company, or ends with gitlab-dedicated.com',
      exampleAddress: 'https://gitlab.company.example',
      needs: ['An account with at least the role Guest in the project. Confidential issues need the role Planner or higher.', 'A personal access token, or a project access token that a Maintainer creates in the project under **Settings** > **Access tokens**. Both are available with every licence.', 'A connection to the server, often through the VPN of the company.'],
      token: {
        name: 'Personal access token', steps: GITLAB_STEPS,
        rights: 'Scope **read_api**. It allows reading everything that your account can read. A project access token is limited to one project.',
        expires: 'Without a date, the token expires after 365 days. An administrator can change the maximum.',
        page: gitlabPage, pageLabel: 'Create the token on your server',
      },
      fields: [
        { label: 'Address', example: 'https://gitlab.company.example', where: 'The address of your GitLab in the browser, without the project. If GitLab is in a folder, include it: `https://company.example/gitlab`. GitLab Dedicated has an address such as `https://harbor.gitlab-dedicated.com`, or one of your company.' },
        GITLAB_PROJECT,
      ],
      problems: gitlabProblems('An administrator of the server sets the limit. BeadSpec+ needs one request per 100 issues.'),
      copy: ({ address, project }) => gitlabCopy(address, project, true),
      sources: [
        ...GITLAB_SOURCES,
        { label: 'GitLab: Installation in a folder', url: 'https://docs.gitlab.com/install/relative_url/' },
        { label: 'GitLab Dedicated', url: 'https://docs.gitlab.com/subscriptions/gitlab_dedicated/' },
      ],
    },
  ],
}

const JIRA_KEY = { label: 'Project key', example: 'HRB', where: 'The first part of an issue name: HRB in HRB-101. The key is also in the address of the project.' }

const jiraCopy = (address: string, project: string, account: string | null) => ({
  rights: 'The same token copies in both directions. To copy to Jira, your account must be allowed to create and edit issues in the project.',
  variables: [
    { name: 'JIRA_API_TOKEN', value: null }, { name: 'JIRA_URL', value: address },
    ...(account ? [{ name: 'JIRA_USERNAME', value: account }] : []),
  ],
  commands: [
    config('jira.url', address, 'Sets the address.'),
    config('jira.project', project, 'Sets the project.'),
    ...(account ? [] : [config('jira.api_version', '2', 'Selects the version of the API that Data Center has. Without it, every copy fails with status 404.')]),
    ...syncCommands('jira', 'Jira'),
  ],
  cautions: [
    ...COPY_CAUTIONS,
    'Copying from Jira removes the assignee of a linked bead. A closed bead without an issue is created in Jira as "To Do", and the next copy from Jira opens the bead again.',
    PUSH_REPORT,
  ],
})

const jiraProblems = (causes: { wrongToken: string[]; notFound: string[]; limit: string }): GuideProblem[] => [
  { message: 'Jira does not accept the token', status: '401', causes: causes.wrongToken },
  { message: 'The token may not read the issues', status: '403', causes: ['Your account may not use this Jira. Ask an administrator.'] },
  { message: 'Jira does not find this project', status: '400 or 404', causes: causes.notFound },
  ...commonProblems('Jira', causes.limit),
]

const BROWSE = 'An account with the permission **Browse Projects** in the project. Issues with a security level that excludes you are missing.'

const JIRA: TrackerGuide = {
  kind: 'jira',
  name: 'Jira',
  question: 'Which Jira?',
  compared: ['The priorities Highest, High, Medium, Low and Lowest correspond to P0 to P4. Priorities with other names are not compared.', 'The status is compared by its category: to do, in progress or done.'],
  variants: [
    {
      id: 'cloud',
      name: 'Jira Cloud',
      hint: 'The address ends with atlassian.net',
      exampleAddress: 'https://harbor.atlassian.net',
      needs: [BROWSE, 'An API token of your Atlassian account, and the email address of that account.'],
      token: {
        name: 'API token without scopes',
        steps: [
          'Open the page **API tokens** of your Atlassian account.',
          'Select **Create API token**. Do not select **Create API token with scopes**: such tokens use another address and do not work in BeadSpec+.',
          'Enter a name and an expiration date.',
          'Select **Create** and copy the token.',
        ],
        rights: 'A token without scopes can do everything that your account can do in Jira, including changes. Atlassian has no read-only variant of it. For a strict limit, use an account that may only read the project.',
        expires: 'After 1 to 365 days. The default is one year.',
        page: () => 'https://id.atlassian.com/manage-profile/security/api-tokens', pageLabel: 'Create the token at Atlassian',
      },
      fields: [
        { label: 'Address', example: 'https://harbor.atlassian.net', where: 'The address of your Jira in the browser. BeadSpec+ removes the part after the host name.' },
        JIRA_KEY,
        { label: 'Email address of your account', example: 'maya@harbor.example', where: 'The address that you sign in to Atlassian with. The token must belong to this account.' },
      ],
      problems: jiraProblems({
        wrongToken: ['The email address belongs to another account than the token.', 'The token was created with scopes. Create one with **Create API token**.', 'The token has expired. Create a new one.'],
        notFound: ['The project key is wrong, or your account may not see the project. Open an issue of the project in the browser to check both.'],
        limit: 'Atlassian limits the requests of an account.',
      }),
      copy: ({ address, project, account }) => jiraCopy(address, project, account),
      sources: [
        { label: 'Atlassian: Manage API tokens', url: 'https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/' },
        { label: 'Jira Cloud: Rate limiting', url: 'https://developer.atlassian.com/cloud/jira/platform/rate-limiting/' },
      ],
    },
    {
      id: 'server',
      name: 'Jira Data Center',
      hint: 'Your company runs Jira on its own address',
      exampleAddress: 'https://jira.company.example',
      needs: [BROWSE, 'Jira 8.14 or later. Personal access tokens do not exist in earlier versions.', 'A connection to the server, often through the VPN of the company.'],
      token: {
        name: 'Personal access token',
        steps: [
          'Open your avatar > **Profile**.',
          'Select **Personal access tokens** in the menu on the left.',
          'Select **Create token**, enter a name and, if you want, an expiry date.',
          'Select **Create** and copy the token. Jira shows it only once.',
        ],
        rights: 'The token can do everything that your account can do in Jira, including changes. For a strict limit, use an account that may only read the project.',
        expires: 'You choose the date. An administrator can set a maximum, which is 365 days by default.',
        page: web => `${web}/secure/ViewProfile.jspa`, pageLabel: 'Open your Jira profile',
      },
      fields: [
        { label: 'Address', example: 'https://jira.company.example', where: 'The address of your Jira in the browser, up to the part before `/browse`, `/projects` or `/secure`. If Jira is in a folder, include it: `https://company.example/jira`.' },
        JIRA_KEY,
      ],
      problems: jiraProblems({
        wrongToken: ['The token has expired or was revoked. Create a new one.', 'The token is an API token of Jira Cloud. Data Center needs a personal access token.'],
        notFound: ['The project key is wrong, or your account may not see the project. Open an issue of the project in the browser to check both.', 'Jira is in a folder of the server, and the folder is missing in the address.'],
        limit: 'An administrator of the server sets the limit.',
      }),
      copy: ({ address, project }) => jiraCopy(address, project, null),
      sources: [{ label: 'Atlassian: Personal access tokens in Data Center', url: 'https://confluence.atlassian.com/enterprise/using-personal-access-tokens-1026032365.html' }],
    },
  ],
}

const TEAM_ID = '00000000-0000-0000-0000-000000000000'

const LINEAR: TrackerGuide = {
  kind: 'linear',
  name: 'Linear',
  question: null,
  compared: ['The priorities Urgent, High, Medium and Low correspond to P0 to P3. An issue without a priority is not compared by priority.'],
  variants: [
    {
      id: 'cloud',
      name: 'Linear',
      hint: 'Linear runs only at linear.app. There is no version for own servers',
      exampleAddress: 'https://linear.app',
      needs: ['A Linear account that can see the team.', 'A personal API key. An administrator can disallow keys of members under **Settings** > **Administration** > **API**.'],
      token: {
        name: 'Personal API key',
        steps: [
          'In Linear, open **Settings** > **Account** > **Security & Access**.',
          'Create a new personal API key and give it a name.',
          'Limit the permissions to **Read**, and the access to the team that you connect.',
          'Create the key and copy it.',
        ],
        rights: 'Permission **Read**, for one team.',
        expires: 'The documentation of Linear names no expiry date. Delete the key on the same page when you no longer need it.',
        page: () => 'https://linear.app/settings/account/security', pageLabel: 'Create the key in Linear',
      },
      fields: [{ label: 'Team key', example: 'HAR', where: 'The first part of an issue name: HAR in HAR-42. Linear calls it **Identifier**, in the settings of the team under **General**.' }],
      problems: [
        { message: 'Linear does not accept the token', status: '401', causes: ['The key is incomplete or was deleted. Create a new one.'] },
        { message: 'Linear does not find this project', causes: ['The team key is wrong. Enter only the letters before the hyphen.', 'The key is limited to other teams, or your account does not see this private team.'] },
        ...commonProblems('Linear', 'Linear allows 2,500 requests per hour and user. BeadSpec+ needs one request per 100 issues.'),
      ],
      copy: () => ({
        rights: 'To copy from Linear, the permission **Read** is enough. To copy to Linear, the key also needs **Write**.',
        variables: [{ name: 'LINEAR_API_KEY', value: null }],
        commands: [
          { command: 'bd linear teams', does: 'Lists your teams with their IDs. `bd` needs the ID, where BeadSpec+ needs the key.', changes: null },
          config('linear.team_id', TEAM_ID, 'Sets the team. Replace the zeros with the ID from the list.'),
          config('linear.state_map.backlog', 'open', 'Assigns the states of Linear to those of Beads. Without these settings, `bd` copies nothing.'),
          config('linear.state_map.unstarted', 'open', 'Issues that are planned.'),
          config('linear.state_map.started', 'in_progress', 'Issues that someone works on.'),
          config('linear.state_map.completed', 'closed', 'Finished issues.'),
          config('linear.state_map.canceled', 'closed', 'Canceled issues.'),
          ...syncCommands('linear', 'Linear'),
        ],
        cautions: COPY_CAUTIONS,
      }),
      sources: [
        { label: 'Linear: API and webhooks', url: 'https://linear.app/docs/api-and-webhooks' },
        { label: 'Linear: Rate limiting', url: 'https://linear.app/developers/rate-limiting' },
        { label: 'Linear: Teams', url: 'https://linear.app/docs/teams' },
      ],
    },
  ],
}

export const GUIDES: Record<TrackerKind, TrackerGuide> = { linear: LINEAR, jira: JIRA, github: GITHUB, gitlab: GITLAB }

export const guideVariant = (kind: TrackerKind, id: string): GuideVariant =>
  GUIDES[kind].variants.find(variant => variant.id === id) ?? GUIDES[kind].variants[0]

/** What BeadSpec+ does with the issues of every service. */
export const COMPARED = [
  'A bead belongs to an issue if its field `external_ref` names that issue. BeadSpec+ never guesses a pair from similar titles.',
  'The title, the status and the priority of each pair are compared.',
  'Assignees and labels of the tracker are shown, but not compared. Descriptions, comments, attachments and links between issues are not read.',
  'At most 10,000 issues are read, the most recently changed first.',
]
