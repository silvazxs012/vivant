import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const baseURL = 'http://127.0.0.1:8788'
const evidenceDir = 'artifacts/lab'
await mkdir(evidenceDir, { recursive: true })
const server = spawn('npm', ['run', 'dev'], {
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
  page.on('console', message => {
    if (message.type() === 'error') pageErrors.push(message.text())
  })

  const health = await page.request.get(baseURL + '/api/health')
  if (!health.ok()) throw new Error('Health endpoint falhou.')
  const status = await page.request.get(baseURL + '/')
  const statusBody = await status.json()
  if (statusBody.name !== 'VIVANT' || statusBody.status !== 'operational') {
    throw new Error('Endpoint de status inesperado.')
  }

  await page.goto(baseURL + '/app', { waitUntil: 'networkidle' })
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
  server.kill('SIGTERM')
}
