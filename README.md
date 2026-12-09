# felltree

```
Error: spawn ps ENOENT
```

If you got here from that error: a tool you use calls `tree-kill`, which runs `ps`, and `ps` is not installed. That is the case in `node:*-slim` images, distroless images and many sandboxes. felltree does the same job without `ps` and has the same API. Swap it in from your `package.json`:

```json
"overrides": { "tree-kill": "npm:felltree@^1.0.0" }
```

pnpm takes the same value under `pnpm.overrides`, Yarn under `resolutions`. Then run `npm install` again.

felltree stops a process and every process it started, on Linux, macOS and Windows. No dependencies, no install scripts, 2.8 KB gzipped, Node 18 and later.

## Install

```
npm install felltree
```

## API

```js
const kill = require('felltree')   // or: import kill from 'felltree'

kill(pid)
kill(pid, 'SIGKILL')
kill(pid, (err) => {})
kill(pid, 'SIGTERM', (err) => {})
```

### `kill(pid, signal?, callback?)`

The tree-kill function. Sends `signal` (default `SIGTERM`) to `pid` and all its descendants, children before parents. The callback gets no argument on success and an `Error` otherwise.

- A process that is already gone is a success, on every OS and in every Windows display language. You do not need to match error text.
- Without a callback it never throws and never rejects, whatever happens.
- `pid` must be a positive integer, or a string of one. `0`, negative numbers and `NaN` are refused, since `-1` would signal every process you own. `1` is refused unless the caller is itself pid 1.
- If one process may not be signaled (`EPERM`), the rest still are. The error at the end has `code: 'EPERM'` and `pids`, the processes that could not be signaled.
- If the caller's own process is in the tree, it is signaled last.
- `signal` is any signal name or number. On Linux and macOS a name Node does not know is an error; on Windows the signal is ignored, as in tree-kill.
- The types need nothing from `@types/node`, so they compile with `"types": []`.

### `killTree(pid, options?)`

```js
import { killTree } from 'felltree'

const { signaled, forced, remaining } = await killTree(pid, { forceAfter: 2000 })
```

- `signal`: default `SIGTERM`.
- `forceAfter`: milliseconds. After the first signal, felltree looks again for children started in the meantime and signals them, until it finds none. Then it waits up to `forceAfter` ms, returning early once everything has exited, and sends `SIGKILL` to whatever is left. That covers processes that ignore `SIGTERM` and children started after the first look.

It resolves with the pids that were signaled, the pids that were sent `SIGKILL`, and the pids still running at the end or that could not be signaled. It rejects only for a bad argument or when the process list cannot be read at all; in that case `pid` itself has still been signaled.

### `listTree(pid)`

```js
import { listTree } from 'felltree'

await listTree(pid) // [{ pid, ppid }, ...], pid first, parents before children
```

An empty array if `pid` is not running.

## How it finds the tree

- **Linux:** reads `/proc/<pid>/stat` for every process, once. Without `/proc` it falls back to `ps -A -o pid=,ppid=`.
- **macOS:** one `/bin/ps -A -o pid=,ppid=,stat=,lstart=` call. If a sandbox refuses it, `/usr/bin/pgrep -P`, one level at a time.
- **Windows:** `kill` runs `%SystemRoot%\System32\taskkill.exe /PID <pid> /T /F`, without a shell, and decides by exit code and by checking whether the process still exists. `listTree`, and `killTree` for its report, ask PowerShell for the process list.

On Linux and macOS, felltree first stops the tree with `SIGSTOP`, parents first, and lists it again until no new process appears. A shell killed right after it was spawned can otherwise fork its command between the listing and the signal, and that command would be left running. Then it sends the signal, children before parents, and `SIGCONT` so stopped processes can act on it. The caller's own process, if it is in the tree, is never stopped and is signaled last.

Each process is tracked by its pid and its start time. A pid that was reused by an unrelated process is not signaled, and a child that is older than its supposed parent is not counted as its child.

## What it cannot do

- A process that detached and whose parent has already exited has been adopted by init (or the nearest subreaper). Nothing links it to your tree any more, so felltree cannot find it. The same holds for a grandchild whose parent exited before felltree listed the tree.
- On Windows there is no `SIGTERM`: every process is ended with `taskkill /F`, and `signal` is ignored.
- It does not kill by port or by name, and has no CLI.

## Benchmark

`bench/bench.cjs` times `kill(pid, 'SIGKILL', callback)` from the call to the callback, for tree-kill and felltree, on a chain of processes. Run it with `npm run build && node bench/bench.cjs 3 15`. One run:

```
Linux 6.18.44-fc-v1422 x64, Intel(R) Xeon(R) Processor @ 2.10GHz, node v22.23.5
chain of 3 processes, 15 runs each, median time to callback
tree-kill  median 16.6 ms   min 14.7 ms   max 22.8 ms
felltree   median 4.5 ms   min 3.8 ms   max 8.4 ms
```

## License

MIT
