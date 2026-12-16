import { loadPeer } from './peer.js'

const cordis = await loadPeer('@deepseek-ai/cordis')
const protocol = await loadPeer('@deepseek-ai/dsh-typert-protocol')
const schema = await loadPeer('@deepseek-ai/schemastery')

export const Service = cordis.Service
export const Remote = protocol.Remote
export const bindTypertRemote = protocol.bindTypertRemote
export const Schema = schema.default
