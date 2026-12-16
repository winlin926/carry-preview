import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

function fallbackManifests() {
  const manifests = []
  const prefix = process.env.npm_config_global_prefix
  if (prefix) {
    const globalRoot = process.platform === 'win32' ? prefix : join(prefix, 'lib')
    manifests.push(join(globalRoot, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
  }
  if (process.env.DSH_INSTALL_DIR) manifests.push(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  return manifests
}

export async function loadPeer(specifier) {
  try {
    return await import(specifier)
  } catch (error) {
    for (const manifest of fallbackManifests()) {
      if (!existsSync(manifest)) continue
      try {
        const resolved = createRequire(manifest).resolve(specifier)
        return await import(pathToFileURL(resolved).href)
      } catch {}
    }
    throw error
  }
}
