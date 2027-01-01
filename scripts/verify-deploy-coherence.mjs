#!/usr/bin/env node
// scripts/verify-deploy-coherence.mjs
//
// Assert the deployed web bundle and the Worker report the SAME commit hash,
// and, with --wait, that it is the commit this checkout just built.
//
// Why this exists: `wrangler deploy`'s `build.command` regenerates
// `worker/src/buildInfo.ts` but does not re-run `vite build`. If someone
// runs `vite build` on a dirty tree, then `git commit`, then `wrangler
// deploy` without rebuilding, the Worker's `/health` shows the clean
// commit hash but the already-built JS bundle still carries the dirty
// one. The launch-screen footer then disagrees with `/health`, silently.
//
// This script hits the live endpoint, fetches every script the HTML
// references, extracts the commitHash baked into them, and compares against
// `/health`'s commitHash. Exit non-zero on mismatch.
//
// Why --wait: for some seconds after a deploy, Cloudflare serves the old
// version to some requests and the new one to others. A single look can pass
// on the old version, or fail on a mix of the two. --wait reads the expected
// commit from worker/src/buildInfo.ts and polls until several looks in a row
// show it, or fails when the time runs out.
//
// Usage:
//   node scripts/verify-deploy-coherence.mjs [URL] [--wait] [--timeout SECONDS]
//
// Default URL: https://vaders.adewale-883.workers.dev

import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

const LOOKS_IN_A_ROW = 5
const LOOK_INTERVAL_MS = 1000
const REQUEST_TIMEOUT_MS = 10_000

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { wait: { type: 'boolean', default: false }, timeout: { type: 'string', default: '90' } },
})
const BASE_URL = positionals[0] ?? 'https://vaders.adewale-883.workers.dev'

async function get(path) {
  const res = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`)
  return res
}

/** What the live site reports right now. Throws if either side has no hash. */
async function look() {
  const health = await (await get('/health')).json()
  if (!health.commitHash) throw new Error('/health returned no commitHash')

  const html = await (await get('/')).text()
  const scripts = [...new Set(html.match(/assets\/[A-Za-z0-9_-]+\.js/g) ?? [])]
  if (!scripts.length) throw new Error('no script reference in index.html')
  // Vite splits code shared between pages into chunks, so the hash can be in
  // any script the page loads, not just the entry one.
  const web = (
    await Promise.all(
      scripts.map(async (script) => {
        const source = await (await get(`/${script}`)).text()
        return [...source.matchAll(/commitHash\s*:\s*["']([^"']+)["']/g)].map((m) => ({ script, hash: m[1] }))
      }),
    )
  ).flat()
  if (!web.length) throw new Error(`no commitHash literal baked into any of: ${scripts.join(', ')}`)
  return { health, web }
}

const coherent = ({ health, web }) => web.every(({ hash }) => hash === health.commitHash)

function builtCommit() {
  const source = readFileSync(new URL('../worker/src/buildInfo.ts', import.meta.url), 'utf8')
  const hash = source.match(/commitHash:\s*"([^"]+)"/)?.[1]
  if (!hash) throw new Error('no commitHash in worker/src/buildInfo.ts')
  return hash
}

/** Look until the expected commit is settled. Gives up with the last thing seen. */
async function waitFor(expected, timeoutMs) {
  console.log(`waiting for ${expected} to go live`)
  const deadline = Date.now() + timeoutMs
  let row = 0
  for (;;) {
    let seen = null
    let error = null
    try {
      seen = await look()
    } catch (err) {
      error = err
    }
    row = seen && coherent(seen) && seen.health.commitHash === expected ? row + 1 : 0
    if (row === LOOKS_IN_A_ROW) return { seen, settled: true }
    if (Date.now() + LOOK_INTERVAL_MS > deadline) {
      console.error(`\nFAIL: ${expected} did not settle within ${timeoutMs / 1000}s.`)
      if (error) throw error
      return { seen, settled: false }
    }
    await sleep(LOOK_INTERVAL_MS)
  }
}

try {
  const timeoutMs = Number(options.timeout) * 1000
  if (!(timeoutMs > 0)) throw new Error(`--timeout must be a number of seconds, not "${options.timeout}"`)
  const expected = options.wait ? builtCommit() : null
  const { seen, settled } = expected ? await waitFor(expected, timeoutMs) : { seen: await look(), settled: true }
  const workerHash = seen.health.commitHash

  console.log(`worker /health   commitHash=${workerHash}  buildTime=${seen.health.buildTime}`)
  for (const { script, hash } of seen.web) console.log(`web bundle (${script})  commitHash=${hash}`)

  if (!coherent(seen)) {
    console.error('\nFAIL: deployed surfaces disagree on commitHash.')
    console.error('This happens when `vite build` was run on a dirty tree,')
    console.error('then committed, then `wrangler deploy` was invoked without')
    console.error('rebuilding the web bundle. Re-run `cd web && npx vite build`')
    console.error('and then `wrangler deploy` to align them.')
    process.exit(1)
  }
  if (expected && workerHash !== expected) {
    console.error(`\nFAIL: the live site is still on ${workerHash}, not ${expected}.`)
    process.exit(1)
  }
  // The time can run out while the two versions are still taking turns.
  if (!settled) process.exit(1)

  // Also flag a "-dirty" deploy — the script accepts it (sometimes you
  // deploy from a known-WIP state intentionally) but log it visibly so
  // it's not missed.
  if (workerHash.endsWith('-dirty')) {
    console.warn('\nWARN: deployed from a dirty working tree. Clean the tree')
    console.warn('and redeploy before tagging this as a release.')
  }

  console.log('\nOK: deployed surfaces are coherent.')
  process.exit(0)
} catch (err) {
  console.error('ERROR:', err.message)
  process.exit(1)
}
