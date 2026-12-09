// The CommonJS types are written by hand (`export =`), tsdown builds the rest.
import { copyFileSync } from 'node:fs'
copyFileSync(new URL('../src/index.d.cts', import.meta.url), new URL('../dist/index.d.cts', import.meta.url))
