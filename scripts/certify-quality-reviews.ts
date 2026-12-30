import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { certifySemanticReviews, type SemanticReview } from '../src/improvement/semantic-review.js'

interface BenchmarkRunEvidence {
  id: string
  results: Array<{
    caseId: string
    status: string
    answer: string | null
  }>
}

const reviewPath = resolve(process.argv[2] || 'reports/quality-reviews.json')
const runPath = resolve(process.argv[3] || 'reports/quality-run.json')
const [reviewRaw, runRaw] = await Promise.all([
  readFile(reviewPath, 'utf8'),
  readFile(runPath, 'utf8')
])
const reviews = JSON.parse(reviewRaw) as SemanticReview[]
const run = JSON.parse(runRaw) as BenchmarkRunEvidence

if (!Array.isArray(reviews) || !run || typeof run.id !== 'string' || !Array.isArray(run.results)) {
  throw new Error('Arquivo de revisões ou evidências de benchmark inválido.')
}

const evidenceByCase = new Map(run.results.map(item => [item.caseId, item]))
for (const review of reviews) {
  if (review.runId !== run.id) {
    throw new Error('A revisão não pertence ao arquivo de execução informado.')
  }
  const evidence = evidenceByCase.get(review.caseId)
  if (!evidence || evidence.status !== 'completed' || typeof evidence.answer !== 'string') {
    throw new Error(`O caso ${review.caseId} não possui resposta completa e válida nesta execução.`)
  }
  const answerHash = createHash('sha256').update(evidence.answer, 'utf8').digest('hex')
  if (answerHash !== review.answerSha256) {
    throw new Error(`Hash da resposta divergente no caso ${review.caseId}.`)
  }
}

const certification = certifySemanticReviews(reviews)
const report = {
  createdAt: new Date().toISOString(),
  runId: run.id,
  reviewFile: reviewPath,
  runFile: runPath,
  reviewerCount: new Set(reviews.map(item => item.reviewerId)).size,
  dimensions: certification,
  approvedDimensions: certification.filter(item => item.approved).length,
  totalDimensions: certification.length,
  allApproved: certification.every(item => item.approved)
}

await mkdir('reports', { recursive: true })
const outputPath = join('reports', `quality-certification-${run.id}.json`)
await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
console.log(JSON.stringify({ outputPath, ...report }, null, 2))

if (!report.allApproved) process.exitCode = 1
