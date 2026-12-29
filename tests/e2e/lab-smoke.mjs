import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const baseURL = 'http://127.0.0.1:8788'
const evidenceDir = 'artifacts/lab'
await mkdir(evidenceDir, { recursive: true })
const server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/index.ts'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: '8788' },
  stdio: ['ignore', 'pipe', 'pipe']
})
let serverLog = ''
server.stdout.on('data', chunk => { serverLog += chunk.toString() })
server.stderr.on('data', chunk => { serverLog += chunk.toString() })

let browser
try {
  let healthy = false
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(baseURL + '/api/health')
      if (response.ok) { healthy = true; break }
    } catch {}
    await delay(500)
  }
  if (!healthy) throw new Error('Servidor não iniciou em 20 segundos.\n' + serverLog)

  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } })
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))

  const health = await page.request.get(baseURL + '/api/health')
  if (!health.ok()) throw new Error('Health endpoint falhou.')
  const status = await page.request.get(baseURL + '/')
  const statusBody = await status.json()
  if (statusBody.name !== 'VIVANT' || statusBody.status !== 'operational') {
    throw new Error('Endpoint de status inesperado.')
  }

  await page.goto(baseURL + '/app', { waitUntil: 'networkidle' })
  const background = await page.locator('body').evaluate(element => getComputedStyle(element).backgroundColor)
  if (background !== 'rgb(0, 0, 0)') throw new Error('Tema principal não está preto: ' + background)
  await page.screenshot({ path: evidenceDir + '/desktop.png', fullPage: true })
  if (!(await page.locator('#chat-input').count())) throw new Error('Composer não encontrado.')
  if (!(await page.locator('#conversation-list').count())) throw new Error('Lista de conversas não encontrada.')
  if (!(await page.locator('#new-chat').count())) throw new Error('Ação nova conversa não encontrada.')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.screenshot({ path: evidenceDir + '/mobile.png', fullPage: true })
  const composer = page.locator('#chat-input')
  const composerBox = await composer.boundingBox()
  if (!composerBox || composerBox.width > 370) throw new Error('Composer excede a largura móvel.')

  const mobileFontSize = await composer.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize))
  if (mobileFontSize < 15) throw new Error('Texto do composer está pequeno demais no mobile: ' + mobileFontSize)
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  if (mobileOverflow) throw new Error('A interface apresenta rolagem horizontal no mobile.')
  await page.locator('#mobile-menu').click()
  await page.locator('#sidebar.open').waitFor({ state: 'visible' })
  if (!(await page.locator('#mobile-scrim.show').isVisible())) throw new Error('Fundo do menu mobile não foi exibido.')
  await page.locator('#mobile-scrim').click({ position: { x: 350, y: 400 } })
  await page.waitForFunction(() => !document.querySelector('#sidebar').classList.contains('open'))

  await page.setViewportSize({ width: 1365, height: 900 })
  await page.reload({ waitUntil: 'domcontentloaded' })

  const originHeaders = { Origin: baseURL }
  const created = await page.request.post(baseURL + '/api/workspaces', {
    headers: originHeaders,
    data: { message: 'Lab test conversation' }
  })
  if (created.status() !== 201) throw new Error('Não foi possível criar conversa de teste.')
  const workspace = await created.json()
  await page.reload({ waitUntil: 'networkidle' })
  const row = page.locator('.conversation-row').filter({ hasText: 'Lab test conversation' })
  await row.waitFor({ state: 'visible' })
  await row.getByRole('button', { name: 'Fixar conversa' }).click()
  await row.getByRole('button', { name: 'Desafixar conversa' }).waitFor()
  const pinned = await page.request.get(baseURL + '/api/workspaces?limit=100', { headers: originHeaders })
  const pinnedRows = await pinned.json()
  if (!pinnedRows.workspaces.some(item => item.id === workspace.workspaceId && Number(item.pinned) === 1)) {
    throw new Error('Fixar conversa não persistiu.')
  }
  await row.getByRole('button', { name: 'Desafixar conversa' }).click()
  await row.getByRole('button', { name: 'Fixar conversa' }).waitFor()
  const unpinned = await page.request.get(baseURL + '/api/workspaces?limit=100', { headers: originHeaders })
  const unpinnedRows = await unpinned.json()
  if (!unpinnedRows.workspaces.some(item => item.id === workspace.workspaceId && Number(item.pinned) === 0)) {
    throw new Error('Desafixar conversa não persistiu.')
  }
  await row.getByRole('button', { name: 'Fixar conversa' }).click()
  await row.getByRole('button', { name: 'Desafixar conversa' }).waitFor()
  page.once('dialog', dialog => dialog.accept())
  await row.getByRole('button', { name: 'Apagar conversa' }).click()
  const deleted = await page.request.get(baseURL + '/api/workspaces/' + workspace.workspaceId, { headers: originHeaders })
  if (deleted.status() !== 404) throw new Error('Apagar conversa não removeu o registro.')

  if (pageErrors.length) {
    await writeFile(evidenceDir + '/browser-errors.txt', pageErrors.join('\n'))
    throw new Error('Erros no navegador:\n' + pageErrors.join('\n'))
  }

  await writeFile(evidenceDir + '/result.txt', 'VIVANT LAB: smoke tests passed\nHealth, status, app route, desktop/mobile layout and browser console verified.')
  process.stdout.write('VIVANT LAB: smoke tests passed\n')
} catch (error) {
  await writeFile(evidenceDir + '/server-log.txt', serverLog)
  throw error
} finally {
  if (browser) await browser.close()
  await writeFile(evidenceDir + '/server.log', serverLog)
  server.kill('SIGTERM')
}
