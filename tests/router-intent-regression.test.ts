import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectAgents } from '../src/orchestrator/router.js'

for (const [message, agent] of [
  ['Revise o texto do e-mail', 'communication'],
  ['Corrija a história', 'communication'],
  ['Liste fontes de notícias', 'research'],
  ['Leia o arquivo PDF anexado', 'media'],
  ['Leia o arquivo src/index.ts e revise o texto', 'programming'],
  ['Revise o código que gera PDF', 'programming'],
  ['Liste os arquivos do projeto', 'programming'],
  ['Leia o arquivo README.md', 'programming']
]) {
  test('routing: ' + message, () => {
    assert.deepEqual(selectAgents(message), [agent, 'audit', 'synthesis'])
  })
}
