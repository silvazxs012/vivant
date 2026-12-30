import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { certifySemanticReviews, type SemanticReview } from '../src/improvement/semantic-review.js'

const inputPath = resolve(process.argv[2] || 'reports/quality-reviews.json')
const raw = await readFile(inputPath, 'utf8')
const reviews = JSON.parse(raw) as SemanticReview[]
if (!Array.isArray(reviews)) {
  throw new Error('O arquivo de revisões deve conter uma lista JSON.')
}

const certification = certifySemanticReviews(reviews)
const report = {
  createdAt: new Date().toISOString(),
  reviewFile: inputPath,
  reviewerCount: new Set(reviews.map(item => item.reviewerId)).size,
  dimensions: certification,
  approvedDimensions: certification.filter(item => item.approved).length,
  totalDimensions: certification.length,
  allApproved: certification.every(item => item.approved)
}

await mkdir('reports', { recursive: true })
const outputPath = join('reports', 'quality-certification.json')
await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
console.log(JSON.stringify({ outputPath, ...report }, null, 2))

if (!report.allApproved) process.exitCode = 1
