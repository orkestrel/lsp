import type { JSONRPCMessage } from '@orkestrel/jsonrpc'
import type {
	LSPDecodeState,
	LSPDiagnosticEntry,
	LSPDocumentURI,
	LSPServerCapabilities,
	LSPSessionInterface,
} from './types.js'
import { LSPError } from './errors.js'
import { parseLSPMessages } from './parsers.js'
import { isLSPTextDocumentSyncOptions } from './validators.js'

/**
 * Owns one client generation's decoder, capabilities, documents, and diagnostic results.
 *
 * @remarks
 * Each instance serves one client generation and holds no transport.
 *
 * @example Own one client generation
 * ```ts
 * import { LSPSession } from '@orkestrel/lsp'
 *
 * const session = new LSPSession()
 * const uri = 'file:///document.ts'
 *
 * session.accept({ textDocumentSync: 1 })
 * session.open(uri)
 * session.record(uri, { resultId: 'first', diagnostics: [] })
 * const entry = session.diagnostics.get(uri)
 * session.forget(uri)
 * session.release(uri)
 * ```
 */
export class LSPSession implements LSPSessionInterface {
	#state: LSPDecodeState | undefined
	#capabilities: LSPServerCapabilities | undefined
	readonly #documents = new Set<LSPDocumentURI>()
	readonly #diagnostics = new Map<LSPDocumentURI, LSPDiagnosticEntry>()

	get capabilities(): LSPServerCapabilities | undefined {
		return this.#capabilities
	}

	accept(capabilities: LSPServerCapabilities): void {
		this.#capabilities = Object.freeze({ ...capabilities })
	}

	get documents(): ReadonlySet<LSPDocumentURI> {
		return this.#documents
	}

	get diagnostics(): ReadonlyMap<LSPDocumentURI, LSPDiagnosticEntry> {
		return this.#diagnostics
	}

	decode(chunk: Uint8Array): readonly JSONRPCMessage[] {
		try {
			const [messages, state] = parseLSPMessages(chunk, this.#state)
			this.#state = state
			return messages
		} catch (error) {
			this.#state = undefined
			throw error
		}
	}

	open(uri: LSPDocumentURI): void {
		if (this.#documents.has(uri))
			throw new LSPError('The document URI is already open', {
				code: 'duplicate',
				context: { value: uri },
			})
		const synchronization = this.#capabilities?.textDocumentSync
		if (
			synchronization === undefined ||
			synchronization === 0 ||
			(isLSPTextDocumentSyncOptions(synchronization) && synchronization.openClose !== true)
		)
			throw new LSPError('The LSP server does not support document open and close', {
				code: 'protocol',
				context: { value: synchronization },
			})
		this.#documents.add(uri)
	}

	release(uri: LSPDocumentURI): void {
		this.#documents.delete(uri)
	}

	record(uri: LSPDocumentURI, entry: LSPDiagnosticEntry): void {
		this.#diagnostics.set(uri, entry)
	}

	forget(uri: LSPDocumentURI): void {
		this.#diagnostics.delete(uri)
	}
}
