import kill = require('felltree')

declare const s: string
kill(1234, 'SIGTERM')
kill(1234, s)
kill(1234, 9, (error?: Error) => {})
kill('1234', (error) => {})
kill.killTree(1234, { signal: 'SIGKILL', forceAfter: 2000 }).then((r) => r.remaining.length)
kill.listTree(1234).then((list) => list.map((p) => p.ppid))
kill.default(1234, s)

const asTreeKill: (pid: number, signal?: string | number, callback?: (error?: Error) => void) => void = kill
asTreeKill(1234)
