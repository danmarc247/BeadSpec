// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { ImportWorkflow } from '../ImportWorkflow'

afterEach(cleanupApps)

async function open(project: string, answer: () => unknown) {
  const calls = mockCommands({ pick_folder: () => '/downloads/spike', import_workflow: answer })
  await renderApp(<ImportWorkflow project={project} onClose={() => {}} />)
  return { imports: () => calls.filter(call => call.command === 'import_workflow').map(call => call.args) }
}

describe('ImportWorkflow', () => {
  it('copies the chosen folder into the project or for all projects', async () => {
    const { imports } = await open('/projects/harbor', () => 'spike')
    expect(button('Import workflow').hasAttribute('disabled')).toBe(true)
    await click(button('Choose folder…'))
    await settle()
    expect(document.body.textContent).toContain('/downloads/spike')
    await click(document.querySelector('input[value=all]')!)
    await click(button('Import workflow'))
    await settle()
    expect(imports()).toEqual([{ projectPath: '/projects/harbor', folder: '/downloads/spike', forAllProjects: true }])
    expect(document.body.querySelector('[role=status]')?.textContent).toContain('“spike”')
  })

  it('shows what is wrong with the folder and keeps the choice', async () => {
    await open('/projects/harbor', () => { throw 'This folder has no schema.yaml.' })
    await click(button('Choose folder…'))
    await settle()
    await click(button('Import workflow'))
    await settle()
    expect(document.body.querySelector('[role=alert]')?.textContent).toBe('This folder has no schema.yaml.')
    expect(document.body.textContent).toContain('/downloads/spike')
  })

  it('offers the project only when OpenSpec runs in WSL', async () => {
    await open('wsl://Ubuntu/projects/harbor', () => 'spike')
    expect(document.querySelector('input[value=all]')).toBeNull()
  })
})
