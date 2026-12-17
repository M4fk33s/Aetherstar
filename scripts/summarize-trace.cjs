#!/usr/bin/env node
// Summarises a trace written by Ctrl+Shift+F10: what every thread was doing around each
// slow frame the page saw. See electron/diagnostics/trace-summary.cjs.
//
//   node scripts/summarize-trace.cjs <trace.json> [--before 100] [--after 50] [--paint 400] [--json]
'use strict'

const fs = require('node:fs')
const { summarizeTrace, formatSummary } = require('../electron/diagnostics/trace-summary.cjs')

function main(argv) {
  const args = argv.slice(2)
  const file = args.find((arg) => !arg.startsWith('--') && !/^\d+$/.test(arg))
  const flag = (name, fallback) => {
    const at = args.indexOf(`--${name}`)
    return at >= 0 && /^\d+$/.test(args[at + 1] || '') ? Number(args[at + 1]) : fallback
  }
  if (!file) {
    console.error('usage: node scripts/summarize-trace.cjs <trace.json> [--before 100] [--after 50] [--paint 400] [--json]')
    return 2
  }
  let trace
  try {
    trace = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    console.error(`Could not read ${file}: ${error.message}`)
    return 1
  }
  const summary = summarizeTrace(trace, { before: flag('before', 100), after: flag('after', 50), paintBefore: flag('paint', 400) })
  console.log(args.includes('--json') ? JSON.stringify(summary, null, 2) : formatSummary(summary))
  return 0
}

process.exitCode = main(process.argv)
