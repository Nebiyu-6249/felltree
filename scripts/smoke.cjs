// Plain Node smoke test of the built package, no test runner, so it runs on
// every supported Node version: require(), import, and killTree.
const assert = require('node:assert')
const { spawn } = require('node:child_process')
const path = require('node:path')

const fixture = path.join(__dirname, '..', 'test', 'fixtures', 'tree.cjs')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const alive = (pid) => {
  // Linux: a zombie has exited and only waits to be reaped, for example by a
  // container's PID 1 that never reaps. Count it as gone.
  if (process.platform === 'linux') {
    try {
      const s = require('node:fs').readFileSync(`/proc/${pid}/stat`, 'latin1')
      return !/^[ZX]/.test(s.slice(s.lastIndexOf(')') + 2))
    } catch {
      return false
    }
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

async function tree(flags = []) {
  const root = spawn(process.execPath, [fixture, '3', ...flags], { stdio: ['ignore', 'pipe', 'inherit'] })
  let out = ''
  root.stdout.on('data', (d) => (out += d))
  for (let i = 0; i < 400; i++) {
    const pids = out.split('\n').filter(Boolean).map(Number)
    if (pids.length === 3) return { root, pids }
    await sleep(25)
  }
  throw new Error('tree did not start')
}

async function gone(pids) {
  for (let i = 0; i < 100; i++) {
    if (!pids.some(alive)) return
    await sleep(50)
  }
  pids.forEach((p) => alive(p) && process.kill(p, 'SIGKILL'))
  throw new Error(`still running: ${pids.filter(alive)}`)
}

;(async () => {
  const cjs = require('../dist/index.cjs')
  const esm = await import('../dist/index.mjs')
  assert.strictEqual(typeof cjs, 'function')
  assert.strictEqual(typeof esm.default, 'function')

  let t = await tree()
  await new Promise((resolve, reject) => cjs(t.root.pid, (e) => (e ? reject(e) : resolve())))
  await gone(t.pids)

  t = await tree()
  esm.default(t.root.pid)
  await gone(t.pids)

  t = await tree(['trap'])
  const r = await esm.killTree(t.root.pid, { forceAfter: 300 })
  assert.deepStrictEqual(r.remaining, [])
  await gone(t.pids)

  console.log(`smoke ok on node ${process.version}`)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
