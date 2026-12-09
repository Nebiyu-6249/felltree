import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'
import kill, { killTree, listTree } from '../src/index.ts'
import { alive, cleanup, entryCjs, fixture, startTree, waitGone } from './helpers.ts'

const win = process.platform === 'win32'
const killAsync = (pid: unknown, signal?: unknown) =>
  new Promise<Error | undefined>((resolve) => (kill as (...a: unknown[]) => void)(pid, signal, resolve))

afterEach(cleanup)

describe('listTree', () => {
  it('lists three levels with their parents', async () => {
    const t = await startTree(3)
    const list = await listTree(t.root.pid!)
    expect(list.map((p) => p.pid)).toEqual(t.pids)
    expect(list[1]!.ppid).toBe(t.pids[0])
    expect(list[2]!.ppid).toBe(t.pids[1])
  })

  it('returns an empty list for a process that is gone', async () => {
    const t = await startTree(1)
    t.root.kill('SIGKILL')
    await waitGone(t.pids)
    expect(await listTree(t.root.pid!)).toEqual([])
  })

  it.skipIf(process.platform !== 'linux')('reads names with spaces and brackets', async () => {
    const t = await startTree(2, ['title=a) (b c'])
    expect((await listTree(t.root.pid!)).map((p) => p.pid)).toEqual(t.pids)
  })
})

describe('kill', () => {
  it('ends a three-level tree', async () => {
    const t = await startTree(3)
    expect(await killAsync(t.root.pid)).toBeUndefined()
    expect(await waitGone(t.pids)).toEqual([])
  })

  it('accepts the callback as the second argument and the pid as a string', async () => {
    const t = await startTree(2)
    const err = await new Promise((resolve) => kill(String(t.root.pid), resolve))
    expect(err).toBeUndefined()
    expect(await waitGone(t.pids)).toEqual([])
  })

  it('works without a callback', async () => {
    const t = await startTree(3)
    kill(t.root.pid!)
    expect(await waitGone(t.pids)).toEqual([])
  })

  it('counts a process that is already gone as success', async () => {
    const t = await startTree(1)
    t.root.kill('SIGKILL')
    await waitGone(t.pids)
    expect(await killAsync(t.root.pid)).toBeUndefined()
    expect(await killTree(t.root.pid!)).toEqual({ signaled: [], forced: [], remaining: [] })
  })

  it.each([NaN, 0, -1, 1.5, '12abc', '', null, undefined, {}])('rejects pid %s', async (pid) => {
    const err = await killAsync(pid)
    expect(err).toBeInstanceOf(TypeError)
    // Without a callback nothing throws, now or later.
    expect(() => (kill as (p: unknown) => void)(pid)).not.toThrow()
  })

  it.skipIf(process.pid === 1)('refuses pid 1', async () => {
    expect((await killAsync(1))?.message).toMatch(/pid 1/)
    await expect(killTree(1)).rejects.toThrow(/pid 1/)
  })

  it.skipIf(win)('rejects an unknown signal', async () => {
    const t = await startTree(1)
    expect(await killAsync(t.root.pid, 'SIGNOPE')).toBeInstanceOf(TypeError)
    expect(alive(t.root.pid!)).toBe(true)
  })

  it.runIf(win)('ignores the signal on Windows, like tree-kill', async () => {
    // os.constants.signals has no SIGUSR2 on Windows; the tree must still end.
    let t = await startTree(3)
    expect(await killAsync(t.root.pid, 'SIGUSR2')).toBeUndefined()
    expect(await waitGone(t.pids)).toEqual([])
    t = await startTree(2)
    expect((await killTree(t.root.pid!, { signal: 'SIGUSR1' })).remaining).toEqual([])
    expect(await waitGone(t.pids)).toEqual([])
  })

  it.skipIf(win)('sends the signal asked for', async () => {
    const t = await startTree(1, ['trap'])
    expect(await killAsync(t.root.pid, 'SIGTERM')).toBeUndefined()
    await new Promise((r) => setTimeout(r, 200))
    expect(alive(t.root.pid!)).toBe(true)
    expect(await killAsync(t.root.pid, 'SIGKILL')).toBeUndefined()
    expect(await waitGone(t.pids)).toEqual([])
  })

  it.skipIf(win)('catches a child started between the listing and the signal', async () => {
    // Killing a shell right after spawning it: the shell may fork its child
    // while felltree lists the tree. That child must not survive.
    for (let i = 0; i < 20; i++) {
      const sh = spawn('/bin/sh', ['-c', `"${process.execPath}" "${fixture}" 1; true`], { stdio: ['ignore', 'pipe', 'inherit'] })
      let out = ''
      sh.stdout.on('data', (d) => (out += d))
      expect(await killAsync(sh.pid, 'SIGKILL')).toBeUndefined()
      await new Promise((r) => sh.on('exit', r))
      await new Promise((r) => setTimeout(r, 300))
      const pids = out.split('\n').filter(Boolean).map(Number)
      const left = pids.filter(alive)
      for (const p of left) process.kill(p, 'SIGKILL')
      expect(left).toEqual([])
    }
  })

  it('kills its own tree, children before itself', async () => {
    // The root calls kill(process.pid). If it signaled itself first, its
    // children would survive.
    const t = await startTree(3, [`kill-self=${entryCjs}`])
    expect(await waitGone(t.pids, 10_000)).toEqual([])
  })

  it.skipIf(process.platform !== 'linux' || process.getuid?.() !== 0)(
    'keeps going past a process it may not signal and reports it',
    async () => {
      // Tree: A (nobody) -> B (root) -> C (nobody). A killer running as
      // nobody may signal A and C but not B.
      const script = `
        const { spawn } = require('node:child_process')
        const node = process.execPath
        const c = "process.setuid(65534); console.log(process.pid); setInterval(()=>{},1e9)"
        const b = "const k=require('node:child_process').spawn(process.execPath,['-e',process.argv[1]],{stdio:'inherit'}); console.log(process.pid); setInterval(()=>{},1e9)"
        const a = spawn(node, ['-e', b, c], { stdio: 'inherit' })
        process.setuid(65534)
        console.log(process.pid)
        setInterval(()=>{},1e9)
      `
      const a = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] })
      const pids = await new Promise<number[]>((resolve) => {
        let out = ''
        a.stdout.on('data', (d) => {
          out += d
          const p = out.trim().split('\n').filter(Boolean).map(Number)
          if (p.length === 3) resolve(p)
        })
      })
      const [pa] = pids
      await new Promise((r) => setTimeout(r, 200))
      const killer = `
        process.setuid(65534)
        require(${JSON.stringify(entryCjs)})(${pa}, (e) => { console.log(JSON.stringify(e && { code: e.code, pids: e.pids })) })
      `
      const result = await new Promise<string>((resolve) => {
        const k = spawn(process.execPath, ['-e', killer], { stdio: ['ignore', 'pipe', 'inherit'] })
        let out = ''
        k.stdout.on('data', (d) => (out += d))
        k.on('close', () => resolve(out))
      })
      const b = pids.find((p) => p !== pa && alive(p) && Number(readFileSync(`/proc/${p}/status`, 'latin1').match(/Uid:\s+(\d+)/)![1]) === 0)
      try {
        expect(b).toBeDefined()
        expect(JSON.parse(result)).toEqual({ code: 'EPERM', pids: [b] })
        expect(await waitGone(pids.filter((p) => p !== b))).toEqual([])
      } finally {
        for (const p of pids) if (alive(p)) process.kill(p, 'SIGKILL')
      }
    },
  )
})

