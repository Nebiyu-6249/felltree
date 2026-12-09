import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const fixture: string = fileURLToPath(new URL('./fixtures/tree.cjs', import.meta.url))
export const entryCjs: string = fileURLToPath(new URL('../dist/index.cjs', import.meta.url))

// Every pid a test started, so cleanup only ever touches our own processes.
const started = new Map<number, string | undefined>()

function startTime(pid: number): string | undefined {
  try {
    const s = readFileSync(`/proc/${pid}/stat`, 'latin1')
    return s.slice(s.lastIndexOf(')') + 2).split(' ')[19]
  } catch {
    return undefined
  }
}

/** Alive and not a zombie. On Linux the start time must still match. */
export function alive(pid: number): boolean {
  if (process.platform === 'linux') {
    try {
      const s = readFileSync(`/proc/${pid}/stat`, 'latin1')
      const f = s.slice(s.lastIndexOf(')') + 2).split(' ')
      const known = started.get(pid)
      return f[0] !== 'Z' && f[0] !== 'X' && (known === undefined || known === f[19])
    } catch {
      return false
    }
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export interface Tree {
  root: ChildProcess
  pids: number[]
  /** Resolves with the next pid the tree prints after `count` are known. */
  more(count: number, timeout?: number): Promise<number[]>
}

/** Start `node tree.cjs <levels> ...flags` and wait until `expect` pids are printed. */
export async function startTree(levels: number, flags: string[] = [], expect: number = levels): Promise<Tree> {
  const root = spawn(process.execPath, [fixture, String(levels), ...flags], { stdio: ['ignore', 'pipe', 'inherit'] })
  const pids: number[] = []
  let buf = ''
  const waiters: (() => void)[] = []
  root.stdout!.on('data', (d: Buffer) => {
    buf += d.toString()
    const lines = buf.split('\n')
    buf = lines.pop()!
    for (const l of lines) {
      const pid = Number(l)
      pids.push(pid)
      started.set(pid, startTime(pid))
    }
    waiters.splice(0).forEach((w) => w())
  })
  const more = (count: number, timeout = 10_000) =>
    new Promise<number[]>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`tree printed ${pids.length} pids, wanted ${count}`)), timeout)
      const check = () => {
        if (pids.length >= count) clearTimeout(t), resolve(pids.slice())
        else waiters.push(check)
      }
      check()
    })
  await more(expect)
  return { root, pids, more }
}

export async function waitGone(pids: number[], timeout = 5000): Promise<number[]> {
  const end = Date.now() + timeout
  for (;;) {
    const left = pids.filter(alive)
    if (!left.length || Date.now() > end) return left
    await new Promise((r) => setTimeout(r, 25))
  }
}

/** SIGKILL whatever a test started and left running. */
export function cleanup(): void {
  for (const pid of started.keys()) {
    if (alive(pid)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
  }
  started.clear()
}
