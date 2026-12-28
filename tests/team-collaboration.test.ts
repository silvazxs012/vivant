import test from 'node:test'
import assert from 'node:assert/strict'
import { ToolRegistry } from '../src/tools/registry.js'
import {
  TeamMessageBus,
  registerTeamTools
} from '../src/tools/team.js'

test('agente publica descoberta no quadro compartilhado', async () => {
  const registry = new ToolRegistry()
  const bus = new TeamMessageBus()
  registerTeamTools(registry, bus)

  const result = await registry.execute(
    'programming',
    'team.publish.programming',
    { message: 'A API já possui autenticação.' }
  )

  assert.equal(result.output && (result.output as any).published, true)
  assert.equal(bus.size, 1)
})

test('outro agente consegue consultar descoberta compartilhada', async () => {
  const registry = new ToolRegistry()
  const bus = new TeamMessageBus()
  registerTeamTools(registry, bus)

  await registry.execute(
    'programming',
    'team.publish.programming',
    { message: 'A API utiliza autenticação por token.' }
  )

  const result = await registry.execute(
    'research',
    'team.read.research',
    {}
  )

  const output = result.output as {
    messages: Array<{ agentId: string; content: string }>
  }

  assert.equal(output.messages.length, 1)
  assert.equal(output.messages[0].agentId, 'programming')
  assert.match(output.messages[0].content, /autenticação/)
})

test('agente não consulta ferramenta de outro agente', async () => {
  const registry = new ToolRegistry()
  registerTeamTools(registry, new TeamMessageBus())

  await assert.rejects(
    registry.execute(
      'research',
      'team.publish.programming',
      { message: 'Teste' }
    ),
    /permissão/
  )
})

test('quadro limita mensagens e tamanho de cada contribuição', () => {
  const bus = new TeamMessageBus()

  for (let i = 0; i < 40; i++) {
    bus.publish('programming', 'x'.repeat(1200))
  }

  assert.equal(bus.size, 30)
  assert.equal(bus.read('research').length, 6)
  assert.equal(bus.read('research')[0].content.length, 900)
})

test('mensagens próprias não são retornadas ao próprio agente', () => {
  const bus = new TeamMessageBus()
  bus.publish('programming', 'Descoberta')

  assert.equal(bus.read('programming').length, 0)
})
