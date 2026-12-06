import { verifyPr } from './verify-pr.js'

try {
  process.exitCode = await verifyPr()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
