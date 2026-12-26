import type { LSPClientCapabilities } from './types.js'

/** Names the Language Server Protocol methods this client sends or consumes. */
export const LSP_METHODS = Object.freeze({
	initialize: 'initialize',
	initialized: 'initialized',
	shutdown: 'shutdown',
	exit: 'exit',
	cancel: '$/cancelRequest',
	open: 'textDocument/didOpen',
	close: 'textDocument/didClose',
	diagnostic: 'textDocument/diagnostic',
	publish: 'textDocument/publishDiagnostics',
	tokens: 'textDocument/semanticTokens/full',
} as const)

/** Lists the position encodings named by Language Server Protocol 3.18. */
export const LSP_ENCODINGS = Object.freeze(['utf-8', 'utf-16', 'utf-32'] as const)

/**
 * Lists the machine-readable failure categories an {@link LSPError} carries, in declaration order.
 *
 * @remarks
 * One list feeds the {@link LSPErrorCode} union and the `isLSPError` guard, so a category cannot be
 * constructed by one and refused by the other. Adding a category here reaches both at once.
 *
 * @example
 * ```ts
 * LSP_ERROR_CODES // ['spawn', 'framing', 'protocol', 'duplicate', 'server', 'timeout', 'aborted', 'closed']
 * ```
 */
export const LSP_ERROR_CODES = Object.freeze([
	'spawn',
	'framing',
	'protocol',
	'duplicate',
	'server',
	'timeout',
	'aborted',
	'closed',
] as const)

/** Lists the diagnostic severities named by the Language Server Protocol, from error to hint. */
export const LSP_DIAGNOSTIC_SEVERITIES = Object.freeze([1, 2, 3, 4] as const)

/** Lists the diagnostic tags named by the Language Server Protocol. */
export const LSP_DIAGNOSTIC_TAGS = Object.freeze([1, 2] as const)

/** Lists the text synchronization modes named by the Language Server Protocol. */
export const LSP_SYNC_KINDS = Object.freeze([0, 1, 2] as const)

/**
 * Lists the semantic token types named by Language Server Protocol 3.18, in declaration order.
 *
 * @remarks
 * The protocol leaves this vocabulary open: a server can name its own types in the legend it
 * reports, so a decoded token carries a string rather than a member of this list.
 */
export const LSP_TOKEN_TYPES = Object.freeze([
	'namespace',
	'type',
	'class',
	'enum',
	'interface',
	'struct',
	'typeParameter',
	'parameter',
	'variable',
	'property',
	'enumMember',
	'event',
	'function',
	'method',
	'macro',
	'keyword',
	'modifier',
	'comment',
	'string',
	'number',
	'regexp',
	'operator',
	'decorator',
	'label',
] as const)

/**
 * Lists the semantic token modifiers named by Language Server Protocol 3.18, in declaration order.
 *
 * @remarks
 * The protocol leaves this vocabulary open, as it does for {@link LSP_TOKEN_TYPES}.
 */
export const LSP_TOKEN_MODIFIERS = Object.freeze([
	'declaration',
	'definition',
	'readonly',
	'static',
	'deprecated',
	'abstract',
	'async',
	'modification',
	'documentation',
	'defaultLibrary',
] as const)

/**
 * Describes the capabilities this client advertises in its initialize request.
 *
 * @remarks
 * `general.positionEncodings` is both the advertisement and the acceptance set. The client sends
 * this record as `capabilities` and refuses an initialize result whose `positionEncoding` this
 * record does not list, so the advertised encodings and the accepted ones cannot drift apart.
 *
 * A server can withhold whatever this record omits, so each member states one behavior the client
 * carries. `overlappingTokenSupport` is `true` because {@link readLSPTokens} places every token
 * independently of its neighbors. `multilineTokenSupport` is `false` because a token's length counts
 * across line breaks and the decoder reads no document text to find them.
 */
export const LSP_CAPABILITIES = Object.freeze({
	general: Object.freeze({ positionEncodings: Object.freeze(['utf-16']) }),
	textDocument: Object.freeze({
		synchronization: Object.freeze({}),
		publishDiagnostics: Object.freeze({
			relatedInformation: true,
			tagSupport: Object.freeze({ valueSet: LSP_DIAGNOSTIC_TAGS }),
			codeDescriptionSupport: true,
		}),
		diagnostic: Object.freeze({
			relatedInformation: true,
			tagSupport: Object.freeze({ valueSet: LSP_DIAGNOSTIC_TAGS }),
			codeDescriptionSupport: true,
		}),
		semanticTokens: Object.freeze({
			requests: Object.freeze({ full: true }),
			tokenTypes: LSP_TOKEN_TYPES,
			tokenModifiers: LSP_TOKEN_MODIFIERS,
			formats: Object.freeze(['relative'] as const),
			overlappingTokenSupport: true,
			multilineTokenSupport: false,
		}),
	}),
} satisfies LSPClientCapabilities)

/** Names the default request-settlement timeout, `30_000` milliseconds. */
export const LSP_TIMEOUT = 30_000

/** Identifies a Language Server Protocol request cancelled by the client, `-32800`. */
export const LSP_REQUEST_CANCELLED = -32800

/** Identifies a request invalidated by modified document content, `-32801`. */
export const LSP_CONTENT_MODIFIED = -32801

/** Identifies a Language Server Protocol request cancelled by the server, `-32802`. */
export const LSP_SERVER_CANCELLED = -32802

/** Identifies a valid Language Server Protocol request that could not complete, `-32803`. */
export const LSP_REQUEST_FAILED = -32803

/**
 * Bounds an accepted base-protocol content body to 64 MiB.
 *
 * @remarks
 * The limit admits large diagnostics payloads while refusing a hostile declared length before the
 * parser retains its body bytes.
 */
export const LSP_CONTENT_LIMIT = 67_108_864

/**
 * Bounds an accepted base-protocol header to 64 KiB.
 *
 * @remarks
 * The limit admits extension fields while refusing boundary-free accumulation before it can grow
 * without bound.
 */
export const LSP_HEADER_LIMIT = 65_536
