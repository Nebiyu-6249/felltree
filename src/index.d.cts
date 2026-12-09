// Types for require('felltree'): the module is the kill function itself.
// Like tree-kill's, they need nothing from @types/node.
declare namespace kill {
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
  export function killTree(pid: number, options?: KillTreeOptions): Promise<KillTreeResult>
  export function listTree(pid: number): Promise<ProcessInfo[]>
  export { kill as default, kill }
}
declare function kill(pid: number | string, callback?: kill.Callback): void
declare function kill(pid: number | string, signal?: kill.Signal, callback?: kill.Callback): void
export = kill
