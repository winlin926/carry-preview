import { z } from 'zod'
import { buildRemoteSpec } from '../remote-spec.js'

export function createClientContribution() {
  const spec = buildRemoteSpec(z)
  const descriptors = Object.entries(spec.methods).map(([endpoint, definition]) => {
    const separator = endpoint.indexOf('/')
    return {
      ...definition,
      id: spec.package + '#' + endpoint,
      namespace: endpoint.slice(0, separator),
      method: endpoint.slice(separator + 1),
      parameters: definition.parameters.map(parameter => ({ ...parameter, wire: parameter.wire ?? parameter.name })),
    }
  })
  return { package: spec.package, descriptors }
}
