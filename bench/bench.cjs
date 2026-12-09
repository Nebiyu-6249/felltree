// Time from kill(pid, callback) to the callback, for tree-kill and felltree,
// on a chain of processes of the given depth.
//   node bench/bench.cjs [depth=3] [runs=10]
// Only quote numbers this script printed, with the machine it ran on.
const { spawn } = require('node:child_process')
const os = require('node:os')
const path = require('node:path')

const fixture = path.join(__dirname, '..', 'test', 'fixtures', 'tree.cjs')
const depth = Number(process.argv[2] || 3)
const runs = Number(process.argv[3] || 10)
const libs = {
  'tree-kill': require('tree-kill'),
  felltree: require('../dist/index.cjs'),
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function tree() {
  const root = spawn(process.execPath, [fixture, String(depth)], { stdio: ['ignore', 'pipe', 'inherit'] })
  let out = ''
  root.stdout.on('data', (d) => (out += d))
  while (out.split('\n').filter(Boolean).length < depth) await sleep(10)
  return { root, pids: out.split('\n').filter(Boolean).map(Number) }
}

;(async () => {
  console.log(`${os.type()} ${os.release()} ${os.arch()}, ${os.cpus()[0].model}, node ${process.version}`)
  console.log(`chain of ${depth} processes, ${runs} runs each, median time to callback`)
  for (const [name, kill] of Object.entries(libs)) {
    const times = []
    for (let i = 0; i < runs; i++) {
      const t = await tree()
      const start = process.hrtime.bigint()
      const err = await new Promise((resolve) => kill(t.root.pid, 'SIGKILL', resolve))
      times.push(Number(process.hrtime.bigint() - start) / 1e6)
      if (err) throw err
      for (const p of t.pids) {
        try {
          process.kill(p, 'SIGKILL')
        } catch {}
      }
      await sleep(50)
    }
    times.sort((a, b) => a - b)
    const med = times[Math.floor(times.length / 2)]
    console.log(`${name.padEnd(10)} median ${med.toFixed(1)} ms   min ${times[0].toFixed(1)} ms   max ${times[times.length - 1].toFixed(1)} ms`)
  }
})()
