import type { EmitterErrorHandler, EmitterHooks, EmitterInterface } from '@orkestrel/emitter'
import type { JSONRPCMessage, JSONRPCNotification } from '@orkestrel/jsonrpc'
import type {
	LSP_DIAGNOSTIC_SEVERITIES,
	LSP_DIAGNOSTIC_TAGS,
	LSP_ERROR_CODES,
	LSP_SYNC_KINDS,
	LSP_TOKEN_MODIFIERS,
	LSP_TOKEN_TYPES,
} from './constants.js'

/** Identifies a document by its Language Server Protocol URI. */
export type LSPDocumentURI = string

/** Describes a zero-based position inside a text document. */
export interface LSPPosition {
	readonly line: number
	readonly character: number
}

/** Describes a half-open span inside a text document. */
export interface LSPRange {
	readonly start: LSPPosition
	readonly end: LSPPosition
}

/** Describes a document URI and range pair. */
export interface LSPLocation {
	readonly uri: LSPDocumentURI
	readonly range: LSPRange
}

/** Identifies a text document in a Language Server Protocol message. */
export interface LSPTextDocumentIdentifier {
	readonly uri: LSPDocumentURI
}

/**
 * Describes the complete text and identity of a document being opened.
 *
 * @remarks Transliterates the Language Server Protocol `TextDocumentItem` field for field.
 */
export interface LSPTextDocumentItem {
	readonly uri: LSPDocumentURI
	readonly languageId: string
	readonly version: number
	readonly text: string
}

/** Identifies the standard severity assigned to a diagnostic, derived from {@link LSP_DIAGNOSTIC_SEVERITIES}. */
export type LSPDiagnosticSeverity = (typeof LSP_DIAGNOSTIC_SEVERITIES)[number]

/** Identifies a standard tag assigned to a diagnostic, derived from {@link LSP_DIAGNOSTIC_TAGS}. */
export type LSPDiagnosticTag = (typeof LSP_DIAGNOSTIC_TAGS)[number]

/** Describes the external resource that explains a diagnostic code. */
export interface LSPCodeDescription {
	readonly href: string
}

/** Describes related diagnostic text at another source location. */
export interface LSPDiagnosticRelated {
	readonly location: LSPLocation
	readonly message: string
}

/** Describes one Language Server Protocol diagnostic. */
export interface LSPDiagnostic {
	readonly range: LSPRange
	readonly severity?: LSPDiagnosticSeverity
	readonly code?: number | string
	readonly codeDescription?: LSPCodeDescription
	readonly source?: string
	readonly message: string
	readonly tags?: readonly LSPDiagnosticTag[]
	readonly relatedInformation?: readonly LSPDiagnosticRelated[]
	readonly data?: unknown
}

/** Describes diagnostics published for one document. */
export interface LSPPublishDiagnosticsParams {
	readonly uri: LSPDocumentURI
	readonly version?: number
	readonly diagnostics: readonly LSPDiagnostic[]
}

/**
 * Describes a request for diagnostics from one document.
 *
 * @remarks Transliterates the Language Server Protocol `DocumentDiagnosticParams` field for field.
 */
export interface LSPDocumentDiagnosticParams {
	readonly textDocument: LSPTextDocumentIdentifier
	readonly identifier?: string
	readonly previousResultId?: string
}

/**
 * Describes a complete or unchanged document diagnostic report.
 *
 * @remarks Transliterates the members of the Language Server Protocol `DocumentDiagnosticReport`
 * union this client reads, field for field, so the `kind` discriminant carries the protocol's own
 * field name rather than this package's. The client reads no `relatedDocuments` member and
 * advertises no support for one.
 */
export type LSPDocumentDiagnosticReport =
	| {
			readonly kind: 'full'
			readonly resultId?: string
			readonly items: readonly LSPDiagnostic[]
	  }
	| { readonly kind: 'unchanged'; readonly resultId: string }

