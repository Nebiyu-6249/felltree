// Types for require('felltree'): the module is the kill function itself.
declare namespace kill {
  export type Signal = NodeJS.Signals | number
  export type Callback = (error?: Error) => void
  export interface ProcessInfo {
    pid: number
    ppid: number
  }
  export interface KillTreeOptions {
    signal?: Signal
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
