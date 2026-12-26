import type { JSONRPCMessage, JSONRPCRequest } from '@orkestrel/jsonrpc'
import type { LSPExit, LSPTextDocumentSyncKind } from '@src/core'
import {
	encodeLSPMessage,
	isLSPError,
	LSP_METHODS,
	LSP_TOKEN_MODIFIERS,
	LSP_TOKEN_TYPES,
	LSPClient,
	LSPError,
} from '@src/core'
import { isJSONRPCRequest, JSONRPC_METHOD_NOT_FOUND } from '@orkestrel/jsonrpc'
import {
	answerFixtureOpen,
	LSP_TOKEN_CAPABILITIES,
	LSPFixtureTransport,
	LSPObservation,
} from '../../setup.js'
import { createRecorder, waitForDelay } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'

describe('LSPClient', () => {
	it('starts with no documents or result ids after a failed handshake', async () => {
		const uri = 'file:///workspace/retry.ts'
		const params: unknown[] = []
		const transport = new LSPFixtureTransport({
			initialize: false,
			handler: (peer, message) => {
				if (!isJSONRPCRequest(message)) return
				if (message.method === LSP_METHODS.initialize) {
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: {
							capabilities: {
								positionEncoding: peer.starts === 2 ? 'utf-8' : 'utf-16',
								textDocumentSync: 1,
								diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
							},
						},
					})
				}
				if (message.method === LSP_METHODS.diagnostic) {
					params.push(message.params)
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: { kind: 'full', resultId: 'old-result', items: [] },
					})
				}
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		try {
			await client.start()
			await client.open(
				{ uri, languageId: 'typescript', version: 1, text: '' },
				{ signal: new AbortController().signal },
			)
			transport.exit({ code: 1, signal: null })
			await expect(client.start()).rejects.toMatchObject({ code: 'protocol' })
			expect(client.capabilities).toBeUndefined()
			expect(client.encoding).toBeUndefined()
			await client.start()
			await expect(client.close(uri)).rejects.toMatchObject({ code: 'protocol' })
			await expect(
				client.open(
					{ uri, languageId: 'typescript', version: 2, text: '' },
					{ signal: new AbortController().signal },
				),
			).resolves.toEqual([])
			expect(params).toEqual([{ textDocument: { uri } }, { textDocument: { uri } }])
			expect(transport.starts).toBe(3)
		} finally {
			await client.destroy()
		}
	})

	it('drops transport chunks while no session is bound', async () => {
		const notifications = createRecorder<[JSONRPCMessage]>()
		const errors = createRecorder<[unknown]>()
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: { notification: notifications.handler, error: errors.handler },
		})
		const notification: JSONRPCMessage = { jsonrpc: '2.0', method: 'window/logMessage' }
		transport.receive(notification)
		transport.receiveBytes(new TextEncoder().encode('invalid\r\n\r\n'))
		expect(notifications.count).toBe(0)
		expect(errors.count).toBe(0)
		await client.start()
		transport.receive(notification)
		expect(notifications.count).toBe(1)
		transport.exit({ code: 0, signal: null })
		transport.receive(notification)
		expect(notifications.count).toBe(1)
		await client.destroy()
	})
	it('performs initialize then initialized with nothing between', async () => {
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })

		await client.start()

		expect(() => transport.assertHandshake()).not.toThrow()
		const initialize = transport.request(LSP_METHODS.initialize)
		expect(initialize?.params).toEqual({
			processId: null,
			rootUri: 'file:///workspace',
			capabilities: {
				general: { positionEncodings: ['utf-16'] },
				textDocument: {
					synchronization: {},
					publishDiagnostics: {
						relatedInformation: true,
						tagSupport: { valueSet: [1, 2] },
						codeDescriptionSupport: true,
					},
					diagnostic: {
						relatedInformation: true,
						tagSupport: { valueSet: [1, 2] },
						codeDescriptionSupport: true,
					},
					semanticTokens: {
						requests: { full: true },
						tokenTypes: [...LSP_TOKEN_TYPES],
						tokenModifiers: [...LSP_TOKEN_MODIFIERS],
						formats: ['relative'],
						overlappingTokenSupport: true,
						multilineTokenSupport: false,
					},
				},
			},
		})
		await client.destroy()
	})

	it('shares one handshake across concurrent starts', async () => {
		const transport = new LSPFixtureTransport({ initialize: false })
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		const starts = [client.start(), client.start()]
		await waitForDelay()
		const requests = transport.messages.filter(
			(message): message is JSONRPCRequest =>
				isJSONRPCRequest(message) && message.method === LSP_METHODS.initialize,
		)
		for (const request of requests)
			transport.receive({
				jsonrpc: '2.0',
				id: request.id,
				result: { capabilities: { textDocumentSync: 1 } },
			})

		await Promise.all(starts)

		expect(transport.starts).toBe(1)
		expect(requests).toHaveLength(1)
		await client.destroy()
	})

	it('refuses document close outside a ready generation', async () => {
		const transport = new LSPFixtureTransport({ initialize: false })
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })

		await expect(client.close('file:///workspace/main.ts')).rejects.toMatchObject({
			code: 'closed',
		})
		const starting = client.start()
		await waitForDelay()
		await expect(client.close('file:///workspace/main.ts')).rejects.toMatchObject({
			code: 'closed',
		})
		const initialize = transport.request(LSP_METHODS.initialize)
		if (initialize === undefined) throw new Error('Expected an initialize request')
		transport.receive({
			jsonrpc: '2.0',
			id: initialize.id,
			result: { capabilities: { textDocumentSync: 1 } },
		})
		await starting
		await client.destroy()
		await expect(client.close('file:///workspace/main.ts')).rejects.toMatchObject({
			code: 'closed',
		})
	})

	it('leaves an initialize request uncancelled at its deadline', async () => {
		const transport = new LSPFixtureTransport({ initialize: false })
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })

		await expect(client.start()).rejects.toMatchObject({ code: 'timeout' })

		expect(transport.operations).not.toContain(LSP_METHODS.cancel)
		await client.destroy()
	})

	it('tears down a pending handshake without protocol traffic', async () => {
		const transport = new LSPFixtureTransport({ initialize: false })
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		const starting = client.start()
		await waitForDelay()

		await client.destroy()
		await expect(starting).rejects.toMatchObject({ code: 'closed' })

		expect(transport.operations).not.toContain(LSP_METHODS.cancel)
		expect(transport.operations).not.toContain(LSP_METHODS.exit)
	})

	it('rejects initialized before initialize as a negative control', async () => {
		const transport = new LSPFixtureTransport()

		await transport.send(
			encodeLSPMessage({ jsonrpc: '2.0', method: LSP_METHODS.initialized, params: {} }),
		)

		expect(() => transport.assertHandshake()).toThrow(
			'The fixture observed an invalid initialize ordering',
		)
	})

	it('defaults the negotiated encoding to utf-16', async () => {
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		expect(client.encoding).toBeUndefined()

		await client.start()

		expect(client.encoding).toBe('utf-16')
		await client.destroy()
	})

	it('refuses utf-8 after advertising only utf-16', async () => {
		const transport = new LSPFixtureTransport({
			capabilities: { positionEncoding: 'utf-8', textDocumentSync: 1 },
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })

		await expect(client.start()).rejects.toMatchObject({ code: 'protocol' })
		expect(client.capabilities).toBeUndefined()
		expect(client.encoding).toBeUndefined()
		expect(
			transport.messages.map((message) => ('method' in message ? message.method : 'response')),
		).toEqual([LSP_METHODS.initialize])
		await client.destroy()
	})

	it('refuses open when synchronization is absent', async () => {
		const transport = new LSPFixtureTransport({ capabilities: {} })
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{
					uri: 'file:///workspace/absent.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: new AbortController().signal },
			),
		).rejects.toMatchObject({ code: 'protocol' })
		await client.destroy()
	})

	it('refuses open when synchronization is zero', async () => {
		const transport = new LSPFixtureTransport({ capabilities: { textDocumentSync: 0 } })
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{
					uri: 'file:///workspace/zero.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: new AbortController().signal },
			),
		).rejects.toMatchObject({ code: 'protocol' })
		await client.destroy()
	})

	it('accepts numeric synchronization modes', async () => {
		const synchronizations: readonly LSPTextDocumentSyncKind[] = [1, 2]
		for (const synchronization of synchronizations) {
			const uri = `file:///workspace/numeric-${synchronization}.ts`
			const transport = new LSPFixtureTransport({
				capabilities: { textDocumentSync: synchronization },
				handler: (peer, message) => {
					if ('method' in message && message.method === LSP_METHODS.open)
						peer.receive({
							jsonrpc: '2.0',
							method: LSP_METHODS.publish,
							params: { uri, diagnostics: [] },
						})
				},
			})
			const client = new LSPClient({ transport, workspace: 'file:///workspace' })
			await client.start()

			await expect(
				client.open(
					{ uri, languageId: 'typescript', version: 1, text: '' },
					{ signal: new AbortController().signal },
				),
			).resolves.toEqual([])
			await client.destroy()
		}
	})

	it('refuses synchronization options without openClose true', async () => {
		for (const textDocumentSync of [{}, { openClose: false }]) {
			const transport = new LSPFixtureTransport({ capabilities: { textDocumentSync } })
			const client = new LSPClient({ transport, workspace: 'file:///workspace' })
			await client.start()

			await expect(
				client.open(
					{
						uri: 'file:///workspace/options.ts',
						languageId: 'typescript',
						version: 1,
						text: '',
					},
					{ signal: new AbortController().signal },
				),
			).rejects.toMatchObject({ code: 'protocol' })
			await client.destroy()
		}
	})

	it('accepts synchronization options with openClose true', async () => {
		const uri = 'file:///workspace/options-true.ts'
		const transport = new LSPFixtureTransport({
			capabilities: { textDocumentSync: { openClose: true } },
			handler: (peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.open)
					peer.receive({
						jsonrpc: '2.0',
						method: LSP_METHODS.publish,
						params: { uri, diagnostics: [] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{ uri, languageId: 'typescript', version: 1, text: '' },
				{ signal: new AbortController().signal },
			),
		).resolves.toEqual([])
		await client.destroy()
	})

	it('resolves push diagnostics including an empty publication', async () => {
		const uri = 'file:///workspace/push.ts'
		const transport = new LSPFixtureTransport({
			handler: (peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.open)
					peer.receive({
						jsonrpc: '2.0',
						method: LSP_METHODS.publish,
						params: { uri, diagnostics: [] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{ uri, languageId: 'typescript', version: 1, text: '' },
				{ signal: new AbortController().signal },
			),
		).resolves.toEqual([])
		await client.destroy()
	})

	it('refuses an already-aborted open before writing document open', async () => {
		const controller = new AbortController()
		controller.abort('stop')
		const transport = new LSPFixtureTransport({
			handler: (peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.open)
					peer.receive({
						jsonrpc: '2.0',
						method: LSP_METHODS.publish,
						params: {
							uri: 'file:///workspace/already-aborted.ts',
							diagnostics: [],
						},
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const caught = await client
			.open(
				{
					uri: 'file:///workspace/already-aborted.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: controller.signal },
			)
			.then(
				() => undefined,
				(error: unknown) => error,
			)

		expect(transport.operations).not.toContain(LSP_METHODS.open)
		expect(caught).toMatchObject({ code: 'aborted' })
		await client.destroy()
	})

	it('aborts a pushed diagnostic wait without destroying the client', async () => {
		const controller = new AbortController()
		const nextURI = 'file:///workspace/push-next.ts'
		const transport = new LSPFixtureTransport({
			handler: (peer, message) => {
				if (!('method' in message) || message.method !== LSP_METHODS.open) return
				const textDocument = message.params?.textDocument
				if (
					typeof textDocument === 'object' &&
					textDocument !== null &&
					'uri' in textDocument &&
					textDocument.uri === nextURI
				)
					peer.receive({
						jsonrpc: '2.0',
						method: LSP_METHODS.publish,
						params: { uri: nextURI, diagnostics: [] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const aborted = client.open(
			{
				uri: 'file:///workspace/push-aborted.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: controller.signal },
		)
		controller.abort('stop')

		await expect(aborted).rejects.toMatchObject({ code: 'aborted' })
		await expect(
			client.open(
				{ uri: nextURI, languageId: 'typescript', version: 1, text: '' },
				{ signal: new AbortController().signal },
			),
		).resolves.toEqual([])
		await client.destroy()
	})

	it('keeps a push-aborted document closeable', async () => {
		const controller = new AbortController()
		const uri = 'file:///workspace/push-closeable.ts'
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const diagnostics = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: controller.signal },
		)
		controller.abort('stop')

		await expect(diagnostics).rejects.toMatchObject({ code: 'aborted' })
		await client.close(uri)
		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			method: LSP_METHODS.close,
			params: { textDocument: { uri } },
		})
		await client.destroy()
	})

	it('resolves pushed diagnostics after the constructor timeout has elapsed', async () => {
		const uri = 'file:///workspace/push-after-timeout.ts'
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const diagnostics = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		diagnostics.catch(() => {})

		await waitForDelay(30)
		transport.receive({
			jsonrpc: '2.0',
			method: LSP_METHODS.publish,
			params: { uri, diagnostics: [] },
		})

		await expect(diagnostics).resolves.toEqual([])
		await client.destroy()
	})

	it('isolates a call abort from another pending open', async () => {
		const controller = new AbortController()
		const pendingURI = 'file:///workspace/push-pending.ts'
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const aborted = client.open(
			{
				uri: 'file:///workspace/push-isolated.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: controller.signal },
		)
		const pending = client.open(
			{ uri: pendingURI, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		pending.catch(() => {})
		controller.abort('stop')

		await expect(aborted).rejects.toMatchObject({ code: 'aborted' })
		transport.receive({
			jsonrpc: '2.0',
			method: LSP_METHODS.publish,
			params: { uri: pendingURI, diagnostics: [] },
		})
		await expect(pending).resolves.toEqual([])
		await client.destroy()
	})

	it('bounds a push diagnostic publication with its call signal', async () => {
		const uri = 'file:///workspace/silent.ts'
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{ uri, languageId: 'typescript', version: 1, text: '' },
				{ signal: AbortSignal.timeout(10) },
			),
		).rejects.toMatchObject({ code: 'aborted' })
		await client.close(uri)
		await client.destroy()
	})

	it('resolves a full pull diagnostic report', async () => {
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: (peer, message) => {
				if ('method' in message && 'id' in message && message.method === LSP_METHODS.diagnostic)
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: { kind: 'full', resultId: 'result-a', items: [] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{
					uri: 'file:///workspace/pull.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: new AbortController().signal },
			),
		).resolves.toEqual([])
		await client.destroy()
	})

	it('aborts a pulled diagnostic request and writes cancellation', async () => {
		const controller = new AbortController()
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const diagnostics = client.open(
			{
				uri: 'file:///workspace/pull-aborted.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: controller.signal },
		)
		await waitForDelay()
		const request = transport.request(LSP_METHODS.diagnostic)
		if (request === undefined) throw new Error('Expected a diagnostic request')
		controller.abort('stop')

		await expect(diagnostics).rejects.toMatchObject({ code: 'aborted' })
		await waitForDelay()
		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			method: LSP_METHODS.cancel,
			params: { id: request.id },
		})
		await client.destroy()
	})

	it('keeps a pull-aborted document closeable', async () => {
		const controller = new AbortController()
		const uri = 'file:///workspace/pull-closeable.ts'
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const diagnostics = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: controller.signal },
		)
		await waitForDelay()
		controller.abort('stop')

		await expect(diagnostics).rejects.toMatchObject({ code: 'aborted' })
		await client.close(uri)
		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			method: LSP_METHODS.close,
			params: { textDocument: { uri } },
		})
		await client.destroy()
	})

	it('resolves pulled diagnostics after the constructor timeout has elapsed', async () => {
		const uri = 'file:///workspace/pull-after-timeout.ts'
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const diagnostics = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		diagnostics.catch(() => {})
		await waitForDelay()
		const request = transport.request(LSP_METHODS.diagnostic)
		if (request === undefined) throw new Error('Expected a diagnostic request')

		await waitForDelay(30)
		transport.receive({
			jsonrpc: '2.0',
			id: request.id,
			result: { kind: 'full', items: [] },
		})

		await expect(diagnostics).resolves.toEqual([])
		await client.destroy()
	})

	it('refuses an unchanged pull report without a prior result id', async () => {
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: (peer, message) => {
				if ('method' in message && 'id' in message && message.method === LSP_METHODS.diagnostic)
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: { kind: 'unchanged', resultId: 'orphan' },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{
					uri: 'file:///workspace/unchanged.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: new AbortController().signal },
			),
		).rejects.toMatchObject({ code: 'protocol' })
		await client.destroy()
	})

	it('clears a prior result id when a full report omits one', async () => {
		const uri = 'file:///workspace/cache.ts'
		const request = new LSPObservation<number>(0)
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: (peer, message) => {
				if (!isJSONRPCRequest(message) || message.method !== LSP_METHODS.diagnostic) return
				request.value += 1
				if (request.value === 1)
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: { kind: 'full', resultId: 'result-a', items: [] },
					})
				else if (request.value === 2)
					peer.receive({ jsonrpc: '2.0', id: message.id, result: { kind: 'full', items: [] } })
				else
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: { kind: 'unchanged', resultId: 'result-a' },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		await client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		await client.close(uri)
		await client.open(
			{ uri, languageId: 'typescript', version: 2, text: '' },
			{ signal: new AbortController().signal },
		)
		await client.close(uri)

		await expect(
			client.open(
				{ uri, languageId: 'typescript', version: 3, text: '' },
				{ signal: new AbortController().signal },
			),
		).rejects.toMatchObject({ code: 'protocol' })
		await client.destroy()
	})

	it('drops diagnostic result ids across an exited generation', async () => {
		const uri = 'file:///workspace/session.ts'
		const params: unknown[] = []
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: (peer, message) => {
				if (!isJSONRPCRequest(message) || message.method !== LSP_METHODS.diagnostic) return
				params.push(message.params)
				peer.receive({
					jsonrpc: '2.0',
					id: message.id,
					result: { kind: 'full', resultId: 'session-result', items: [] },
				})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		await client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		transport.exit({ code: 1, signal: null })
		await client.start()
		await client.open(
			{ uri, languageId: 'typescript', version: 2, text: '' },
			{ signal: new AbortController().signal },
		)

		expect(params[1]).not.toMatchObject({ previousResultId: 'session-result' })
		await client.destroy()
	})

	it('restarts the transport after a failed handshake', async () => {
		const initialize = new LSPObservation<number>(0)
		const transport = new LSPFixtureTransport({
			initialize: false,
			handler: (peer, message) => {
				if (!isJSONRPCRequest(message) || message.method !== LSP_METHODS.initialize) return
				initialize.value += 1
				peer.receive({
					jsonrpc: '2.0',
					id: message.id,
					result: {
						capabilities: {
							positionEncoding: initialize.value === 1 ? 'utf-8' : 'utf-16',
							textDocumentSync: 1,
						},
					},
				})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })

		await expect(client.start()).rejects.toMatchObject({ code: 'protocol' })
		await client.start()

		expect(transport.starts).toBe(2)
		await client.destroy()
	})

	it('emits an unowned URI publication as a notification', async () => {
		const notifications = createRecorder<[JSONRPCMessage]>()
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: { notification: notifications.handler },
		})
		await client.start()

		transport.receive({
			jsonrpc: '2.0',
			method: LSP_METHODS.publish,
			params: { uri: 'file:///workspace/unowned.ts', diagnostics: [] },
		})

		expect(notifications.count).toBe(1)
		expect(notifications.calls[0]?.[0]).toMatchObject({ method: LSP_METHODS.publish })
		await client.destroy()
	})

	it('refuses a duplicate open URI', async () => {
		const uri = 'file:///workspace/duplicate.ts'
		const transport = new LSPFixtureTransport({
			handler: (peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.open)
					peer.receive({
						jsonrpc: '2.0',
						method: LSP_METHODS.publish,
						params: { uri, diagnostics: [] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		await client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)

		await expect(
			client.open(
				{ uri, languageId: 'typescript', version: 1, text: '' },
				{ signal: new AbortController().signal },
			),
		).rejects.toMatchObject({ code: 'duplicate' })
		await client.destroy()
	})

	it('correlates out-of-order diagnostic responses', async () => {
		const requests: JSONRPCRequest[] = []
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: (peer, message) => {
				if (isJSONRPCRequest(message) && message.method === LSP_METHODS.diagnostic) {
					requests.push(message)
					const first = requests[0]
					const next = requests[1]
					if (first !== undefined && next !== undefined) {
						peer.receive({
							jsonrpc: '2.0',
							id: next.id,
							result: {
								kind: 'full',
								items: [
									{
										range: { start: { line: 2, character: 0 }, end: { line: 2, character: 1 } },
										message: 'next',
									},
								],
							},
						})
						peer.receive({
							jsonrpc: '2.0',
							id: first.id,
							result: {
								kind: 'full',
								items: [
									{
										range: { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } },
										message: 'first',
									},
								],
							},
						})
					}
				}
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		const first = client.open(
			{
				uri: 'file:///workspace/first.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)
		const next = client.open(
			{
				uri: 'file:///workspace/next.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)

		await expect(Promise.all([first, next])).resolves.toMatchObject([
			[{ message: 'first' }],
			[{ message: 'next' }],
		])
		expect(requests[0]?.id).not.toBe(requests[1]?.id)
		await client.destroy()
	})

	it('emits a protocol error for an unknown response id', async () => {
		const errors = createRecorder<[unknown]>()
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: { error: errors.handler },
		})
		await client.start()

		transport.receive({ jsonrpc: '2.0', id: 999, result: null })

		expect(errors.count).toBe(1)
		expect(errors.calls[0]?.[0]).toMatchObject({ code: 'protocol' })
		await client.destroy()
	})

	it('answers an unsupported inbound server request with method not found', async () => {
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		transport.receive({ jsonrpc: '2.0', id: 'server-a', method: 'workspace/configuration' })
		await waitForDelay()

		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			id: 'server-a',
			error: {
				code: JSONRPC_METHOD_NOT_FOUND,
				message: 'Method not found: workspace/configuration',
			},
		})
		await client.destroy()
	})

	it('answers an unsupported inbound server request during initialization', async () => {
		const transport = new LSPFixtureTransport({ initialize: false })
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		const starting = client.start()
		await waitForDelay()
		const initialize = transport.request(LSP_METHODS.initialize)
		if (initialize === undefined) throw new Error('Expected an initialize request')

		transport.receive({ jsonrpc: '2.0', id: 'server-start', method: 'workspace/configuration' })
		await waitForDelay()

		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			id: 'server-start',
			error: {
				code: JSONRPC_METHOD_NOT_FOUND,
				message: 'Method not found: workspace/configuration',
			},
		})
		transport.receive({
			jsonrpc: '2.0',
			id: initialize.id,
			result: { capabilities: { textDocumentSync: 1 } },
		})
		await starting
		await client.destroy()
	})

	it('aborts one request and sends its cancel notification', async () => {
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: (peer, message) => {
				if (
					'method' in message &&
					'id' in message &&
					message.method === LSP_METHODS.diagnostic &&
					message.params?.textDocument !== undefined
				) {
					const textDocument = message.params.textDocument
					if (
						typeof textDocument === 'object' &&
						textDocument !== null &&
						'uri' in textDocument &&
						textDocument.uri === 'file:///workspace/healthy.ts'
					)
						peer.receive({
							jsonrpc: '2.0',
							id: message.id,
							result: { kind: 'full', items: [] },
						})
				}
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const stalled = client.open(
			{
				uri: 'file:///workspace/stalled.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: AbortSignal.timeout(20) },
		)
		const healthy = client.open(
			{
				uri: 'file:///workspace/healthy.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)

		await expect(healthy).resolves.toEqual([])
		await expect(stalled).rejects.toMatchObject({ code: 'aborted' })
		const diagnostic = transport.request(LSP_METHODS.diagnostic)
		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			method: LSP_METHODS.cancel,
			params: { id: diagnostic?.id },
		})
		await client.destroy()
	})

	it('aborts every pending request and begins destruction', async () => {
		const controller = new AbortController()
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
		})
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			timeout: 20,
			signal: controller.signal,
		})
		await client.start()
		const first = client.open(
			{
				uri: 'file:///workspace/abort-a.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)
		const next = client.open(
			{
				uri: 'file:///workspace/abort-b.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)

		controller.abort('stop')

		await expect(first).rejects.toMatchObject({ code: 'aborted' })
		await expect(next).rejects.toMatchObject({ code: 'aborted' })
		await waitForDelay(50)
		expect(transport.closes).toBe(1)
	})

	it('rejects pending work as closed and re-emits transport exit', async () => {
		const exits = createRecorder<[LSPExit]>()
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
		})
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: { exit: exits.handler },
		})
		await client.start()
		const pending = client.open(
			{
				uri: 'file:///workspace/exit.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)
		const exit = { code: 1, signal: null }

		transport.exit(exit)

		await expect(pending).rejects.toMatchObject({ code: 'closed' })
		expect(exits.calls).toEqual([[exit]])
		await client.destroy()
	})

	it('drains decoded notifications before surfacing a framing fault', async () => {
		const events: string[] = []
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: {
				notification: () => events.push('notification'),
				error: (error) => events.push(isLSPError(error) ? error.code : 'unknown'),
			},
		})
		await client.start()
		const notification = encodeLSPMessage({ jsonrpc: '2.0', method: 'window/logMessage' })
		const malformed = new TextEncoder().encode('Content-Length: x\r\n\r\n')
		const chunk = new Uint8Array(notification.byteLength + malformed.byteLength)
		chunk.set(notification)
		chunk.set(malformed, notification.byteLength)

		transport.receiveBytes(chunk)

		expect(events).toEqual(['notification', 'framing'])
		await client.destroy()
	})

	it('preserves a JSON-RPC error response in a server error context', async () => {
		const wire = { code: -32_001, message: 'Server failed', data: { reason: 'fixture' } }
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: (peer, message) => {
				if ('method' in message && 'id' in message && message.method === LSP_METHODS.diagnostic)
					peer.receive({ jsonrpc: '2.0', id: message.id, error: wire })
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		const result = client.open(
			{
				uri: 'file:///workspace/server-error.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)
		await expect(result).rejects.toMatchObject({
			code: 'server',
			context: { code: wire.code, value: wire },
		})
		await client.destroy()
	})

	it('surfaces a null-id error response with its server code', async () => {
		const errors = createRecorder<[unknown]>()
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: { error: errors.handler },
		})
		await client.start()

		transport.receive({
			jsonrpc: '2.0',
			id: null,
			error: { code: -32_700, message: 'Parse error' },
		})

		expect(errors.calls[0]?.[0]).toMatchObject({ code: 'server', context: { code: -32_700 } })
		await client.destroy()
	})

	it('settles a synchronous request send throw as closed', async () => {
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			send: { method: LSP_METHODS.diagnostic, fault: 'throw' },
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()

		await expect(
			client.open(
				{
					uri: 'file:///workspace/throw.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: new AbortController().signal },
			),
		).rejects.toMatchObject({ code: 'closed' })
		await waitForDelay(20)
		expect(transport.messages).not.toContainEqual({
			jsonrpc: '2.0',
			method: LSP_METHODS.cancel,
			params: expect.anything(),
		})
		await client.destroy()
	})

	it('settles a refused mid-session send as closed', async () => {
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			send: { method: LSP_METHODS.diagnostic, fault: 'false' },
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await expect(
			client.open(
				{
					uri: 'file:///workspace/refused.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: new AbortController().signal },
			),
		).rejects.toMatchObject({ code: 'closed' })
		await client.destroy()
	})

	it('sends close before releasing a document URI', async () => {
		const uri = 'file:///workspace/close.ts'
		const transport = new LSPFixtureTransport({
			handler: (peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.open)
					peer.receive({
						jsonrpc: '2.0',
						method: LSP_METHODS.publish,
						params: { uri, diagnostics: [] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		await client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)

		await client.close(uri)
		await expect(
			client.open(
				{ uri, languageId: 'typescript', version: 2, text: '' },
				{ signal: new AbortController().signal },
			),
		).resolves.toEqual([])
		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			method: LSP_METHODS.close,
			params: { textDocument: { uri } },
		})
		await client.destroy()
	})

	it('settles a publication that races document close', async () => {
		const uri = 'file:///workspace/race.ts'
		const transport = new LSPFixtureTransport({
			handler: (peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.close)
					peer.receive({
						jsonrpc: '2.0',
						method: LSP_METHODS.publish,
						params: { uri, diagnostics: [] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const publication = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)

		await client.close(uri)

		await expect(publication).resolves.toEqual([])
		await client.destroy()
	})

	it('rejects a pulled diagnostic wait as closed when its document closes', async () => {
		const uri = 'file:///workspace/pull-close.ts'
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const diagnostics = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		diagnostics.catch(() => {})
		await waitForDelay()
		const request = transport.request(LSP_METHODS.diagnostic)
		if (request === undefined) throw new Error('Expected a diagnostic request')

		await client.close(uri)
		transport.receive({
			jsonrpc: '2.0',
			id: request.id,
			result: { kind: 'full', items: [] },
		})

		await expect(diagnostics).rejects.toMatchObject({ code: 'closed' })
		expect(transport.messages).toContainEqual({
			jsonrpc: '2.0',
			method: LSP_METHODS.cancel,
			params: { id: request.id },
		})
		await client.destroy()
	})

	it('destroys in shutdown exit close order', async () => {
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await client.destroy()

		expect(transport.operations.slice(-3)).toEqual([
			LSP_METHODS.shutdown,
			LSP_METHODS.exit,
			'close',
		])
	})

	it('closes after the bounded shutdown fallback', async () => {
		const transport = new LSPFixtureTransport({ shutdown: false })
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 20 })
		await client.start()

		await client.destroy()

		expect(transport.operations).not.toContain(LSP_METHODS.cancel)
		expect(transport.operations.slice(-2)).toEqual([LSP_METHODS.exit, 'close'])
	})

	it('completes destruction after a synchronous transport close throw', async () => {
		const errors = createRecorder<[unknown]>()
		const transport = new LSPFixtureTransport({ close: 'throw' })
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: { error: errors.handler },
		})
		await client.start()

		await expect(client.destroy()).resolves.toBeUndefined()

		expect(client.emitter.destroyed).toBe(true)
		expect(errors.count).toBe(1)
	})

	it('surfaces a transport close rejection before destroying the emitter', async () => {
		const destroyed: boolean[] = []
		const codes: Array<string | undefined> = []
		const transport = new LSPFixtureTransport({ close: 'reject' })
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: {
				error: (error) => {
					codes.push(isLSPError(error) ? error.code : undefined)
					destroyed.push(client?.emitter.destroyed ?? true)
				},
			},
		})
		await client.start()

		await client.destroy()

		expect(destroyed).toEqual([false])
		expect(codes).toEqual([undefined])
		expect(client.emitter.destroyed).toBe(true)
	})

	it('emits a close deadline error before destroying the emitter', async () => {
		const destroyed: boolean[] = []
		const codes: Array<string | undefined> = []
		const transport = new LSPFixtureTransport({ close: 'delay' })
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			timeout: 10,
			on: {
				error: (error) => {
					codes.push(isLSPError(error) ? error.code : undefined)
					destroyed.push(client?.emitter.destroyed ?? true)
				},
			},
		})
		await client.start()

		await client.destroy()
		await waitForDelay(50)

		expect(destroyed).toEqual([false])
		expect(codes).toEqual(['timeout'])
		expect(client.emitter.destroyed).toBe(true)
	})

	it('bounds an exit write that never settles', async () => {
		const transport = new LSPFixtureTransport({
			send: { method: LSP_METHODS.exit, fault: 'hang' },
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()

		await expect(client.destroy()).resolves.toBeUndefined()
		expect(client.emitter.destroyed).toBe(true)
	})

	it('omits exit after the transport generation exits', async () => {
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		transport.exit({ code: 1, signal: null })

		await client.destroy()

		expect(
			transport.messages.filter(
				(message) => 'method' in message && message.method === LSP_METHODS.exit,
			),
		).toEqual([])
	})

	it('makes destroy idempotent', async () => {
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()

		await Promise.all([client.destroy(), client.destroy(), client.destroy()])
		await client.destroy()

		expect(transport.closes).toBe(1)
		expect(
			transport.messages.filter(
				(message) => 'method' in message && message.method === LSP_METHODS.shutdown,
			),
		).toHaveLength(1)
	})

	it('starts again after a transport exit', async () => {
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		transport.exit({ code: 1, signal: null })

		await client.start()

		expect(transport.starts).toBe(2)
		await client.destroy()
	})

	it('completes a restart issued from the exit handler as a second generation', async () => {
		const transport = new LSPFixtureTransport({ initialize: false })
		const restart = new LSPObservation<Promise<void> | undefined>(undefined)
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: {
				exit: () => {
					restart.value = client.start()
					restart.value.catch(() => {})
				},
			},
		})
		const first = client.start()
		await waitForDelay()

		transport.exit({ code: 1, signal: null })

		await expect(first).rejects.toMatchObject({ code: 'closed' })
		await waitForDelay()
		const initialize = transport.messages.filter(
			(message): message is JSONRPCRequest =>
				isJSONRPCRequest(message) && message.method === LSP_METHODS.initialize,
		)[1]
		if (initialize === undefined) throw new Error('Expected a restarted initialize request')
		transport.receive({
			jsonrpc: '2.0',
			id: initialize.id,
			result: { capabilities: { textDocumentSync: 1 } },
		})

		await expect(restart.value).resolves.toBeUndefined()
		expect(transport.starts).toBe(2)
		expect(transport.messages.at(-1)).toMatchObject({ method: LSP_METHODS.initialized })
		await client.destroy()
	})

	it('skips initializing a superseded transport generation', async () => {
		const transport = new LSPFixtureTransport({ defer: true })
		const restart = new LSPObservation<Promise<void> | undefined>(undefined)
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			on: {
				exit: () => {
					restart.value = client.start()
					restart.value.catch(() => {})
				},
			},
		})
		const first = client.start()
		first.catch(() => {})
		await waitForDelay()

		transport.exit({ code: 1, signal: null })
		await waitForDelay()
		expect(transport.starts).toBe(2)
		transport.release()

		await expect(first).rejects.toMatchObject({ code: 'closed' })
		await expect(restart.value).resolves.toBeUndefined()
		expect(
			transport.messages.filter(
				(message) => isJSONRPCRequest(message) && message.method === LSP_METHODS.initialize,
			),
		).toHaveLength(1)
		await client.destroy()
	})

	it('rejects a start superseded by an abort as closed', async () => {
		const controller = new AbortController()
		const transport = new LSPFixtureTransport({ defer: true })
		const client = new LSPClient({
			transport,
			workspace: 'file:///workspace',
			signal: controller.signal,
		})
		const first = client.start()
		first.catch(() => {})
		await waitForDelay()

		controller.abort('stop')
		transport.release()

		await expect(first).rejects.toMatchObject({ code: 'closed' })
		expect(
			transport.messages.filter(
				(message) => isJSONRPCRequest(message) && message.method === LSP_METHODS.initialize,
			),
		).toHaveLength(0)
	})

	it('detaches a drained publication signal before the next generation', async () => {
		const controller = new AbortController()
		const transport = new LSPFixtureTransport()
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const uri = 'file:///workspace/generation.ts'
		const first = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: controller.signal },
		)
		first.catch(() => {})
		await waitForDelay()

		transport.exit({ code: 1, signal: null })

		await expect(first).rejects.toMatchObject({ code: 'closed' })
		await client.start()
		const next = client.open(
			{ uri, languageId: 'typescript', version: 2, text: '' },
			{ signal: new AbortController().signal },
		)
		next.catch(() => {})
		controller.abort('stale')
		transport.receive({
			jsonrpc: '2.0',
			method: LSP_METHODS.publish,
			params: { uri, diagnostics: [] },
		})

		await expect(next).resolves.toEqual([])
		await client.destroy()
	})

	it('settles a parked open at teardown without an unhandled rejection', async () => {
		// The publication promise is registered before the document-open write settles, so a
		// teardown that drains while the transport still holds that write rejects it. The caller
		// adopts the publication promise before that write settles, so the drain reaches the
		// caller as the returned promise's rejection, and the host reads no unobserved rejection.
		const recorder = createRecorder<[unknown, Promise<unknown>]>()
		const transport = new LSPFixtureTransport({
			send: { method: LSP_METHODS.open, fault: 'hang' },
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const opening = client.open(
			{
				uri: 'file:///workspace/drained-while-parked.ts',
				languageId: 'typescript',
				version: 1,
				text: '',
			},
			{ signal: new AbortController().signal },
		)
		const settled = new LSPObservation<boolean>(false)
		void opening.then(
			() => {
				settled.value = true
			},
			() => {
				settled.value = true
			},
		)
		process.on('unhandledRejection', recorder.handler)
		try {
			await waitForDelay()
			// The precondition the drain needs: the open notification reached the transport, which
			// parked it, and the caller's promise is still in flight when the teardown begins.
			expect(transport.operations).toContain(LSP_METHODS.open)
			expect(settled.value).toBe(false)
			const destroying = client.destroy()
			await expect(opening).rejects.toMatchObject({
				code: 'closed',
				message: 'The LSP client is closing',
			})
			await destroying
			// The host reports an unobserved rejection on a later event-loop turn than the
			// rejection itself, so the window stays open across two host timers before it is read.
			await waitForDelay()
			await waitForDelay()
			const drained = recorder.calls.filter(
				([reason]) => isLSPError(reason) && reason.message === 'The LSP client is closing',
			)
			expect(drained).toStrictEqual([])
		} finally {
			process.off('unhandledRejection', recorder.handler)
		}
	})

	it('brands emitted and rejected failures as LSP errors', async () => {
		const transport = new LSPFixtureTransport({ capabilities: {} })
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const caught = await client
			.open(
				{
					uri: 'file:///workspace/error.ts',
					languageId: 'typescript',
					version: 1,
					text: '',
				},
				{ signal: new AbortController().signal },
			)
			.then(
				() => undefined,
				(error: unknown) => error,
			)
		expect(isLSPError(caught)).toBe(true)
		expect(caught).toBeInstanceOf(LSPError)
		await client.destroy()
	})

	it('closes a late-started transport when destroy finished before start resolved', async () => {
		const transport = new LSPFixtureTransport({ defer: true })
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		const starting = client.start()
		starting.catch(() => {})
		await waitForDelay()

		await client.destroy()
		const closesBeforeRelease = transport.closes
		transport.release()

		await expect(starting).rejects.toMatchObject({ code: 'closed' })
		expect(transport.closes).toBeGreaterThan(closesBeforeRelease)
		expect(transport.operations.at(-1)).toBe('close')
	})

	it('keeps a replacement generation document open when a stale close settles later', async () => {
		const uri = 'file:///workspace/stale-close.ts'
		const closeGate = Promise.withResolvers<void>()
		const closes = new LSPObservation<number>(0)
		const transport = new LSPFixtureTransport({
			handler: async (_peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.close) {
					closes.value += 1
					if (closes.value === 1) await closeGate.promise
				}
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const firstOpen = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		firstOpen.catch(() => {})
		const closing = client.close(uri)
		await waitForDelay()

		transport.exit({ code: 1, signal: null })
		await expect(firstOpen).rejects.toMatchObject({ code: 'closed' })
		await client.start()
		const secondOpen = client.open(
			{ uri, languageId: 'typescript', version: 2, text: '' },
			{ signal: new AbortController().signal },
		)
		await waitForDelay()

		closeGate.resolve()
		await closing
		transport.receive({
			jsonrpc: '2.0',
			method: LSP_METHODS.publish,
			params: { uri, diagnostics: [] },
		})

		await expect(secondOpen).resolves.toEqual([])
		await expect(client.close(uri)).resolves.toBeUndefined()
		await client.destroy()
	})

	it('keeps a replacement push open intact when a stale open write rejects later', async () => {
		const uri = 'file:///workspace/stale-push-open.ts'
		const openGate = Promise.withResolvers<void>()
		const opens = new LSPObservation<number>(0)
		const transport = new LSPFixtureTransport({
			handler: async (_peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.open) {
					opens.value += 1
					if (opens.value === 1) await openGate.promise
				}
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const firstOpen = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		firstOpen.catch(() => {})
		await waitForDelay()

		transport.exit({ code: 1, signal: null })
		await expect(firstOpen).rejects.toMatchObject({ code: 'closed' })
		await client.start()
		const secondOpen = client.open(
			{ uri, languageId: 'typescript', version: 2, text: '' },
			{ signal: new AbortController().signal },
		)
		await waitForDelay()

		openGate.reject(new Error('stale open write failed'))
		await waitForDelay()
		transport.receive({
			jsonrpc: '2.0',
			method: LSP_METHODS.publish,
			params: { uri, diagnostics: [] },
		})

		await expect(secondOpen).resolves.toEqual([])
		await expect(client.close(uri)).resolves.toBeUndefined()
		await client.destroy()
	})

	it('keeps a replacement pull open intact when a stale open write rejects later', async () => {
		const uri = 'file:///workspace/stale-pull-open.ts'
		const openGate = Promise.withResolvers<void>()
		const opens = new LSPObservation<number>(0)
		const transport = new LSPFixtureTransport({
			capabilities: {
				textDocumentSync: 1,
				diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
			},
			handler: async (peer, message) => {
				if ('method' in message && message.method === LSP_METHODS.open) {
					opens.value += 1
					if (opens.value === 1) await openGate.promise
				}
				if (isJSONRPCRequest(message) && message.method === LSP_METHODS.diagnostic) {
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: { kind: 'full', items: [] },
					})
				}
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const firstOpen = client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: new AbortController().signal },
		)
		firstOpen.catch(() => {})
		await waitForDelay()

		transport.exit({ code: 1, signal: null })
		await client.start()
		await expect(
			client.open(
				{ uri, languageId: 'typescript', version: 2, text: '' },
				{ signal: new AbortController().signal },
			),
		).resolves.toEqual([])

		openGate.reject(new Error('stale pull open write failed'))
		await expect(firstOpen).rejects.toMatchObject({ code: 'closed' })
		await waitForDelay()

		await expect(client.close(uri)).resolves.toBeUndefined()
		await client.destroy()
	})
})

describe('LSPClient semantic tokens', () => {
	it('resolves the tokens of an open document at absolute positions', async () => {
		const uri = 'file:///workspace/tokens.ts'
		const transport = new LSPFixtureTransport({
			capabilities: LSP_TOKEN_CAPABILITIES,
			handler: (peer, message) => {
				answerFixtureOpen(peer, message)
				if (isJSONRPCRequest(message) && message.method === LSP_METHODS.tokens)
					peer.receive({
						jsonrpc: '2.0',
						id: message.id,
						result: { resultId: 'result-a', data: [0, 0, 5, 0, 0, 1, 2, 4, 2, 1] },
					})
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const signal = new AbortController().signal
		await client.open({ uri, languageId: 'typescript', version: 1, text: '' }, { signal })

		const tokens = await client.tokens(uri, { signal })

		expect(tokens).toStrictEqual([
			{
				range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } },
				type: 'keyword',
				modifiers: [],
			},
			{
				range: { start: { line: 1, character: 2 }, end: { line: 1, character: 6 } },
				type: 'selfKeyword',
				modifiers: ['declaration'],
			},
		])
		expect(transport.request(LSP_METHODS.tokens)).toMatchObject({
			method: 'textDocument/semanticTokens/full',
			params: { textDocument: { uri } },
		})
		await client.destroy()
	})

	it('resolves tokens after the constructor timeout has elapsed', async () => {
		const uri = 'file:///workspace/slow.ts'
		const transport = new LSPFixtureTransport({
			capabilities: LSP_TOKEN_CAPABILITIES,
			handler: answerFixtureOpen,
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 10 })
		await client.start()
		const signal = new AbortController().signal
		await client.open({ uri, languageId: 'typescript', version: 1, text: '' }, { signal })
		const tokens = client.tokens(uri, { signal })
		tokens.catch(() => {})
		const request = transport.request(LSP_METHODS.tokens)
		if (request === undefined) throw new Error('Expected a token request')

		// The configured timeout is a scheduled time this request must outlive.
		await waitForDelay(30)
		transport.receive({ jsonrpc: '2.0', id: request.id, result: null })

		await expect(tokens).resolves.toStrictEqual([])
		await client.destroy()
	})

	it('serves a second token request after an abort cancels the first', async () => {
		const uri = 'file:///workspace/aborted.ts'
		const controller = new AbortController()
		const transport = new LSPFixtureTransport({
			capabilities: LSP_TOKEN_CAPABILITIES,
			handler: answerFixtureOpen,
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const signal = new AbortController().signal
		await client.open({ uri, languageId: 'typescript', version: 1, text: '' }, { signal })
		const aborted = client.tokens(uri, { signal: controller.signal })
		aborted.catch(() => {})
		const served = client.tokens(uri, { signal })
		const requests = transport.messages.filter(
			(message): message is JSONRPCRequest =>
				isJSONRPCRequest(message) && message.method === LSP_METHODS.tokens,
		)
		const last = requests.at(-1)
		if (last === undefined) throw new Error('Expected a token request')

		controller.abort('stop')
		transport.receive({ jsonrpc: '2.0', id: last.id, result: { data: [] } })

		await expect(aborted).rejects.toMatchObject({ code: 'aborted', cause: 'stop' })
		await expect(served).resolves.toStrictEqual([])
		expect(requests).toHaveLength(2)
		expect(
			transport.messages.filter(
				(message) => 'method' in message && message.method === LSP_METHODS.cancel,
			),
		).toStrictEqual([
			{ jsonrpc: '2.0', method: LSP_METHODS.cancel, params: { id: requests[0]?.id } },
		])
		await client.destroy()
	})

	it('rejects the token requests of a closed document alone', async () => {
		const uri = 'file:///workspace/closing.ts'
		const kept = 'file:///workspace/kept.ts'
		const transport = new LSPFixtureTransport({
			capabilities: LSP_TOKEN_CAPABILITIES,
			handler: answerFixtureOpen,
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		await client.start()
		const signal = new AbortController().signal
		await client.open({ uri, languageId: 'typescript', version: 1, text: '' }, { signal })
		await client.open({ uri: kept, languageId: 'typescript', version: 1, text: '' }, { signal })
		const closing = client.tokens(uri, { signal })
		closing.catch(() => {})
		const keeping = client.tokens(kept, { signal })
		const last = transport.messages.at(-1)
		if (last === undefined || !isJSONRPCRequest(last)) throw new Error('Expected a token request')

		await client.close(uri)
		transport.receive({ jsonrpc: '2.0', id: last.id, result: { data: [0, 0, 1, 0, 0] } })

		await expect(closing).rejects.toMatchObject({ code: 'closed', context: { value: uri } })
		await expect(keeping).resolves.toHaveLength(1)
		await client.destroy()
	})

	it('keeps a replacement generation token request when a stale close settles later', async () => {
		const uri = 'file:///workspace/stale-tokens.ts'
		const gate = Promise.withResolvers<void>()
		const closes = new LSPObservation<number>(0)
		const transport = new LSPFixtureTransport({
			capabilities: LSP_TOKEN_CAPABILITIES,
			handler: async (peer, message) => {
				answerFixtureOpen(peer, message)
				if ('method' in message && message.method === LSP_METHODS.close) {
					closes.value += 1
					if (closes.value === 1) await gate.promise
				}
			},
		})
		const client = new LSPClient({ transport, workspace: 'file:///workspace' })
		const signal = new AbortController().signal
		await client.start()
		await client.open({ uri, languageId: 'typescript', version: 1, text: '' }, { signal })
		const first = client.tokens(uri, { signal })
		first.catch(() => {})
		const stale = transport.request(LSP_METHODS.tokens)
		if (stale === undefined) throw new Error('Expected a token request')
		const closing = client.close(uri)

		transport.exit({ code: 1, signal: null })
		await expect(first).rejects.toMatchObject({ code: 'closed' })
		await client.start()
		await client.open({ uri, languageId: 'typescript', version: 2, text: '' }, { signal })
		const second = client.tokens(uri, { signal })
		second.catch(() => {})
		const live = transport.messages.at(-1)
		if (live === undefined || !isJSONRPCRequest(live)) throw new Error('Expected a token request')
		gate.resolve()
		await closing
		transport.receive({ jsonrpc: '2.0', id: stale.id, result: { data: [0] } })
		transport.receive({ jsonrpc: '2.0', id: live.id, result: { data: [0, 0, 1, 0, 0] } })

		await expect(second).resolves.toHaveLength(1)
		await client.destroy()
	})
})