/** Identifies a semantic token type the protocol names, derived from {@link LSP_TOKEN_TYPES}. */
export type LSPTokenType = (typeof LSP_TOKEN_TYPES)[number]

/** Identifies a semantic token modifier the protocol names, derived from {@link LSP_TOKEN_MODIFIERS}. */
export type LSPTokenModifier = (typeof LSP_TOKEN_MODIFIERS)[number]

/**
 * Describes the token types and modifiers a language server encodes as indexes and bits.
 *
 * @remarks Transliterates the Language Server Protocol `SemanticTokensLegend` field for field. A
 * server can name its own types and modifiers, so both lists carry strings.
 */
export interface LSPSemanticTokensLegend {
	readonly tokenTypes: readonly string[]
	readonly tokenModifiers: readonly string[]
}

/**
 * Describes the semantic token provider features selected by a language server.
 *
 * @remarks Transliterates the members of the Language Server Protocol `SemanticTokensOptions` this
 * client reads, field for field.
 */
export interface LSPSemanticTokensOptions {
	readonly legend: LSPSemanticTokensLegend
	readonly range?: boolean | Readonly<Record<string, unknown>>
	readonly full?: boolean | { readonly delta?: boolean }
}

/**
 * Describes the encoded semantic tokens of one document.
 *
 * @remarks Transliterates the Language Server Protocol `SemanticTokens` structure field for field.
 * Each token occupies five integers of `data`, positioned relative to the token before it.
 */
export interface LSPSemanticTokens {
	readonly resultId?: string
	readonly data: readonly number[]
}

/**
 * Describes one decoded semantic token at its absolute position.
 *
 * @remarks
 * `type` and `modifiers` carry the names the server's legend declares, which can fall outside
 * {@link LSPTokenType} and {@link LSPTokenModifier}. Narrow a name through its guard before reading
 * it as a member of the protocol vocabulary. `modifiers` follows legend order.
 */
export interface LSPToken {
	readonly range: LSPRange
	readonly type: string
	readonly modifiers: readonly string[]
}

/** Identifies a position encoding selected by a language server. */
export type LSPPositionEncoding = string

/** Identifies the text synchronization mode selected by a language server, derived from {@link LSP_SYNC_KINDS}. */
export type LSPTextDocumentSyncKind = (typeof LSP_SYNC_KINDS)[number]

/**
 * Describes the text synchronization features selected by a language server.
 *
 * @remarks Transliterates the Language Server Protocol `TextDocumentSyncOptions` members this
 * client reads, field for field.
 */
export interface LSPTextDocumentSyncOptions {
	readonly openClose?: boolean
	readonly change?: LSPTextDocumentSyncKind
}

/** Describes either compact or expanded text synchronization capabilities. */
export type LSPTextDocumentSync = LSPTextDocumentSyncKind | LSPTextDocumentSyncOptions

/**
 * Describes the diagnostic provider features selected by a language server.
 *
 * @remarks Transliterates the Language Server Protocol `DiagnosticOptions` field for field.
 */
export interface LSPDiagnosticOptions {
	readonly identifier?: string
	readonly interFileDependencies: boolean
	readonly workspaceDiagnostics: boolean
}

/** Describes the name and optional version of an LSP peer. */
export interface LSPIdentity {
	readonly name: string
	readonly version?: string
}

/**
 * Describes the diagnostic features this client advertises for a pushed or a pulled report.
 *
 * @remarks Transliterates the members of the Language Server Protocol `DiagnosticsCapabilities` this
 * client sends, field for field.
 */
export interface LSPDiagnosticsCapabilities {
	readonly relatedInformation?: boolean
	readonly tagSupport?: { readonly valueSet: readonly LSPDiagnosticTag[] }
	readonly codeDescriptionSupport?: boolean
}

/**
 * Describes the semantic token features this client advertises.
 *
 * @remarks Transliterates the members of the Language Server Protocol
 * `SemanticTokensClientCapabilities` this client sends, field for field.
 */
