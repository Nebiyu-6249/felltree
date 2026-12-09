import { describe, expect, it } from 'vitest'
import { fromPgrep, fromSnapshot, type Proc } from '../src/core.ts'
import { cleanup, startTree } from './helpers.ts'
import { afterEach } from 'vitest'

afterEach(cleanup)

describe('fromSnapshot', () => {
  const p = (pid: number, ppid: number, start?: number): Proc => ({ pid, ppid, start })

  it('walks parents before children', () => {
    const all = [p(1, 0, 1), p(10, 1, 5), p(12, 11, 7), p(11, 10, 6), p(13, 10, 8), p(20, 1, 9)]
    expect(fromSnapshot(all, [{ pid: 10, ppid: 0 }]).map((x) => x.pid)).toEqual([10, 11, 13, 12])
  })

  it('skips a root whose pid was reused', () => {
    const all = [p(10, 1, 50), p(11, 10, 51)]
    expect(fromSnapshot(all, [p(10, 1, 5)])).toEqual([])
    expect(fromSnapshot(all, [p(10, 1, 50)]).map((x) => x.pid)).toEqual([10, 11])
  })

  it('skips a child older than its parent: its ppid points at a reused pid', () => {
    const all = [p(10, 1, 50), p(11, 10, 20), p(12, 10, 60)]
    expect(fromSnapshot(all, [{ pid: 10, ppid: 0 }]).map((x) => x.pid)).toEqual([10, 12])
  })

  it('stops on a parent loop', () => {
    const all = [p(10, 11), p(11, 10)]
    expect(fromSnapshot(all, [{ pid: 10, ppid: 0 }]).map((x) => x.pid)).toEqual([10, 11])
  })

  it('works without start times', () => {
    const all = [p(10, 1), p(11, 10), p(12, 11)]
    expect(fromSnapshot(all, [{ pid: 10, ppid: 0 }]).map((x) => x.pid)).toEqual([10, 11, 12])
  })
})

describe.skipIf(process.platform !== 'darwin')('pgrep fallback (macOS)', () => {
  it('lists the tree one level at a time', async () => {
    const t = await startTree(3)
    const list = await fromPgrep([{ pid: t.root.pid!, ppid: 0 }])
    expect(list.map((x) => x.pid)).toEqual(t.pids)
    expect(list.map((x) => x.ppid).slice(1)).toEqual(t.pids.slice(0, 2))
  })
})
