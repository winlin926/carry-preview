import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'

interface ClientOptions {
  stateDir?: string
  standalone?: boolean
}

export async function connectMcp(cwd: string, options: ClientOptions = {}) {
  const client = new Client({ name: 'carry-test', version: '1' })
  const { stateDir, standalone } = options
  const bin = process.env.CARRY_TEST_BIN ?? join(process.cwd(), 'bin')
  const transport = new StdioClientTransport({
    cwd, command: process.env.CARRY_TEST_NODE ?? process.execPath,
    args: standalone ? [join(bin, 'carry-preview-mcp.js')] : [join(bin, 'carry-preview.js'), 'mcp'],
    env: stateDir ? { CARRY_PREVIEW_DIR: stateDir } : {},
  })
  await client.connect(transport)
  async function call(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args }) as CallToolResult
    const first = result.content[0]
    if (first?.type !== 'text') throw new Error('Missing text result')
    return { ...result, text: first.text, json: () => JSON.parse(first.text) }
  }
  return { client, call, close: () => client.close() }
}