export interface LSPSemanticTokensCapabilities {
	readonly requests: { readonly full?: boolean | { readonly delta?: boolean } }
	readonly tokenTypes: readonly string[]
	readonly tokenModifiers: readonly string[]
	readonly formats: ReadonlyArray<'relative'>
	readonly overlappingTokenSupport?: boolean
	readonly multilineTokenSupport?: boolean
}

/** Describes the Language Server Protocol features this client advertises. */
export interface LSPClientCapabilities {
	readonly general?: { readonly positionEncodings?: readonly LSPPositionEncoding[] }
	readonly textDocument?: {
		readonly synchronization?: Readonly<Record<string, unknown>>
		readonly publishDiagnostics?: LSPDiagnosticsCapabilities
		readonly diagnostic?: LSPDiagnosticsCapabilities
		readonly semanticTokens?: LSPSemanticTokensCapabilities
	}
}

/**
 * Describes the initialization members sent by this client.
 *
 * @remarks Transliterates the members of the Language Server Protocol `InitializeParams` this
 * client sends, field for field.
 */
export interface LSPInitializeParams {
	readonly processId: number | null
	readonly clientInfo?: LSPIdentity
	readonly rootUri: LSPDocumentURI | null
	readonly capabilities: LSPClientCapabilities
}

/**
 * Describes the known and extension capabilities returned by a language server.
 *
 * @remarks Transliterates the members of the Language Server Protocol `ServerCapabilities` this
 * client reads, field for field, and carries every further capability under its index signature.
 */
export interface LSPServerCapabilities {
	readonly positionEncoding?: LSPPositionEncoding
	readonly textDocumentSync?: LSPTextDocumentSync
	readonly diagnosticProvider?: LSPDiagnosticOptions
	readonly semanticTokensProvider?: LSPSemanticTokensOptions
	readonly [capability: string]: unknown
}

/**
 * Describes the successful result of an initialize request.
 *
 * @remarks Transliterates the Language Server Protocol `InitializeResult` field for field.
 */
export interface LSPInitializeResult {
	readonly capabilities: LSPServerCapabilities
	readonly serverInfo?: LSPIdentity
}

/** Describes how a transport process ended. */
export interface LSPExit {
	readonly code: number | null
	readonly signal: string | null
}

/** Maps transport event names to their listener arguments. */
export type LSPTransportEventMap = {
	readonly chunk: readonly [chunk: Uint8Array]
	/**
	 * Reports how the peer of the current generation ended.
	 *
	 * @remarks
	 * An implementation emits this event only for the transport's current generation, and at most
	 * once for it. A generation retired by `close` or by its own exit reaches no listener again, so a
	 * peer whose descriptors outlive it cannot deliver a late `exit` into the generation that
	 * replaced it.
	 */
	readonly exit: readonly [exit: LSPExit]
	readonly error: readonly [error: unknown]
}

/**
 * Defines the byte transport required by an LSP client.
 *
 * @remarks
 * The `send` and `close` methods must reject rather than throw. After `close` resolves, `send`
 * must resolve `false`. The client may call `start` again only after `close` resolves or the
 * transport emits `exit`; an implementation that cannot reconnect must reject that call.
 *
 * Each accepted `start` opens a generation. An implementation must emit `chunk`, `exit`, and
 * `error` only for the current generation, and must emit `exit` at most once for it, so the client
 * never reads a retired peer's bytes or exit as the live one's. An implementation whose peer can
 * outlive its own `close` — a child process whose descriptors a grandchild holds open — carries
 * that obligation itself; the client trusts every `exit` it receives.
 * A chunk received while the client has no bound session is dropped. The package's own transport
 * gates chunks on generation ownership and never produces that case.
 */
