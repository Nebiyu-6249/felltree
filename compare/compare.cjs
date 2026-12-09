// Runs the same test against tree-kill and felltree: start a three-level
// process tree, kill its root from a separate process with
// lib(pid, callback), then see what is still running.
//   node compare/compare.cjs [tree-kill|felltree ...]
// Then a second test: kill a process that has already exited, and record
// whether the callback got an error.
// Prints one JSON line per library and test. Exits 1 if felltree did not
// leave a clean result in both.
const { spawn } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')

const fixture = path.join(__dirname, '..', 'test', 'fixtures', 'tree.cjs')
const entries = {
  'tree-kill': require.resolve('tree-kill'),
  felltree: path.join(__dirname, '..', 'dist', 'index.cjs'),
}

function alive(pid) {
  if (process.platform === 'linux') {
    try {
      const s = readFileSync(`/proc/${pid}/stat`, 'latin1')
      const st = s.slice(s.lastIndexOf(')') + 2)[0]
      return st !== 'Z' && st !== 'X'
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function startTree() {
  const root = spawn(process.execPath, [fixture, '3'], { stdio: ['ignore', 'pipe', 'inherit'] })
  let out = ''
  root.stdout.on('data', (d) => (out += d))
  for (let i = 0; i < 200; i++) {
    const pids = out.split('\n').filter(Boolean).map(Number)
    if (pids.length === 3) return { root, pids }
    await sleep(25)
  }
  throw new Error('tree did not start')
}

function killer(lib, pid) {
  const code = `
    require(${JSON.stringify(entries[lib])})(${pid}, (err) => {
      console.log(JSON.stringify({ callback: true, error: err ? String(err.message || err).trim().split('\\n')[0] : null }))
    })
  `
  return new Promise((resolve) => {
    const k = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    k.stdout.on('data', (d) => (stdout += d))
    k.stderr.on('data', (d) => (stderr += d))
    k.on('close', (exit) => resolve({ exit, stdout, stderr }))
  })
}

async function gone(lib) {
  const done = spawn(process.execPath, ['-e', '0'])
  await new Promise((r) => done.on('close', r))
  const { exit, stdout, stderr } = await killer(lib, done.pid)
  const cb = stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l))[0]
  return {
    lib,
    test: 'already gone',
    platform: `${process.platform} ${process.arch} node ${process.version}`,
    outcome: exit !== 0 ? 'crashed' : cb && cb.error ? 'error' : 'success',
    callbackError: cb ? cb.error : null,
    crash: exit !== 0 ? (stderr.match(/^\w*Error.*$/m) || [stderr.trim().split('\n').pop()])[0] : null,
  }
}

async function run(lib) {
  const { root, pids } = await startTree()
  const { exit, stdout, stderr } = await killer(lib, root.pid)
  // Give the processes time to exit after the signal.
  let left = pids
  for (let i = 0; i < 40 && left.length; i++) {
    await sleep(50)
    left = pids.filter(alive)
  }
  for (const pid of left) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {}
  }
  const cb = stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l))[0]
  const crash = exit !== 0 ? (stderr.match(/^\w*Error.*$/m) || [stderr.trim().split('\n').pop()])[0] : null
  const outcome = exit !== 0 ? 'crashed' : left.length ? 'left running' : cb && cb.error ? 'error, all stopped' : 'clean'
  return {
    lib,
    test: 'three-level tree',
    platform: `${process.platform} ${process.arch} node ${process.version}`,
    outcome,
    leftRunning: `${left.length}/${pids.length}`,
    callbackError: cb ? cb.error : null,
    crash,
  }
}

;(async () => {
  const libs = process.argv.slice(2).length ? process.argv.slice(2) : ['tree-kill', 'felltree']
  let ok = true
  for (const lib of libs) {
    const r = await run(lib)
    console.log(JSON.stringify(r))
    if (lib === 'felltree' && r.outcome !== 'clean') ok = false
  }
  for (const lib of libs) {
    const r = await gone(lib)
    console.log(JSON.stringify(r))
    if (lib === 'felltree' && r.outcome !== 'success') ok = false
  }
  process.exitCode = ok ? 0 : 1
})()
