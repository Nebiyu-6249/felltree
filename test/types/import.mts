import kill, { killTree, listTree } from 'felltree'

declare const s: string
kill(1234, 'SIGTERM')
kill(1234, s)
kill(1234, 9, (error?: Error) => {})
kill('1234', (error) => {})
killTree(1234, { signal: 'SIGKILL', forceAfter: 2000 }).then((r) => r.remaining.length)
listTree(1234).then((list) => list.map((p) => p.ppid))

// The same shape as tree-kill, so code typed for it keeps compiling.
const asTreeKill: (pid: number, signal?: string | number, callback?: (error?: Error) => void) => void = kill
asTreeKill(1234)
