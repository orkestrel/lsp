import type { JSONRPCMessage } from '@orkestrel/jsonrpc'
import type { LSPServerCapabilities, LSPSessionInterface } from '@src/core'
import { encodeLSPMessage, LSPError } from '@src/core'
import { LSPSession } from '../../../src/core/LSPSession.js'
import { describe, expect, it } from 'vitest'

describe('LSPSession', () => {
	it('retains split bytes and resets the decoder after a refusal', () => {
		const session: LSPSessionInterface = new LSPSession()
		const message: JSONRPCMessage = { jsonrpc: '2.0', method: 'initialized' }
		const bytes = encodeLSPMessage(message)
		expect(session.decode(bytes.subarray(0, 10))).toEqual([])
		expect(session.decode(bytes.subarray(10))).toEqual([message])
		expect(session.decode(new TextEncoder().encode('Content-'))).toEqual([])
		expect(() => session.decode(new TextEncoder().encode('Length: x\r\n\r\n'))).toThrow(LSPError)
		expect(session.decode(bytes)).toEqual([message])
	})

	it('owns capability snapshots and keeps document ownership separate from result retention', () => {
		const session: LSPSessionInterface = new LSPSession()
		const capabilities: LSPServerCapabilities = { textDocumentSync: 1 }
		expect(session.capabilities).toBeUndefined()
		session.accept(capabilities)
		expect(session.capabilities).toEqual(capabilities)
		expect(session.capabilities).not.toBe(capabilities)
		expect(Object.isFrozen(session.capabilities)).toBe(true)
		const uri = 'file:///document.ts'
		session.open(uri)
		expect(() => session.open(uri)).toThrow(LSPError)
		session.record(uri, { resultId: 'result', diagnostics: [] })
		session.release(uri)
		expect(session.documents.has(uri)).toBe(false)
		expect(session.diagnostics.get(uri)).toEqual({ resultId: 'result', diagnostics: [] })
		session.open(uri)
		session.forget(uri)
		expect(session.diagnostics.has(uri)).toBe(false)
	})

	it('replaces an accepted capability record and a recorded entry', () => {
		const session = new LSPSession()
		const uri = 'file:///document.ts'
		session.accept({ textDocumentSync: 0 })
		session.accept({ textDocumentSync: 1 })
		expect(session.capabilities).toEqual({ textDocumentSync: 1 })
		session.record(uri, { resultId: 'first', diagnostics: [] })
		session.record(uri, { resultId: 'second', diagnostics: [] })
		expect(session.diagnostics.get(uri)).toEqual({ resultId: 'second', diagnostics: [] })
		expect(() => session.forget('file:///other.ts')).not.toThrow()
		expect(session.diagnostics.get(uri)).toEqual({ resultId: 'second', diagnostics: [] })
	})

	it('refuses to open a document before capabilities are accepted', () => {
		const session = new LSPSession()
		expect(() => session.open('file:///document.ts')).toThrow(LSPError)
	})
})
