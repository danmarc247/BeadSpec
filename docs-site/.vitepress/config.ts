import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'BeadSpec+',
  description: 'Desktop and web control plane for OpenSpec plans, Beads task graphs, coding agents, code maps, and token spend.',
  base: '/BeadSpecPlus/',
  // Default to true OLED black; visitors can toggle to crisp Light mode from the top nav bar.
  appearance: 'dark',

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/BeadSpecPlus/favicon.svg' }],
    ['link', { rel: 'icon', sizes: '16x16 32x32 48x48', href: '/BeadSpecPlus/favicon.ico' }],
    ['link', { rel: 'apple-touch-icon', href: '/BeadSpecPlus/apple-touch-icon.png' }],
    ['meta', { name: 'theme-color', content: '#000000' }],
  ],

  themeConfig: {
    logo: '/logo.png',
    siteTitle: 'BeadSpec+',

    nav: [
      { text: 'Try the Simulation', link: '/demo' },
      { text: 'Do I Need This?', link: '/fit-check' },
      { text: 'Install & Build', link: '/guide/installation' },
      { text: 'Docs', link: '/guide/software-factories' },
      { text: 'Tools', link: '/guide/integrations' },
      { text: 'Releases', link: 'https://github.com/danmarc247/BeadSpecPlus/releases' },
    ],

    sidebar: [
      {
        text: 'Getting Started',
        items: [
          { text: 'Do I Need a Software Factory?', link: '/fit-check' },
          { text: 'Try the Simulation', link: '/demo' },
          { text: 'Software Factories', link: '/guide/software-factories' },
          { text: 'Installation & Build from Source', link: '/guide/installation' },
          { text: 'Quick Start', link: '/guide/quick-start' },
          { text: 'How the Tools Fit', link: '/guide/how-the-tools-fit' },
          { text: 'Relationship with bd', link: '/guide/relationship-with-bd' },
        ],
      },
      {
        text: 'Core Views & Dashboards',
        items: [
          { text: 'Projects & Environments', link: '/guide/features/projects' },
          { text: 'Views & Unified Work', link: '/guide/features/views' },
          { text: 'Cost Analysis', link: '/guide/features/cost-analysis' },
          { text: 'Task List', link: '/guide/features/task-list' },
          { text: 'Task Detail', link: '/guide/features/task-detail' },
          { text: 'Code Changes', link: '/guide/features/code-changes' },
          { text: 'Dependency Graph', link: '/guide/features/dependency-graph' },
          { text: 'Workspace Tabs', link: '/guide/features/workspace-tabs' },
          { text: 'Needs you', link: '/guide/features/needs-you' },
          { text: 'Health & Formulas', link: '/guide/features/health-and-formulas' },
          { text: 'Command Palette', link: '/guide/features/command-palette' },
          { text: 'Quick Capture', link: '/guide/features/quick-capture' },
          { text: 'System Tray & Notifications', link: '/guide/features/notifications' },
          { text: 'System Tray', link: '/guide/features/tray' },
          { text: 'Settings & OLED Theme', link: '/guide/features/settings' },
          { text: 'Web View & CLI Server', link: '/guide/features/web-companion' },
          { text: 'Tools & Updates', link: '/guide/features/tools-and-updates' },
          { text: 'Learn', link: '/guide/features/learn' },
          { text: 'Help', link: '/guide/features/help' },
        ],
      },
      {
        text: 'Integrated Tools',
        items: [
          { text: 'Integrations Overview', link: '/guide/integrations' },
          { text: 'OpenSpec Browser & Review Loop', link: '/guide/features/openspec-browser' },
          { text: 'Gas City Agent Teams', link: '/guide/features/gas-city' },
          { text: 'Gas City Packs', link: '/guide/features/packs' },
          { text: 'Chat from Slack and Discord', link: '/guide/features/gas-city-chat' },
          { text: 'GitNexus Code Maps', link: '/guide/features/gitnexus' },
          { text: 'Ruflo Memory', link: '/guide/features/ruflo-memory' },
          { text: 'Past Sessions (CASS)', link: '/guide/features/past-sessions' },
          { text: 'Issue Trackers (Linear, Jira, GH, GL)', link: '/guide/features/issue-trackers' },
          { text: 'Connect an Issue Tracker', link: '/guide/features/connect-issue-tracker' },
          { text: 'Coding Agents', link: '/guide/coding-agents' },
          { text: 'MCP Server', link: '/guide/mcp-server' },
          { text: 'Agent Environments', link: '/guide/agent-environments' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Large Projects', link: '/guide/large-projects' },
          { text: 'Keyboard Shortcuts', link: '/guide/keyboard-shortcuts' },
          { text: 'Troubleshooting', link: '/guide/troubleshooting' },
          { text: 'Privacy & Security', link: '/guide/privacy' },
        ],
      },
      {
        text: 'Contributing',
        items: [
          { text: 'Getting Started', link: '/contributing/' },
          { text: 'Architecture', link: '/contributing/architecture' },
          { text: 'OpenSpec Workflow', link: '/contributing/openspec-workflow' },
          { text: 'Design System', link: '/contributing/design-system' },
          { text: 'Testing', link: '/contributing/testing' },
          { text: 'Introductions', link: '/contributing/introductions' },
          { text: 'Release Process', link: '/contributing/release-process' },
        ],
      },
    ],

    socialLinks: [
      { icon: 'github', link: 'https://github.com/danmarc247/BeadSpecPlus' },
    ],

    search: {
      provider: 'local',
    },

    editLink: {
      pattern: 'https://github.com/danmarc247/BeadSpecPlus/edit/main/docs-site/:path',
      text: 'Edit this page on GitHub',
    },

    footer: {
      message: 'Released under the MIT or Apache-2.0 License. Built on open tools — your repository owns every file.',
      copyright: 'BeadSpec+ (based on BeadSpec by Dean Hart)',
    },
  },
})
