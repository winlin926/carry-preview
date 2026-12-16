import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const pluginDir = resolve(scriptDir, '..')
const repoRoot = resolve(pluginDir, '..', '..')
const dist = join(pluginDir, 'dist')
mkdirSync(dist, { recursive: true })

const require = createRequire(join(pluginDir, 'package.json'))
const tsdownPkgPath = require.resolve('tsdown/package.json')
const tsdownPkg = JSON.parse(readFileSync(tsdownPkgPath, 'utf8'))
const bin = typeof tsdownPkg.bin === 'string' ? tsdownPkg.bin : tsdownPkg.bin.tsdown
const tsdownBin = resolve(dirname(tsdownPkgPath), bin)

execFileSync(process.execPath, [
  tsdownBin,
  '--config', join(pluginDir, 'tsdown.config.mjs'),
  '--cwd', pluginDir,
], { cwd: pluginDir, stdio: 'inherit' })

const raw = readFileSync(join(dist, 'client.cjs'), 'utf8')
const css = readFileSync(join(pluginDir, 'src', 'client', 'styles.css'), 'utf8')
const wrapped = 'window.__ModuleLoader__.load({id:"dsh-mobile-review",factory:(require)=>{var module={exports:{}};var exports=module.exports;\n' +
  raw +
  '\nreturn module.exports},meta:()=>({stylesheets:{"dsh-mobile-review.css":{text:()=>' + JSON.stringify(css) + '}}})});\n'
writeFileSync(join(dist, 'client.js'), wrapped)
rmSync(join(dist, 'client.cjs'), { force: true })

const rootSkill = join(repoRoot, 'SKILL.md')
if (existsSync(rootSkill)) copyFileSync(rootSkill, join(dist, 'SKILL.md'))
else if (!existsSync(join(dist, 'SKILL.md'))) {
  throw new Error('缺少 dist/SKILL.md 且仓库根目录没有 SKILL.md')
}
