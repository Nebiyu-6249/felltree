import { execFile } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { constants } from 'node:os'

// The public types need nothing from @types/node: a project compiled with
// "types": [] must still be able to use them.

/** Signal names, written out so editors can suggest them. */
export type SignalName =
  | 'SIGABRT' | 'SIGALRM' | 'SIGBREAK' | 'SIGBUS' | 'SIGCHLD' | 'SIGCONT' | 'SIGFPE' | 'SIGHUP'
  | 'SIGILL' | 'SIGINFO' | 'SIGINT' | 'SIGIO' | 'SIGIOT' | 'SIGKILL' | 'SIGLOST' | 'SIGPIPE'
  | 'SIGPOLL' | 'SIGPROF' | 'SIGPWR' | 'SIGQUIT' | 'SIGSEGV' | 'SIGSTKFLT' | 'SIGSTOP' | 'SIGSYS'
  | 'SIGTERM' | 'SIGTRAP' | 'SIGTSTP' | 'SIGTTIN' | 'SIGTTOU' | 'SIGUNUSED' | 'SIGURG' | 'SIGUSR1'
  | 'SIGUSR2' | 'SIGVTALRM' | 'SIGWINCH' | 'SIGXCPU' | 'SIGXFSZ'
/** What kill() accepts, like tree-kill: any string or number. Checked at run time on Linux and macOS. */
export type Signal = string | number
export type Callback = (error?: Error) => void
// What process.kill() takes.
type Sig = NodeJS.Signals | number
export interface ProcessInfo {
  pid: number
  ppid: number
}
export interface KillTreeOptions {
  signal?: SignalName | number
  forceAfter?: number
}
export interface KillTreeResult {
  signaled: number[]
  forced: number[]
  remaining: number[]
}

// A process is its pid plus its start time. `start` is only compared with
// starts from the same source, so its unit does not matter.
/** @internal */
export interface Proc extends ProcessInfo {
  start?: number
}

interface State extends KillTreeResult {
  errors: NodeJS.ErrnoException[]
}

const platform = process.platform
const win = platform === 'win32'

// pid ------------------------------------------------------------------------

function toPid(pid: unknown, killing: boolean): number {
  const n = typeof pid === 'string' && pid.trim() ? Number(pid) : pid
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) {
    throw new TypeError(`felltree: pid must be a positive integer, got ${String(pid)}`)
  }
  if (killing && n === 1 && process.pid !== 1) {
    throw new TypeError('felltree: refusing to kill pid 1')
  }
  return n
}

function toSignal(signal: unknown): Sig {
  if (signal == null) return 'SIGTERM'
  if (typeof signal === 'number' ? Number.isInteger(signal) && signal >= 0 : Object.hasOwn(constants.signals, signal as string)) {
    return signal as Sig
  }
  throw new TypeError(`felltree: unknown signal ${String(signal)}`)
}

const same = (a: Proc, b: Proc) => a.pid === b.pid && (a.start == null || b.start == null || a.start === b.start)

function exists(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

// listing --------------------------------------------------------------------

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, maxBuffer: 1 << 26, env: { ...process.env, LC_ALL: 'C' } }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout)
    })
  })
}

function parse(out: string, start: (rest: string[]) => number | undefined): Proc[] {
  const list: Proc[] = []
  for (const line of out.split('\n')) {
    const [pid, ppid, ...rest] = line.trim().split(/\s+/)
    if (pid && ppid) list.push({ pid: +pid, ppid: +ppid, start: start(rest) })
  }
  return list
}

// Linux: every /proc/<pid>/stat once. The name sits between the first "(" and
// the last ")" and can hold spaces and brackets, so fields are read after it.
function stat(pid: number | string): Proc | undefined {
  try {
    const text = readFileSync(`/proc/${pid}/stat`, 'latin1')
    const f = text.slice(text.lastIndexOf(')') + 2).split(' ')
    // Zombies have exited already; they only wait for their parent.
    if (f[0] !== 'Z' && f[0] !== 'X') return { pid: +pid, ppid: +f[1]!, start: +f[19]! }
  } catch {}
}

function procfs(): Proc[] | undefined {
  if (!stat('self')) return
  const list: Proc[] = []
  for (const name of readdirSync('/proc')) {
    const c = name.charCodeAt(0)
    const p = c > 47 && c < 58 && stat(name)
    if (p) list.push(p)
  }
  return list
}