export interface LSPTransportInterface {
	readonly emitter: EmitterInterface<LSPTransportEventMap>
	/**
	 * Starts or restarts the byte transport.
	 *
	 * @returns A promise that resolves after a generation is open and its peer can be written to.
	 * @remarks A call made while the previous generation is unsettled is the implementation's to
	 * refuse, and an implementation that cannot reconnect rejects a call made after that generation
	 * retires.
	 */
	start(): Promise<void>
	/**
	 * Sends bytes and reports whether the transport accepted them.
	 *
	 * @param bytes - The bytes written to the peer of the current generation.
	 * @returns A promise that resolves true when the peer accepted the bytes, and false otherwise.
	 * @remarks The call rejects rather than throwing, and resolves false after `close` resolves.
	 */
	send(bytes: Uint8Array): Promise<boolean>
	/**
	 * Closes the active transport generation.
	 *
	 * @returns A promise that resolves after the generation settles.
	 * @remarks The call rejects rather than throwing. After it resolves, `send` resolves false and a
	 * further `start` call may open a fresh generation.
	 */
	close(): Promise<void>
}

/**
 * Describes the lifecycle state that gates client operations and transport generations.
 *
 * @remarks
 * A `starting` or `ready` state owns the transport generation it identifies. A `destroying` state
 * carries a generation only when that initialized generation still requires an `exit` write.
 */
export type LSPClientLifecycle =
	| { readonly phase: 'idle' }
	| { readonly phase: 'starting'; readonly promise: Promise<void>; readonly generation: number }
	| { readonly phase: 'ready'; readonly generation: number }
	| { readonly phase: 'closed' }
	| { readonly phase: 'destroying'; readonly promise: Promise<void>; readonly generation?: number }
	| { readonly phase: 'destroyed' }

/**
 * Describes one settlement record a client holds for an operation awaiting its outcome.
 *
 * @remarks
 * A request entry and a diagnostics publication entry carry the same members, so one record type
 * describes both. `signal` and `abort` are the pair the client removes when the entry
 * settles, so a settled operation leaves no listener on the signal that bounded it.
 */
export interface LSPPending<T> {
	readonly resolve: (value: T) => void
	readonly reject: (reason?: unknown) => void
	readonly signal: AbortSignal
	readonly abort: () => void
}

/** Maps client event names to their listener arguments. */
export type LSPClientEventMap = {
	readonly notification: readonly [message: JSONRPCNotification]
	readonly exit: readonly [exit: LSPExit]
	readonly error: readonly [error: unknown]
}

/** Configures an LSP client and its transport. */
export interface LSPClientOptions {
	readonly on?: EmitterHooks<LSPClientEventMap>
	readonly error?: EmitterErrorHandler
	readonly transport: LSPTransportInterface
	readonly workspace: LSPDocumentURI
	/**
	 * Bounds the initialize and shutdown requests, the destroy-time exit write, and transport-close
	 * settlement, in milliseconds. Default: `30000`.
	 *
	 * @remarks
	 * This value does not bound diagnostics requested by `open`. That wait is bounded by the signal
	 * `LSPOpenOptions` requires.
	 */
	readonly timeout?: number
	/**
	 * Aborts the client, rejects its pending operations with an `LSPError` coded `aborted`, and
	 * begins destruction.
	 */
	readonly signal?: AbortSignal
}

/** Configures a document inspection with the signal that bounds its diagnostics wait. */
export interface LSPOpenOptions {
	/**
	 * Aborts the diagnostics wait without destroying the client.
	 *
	 * @remarks
	 * An already-aborted signal refuses the operation before `textDocument/didOpen` is written. An
	 * abort after that notification rejects the operation with an `LSPError` coded `aborted`.
	 */
	readonly signal: AbortSignal
}

/** Configures a semantic token request with the signal that bounds it. */
export interface LSPTokensOptions {
	/**
	 * Aborts the token request without destroying the client.
	 *
	 * @remarks
	 * An already-aborted signal refuses the operation before the request is written. An abort after
	 * that write rejects the operation with an `LSPError` coded `aborted` and cancels the request.
	 */
	readonly signal: AbortSignal
}

