// Packs felltree, installs the tarball into test/types and compiles that
// fixture with "types": [] and skipLibCheck off, through import and require.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const fixture = join(root, 'test', 'types')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const tmp = mkdtempSync(join(tmpdir(), 'felltree-types-'))
try {
  const tgz = execFileSync(npm, ['pack', '--silent', '--pack-destination', tmp], { cwd: root, encoding: 'utf8' }).trim().split('\n').pop()
  execFileSync(npm, ['install', '--no-save', '--no-package-lock', '--no-audit', '--no-fund', join(tmp, tgz)], { cwd: fixture, stdio: 'inherit' })
  execFileSync(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', fixture], { stdio: 'inherit' })
  console.log('types ok: import and require, "types": [], skipLibCheck off')
} finally {
  rmSync(tmp, { recursive: true, force: true })
  rmSync(join(fixture, 'node_modules'), { recursive: true, force: true })
}