describe('killTree', () => {
  it('reports what it signaled', async () => {
    const t = await startTree(3)
    const r = await killTree(t.root.pid!)
    expect(r.signaled.slice().sort()).toEqual(t.pids.slice().sort())
    expect(r.remaining).toEqual([])
    expect(await waitGone(t.pids)).toEqual([])
  })

  it.skipIf(win)('signals children before parents', async () => {
    const t = await startTree(3)
    const r = await killTree(t.root.pid!)
    expect(r.signaled).toEqual(t.pids.slice().reverse())
  })

  it('forceAfter ends processes that ignore SIGTERM', async () => {
    const t = await startTree(3, ['trap'])
    const r = await killTree(t.root.pid!, { forceAfter: 300 })
    expect(r.remaining).toEqual([])
    if (!win) expect(r.forced.slice().sort()).toEqual(t.pids.slice().sort())
    expect(await waitGone(t.pids)).toEqual([])
  })

  it('forceAfter returns early once everything is gone', async () => {
    const t = await startTree(3)
    const began = Date.now()
    const r = await killTree(t.root.pid!, { forceAfter: 10_000 })
    expect(Date.now() - began).toBeLessThan(5000)
    expect(r.forced).toEqual([])
    expect(await waitGone(t.pids)).toEqual([])
  })

  it.skipIf(win)('forceAfter ends children started after the first look', async () => {
    // Each process traps SIGTERM and starts one more child when it gets it.
    const t = await startTree(3, ['spawn-on-term'])
    const first = t.pids.slice()
    const r = await killTree(t.root.pid!, { forceAfter: 1000 })
    const all = await t.more(6)
    expect(r.remaining).toEqual([])
    expect(await waitGone(all)).toEqual([])
    // The new children may die of SIGTERM before their trap is installed.
    for (const pid of all) expect([...r.signaled, ...r.forced]).toContain(pid)
    for (const pid of first) expect(r.forced).toContain(pid)
  })

  it('rejects a bad forceAfter', async () => {
    await expect(killTree(process.pid, { forceAfter: -1 })).rejects.toThrow(TypeError)
  })
})

describe('drop-in for tree-kill', () => {
  it('require() gives kill(pid, signal?, callback?)', async () => {
    const req = createRequire(import.meta.url)
    const k = req(entryCjs)
    expect(typeof k).toBe('function')
    expect(k.default).toBe(k)
    expect(typeof k.killTree).toBe('function')
    expect(typeof k.listTree).toBe('function')
    const t = await startTree(3)
    await new Promise<void>((resolve, reject) => k(t.root.pid, 'SIGTERM', (e?: Error) => (e ? reject(e) : resolve())))
    expect(await waitGone(t.pids)).toEqual([])
  })

  it('default import gives the same function', async () => {
    const mod = await import('../dist/index.mjs')
    expect(typeof mod.default).toBe('function')
    expect(mod.default.length).toBe(3)
  })
})
