import { z } from 'zod'
import { loadPeer } from './peer.js'
import { REMOTE_NAMESPACE, REMOTE_PACKAGE, buildRemoteSpec } from './remote-spec.js'

const { createTypertRemoteInfo } = await loadPeer('@deepseek-ai/dsh-typert-protocol/remote-info')
const $remote = createTypertRemoteInfo(buildRemoteSpec(z), z)

const members = [
  { kind: 'method', name: 'dashboard', signature: 'dashboard(signal?: AbortSignal): Promise<DashboardState>' },
  { kind: 'method', name: 'resolveFeedback', signature: 'resolveFeedback(input: ResolveFeedbackInput, signal?: AbortSignal): Promise<{ resolved: number }>' },
  { kind: 'method', name: 'stopPreview', signature: 'stopPreview(input: StopPreviewInput, signal?: AbortSignal): Promise<{ stopped: boolean, external: boolean }>' },
  { kind: 'method', name: 'reconnectMcp', signature: 'reconnectMcp(signal?: AbortSignal): Promise<{ ok: boolean }>' },
]

export const TYPERT = {
  package: REMOTE_PACKAGE,
  face: 'host',
  schemas: [],
  get invocations() {
    return $remote.descriptors
  },
  model: {
    services: [
      {
        key: REMOTE_NAMESPACE,
        exportName: 'MobileReviewService',
        description: '手机真机预览面板 Host 服务：看板、标记已解决、停止预览与重连 MCP。',
        tags: [],
        members,
        types: [],
      },
    ],
    events: [],
    objects: [],
  },
}