// undefined means "no snapshot available, walk with pgrep instead".
async function snapshot(): Promise<Proc[] | undefined> {
  if (win) {
    // PowerShell is only ever reached from listTree and killTree's report.
    const out = await run(`${process.env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process|%{$t=0;if($_.CreationDate){$t=[long]($_.CreationDate.ToFileTimeUtc()/1e4)};"$($_.ProcessId) $($_.ParentProcessId) $t"}',
    ])
    return parse(out, (r) => +r[0]! || undefined)
  }
  if (platform === 'darwin') {
    try {
      const out = await run('/bin/ps', ['-A', '-o', 'pid=,ppid=,stat=,lstart='])
      return parse(out, (r) => (r[0]![0] === 'Z' ? NaN : Date.parse(r.slice(1).join(' ')) || undefined)).filter((p) => !Number.isNaN(p.start))
    } catch {
      return
    }
  }
  return procfs() ?? parse(await run('ps', ['-A', '-o', 'pid=,ppid=']), () => undefined)
}

async function pgrep(parent: number): Promise<Proc[]> {
  try {
    return (await run('/usr/bin/pgrep', ['-P', String(parent)]))
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => ({ pid: +l, ppid: parent }))
  } catch (e) {
    // pgrep exits with 1 when nothing matched.
    if ((e as { code?: unknown }).code === 1) return []
    throw e
  }
}

// The live processes among `roots`, then all their descendants, parents
// before children.
async function walk(roots: Proc[]): Promise<Proc[]> {
  const all = await snapshot()
  return all ? fromSnapshot(all, roots) : fromPgrep(roots)
}

function collector() {
  const out: Proc[] = []
  const seen = new Set<number>()
  const add = (p: Proc) => {
    if (!seen.has(p.pid)) seen.add(p.pid), out.push(p)
  }
  return { out, seen, add }
}

/** @internal exported for tests */
export function fromSnapshot(all: Proc[], roots: Proc[]): Proc[] {
  const { out, add } = collector()
  const byPid = new Map<number, Proc>()
  const kids = new Map<number, Proc[]>()
  for (const p of all) {
    byPid.set(p.pid, p)
    const k = kids.get(p.ppid)
    if (k) k.push(p)
    else kids.set(p.ppid, [p])
  }
  for (const r of roots) {
    const p = byPid.get(r.pid)
    if (p && same(p, r)) add(p)
  }
  for (let i = 0; i < out.length; i++) {
    const parent = out[i]!
    // A child cannot be older than its parent: that would be a reused ppid.
    for (const c of kids.get(parent.pid) ?? []) if (!(c.start! < parent.start!)) add(c)
  }
  return out
}

// pgrep fallback: no start times. The parents of one level are asked in
// parallel, one call each, so every child keeps its real ppid.
/** @internal exported for tests */
export async function fromPgrep(roots: Proc[]): Promise<Proc[]> {
  const { out, seen, add } = collector()
  for (const r of roots) if (exists(r.pid)) add(r)
  for (let level = out.slice(); level.length; ) {
    const found = (await Promise.all(level.map((p) => pgrep(p.pid)))).flat()
    level = found.filter((p) => !seen.has(p.pid))
    level.forEach(add)
  }
  return out
}

// signaling ------------------------------------------------------------------

// Children before parents.
function send(list: Proc[], signal: Sig, s: State, into: number[]) {
  for (const p of list.slice().reverse()) {
    try {
      process.kill(p.pid, signal)
      into.push(p.pid)
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      if (err.code !== 'ESRCH') s.errors.push(err), s.remaining.push(p.pid)
    }
  }
}

function failure(s: State): Error | undefined {
  if (!s.errors.length) return
  return Object.assign(new Error(`felltree: could not signal pid ${s.remaining.join(', ')} (${s.errors.map((e) => e.code).join(', ')})`), {
    code: s.errors[0]!.code,
    pids: s.remaining,
    errors: s.errors,
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function taskkill(pid: number): Promise<Error | undefined> {
  return new Promise((resolve) => {
    execFile(`${process.env.SystemRoot || 'C:\\Windows'}\\System32\\taskkill.exe`, ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (error, _out, stderr) => {
      // Decided by exit code and liveness, never by the message text, which
      // changes with the Windows display language.
      resolve(error && exists(pid) ? Object.assign(new Error(`felltree: taskkill exited with ${error.code} for pid ${pid}: ${String(stderr).trim()}`), { code: error.code }) : undefined)
    })
  })
}

// Stop/continue signals and 0 must not be wrapped in a freeze.
const noFreeze = ['SIGSTOP', 'SIGTSTP', 'SIGTTIN', 'SIGTTOU', 'SIGCONT'].map((s) => constants.signals[s as NodeJS.Signals])

// List the tree under `roots` and signal it: children before parents, the
// caller's own process last. Returns what was listed.
async function signalTree(roots: Proc[], signal: Sig, s: State, into: number[]): Promise<{ tracked: Proc[]; error?: Error }> {
  const num = typeof signal === 'number' ? signal : constants.signals[signal]
  const freeze = num !== 0 && !noFreeze.includes(num)
  const stopped: Proc[] = []
  let tracked = roots
  let error: Error | undefined
  try {
    tracked = await walk(roots)
    // A parent can start a child between the listing and the signal, and that
    // child would then be orphaned and missed. So first stop the tree, parents
    // first, and list it again until no new process shows up.
    for (let round = 0; freeze && round < 20; round++) {
      const fresh = tracked.filter((p) => p.pid !== process.pid && !stopped.some((t) => same(t, p)))
      if (!fresh.length) break
      for (const p of fresh) {
        try {
          process.kill(p.pid, 'SIGSTOP')
        } catch {}
      }
      stopped.push(...fresh)
      tracked = await walk(roots)
    }
  } catch (e) {
    // The tree could not be listed; still signal the processes asked for.
    tracked = [...roots.filter((r) => !tracked.some((p) => p.pid === r.pid)), ...tracked]
    error = e as Error
  }
  const self = (p: Proc) => p.pid === process.pid
  send(tracked.filter((p) => !self(p)), signal, s, into)
  // Let stopped processes run again so they can act on the signal, then
  // signal the caller's own process.
  for (const p of stopped) {
    try {
      process.kill(p.pid, 'SIGCONT')
    } catch {}
  }
  send(tracked.filter(self), signal, s, into)
  return { tracked, error }
}

// public ---------------------------------------------------------------------

export function kill(pid: number | string, callback?: Callback): void
export function kill(pid: number | string, signal?: Signal, callback?: Callback): void
export function kill(pid: number | string, signal?: Signal | Callback, callback?: Callback): void {
  if (typeof signal === 'function') (callback = signal), (signal = undefined)
  const done = (e?: Error) => (callback ? (e ? callback(e) : callback()) : undefined)
  const go = async () => {
    const n = toPid(pid, true)
    // Windows has no signals here, so like tree-kill it ignores the one given.
    if (win) return taskkill(n)
    const sig = toSignal(signal)
    const s: State = { signaled: [], forced: [], remaining: [], errors: [] }
    const { error } = await signalTree([{ pid: n, ppid: 0 }], sig, s, s.signaled)
    return error ?? failure(s)
  }
  // Without a callback, errors are dropped: this must never crash the caller.
  go().then(done, done)
}

export async function killTree(pid: number, options: KillTreeOptions = {}): Promise<KillTreeResult> {
  const n = toPid(pid, true)
  const signal = win ? 'SIGTERM' : toSignal(options.signal)
  const forceAfter = options.forceAfter
  if (forceAfter != null && !(forceAfter >= 0)) throw new TypeError('felltree: forceAfter must be a number of milliseconds')
  const s: State = { signaled: [], forced: [], remaining: [], errors: [] }

  if (win) {
    // Windows has no signals here: taskkill /T /F ends the whole tree at once.
    let list: Proc[] = [{ pid: n, ppid: 0 }]
    try {
      list = await walk(list)
    } catch {}
    const error = await taskkill(n)
    if (error) throw error
    s.signaled = list.map((p) => p.pid)
    s.remaining = s.signaled.filter(exists)
    return { signaled: s.signaled, forced: s.forced, remaining: s.remaining }
  }

  const { tracked, error } = await signalTree([{ pid: n, ppid: 0 }], signal, s, s.signaled)
  if (error) throw error
  if (forceAfter != null) {
    // Look again for children started after the first look, until none appear.
    for (let round = 0; round < 20; round++) {
      const fresh = (await walk(tracked)).filter((p) => !tracked.some((t) => same(t, p)))
      if (!fresh.length) break
      tracked.push(...fresh)
      send(fresh, signal, s, s.signaled)
    }
    const deadline = Date.now() + forceAfter
    let left = await walk(tracked)
    while (left.length && Date.now() < deadline) {
      await sleep(Math.min(50, deadline - Date.now()))
      left = await walk(tracked)
    }
    // walk() only returns processes whose start time still matches, plus any
    // children they started during the wait.
    if (left.length) {
      left = (await signalTree(left, 'SIGKILL', s, s.forced)).tracked
      for (let i = 0; i < 20 && left.length; i++) {
        await sleep(25)
        left = await walk(left)
      }
      s.remaining.push(...left.map((p) => p.pid))
    }
  }
  return { signaled: s.signaled, forced: s.forced, remaining: [...new Set(s.remaining)] }
}

export async function listTree(pid: number): Promise<ProcessInfo[]> {
  const n = toPid(pid, false)
  return (await walk([{ pid: n, ppid: 0 }])).map(({ pid, ppid }) => ({ pid, ppid }))
}
