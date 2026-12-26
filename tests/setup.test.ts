import { encodeLSPMessage, isLSPError, LSP_METHODS } from '@src/core'
import { createRecorder } from '@orkestrel/test'
import { readLSPPackageName } from './setupServer.js'
import * as setup from './setup.js'
import { describe, expect, it } from 'vitest'

describe('setup', () => {
	it('exports the expected shared fixtures and constants', () => {
		expect(Object.keys(setup).sort()).toEqual(
			[
				'answerFixtureOpen',
				'createFactoryTransport',
				'LookalikeError',
				'LSPFixtureTransport',
				'LSPNotice',
				'LSPObservation',
				'LSP_FRAME_REFUSALS',
				'LSP_TOKEN_CAPABILITIES',
				'LSP_TOKEN_LEGEND',
				'WireRange',
				'WORKSPACE_ROOT',
			].sort(),
		)
	})

	it('resolves WORKSPACE_ROOT to the checkout holding @orkestrel/lsp', () => {
		expect(readLSPPackageName(setup.WORKSPACE_ROOT)).toBe('@orkestrel/lsp')
	})

	it('constructs LSPNotice as an initialized JSON-RPC notification', () => {
		const notice = new setup.LSPNotice()
		expect(notice.jsonrpc).toBe('2.0')
		expect(notice.method).toBe('initialized')
	})

	it('reads and updates LSPObservation across callbacks', () => {
		const observation = new setup.LSPObservation('initial')
		expect(observation.value).toBe('initial')
		observation.value = 'updated'
		expect(observation.value).toBe('updated')
	})

	it('constructs WireRange with start and end coordinates', () => {
		const range = new setup.WireRange()
		expect(range.start).toEqual({ line: 0, character: 0 })
		expect(range.end).toEqual({ line: 0, character: 4 })
	})

	it('constructs LookalikeError without the package brand', () => {
		const error = new setup.LookalikeError('lookalike')
		expect(error).toBeInstanceOf(Error)
		expect(error.name).toBe('LSPError')
		expect(error.code).toBe('framing')
		expect(isLSPError(error)).toBe(false)
	})

	it('creates an inert transport from createFactoryTransport', async () => {
		const transport = setup.createFactoryTransport()
		await expect(transport.start()).resolves.toBeUndefined()
		await expect(transport.send(new Uint8Array([1, 2]))).resolves.toBe(true)
		await expect(transport.close()).resolves.toBeUndefined()
	})

	it('answers a document open alone with an empty publication for its URI', () => {
		const transport = new setup.LSPFixtureTransport({
			capabilities: setup.LSP_TOKEN_CAPABILITIES,
		})
		const chunks = createRecorder<[Uint8Array]>()
		transport.emitter.on('chunk', chunks.handler)

		setup.answerFixtureOpen(transport, { jsonrpc: '2.0', method: LSP_METHODS.close, params: {} })
		expect(chunks.count).toBe(0)
		setup.answerFixtureOpen(transport, {
			jsonrpc: '2.0',
			method: LSP_METHODS.open,
			params: { textDocument: { uri: 'file:///workspace/open.ts' } },
		})

		expect(chunks.calls).toEqual([
			[
				encodeLSPMessage({
					jsonrpc: '2.0',
					method: LSP_METHODS.publish,
					params: { uri: 'file:///workspace/open.ts', diagnostics: [] },
				}),
			],
		])
		expect(setup.LSP_TOKEN_CAPABILITIES.semanticTokensProvider?.legend).toBe(setup.LSP_TOKEN_LEGEND)
	})

	it('drives LSPFixtureTransport lifecycle, framing, events, and deferred release', async () => {
		const transport = new setup.LSPFixtureTransport({ defer: true })
		const chunks = createRecorder<[Uint8Array]>()
		const exits =
			createRecorder<[{ readonly code: number | null; readonly signal: string | null }]>()
		transport.emitter.on('chunk', chunks.handler)
		transport.emitter.on('exit', exits.handler)

		const starting = transport.start()
		expect(transport.starts).toBe(1)
		transport.release()
		await starting

		const accepted = await transport.send(
			encodeLSPMessage({ jsonrpc: '2.0', id: 1, method: LSP_METHODS.initialize, params: {} }),
		)
		expect(accepted).toBe(true)
		expect(transport.request(LSP_METHODS.initialize)?.id).toBe(1)
		expect(chunks.count).toBe(1)

		transport.receive({ jsonrpc: '2.0', method: 'custom/notice' })
		transport.receiveBytes(new Uint8Array([1]))
		expect(chunks.count).toBe(3)

		transport.exit({ code: 0, signal: null })
		expect(exits.calls).toEqual([[{ code: 0, signal: null }]])

		await transport.close()
		expect(transport.closes).toBe(1)
		expect(transport.operations).toContain('start')
		expect(transport.operations).toContain('close')
	})
})
