import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceStore } from '../src/workspace/store.js'
import { ToolRegistry } from '../src/tools/registry.js'
import { registerMediaTools } from '../src/tools/media.js'

test('multiagent media tools save generated documents as workspace artifacts', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'media-tools-test-secret-with-more-than-32-characters'
  const workspace = new WorkspaceStore(':memory:')
  const workspaceId = workspace.createWorkspace('Criar relatório')
  const registry = new ToolRegistry()
  registerMediaTools(registry, workspace, workspaceId)
  try {
    const tools = registry.listForAgent('media').map(item => item.name)
    assert.ok(tools.includes('documents.create'))
    assert.ok(tools.includes('audio.voice.generate'))
    assert.ok(tools.includes('video.generate'))
    assert.ok(tools.includes('video.addaudio'))
    assert.equal(registry.listForAgent('media').find(item => item.name === 'video.generate')?.timeoutMs, 720000)
    assert.ok(tools.includes('media.analyze'))
    const result = await registry.execute('media', 'documents.create', {
      title: 'Relatório VIVANT',
      content: 'Conteúdo criado pelo agente multimodal.',
      format: 'pdf'
    })
    const output = result.output as { id: string; filename: string; downloadUrl: string | null; markdownLink: string | null }
    assert.equal(output.filename, 'relatorio-vivant.pdf')
    assert.ok(output.id)
    assert.ok(output.downloadUrl)
    assert.ok(output.markdownLink?.includes(output.downloadUrl))
    const saved = workspace.getArtifact(workspaceId, output.id)
    assert.ok(saved)
    assert.equal(saved.mimeType, 'application/pdf')
    assert.equal(saved.content.subarray(0, 8).toString('latin1'), '%PDF-1.4')
    await assert.rejects(
      registry.execute('audit', 'documents.create', {
        title: 'Bloqueado', content: 'x', format: 'pdf'
      }),
      /sem permissão/
    )
  } finally {
    workspace.close()
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})


test('media tool forwards cancellation and does not save an incomplete image artifact', async () => {
  const previousKey = process.env.OPENAI_API_KEY
  const previousFetch = globalThis.fetch
  process.env.OPENAI_API_KEY = 'media-tool-cancellation-test-key'
  const workspace = new WorkspaceStore(':memory:')
  const workspaceId = workspace.createWorkspace('Cancelar geração de imagem')
  const registry = new ToolRegistry()
  registerMediaTools(registry, workspace, workspaceId)
  const controller = new AbortController()
  let providerSignal: AbortSignal | undefined
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    providerSignal = init?.signal as AbortSignal
    return await new Promise<Response>((_resolve, reject) => {
      providerSignal?.addEventListener('abort', () => reject(
        providerSignal?.reason instanceof Error
          ? providerSignal.reason
          : new Error('aborted')
      ), { once: true })
    })
  }) as typeof fetch

  try {
    const pending = registry.execute('media', 'image.generate', {
      prompt: 'Uma montanha ao amanhecer.'
    }, controller.signal)
    await new Promise(resolve => setTimeout(resolve, 0))
    assert.ok(providerSignal)
    controller.abort(new Error('cancelado pelo usuário'))
    await assert.rejects(pending, /cancelado pelo usuário/)
    assert.equal(providerSignal.aborted, true)
    assert.equal(workspace.listArtifacts(workspaceId).length, 0)
  } finally {
    globalThis.fetch = previousFetch
    workspace.close()
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previousKey
  }
})
