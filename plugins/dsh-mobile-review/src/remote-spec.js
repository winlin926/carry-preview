export const REMOTE_PACKAGE = 'dsh-mobile-review'
export const REMOTE_NAMESPACE = 'mobileReview'

function codec(schema, typeSymbol) {
  return { mode: 'strict', typeSymbol, create: () => schema }
}

function methodSpec(z, name, options) {
  const parameters = (options.parameters ?? []).map(parameter => ({
    name: parameter.name,
    ...(parameter.description ? { description: parameter.description } : {}),
    source: 'json',
    codec: codec(parameter.schema, REMOTE_PACKAGE + '#' + REMOTE_NAMESPACE + '/' + name + ':' + parameter.name),
    strictCodec: codec(parameter.schema, REMOTE_PACKAGE + '#' + REMOTE_NAMESPACE + '/' + name + ':' + parameter.name),
  }))
  return {
    service: REMOTE_NAMESPACE,
    description: options.description,
    invocation: { kind: 'direct' },
    parameters,
    cancellation: { parameter: 'signal' },
    result: codec(options.result, REMOTE_PACKAGE + '#' + REMOTE_NAMESPACE + '/' + name + ':result'),
  }
}

export function buildRemoteSpec(z) {
  const feedbackTarget = z.object({
    selector: z.string(),
    tag: z.string(),
    id: z.string().optional(),
    classes: z.array(z.string()),
    text: z.string(),
    outerHTML: z.string(),
  })
  const feedbackRect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
  const feedbackViewport = z.object({
    w: z.number(),
    h: z.number(),
    dpr: z.number(),
    safeArea: z.object({ t: z.number(), r: z.number(), b: z.number(), l: z.number() }),
    viewportFit: z.boolean(),
    visual: z.object({ w: z.number(), h: z.number(), offsetTop: z.number(), scale: z.number() }).optional(),
  })
  const feedbackView = z.object({
    projectDir: z.string(),
    projectName: z.string(),
    id: z.string(),
    at: z.number(),
    url: z.string(),
    note: z.string(),
    resolved: z.boolean(),
    target: feedbackTarget,
    rect: feedbackRect,
    viewport: feedbackViewport,
    console: z.array(z.object({ level: z.string(), text: z.string(), at: z.number() })),
    network: z.array(z.object({
      method: z.string(), url: z.string(), status: z.number(), ok: z.boolean(), ms: z.number(),
    })),
    ua: z.string(),
  })
  const previewView = z.object({
    projectDir: z.string(),
    name: z.string(),
    port: z.number(),
    url: z.string().optional(),
    qrPage: z.string(),
    mode: z.union([z.literal('public'), z.literal('lan'), z.literal('local')]),
    warning: z.string().optional(),
    external: z.boolean(),
    startedAt: z.number(),
  })
  const projectView = z.object({
    projectDir: z.string(),
    name: z.string(),
    pending: z.number(),
    total: z.number(),
  })
  const dashboardView = z.object({
    mcp: z.object({
      name: z.string(),
      state: z.string(),
      configured: z.boolean(),
    }),
    paused: z.boolean(),
    previews: z.array(previewView),
    feedback: z.array(feedbackView),
    projects: z.array(projectView),
    config: z.object({
      defaultTunnel: z.string(),
      skillMode: z.string(),
      customInstructions: z.string(),
      mcpMode: z.string(),
    }),
    prompt: z.string(),
    skillContent: z.string(),
    skillActive: z.boolean(),
  })
  const resolveInput = z.object({ projectDir: z.string(), ids: z.array(z.string()) })
  const stopInput = z.object({ projectDir: z.string() })
  const resolvedResult = z.object({ resolved: z.number() })
  const stoppedResult = z.object({ stopped: z.boolean(), external: z.boolean() })
  const reconnectResult = z.object({ ok: z.boolean() })

  return {
    package: REMOTE_PACKAGE,
    methods: {
      [REMOTE_NAMESPACE + '/dashboard']: methodSpec(z, 'dashboard', {
        description: '读取 MCP 连接状态、当前生效规则、在线预览与按项目分组的批注。',
        result: dashboardView,
      }),
      [REMOTE_NAMESPACE + '/resolveFeedback']: methodSpec(z, 'resolveFeedback', {
        description: '向 events.jsonl 追加未重复的 ack 记录，支持单条与批量全部标为已解决。',
        parameters: [{ name: 'input', description: '目标项目与批注 ID 列表。', schema: resolveInput }],
        result: resolvedResult,
      }),
      [REMOTE_NAMESPACE + '/stopPreview']: methodSpec(z, 'stopPreview', {
        description: '停止本宿主为该项目的预览；外部终端启动时返回 external: true。',
        parameters: [{ name: 'input', description: '目标项目目录。', schema: stopInput }],
        result: stoppedResult,
      }),
      [REMOTE_NAMESPACE + '/reconnectMcp']: methodSpec(z, 'reconnectMcp', {
        description: '重启 mobile-review MCP 服务或重新执行挂载协调。',
        result: reconnectResult,
      }),
    },
  }
}
