import { serverValueCorpus } from '../src/server-value-corpus'
import { measureSource, renderReport, type SeedPlanReport } from '../src/server-value-plan-report'

const report: SeedPlanReport = { rows: [], failures: [] }
const prefix = process.argv[2] === '--fixture-prefix' ? process.argv[3] : undefined

for await (const source of serverValueCorpus(prefix, prefix !== undefined)) {
  try {
    measureSource(report, source)
  } catch (error) {
    report.failures.push(`${source.path}: ${error}`)
  }
}
console.log(renderReport(report.rows, report.failures))
