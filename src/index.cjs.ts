// CommonJS entry: `require('felltree')` is the kill function itself, like
// tree-kill, with the other exports hanging off it.
import { kill, killTree, listTree } from './core.ts'

const api: typeof kill & { default: typeof kill; kill: typeof kill; killTree: typeof killTree; listTree: typeof listTree } = Object.assign(kill, {
  default: kill,
  kill,
  killTree,
  listTree,
})
export default api
