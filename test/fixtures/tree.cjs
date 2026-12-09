// A process tree for tests. Each level prints its pid on the shared stdout
// once it runs, then starts the next level and stays alive.
//   node tree.cjs <levels> [trap] [spawn-on-term] [title=<name>] [kill-self=<entry>]
// trap           ignore SIGTERM
// spawn-on-term  on SIGTERM, start one more trapping child and print its pid
// quiet          do not print this process's pid
// title=<name>   set the process title (Linux shows it in /proc/<pid>/stat)
// kill-self=<entry>  the root calls require(entry)(process.pid) once the tree is up
const { spawn } = require('node:child_process')
const [levels, ...flags] = process.argv.slice(2)
const n = Number(levels)
const has = (f) => flags.includes(f)
const title = flags.find((f) => f.startsWith('title='))
if (title && n === 1) process.title = title.slice(6)
const child = (args) => spawn(process.execPath, [__filename, ...args], { stdio: ['ignore', 'inherit', 'inherit'] })

if (has('trap') || has('spawn-on-term')) {
  let spawned = false
  process.on('SIGTERM', () => {
    if (has('spawn-on-term') && !spawned) {
      spawned = true
      // Print the new pid from here: the child may be killed before it
      // could print it itself.
      process.stdout.write(`${child(['1', 'trap', 'quiet']).pid}\n`)
    }
  })
}
if (!has('quiet')) process.stdout.write(`${process.pid}\n`)
if (n > 1) child([String(n - 1), ...flags.filter((f) => !f.startsWith('kill-self='))])
const self = flags.find((f) => f.startsWith('kill-self='))
if (self) {
  // Wait until the whole tree is up, then kill it from inside.
  setTimeout(() => require(self.slice(10))(process.pid), 1500)
}
setInterval(() => {}, 1 << 30)
