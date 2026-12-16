import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
execFileSync(process.execPath, [join(root, 'plugins', 'dsh-mobile-review', 'scripts', 'build.mjs')], {
  cwd: root,
  stdio: 'inherit',
})