/** Defines the document-oriented behavior exposed by an LSP client. */
export interface LSPClientInterface {
	readonly emitter: EmitterInterface<LSPClientEventMap>
	readonly capabilities: LSPServerCapabilities | undefined
	readonly encoding: LSPPositionEncoding | undefined
	/**
	 * Starts or restarts a transport generation and completes its initialize handshake.
	 *
	 * @returns A promise that resolves after the server's initialize result is accepted and
	 * `initialized` is written.
	 * @throws An `LSPError`. Thrown when the client is destroying or destroyed and when its
	 * generation is superseded, coded `closed`; when the transport cannot start, coded `spawn`; when
	 * a handshake message cannot be written, coded `closed`; when the initialize result is invalid or
	 * selects a position encoding this client does not advertise, coded `protocol`; and when the
	 * initialize request passes the configured `timeout`, coded `timeout`.
	 * @remarks A ready client resolves without work, and a concurrent call shares the handshake in
	 * flight.
	 */
	start(): Promise<void>
	/**
	 * Opens a document and waits for diagnostics through the path selected from the server
	 * capabilities.
	 *
	 * @param document - The document identity, version, language, and text sent to the server.
	 * @param options - The options carrying the cancellation signal that bounds the diagnostics wait.
	 * @returns A promise that resolves with the published or pulled diagnostics.
	 * @throws An `LSPError`. Thrown when the client is not ready, coded `closed`; when the URI is
	 * already open, coded `duplicate`; when the server does not support document open and close,
	 * coded `protocol`; and when `options.signal` is already aborted or aborts before diagnostics
	 * settle, coded `aborted`.
	 * @remarks
	 * The signal controls this operation only. It does not destroy the client, and the configured
	 * `timeout` does not bound this wait. When `textDocument/didOpen` was written before
	 * cancellation, the URI remains owned until `close` succeeds.
	 */
	open(document: LSPTextDocumentItem, options: LSPOpenOptions): Promise<readonly LSPDiagnostic[]>
	/**
	 * Notifies the server that an owned document closed and releases the URI.
	 *
	 * @param uri - The document URI this client opened.
	 * @returns A promise that resolves after `textDocument/didClose` is written and the URI is
	 * released.
	 * @throws An `LSPError`. Thrown when the client is not ready and when the notification cannot be
	 * written, coded `closed`; and when the URI is not open, coded `protocol`.
	 * @remarks A diagnostics wait or a token request still pending for that URI is rejected with an
	 * `LSPError` coded `closed`, and the request behind it is cancelled.
	 */
	close(uri: LSPDocumentURI): Promise<void>
	/**
	 * Requests the semantic tokens of an open document and decodes them to absolute positions.
	 *
	 * @param uri - The document URI this client opened.
	 * @param options - The options carrying the cancellation signal that bounds the request.
	 * @returns A promise that resolves with the decoded tokens in document order, empty when the
	 * server reports none.
	 * @throws An `LSPError`. Thrown when `options.signal` is already aborted or aborts before the
	 * result arrives, coded `aborted`; when the client is not ready, when the request cannot be
	 * written, and when the document closes, the client is destroyed, or the peer exits before the
	 * result arrives, coded `closed`; when the URI is not open, when the server offers no
	 * full-document semantic tokens, and when the result is invalid or does not decode against the
	 * server's legend, coded `protocol`; and when the server rejects the request, coded `server`.
	 * @remarks
	 * The signal controls this operation only. It does not destroy the client, and the configured
	 * `timeout` does not bound this request.
	 */
	tokens(uri: LSPDocumentURI, options: LSPTokensOptions): Promise<readonly LSPToken[]>
	/**
	 * Tears down the client within the configured timeout.
	 *
	 * @returns A promise that resolves after transport settlement and listener removal.
	 * @remarks Pending operations reject with an `LSPError` coded `closed` before the `shutdown`
	 * request is written. A close failure that settles before the deadline is emitted before the
	 * emitter is destroyed. At the deadline, the client emits a coded `timeout` error and absorbs the
	 * later close outcome.
	 */
	destroy(): Promise<void>
}

