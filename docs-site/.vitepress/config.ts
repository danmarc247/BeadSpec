import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'BeadSpec+',
  description: 'A native desktop GUI for the Beads issue tracker',
  base: '/BeadSpecPlus/',

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/BeadSpecPlus/favicon.svg' }],
    ['link', { rel: 'icon', sizes: '16x16 32x32 48x48', href: '/BeadSpecPlus/favicon.ico' }],
    ['link', { rel: 'apple-touch-icon', href: '/BeadSpecPlus/apple-touch-icon.png' }],
  ],

  themeConfig: {
    logo: '/logo.png',
    siteTitle: 'BeadSpec+',

    nav: [
      { text: 'Guide', link: '/guide/installation' },
      { text: 'Contributing', link: '/contributing/' },
      { text: 'Changelog', link: 'https://github.com/danmarc247/BeadSpecPlus/blob/main/CHANGELOG.md' },
      { text: 'Releases', link: 'https://github.com/danmarc247/BeadSpecPlus/releases' },
    ],

    sidebar: [
      {
        text: 'Getting Started',
        items: [
          { text: 'Installation', link: '/guide/installation' },
          { text: 'Quick Start', link: '/guide/quick-start' },
          { text: 'How the Tools Fit', link: '/guide/how-the-tools-fit' },
          { text: 'Relationship with bd', link: '/guide/relationship-with-bd' },
        ],
      },
      {
        text: 'Features',
        items: [
          { text: 'Projects & Environments', link: '/guide/features/projects' },
          { text: 'Views', link: '/guide/features/views' },
          { text: 'Cost Analysis', link: '/guide/features/cost-analysis' },
          { text: 'Task List', link: '/guide/features/task-list' },
          { text: 'Task Detail', link: '/guide/features/task-detail' },
          { text: 'Code Changes', link: '/guide/features/code-changes' },
          { text: 'Dependency Graph', link: '/guide/features/dependency-graph' },
          { text: 'Workspace Tabs', link: '/guide/features/workspace-tabs' },
          { text: 'Command Palette', link: '/guide/features/command-palette' },
          { text: 'Health & Formulas', link: '/guide/features/health-and-formulas' },
          { text: 'Needs you', link: '/guide/features/needs-you' },
          { text: 'Quick Capture', link: '/guide/features/quick-capture' },
          { text: 'System Tray', link: '/guide/features/tray' },
          { text: 'Notifications', link: '/guide/features/notifications' },
          { text: 'Settings', link: '/guide/features/settings' },
          { text: 'Web View & CLI Server', link: '/guide/features/web-companion' },
          { text: 'Tools & Updates', link: '/guide/features/tools-and-updates' },
          { text: 'Learn', link: '/guide/features/learn' },
          { text: 'Help', link: '/guide/features/help' },
        ],
      },
      {
        text: 'Integrations',
        items: [
          { text: 'Integrations Overview', link: '/guide/integrations' },
          { text: 'Issue Trackers', link: '/guide/features/issue-trackers' },
          { text: 'Connect an Issue Tracker', link: '/guide/features/connect-issue-tracker' },
          { text: 'Gas City', link: '/guide/features/gas-city' },
          { text: 'Gas City Packs', link: '/guide/features/packs' },
          { text: 'Chat from Slack and Discord', link: '/guide/features/gas-city-chat' },
          { text: 'OpenSpec Browser', link: '/guide/features/openspec-browser' },
          { text: 'GitNexus', link: '/guide/features/gitnexus' },
          { text: 'Ruflo Memory', link: '/guide/features/ruflo-memory' },
          { text: 'Past Sessions', link: '/guide/features/past-sessions' },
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
          { text: 'Privacy', link: '/guide/privacy' },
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

    editLink: {
      pattern: 'https://github.com/danmarc247/BeadSpecPlus/edit/main/docs-site/:path',
      text: 'Edit this page on GitHub',
    },

    footer: {
      message: 'Released under the MIT OR Apache-2.0 License.',
      copyright: 'Copyright © 2026 Dean Hart',
    },

    search: {
      provider: 'local',
    },
  },
})
