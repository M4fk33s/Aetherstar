#!/usr/bin/env node
// Compares a cold-launch trace with the next launch's: is the GPU shader cache used after a restart?
// See electron/diagnostics/trace-compare.cjs.
//
//   node scripts/compare-traces.cjs <cold.json> <warm.json>
'use strict'

const fs = require('node:fs')
const { compareTraces, formatComparison } = require('../electron/diagnostics/trace-compare.cjs')

function main(argv) {
  const files = argv.slice(2).filter((arg) => !arg.startsWith('--'))
  if (files.length !== 2) {
    console.error('usage: node scripts/compare-traces.cjs <cold.json> <warm.json>')
    return 2
  }
  const traces = []
  for (const file of files) {
    try {
      traces.push(JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch (error) {
      console.error(`Could not read ${file}: ${error.message}`)
      return 1
    }
  }
  console.log(formatComparison(compareTraces(traces[0], traces[1])))
  return 0
}

process.exitCode = main(process.argv)