/** Identifies a stable package failure category, derived from {@link LSP_ERROR_CODES}. */
export type LSPErrorCode = (typeof LSP_ERROR_CODES)[number]

/** Describes structured details attached to an {@link LSPError}. */
export interface LSPErrorContext {
	readonly code?: number
	readonly messages?: readonly JSONRPCMessage[]
	readonly value?: unknown
}

/**
 * Retains incremental base-protocol bytes and resolved framing metadata between decode calls.
 *
 * @remarks
 * Each state node owns the newest retained byte segment and links to earlier segments through
 * `previous`. The cumulative `size` lets a continuation append in constant work. `boundary` and
 * `length` appear together after the header has been resolved, so body continuations do not scan
 * or parse it again.
 */
export type LSPDecodeState =
	| {
			readonly bytes: Uint8Array
			readonly previous?: LSPDecodeState
			readonly size: number
			readonly boundary?: never
			readonly length?: never
	  }
	| {
			readonly bytes: Uint8Array
			readonly previous?: LSPDecodeState
			readonly size: number
			readonly boundary: number
			readonly length: number
	  }

/**
 * Defines the iterator that walks retained decode segments newest first and copies their bytes in
 * arrival order.
 *
 * @remarks
 * Each instance owns one traversal over the segment chain of one {@link LSPDecodeState}. Build a
 * fresh instance for each iteration, `join`, or `tail`; a traversal that has yielded or copied
 * segments continues from where it stopped.
 */
export interface LSPChainInterface extends IterableIterator<LSPDecodeState> {
	/**
	 * Yields the next segment, newest first, or reports exhaustion.
	 *
	 * @returns The next retained segment, or a `done` result once every segment has been yielded.
	 */
	next(): IteratorResult<LSPDecodeState, undefined>
	/**
	 * Flattens the remaining segments into an owned buffer at their original offsets.
	 *
	 * @returns A new buffer holding the retained bytes in arrival order.
	 */
	join(): Uint8Array
	/**
	 * Takes at most the requested final bytes of the retained bytes.
	 *
	 * @param count - The number of final bytes to take; a count above the retained size takes every
	 * retained byte.
	 * @returns A new buffer holding the final bytes in arrival order.
	 * @throws A `RangeError`. Thrown when `count` is negative, by the buffer allocation.
	 * @remarks A negative count is refused by the native `RangeError` the buffer allocation throws;
	 * the traversal is not advanced.
	 */
	tail(count: number): Uint8Array
}

/**
 * Defines the iterator that yields each complete frame of one decode call as a message.
 *
 * @remarks
 * Each instance owns one decode call and is built over the retained remainder of the previous
 * call, or `undefined` when none remains. Iterate it to exhaustion, then read `state` for the
 * remainder to retain for the next call. `state` is `undefined` once every received byte has been
 * consumed, and it advances as each frame is yielded. The instance records the messages it has
 * yielded, and a framing failure carries them as `LSPErrorContext.messages` so a caller keeps the
 * messages that arrived before the failing frame. An exhausted iterator never resumes; a further
 * call to `next` reports `done` until a fresh instance is built over the retained `state`.
 */
export interface LSPFramingInterface extends IterableIterator<JSONRPCMessage> {
	/** Reads the bytes retained after the frames yielded so far. */
	readonly state: LSPDecodeState | undefined
	/**
	 * Yields the next complete frame as a message, or reports that no further complete frame is held.
	 *
	 * @returns The next decoded message, or a `done` result when the retained bytes hold no further
	 * complete frame.
	 * @throws An `LSPError`. Thrown when a header exceeds the header limit or is malformed, or a body
	 * is not valid UTF-8, coded `framing`; and when a body is not JSON or not a JSON-RPC message,
	 * coded `protocol`.
	 * @remarks A header or body that has not yet fully arrived is not a failure: the call reports
	 * `done` and `state` retains the bytes for the next decode call.
	 */
	next(): IteratorResult<JSONRPCMessage, undefined>
}

/**
 * Describes the diagnostics a server reported for one document and the result identifier that
 * names that report.
 *
 * @remarks
 * `resultId` mirrors the LSP protocol field `DocumentDiagnosticReport.resultId`; the name is the
 * protocol's own, so it keeps its compound form.
 */
export interface LSPDiagnosticEntry {
	readonly resultId: string
	readonly diagnostics: readonly LSPDiagnostic[]
}

/**
 * Defines the state one client generation owns: its decoder, capabilities, open documents, and
 * recorded diagnostic results.
 *
 * @remarks
 * Each instance serves one client generation and holds no transport. A new generation builds a
 * fresh session, so a retired generation's bytes, capabilities, and documents never reach the one
 * that replaced it.
 */
export interface LSPSessionInterface {
	/**
	 * Holds the server capabilities accepted from the initialize result, or `undefined` before one
	 * was accepted.
	 *
	 * @remarks The implementation stores a frozen shallow copy of each accepted value, so a later
	 * mutation of the accepted record cannot reach the session.
	 */
	readonly capabilities: LSPServerCapabilities | undefined
	/**
	 * Accepts the server capabilities from the initialize result, replacing any earlier acceptance.
	 *
	 * @param capabilities - The capabilities the server reported.
	 * @remarks The session stores a frozen shallow copy, so `capabilities` reads the copy and never
	 * the argument.
	 */
	accept(capabilities: LSPServerCapabilities): void
	/** Lists the document URIs this generation opened and has not released. */
	readonly documents: ReadonlySet<LSPDocumentURI>
	/** Maps each document URI to the diagnostics last recorded for it. */
	readonly diagnostics: ReadonlyMap<LSPDocumentURI, LSPDiagnosticEntry>
	/**
	 * Appends received bytes and returns every message they complete.
	 *
	 * @param chunk - The bytes received from the transport.
	 * @returns The messages the chunk completed, in arrival order; empty when no frame completed.
	 * @throws An `LSPError`. Thrown when the bytes violate the base-protocol framing, coded
	 * `framing`; and when a body is not JSON or not a JSON-RPC message, coded `protocol`. The
	 * retained bytes are discarded before it rethrows.
	 * @remarks An incomplete trailing frame is retained and continues with the next call.
	 */
	decode(chunk: Uint8Array): readonly JSONRPCMessage[]
	/**
	 * Marks a document URI as owned by this generation.
	 *
	 * @param uri - The document URI to own.
	 * @throws An `LSPError`. Thrown when the URI is already open, coded `duplicate`; and when the
	 * accepted capabilities do not support document open and close, coded `protocol`.
	 */
	open(uri: LSPDocumentURI): void
	/**
	 * Releases a document URI, and does nothing when the URI is not open.
	 *
	 * @param uri - The document URI to release.
	 */
	release(uri: LSPDocumentURI): void
	/**
	 * Records the diagnostics a server reported for a document, replacing any earlier entry for it.
	 *
	 * @param uri - The document URI the report describes.
	 * @param entry - The result identifier and the diagnostics the report carried.
	 */
	record(uri: LSPDocumentURI, entry: LSPDiagnosticEntry): void
	/**
	 * Forgets the diagnostics recorded for a document, and does nothing when none were recorded.
	 *
	 * @param uri - The document URI whose recorded entry to remove.
	 */
	forget(uri: LSPDocumentURI): void
}

/** Configures an {@link LSPError} instance. */
export interface LSPErrorOptions {
	readonly code: LSPErrorCode
	readonly context?: LSPErrorContext
	readonly cause?: unknown
}
