import type { Guard } from '@orkestrel/contract'
import type { ESTree } from 'vite'
import type { LSPDiagnosticSeverity, LSPDiagnosticTag, LSPTextDocumentSyncKind } from '@src/core'
import type { Diagnostic as InstalledDiagnostic } from 'vscode-languageserver-protocol'
import {
	LSP_CONTENT_MODIFIED,
	LSP_DIAGNOSTIC_SEVERITIES,
	LSP_DIAGNOSTIC_TAGS,
	LSP_ENCODINGS,
	LSP_METHODS,
	LSP_REQUEST_CANCELLED,
	LSP_REQUEST_FAILED,
	LSP_SERVER_CANCELLED,
	LSP_SYNC_KINDS,
	LSP_TOKEN_MODIFIERS,
	LSP_TOKEN_TYPES,
	isLSPCodeDescription,
	isLSPDiagnostic,
	isLSPDiagnosticOptions,
	isLSPDiagnosticRelated,
	isLSPDiagnosticSeverity,
	isLSPDiagnosticTag,
	isLSPDocumentDiagnosticReport,
	isLSPIdentity,
	isLSPInitializeResult,
	isLSPLocation,
	isLSPPosition,
	isLSPPublishDiagnosticsParams,
	isLSPRange,
	isLSPSemanticTokens,
	isLSPSemanticTokensLegend,
	isLSPSemanticTokensOptions,
	isLSPServerCapabilities,
	isLSPTextDocumentSyncKind,
	isLSPTextDocumentSyncOptions,
	isLSPTokenModifier,
	isLSPTokenType,
} from '@src/core'
import { attempt, isArray, isRecord } from '@orkestrel/contract'
import {
	isJSONRPCRequest,
	JSONRPC_INTERNAL_ERROR,
	JSONRPC_INVALID_PARAMS,
	JSONRPC_INVALID_REQUEST,
	JSONRPC_METHOD_NOT_FOUND,
	JSONRPC_PARSE_ERROR,
} from '@orkestrel/jsonrpc'
import { createHash } from 'node:crypto'
import { globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { parseSync } from 'vite'
import {
	CodeDescription,
	Diagnostic,
	DiagnosticRelatedInformation,
	DiagnosticSeverity,
	DiagnosticTag,
	DidCloseTextDocumentNotification,
	DidOpenTextDocumentNotification,
	DocumentDiagnosticRequest,
	ErrorCodes,
	ExitNotification,
	InitializeRequest,
	InitializedNotification,
	Location,
	LSPErrorCodes,
	Position,
	PositionEncodingKind,
	PublishDiagnosticsNotification,
	Range,
	SemanticTokenModifiers,
	SemanticTokens,
	SemanticTokensRequest,
	SemanticTokenTypes,
	ShutdownRequest,
	TextDocumentSyncKind,
} from 'vscode-languageserver-protocol'

import type { MatrixCase, StateScenario, TLACase } from '@orkestrel/test'
import type { JSONRPCMessage, JSONRPCResponse } from '@orkestrel/jsonrpc'
import type {
	LSPClientEventMap,
	LSPDecodeState,
	LSPExit,
	LSPSemanticTokensOptions,
	LSPToken,
} from '@src/core'
import type { LSPStdioTransportOptions } from '@src/server'
import { encodeLSPMessage, isLSPError, LSPClient, parseLSPMessages, readLSPTokens } from '@src/core'
import { isRunning } from '@orkestrel/test/server'
import { createRecorders, requireValue, waitForCondition, waitForDelay } from '@orkestrel/test'
import {
	answerFixtureOpen,
	LSP_TOKEN_LEGEND,
	LSPFixtureTransport,
	LSPObservation,
	WORKSPACE_ROOT,
} from './setup.js'
import { fileURLToPath } from 'node:url'

/** Bounds fixture-peer waits on a contended host. */
export const PEER = { budget: 5_000 }

/** Frames the fixture's ping notification. */
export const PING = encodeLSPMessage({ jsonrpc: '2.0', method: 'probe/ping' })

/** Frames the fixture's echo request. */
export const ECHO = encodeLSPMessage({ jsonrpc: '2.0', id: 1, method: 'probe/echo', params: {} })

/** Frames the fixture's held request. */
export const HOLD = encodeLSPMessage({ jsonrpc: '2.0', id: 2, method: 'probe/hold', params: {} })

/** Frames the fixture's orphan request. */
export const ORPHAN = encodeLSPMessage({
	jsonrpc: '2.0',
	id: 3,
	method: 'probe/orphan',
	params: {},
})

/** Names the protocol-faithful child peer the server suite spawns. */
export const FIXTURE_PEER = fileURLToPath(
	new URL('tests/src/server/fixtures/peer.mjs', WORKSPACE_ROOT),
)

/** Names the child peer that hands its standard output to a pipe-holding grandchild. */
export const FIXTURE_HOLDER = fileURLToPath(
	new URL('tests/src/server/fixtures/holder.mjs', WORKSPACE_ROOT),
)

/**
 * Names the value this process carries in `LSP_FIXTURE_AMBIENT` so a child can report what it
 * inherited.
 *
 * @remarks A host adds variables to a child's environment on its own account: Windows copies
 * `PATH`, `TEMP`, `USERPROFILE`, and the rest of its required set into every child whatever
 * environment the spawn configured, so `PATH` reports the same value there whether a spawn replaced
 * the environment or inherited it. No host injects this variable, so a child that reports it
 * inherited the parent's environment and a child that reports `null` received the configured
 * environment alone.
 */
export const FIXTURE_AMBIENT = 'inherited'

process.env.LSP_FIXTURE_AMBIENT = FIXTURE_AMBIENT

/**
 * Names the exit a child reports on this host after a transport kills it.
 *
 * @remarks A POSIX host records the signal that ended the process and no exit code. Windows carries
 * no signal to record: `stopChild` ends the tree through the host's `taskkill` utility, and a
 * process the host terminates reports the exit code `1`. Each reading names the same event on the
 * host that produced it, so the expectation is read from the running host rather than fixed to one.
 */
export const KILLED_EXIT: LSPExit = Object.freeze(
	process.platform === 'win32' ? { code: 1, signal: null } : { code: null, signal: 'SIGKILL' },
)

/** Names the Oxlint entry the live receipt drives in its language-server mode. */
export const OXLINT_ENTRY = fileURLToPath(new URL('node_modules/oxlint/bin/oxlint', WORKSPACE_ROOT))

/** Names the document the Oxlint receipt opens, carrying exactly one rule violation. */
export const OXLINT_DOCUMENT = 'debugger\n'

/** Names the rule the Oxlint receipt pins, reported as this diagnostic code. */
export const OXLINT_CODE = 'eslint(no-debugger)'

/**
 * Names the workspace the Oxlint receipt lints, pinned to one rule so its diagnostics stay fixed.
 */
export const OXLINT_FILES: Readonly<Record<string, string>> = Object.freeze({
	'.oxlintrc.json': `${JSON.stringify({ rules: { 'no-debugger': 'error' } }, null, '\t')}\n`,
	'main.js': OXLINT_DOCUMENT,
})

/** Names the TypeScript entry the live token receipt drives in its language-server mode. */
export const TYPESCRIPT_ENTRY = fileURLToPath(
	new URL('node_modules/typescript/bin/tsc', WORKSPACE_ROOT),
)

/** Names the document the TypeScript receipt opens, carrying one deprecated call. */
export const TYPESCRIPT_DOCUMENT = [
	'/** @deprecated */',
	'function legacy(value: string): number {',
	'\treturn value.length',
	'}',
	"export const total = legacy('é')",
	'',
].join('\n')

/** Names the workspace the TypeScript receipt opens, holding one project over one file. */
export const TYPESCRIPT_FILES: Readonly<Record<string, string>> = Object.freeze({
	'tsconfig.json': `${JSON.stringify({ compilerOptions: { types: [] }, files: ['main.ts'] }, null, '\t')}\n`,
	'main.ts': TYPESCRIPT_DOCUMENT,
})

/**
 * Builds transport options that spawn TypeScript's language server over the given workspace.
 *
 * @param directory - The workspace directory the language server reads.
 * @param grace - The cooperative termination window in milliseconds.
 * @returns Stdio transport options naming TypeScript's language-server mode as the child command.
 */
export function createTypeScriptOptions(
	directory: string,
	grace: number,
): LSPStdioTransportOptions {
	return {
		server: { command: [process.execPath, TYPESCRIPT_ENTRY, '--lsp', '--stdio'], directory },
		grace,
	}
}

/**
 * Builds transport options that spawn the fixture peer through the current Node executable.
 *
 * @param options - The peer's stubbornness, working directory, environment, and grace window.
 * @returns Stdio transport options naming the fixture peer as the child command.
 */
export function createPeerOptions(options?: {
	readonly stubborn?: boolean
	readonly directory?: string
	readonly environment?: Readonly<Record<string, string | undefined>>
	readonly grace?: number
}): LSPStdioTransportOptions {
	const command =
		options?.stubborn === true
			? [process.execPath, FIXTURE_PEER, '--stubborn']
			: [process.execPath, FIXTURE_PEER]
	return {
		server: {
			command,
			...(options?.directory === undefined ? {} : { directory: options.directory }),
			...(options?.environment === undefined ? {} : { environment: options.environment }),
		},
		...(options?.grace === undefined ? {} : { grace: options.grace }),
	}
}

/**
 * Builds transport options that spawn the holder peer through the current Node executable.
 *
 * @param release - The path whose appearance releases the grandchild holding the child's output.
 * @param grace - The cooperative termination window in milliseconds.
 * @returns Stdio transport options naming the holder peer as the child command.
 * @remarks The grace window also bounds the wait for the child's stdio close, and the holder's
 * grandchild outlives that wait, so keep it short enough that a close stays quick.
 */
export function createHolderOptions(release: string, grace: number): LSPStdioTransportOptions {
	return { server: { command: [process.execPath, FIXTURE_HOLDER, release] }, grace }
}

/**
 * Builds transport options that spawn Oxlint's language server over the given workspace.
 *
 * @param directory - The workspace directory the language server lints.
 * @param grace - The cooperative termination window in milliseconds.
 * @returns Stdio transport options naming Oxlint's language-server mode as the child command.
 */
export function createOxlintOptions(directory: string, grace: number): LSPStdioTransportOptions {
	return { server: { command: [process.execPath, OXLINT_ENTRY, '--lsp'], directory }, grace }
}

/**
 * Decodes recorded transport chunks into the messages they framed.
 *
 * @param chunks - The raw chunks recorded from the transport's `chunk` event, in arrival order.
 * @returns Every complete message the chunks carried.
 * @remarks Decoding runs through the package's own parser, so a chunk boundary that falls inside a
 * frame is carried across calls exactly as a client carries it.
 */
export function collectPeerMessages(chunks: readonly Uint8Array[]): readonly JSONRPCMessage[] {
	const messages: JSONRPCMessage[] = []
	Iterator.from(chunks).reduce<LSPDecodeState | undefined>((state, chunk) => {
		const [decoded, next] = parseLSPMessages(chunk, state)
		messages.push(...decoded)
		return next
	}, undefined)
	return messages
}

/**
 * Reads one member of the first result payload the fixture peer returned.
 *
 * @param messages - The decoded peer messages, in arrival order.
 * @param key - The result member to read.
 * @returns The member's value, or `undefined` when no result carries it.
 */
export function readPeerResult(messages: readonly JSONRPCMessage[], key: string): unknown {
	for (const entry of messages) {
		if (!('result' in entry)) continue
		const result: unknown = entry.result
		if (typeof result !== 'object' || result === null) continue
		if (key in result) return Reflect.get(result, key)
	}
	return undefined
}

/**
 * Reads one numeric member of the first result payload the fixture peer returned.
 *
 * @param messages - The decoded peer messages, in arrival order.
 * @param key - The result member to read.
 * @returns The member's value.
 * @throws An `Error` naming the member when no result carried it as a number.
 * @remarks A caller that needs the value cannot proceed without it, so an absent or off-shape
 * member fails here rather than reaching an assertion as a stand-in number.
 */
export function readPeerNumber(messages: readonly JSONRPCMessage[], key: string): number {
	const value = readPeerResult(messages, key)
	if (typeof value !== 'number')
		throw new Error(`the fixture peer reported no numeric ${key} member`)
	return value
}

/**
 * Reads the process identifier the fixture peer reported for itself.
 *
 * @param messages - The decoded peer messages, in arrival order.
 * @returns The child's own process identifier.
 * @throws An `Error` when no echo result carried an identifier.
 */
export function readPeerPid(messages: readonly JSONRPCMessage[]): number {
	return readPeerNumber(messages, 'pid')
}

/**
 * Reads the shape label of every report notification the fixture peer sent.
 *
 * @param messages - The decoded peer messages, in arrival order.
 * @returns Each report's shape label, in arrival order.
 */
export function readPeerShapes(messages: readonly JSONRPCMessage[]): readonly unknown[] {
	return Iterator.from(messages)
		.filter((entry) => 'method' in entry && entry.method === 'probe/report')
		.map((entry) => ('params' in entry ? entry.params?.shape : undefined))
		.toArray()
}

/**
 * Waits until the host no longer reports a process at the recorded identifier.
 *
 * @param pid - The process identifier recorded while the child was live.
 * @param budget - The elapsed-time limit in milliseconds. Default: `5000`.
 * @returns A promise that resolves once the identifier is free.
 * @throws An `Error` naming the identifier when the budget elapses while it is still held.
 */
export async function waitForReaped(pid: number, budget = 5_000): Promise<void> {
	await waitForCondition(`process ${String(pid)} to be reaped`, () => !isRunning(pid), { budget })
}

/** Describes the metaModel collections used by the conformance proof. */
export interface ConformanceMetaModel {
	readonly metaData: Readonly<Record<string, unknown>>
	readonly requests: readonly unknown[]
	readonly notifications: readonly unknown[]
	readonly structures: readonly unknown[]
	readonly enumerations: readonly unknown[]
}

/** Describes one protocol method entry read from the metaModel. */
export interface ConformanceMethod {
	readonly method: string
	readonly direction: string
}

/** Describes one metaModel structure and its declared properties. */
export interface ConformanceStructure {
	readonly name: string
	readonly properties: readonly unknown[]
}

/** Describes one metaModel structure property. */
export interface ConformanceProperty {
	readonly name: string
	readonly optional: boolean
	readonly base: string | undefined
}

/** Describes one local method and its protocol authorities. */
export interface ConformanceMethodRow {
	readonly symbol: string
	readonly local: string
	readonly model: string | undefined
	readonly direction: string | undefined
	readonly expected: string
	readonly installed: string | undefined
}

/** Describes one local numeral and its protocol authorities. */
export interface ConformanceNumeralRow {
	readonly symbol: string
	readonly local: number
	readonly model: number | undefined
	readonly installed: number | undefined
}

/** Describes one local protocol value and its protocol authorities. */
export interface ConformanceValueRow {
	readonly symbol: string
	readonly local: string | number
	readonly model: string | number | undefined
	readonly installed: string | number | undefined
}

/** Describes one local closed list and the metaModel enumeration it mirrors in full. */
export interface ConformanceEnumerationRow {
	readonly symbol: string
	readonly enumeration: string
	readonly local: ReadonlyArray<string | number>
	readonly model: ReadonlyArray<string | number>
}

/** Describes the members of one touched metaModel structure this package leaves out, and why. */
export interface ConformanceOmissionRow {
	readonly structure: string
	readonly members: readonly string[]
	readonly reason: string
}

/** Describes one projected local structure member and its metaModel declaration. */
export interface ConformanceStructureRow {
	readonly symbol: string
	readonly structure: string
	readonly member: string
	readonly optional: boolean
	readonly base: string | undefined
	readonly authority: ConformanceProperty | undefined
}

/** Describes one authority-shaped value checked by local and installed guards. */
export interface ConformanceGuardRow {
	readonly symbol: string
	readonly value: unknown
	readonly local: Guard<unknown>
	readonly installed: Guard<unknown> | undefined
}

/** Pins the fetched metaModel bytes used by this suite. */
export const META_MODEL_DIGEST = 'caae8df639a4248520a3f589fd72945365e9d8ebca5baf564161a515430d9d41'

/** Pins the protocol version declared by the fetched metaModel. */
export const META_MODEL_VERSION = '3.18.0'

/** Pins the installed protocol release line accepted by this suite. */
export const PROTOCOL_RELEASE_LINE = /^3\.18\./u

/** Names the workspace manifest range required by this suite. */
export const PROTOCOL_DECLARED_RANGE = '^3.18.2'

/** Names the upstream runtime family forbidden from published dependencies and source imports. */
export const PROTOCOL_FAMILY: readonly string[] = [
	'vscode-languageserver-protocol',
	'vscode-languageserver-types',
	'vscode-jsonrpc',
]

/** Names the local synchronization mode that sends no document notification. */
export const SYNC_NONE: LSPTextDocumentSyncKind = 0

/** Names the local synchronization mode that sends the whole document on every change. */
export const SYNC_FULL: LSPTextDocumentSyncKind = 1

/** Names the local synchronization mode that sends incremental document changes. */
export const SYNC_INCREMENTAL: LSPTextDocumentSyncKind = 2

/** Names the local diagnostic severity reported as an error. */
export const SEVERITY_ERROR: LSPDiagnosticSeverity = 1

/** Names the local diagnostic severity reported as a warning. */
export const SEVERITY_WARNING: LSPDiagnosticSeverity = 2

/** Names the local diagnostic severity reported as information. */
export const SEVERITY_INFORMATION: LSPDiagnosticSeverity = 3

/** Names the local diagnostic severity reported as a hint. */
export const SEVERITY_HINT: LSPDiagnosticSeverity = 4

/** Names the local diagnostic tag marking unnecessary code. */
export const TAG_UNNECESSARY: LSPDiagnosticTag = 1

/** Names the local diagnostic tag marking deprecated code. */
export const TAG_DEPRECATED: LSPDiagnosticTag = 2

/** Resolves the workspace root URL to a filesystem path. */
export const WORKSPACE_PATH = fileURLToPath(WORKSPACE_ROOT)

/** Resolves the vendored metaModel mirror. */
export const META_MODEL_PATH = resolve(WORKSPACE_PATH, 'tests/mirrors/metaModel.json')

/** Resolves the installed protocol's public entry. */
export const PROTOCOL_ENTRY = createRequire(import.meta.url).resolve(
	'vscode-languageserver-protocol',
)

/** Resolves the installed protocol manifest from its public entry. */
export const PROTOCOL_MANIFEST_PATH = resolve(dirname(PROTOCOL_ENTRY), '../../package.json')

/** Resolves the workspace package manifest. */
export const WORKSPACE_MANIFEST_PATH = resolve(WORKSPACE_PATH, 'package.json')

/** Resolves the workspace lockfile. */
export const WORKSPACE_LOCK_PATH = resolve(WORKSPACE_PATH, 'package-lock.json')

/**
 * Formats a value for a direct conformance failure.
 *
 * @param value - The authoritative value to render.
 * @returns The string itself, its JSON form, or the value's `String` form when it has neither.
 */
export function formatConformanceValue(value: unknown): string {
	if (value === undefined) return 'undefined'
	if (typeof value === 'string') return value
	const serialized = attempt(() => JSON.stringify(value))
	return serialized.success && serialized.value !== undefined ? serialized.value : String(value)
}

/**
 * Formats a drift message with the local symbol and authoritative value.
 *
 * @param symbol - The local symbol the failing row names.
 * @param authority - The authority the value came from.
 * @param value - The authoritative value the local symbol must match.
 * @returns A message naming the symbol, the authority, and the authoritative value.
 */
export function formatConformanceDrift(symbol: string, authority: string, value: unknown): string {
	return `${symbol} drifted; ${authority}=${formatConformanceValue(value)}`
}

/**
 * Reports a drift message when a direct comparison differs.
 *
 * @param symbol - The local symbol the comparing row names.
 * @param local - The value this package declares.
 * @param authority - The authority the compared value came from.
 * @param value - The authoritative value the local value must match.
 * @returns The drift message, or `undefined` when the values are the same.
 */
export function readConformanceDrift(
	symbol: string,
	local: unknown,
	authority: string,
	value: unknown,
): string | undefined {
	return Object.is(local, value) ? undefined : formatConformanceDrift(symbol, authority, value)
}

/**
 * Computes the SHA-256 digest of a file's raw bytes.
 *
 * @param path - The file to hash.
 * @returns The digest as lowercase hexadecimal.
 * @throws Thrown when the path cannot be read.
 */
export function readFileDigest(path: string): string {
	return createHash('sha256').update(readFileSync(path)).digest('hex')
}

/**
 * Loads the pinned metaModel after validating its raw bytes.
 *
 * @param path - The mirror to read.
 * @param digest - The SHA-256 the raw bytes must hash to. Default: `META_MODEL_DIGEST`.
 * @returns The metaModel collections the conformance proof reads.
 * @throws Thrown when the raw bytes do not hash to `digest`, or when the parsed root omits a required collection.
 */
export function readMetaModel(
	path: string,
	digest: string = META_MODEL_DIGEST,
): ConformanceMetaModel {
	const actual = readFileDigest(path)
	if (actual !== digest) {
		throw new Error(formatConformanceDrift('metaModel bytes', 'SHA-256', digest))
	}
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
	if (!isRecord(parsed)) throw new Error('The metaModel root is not a record')
	const metaData = parsed.metaData
	const requests = parsed.requests
	const notifications = parsed.notifications
	const structures = parsed.structures
	const enumerations = parsed.enumerations
	if (
		!isRecord(metaData) ||
		!Array.isArray(requests) ||
		!Array.isArray(notifications) ||
		!Array.isArray(structures) ||
		!Array.isArray(enumerations)
	) {
		throw new Error('The metaModel does not expose its required collections')
	}
	return { metaData, requests, notifications, structures, enumerations }
}

/**
 * Reads one method entry from the metaModel.
 *
 * @param model - The parsed metaModel to search.
 * @param method - The protocol method name to find.
 * @returns The method and its declared direction, or `undefined` when the metaModel omits it.
 */
export function readMethod(
	model: ConformanceMetaModel,
	method: string,
): ConformanceMethod | undefined {
	for (const entry of [...model.requests, ...model.notifications]) {
		if (!isRecord(entry) || entry.method !== method || typeof entry.messageDirection !== 'string') {
			continue
		}
		return { method: entry.method, direction: entry.messageDirection }
	}
	return undefined
}

/**
 * Reads one enumeration member value from the metaModel.
 *
 * @param model - The parsed metaModel to search.
 * @param enumeration - The declared enumeration name.
 * @param member - The declared member name inside that enumeration.
 * @returns The member's declared value, or `undefined` when the metaModel omits it.
 */
export function readEnumeration(
	model: ConformanceMetaModel,
	enumeration: string,
	member: string,
): string | number | undefined {
	for (const entry of model.enumerations) {
		if (!isRecord(entry) || entry.name !== enumeration || !Array.isArray(entry.values)) continue
		for (const value of entry.values) {
			if (!isRecord(value) || value.name !== member) continue
			if (typeof value.value === 'string' || typeof value.value === 'number') return value.value
		}
	}
	return undefined
}

/**
 * Reads every member value of one metaModel enumeration in declaration order.
 *
 * @param model - The parsed metaModel to search.
 * @param enumeration - The declared enumeration name.
 * @returns The declared values, empty when the metaModel omits the enumeration.
 */
export function readEnumerationValues(
	model: ConformanceMetaModel,
	enumeration: string,
): ReadonlyArray<string | number> {
	const entry = model.enumerations.find(
		(candidate) => isRecord(candidate) && candidate.name === enumeration,
	)
	if (!isRecord(entry) || !isArray(entry.values)) return []
	return entry.values.flatMap((member) =>
		isRecord(member) && (typeof member.value === 'string' || typeof member.value === 'number')
			? [member.value]
			: [],
	)
}

/**
 * Collects the named structures together with every structure they extend or mix in.
 *
 * @param model - The parsed metaModel to search.
 * @param names - The structure names the walk starts from.
 * @returns Each reached structure name once, in walk order.
 */
export function collectStructureFamily(
	model: ConformanceMetaModel,
	names: readonly string[],
): readonly string[] {
	const reached = new Set(names)
	for (const name of reached) {
		const entry = model.structures.find(
			(candidate) => isRecord(candidate) && candidate.name === name,
		)
		if (!isRecord(entry)) continue
		for (const parent of [entry.extends ?? [], entry.mixins ?? []].flat()) {
			if (isRecord(parent) && typeof parent.name === 'string') reached.add(parent.name)
		}
	}
	return [...reached]
}

/**
 * Scans one touched structure for members the package neither speaks nor records as left out.
 *
 * @param model - The parsed metaModel to search.
 * @param structure - The declaring structure's name.
 * @param spoken - The members the structure rows cover.
 * @param omitted - The members the omission rows record.
 * @returns One finding for each unaccounted, doubly recorded, or undeclared member.
 */
export function scanStructureClosure(
	model: ConformanceMetaModel,
	structure: string,
	spoken: readonly string[],
	omitted: readonly string[],
): readonly string[] {
	const declared = (readStructure(model, structure)?.properties ?? []).flatMap((property) =>
		isRecord(property) && typeof property.name === 'string' ? [property.name] : [],
	)
	return [
		...declared
			.filter((member) => !spoken.includes(member) && !omitted.includes(member))
			.map((member) => `${structure}.${member} is neither spoken nor recorded as omitted`),
		...spoken
			.filter((member) => omitted.includes(member))
			.map((member) => `${structure}.${member} is both spoken and recorded as omitted`),
		...omitted
			.filter((member) => !declared.includes(member))
			.map((member) => `${structure}.${member} is recorded as omitted and undeclared`),
	]
}

/**
 * Reads one named structure from the metaModel.
 *
 * @param model - The parsed metaModel to search.
 * @param name - The declared structure name.
 * @returns The structure and its directly declared properties, or `undefined` when the metaModel omits it.
 */
export function readStructure(
	model: ConformanceMetaModel,
	name: string,
): ConformanceStructure | undefined {
	for (const entry of model.structures) {
		if (!isRecord(entry) || entry.name !== name || !Array.isArray(entry.properties)) continue
		return { name, properties: entry.properties }
	}
	return undefined
}

/**
 * Reads one directly declared structure property from the metaModel.
 *
 * @param model - The parsed metaModel to search.
 * @param structure - The declaring structure's name, which carries the property directly rather than through `extends` or `mixins`.
 * @param member - The declared property name.
 * @returns The property's requiredness and base type, or `undefined` when the structure does not declare it directly.
 * @remarks The base type is `undefined` for every property whose declared type is not a base type.
 */
export function readModelMember(
	model: ConformanceMetaModel,
	structure: string,
	member: string,
): ConformanceProperty | undefined {
	const entry = readStructure(model, structure)
	if (entry === undefined) return undefined
	for (const property of entry.properties) {
		if (!isRecord(property) || property.name !== member || !isRecord(property.type)) continue
		const base =
			property.type.kind === 'base' && typeof property.type.name === 'string'
				? property.type.name
				: undefined
		return { name: member, optional: property.optional === true, base }
	}
	return undefined
}

/**
 * Reads one string member from a JSON manifest.
 *
 * @param path - The manifest to read.
 * @param member - The top-level member name to take.
 * @returns The member's string value, or `undefined` when the manifest omits it or holds another type.
 * @throws Thrown when the path cannot be read, or when its bytes are not JSON.
 */
export function readManifestMember(path: string, member: string): string | undefined {
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
	if (!isRecord(parsed)) return undefined
	const value = Reflect.get(parsed, member)
	return typeof value === 'string' ? value : undefined
}

/**
 * Reads one declared dependency range from a JSON manifest.
 *
 * @param path - The manifest to read.
 * @param field - The dependency field to search, such as `devDependencies`.
 * @param dependency - The dependency name to take.
 * @returns The declared range, or `undefined` when the field or the dependency is absent.
 * @throws Thrown when the path cannot be read, or when its bytes are not JSON.
 */
export function readDeclaredDependency(
	path: string,
	field: string,
	dependency: string,
): string | undefined {
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
	if (!isRecord(parsed)) return undefined
	const dependencies = Reflect.get(parsed, field)
	if (!isRecord(dependencies)) return undefined
	const value = Reflect.get(dependencies, dependency)
	return typeof value === 'string' ? value : undefined
}

/**
 * Reads the installed protocol release recorded by the workspace lockfile.
 *
 * @param path - The lockfile to read.
 * @returns The recorded release, or `undefined` when the lockfile omits the protocol package.
 * @throws Thrown when the path cannot be read, or when its bytes are not JSON.
 */
export function readLockVersion(path: string): string | undefined {
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
	if (!isRecord(parsed) || !isRecord(parsed.packages)) return undefined
	const entry = Reflect.get(parsed.packages, 'node_modules/vscode-languageserver-protocol')
	if (!isRecord(entry)) return undefined
	return typeof entry.version === 'string' ? entry.version : undefined
}

/**
 * Reads the first forbidden protocol-family dependency from a manifest.
 *
 * @param path - The manifest to read.
 * @returns The offending `field.dependency` coordinate, `package.json` when the root is not a record, or `undefined` when no published field names the family.
 * @throws Thrown when the path cannot be read, or when its bytes are not JSON.
 */
export function readForbiddenDependency(path: string): string | undefined {
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
	if (!isRecord(parsed)) return 'package.json'
	for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
		const dependencies = Reflect.get(parsed, field)
		if (!isRecord(dependencies)) continue
		for (const dependency of PROTOCOL_FAMILY) {
			if (Reflect.has(dependencies, dependency)) return `${field}.${dependency}`
		}
	}
	return undefined
}

/**
 * Reads a protocol-family module specifier, or `undefined` for another package.
 *
 * @param specifier - The module specifier written in the source.
 * @returns The specifier itself when it names a protocol-family package or one of its subpaths, `undefined` otherwise.
 */
export function readProtocolSpecifier(specifier: string): string | undefined {
	for (const dependency of PROTOCOL_FAMILY) {
		if (specifier === dependency || specifier.startsWith(`${dependency}/`)) return specifier
	}
	return undefined
}

/**
 * Checks whether a value is a syntax node the parser produced.
 *
 * @param value - The candidate value reached beneath a parsed program.
 * @returns True if the value is a record carrying a string `type` member; false otherwise.
 */
export function isSyntaxNode(value: unknown): value is ESTree.Node {
	return isRecord(value) && typeof value.type === 'string'
}

/**
 * Reads the module specifier one syntax node names.
 *
 * @param node - The syntax node to read, without its descendants.
 * @returns The specifier written in that node's own import or export clause, or `undefined` when the node writes none.
 * @remarks The forms read are an `import` declaration, an `export … from` or `export * from` re-export, an `import =` assignment over an external module reference, and an `import()` expression whose source is a string literal. An `import` declaration carries the static, type-only, and bare side-effect spellings alike, and a non-literal `import()` expression names no specifier.
 */
export function readNodeSpecifier(node: ESTree.Node): string | undefined {
	switch (node.type) {
		case 'ImportDeclaration':
		case 'ExportAllDeclaration':
			return node.source.value
		case 'ExportNamedDeclaration':
			return node.source === null ? undefined : node.source.value
		case 'TSImportEqualsDeclaration':
			return node.moduleReference.type === 'TSExternalModuleReference'
				? node.moduleReference.expression.value
				: undefined
		case 'ImportExpression':
			return node.source.type === 'Literal' && typeof node.source.value === 'string'
				? node.source.value
				: undefined
		default:
			return undefined
	}
}

/**
 * Reads the first forbidden module specifier beneath one parsed syntax node.
 *
 * @param node - The parsed program, one node beneath it, or any member reached from one.
 * @returns The first protocol-family specifier reached in source order, or `undefined` when the subtree names none.
 * @remarks The walk reads a node's own specifier first and decides a protocol-family hit there; otherwise it recurses through the node's arrays and records, so every form `readNodeSpecifier` reads is found wherever it is nested. The recursion skips a `parent` member, so a back-link the parser might populate cannot turn the tree into a cycle.
 */
export function readForbiddenNode(node: unknown): string | undefined {
	if (isArray(node)) {
		for (const element of node) {
			const forbidden = readForbiddenNode(element)
			if (forbidden !== undefined) return forbidden
		}
		return undefined
	}
	if (!isRecord(node)) return undefined
	if (isSyntaxNode(node)) {
		const specifier = readNodeSpecifier(node)
		const forbidden = specifier === undefined ? undefined : readProtocolSpecifier(specifier)
		if (forbidden !== undefined) return forbidden
	}
	for (const [member, value] of Object.entries(node)) {
		if (member === 'parent') continue
		const forbidden = readForbiddenNode(value)
		if (forbidden !== undefined) return forbidden
	}
	return undefined
}

/**
 * Reads the first forbidden import from TypeScript source text.
 *
 * @param source - The TypeScript source text to parse.
 * @param name - The filename the parser reports for that text. Default: `'source.ts'`.
 * @returns The first protocol-family specifier reached in source order, or `undefined` when the text names none.
 * @throws Thrown when the parser reports an error-severity diagnostic, naming the file and that diagnostic's message.
 * @remarks A `require('vscode-jsonrpc')` call and a non-literal `import()` expression are outside the forms this reader detects, so source reaching the family either way reads as clean.
 */
export function readForbiddenImport(
	source: string,
	name: string = 'source.ts',
): string | undefined {
	const parsed = parseSync(name, source)
	const refusal = parsed.errors.find((error) => error.severity === 'Error')
	if (refusal !== undefined) throw new Error(`The parser refused ${name}: ${refusal.message}`)
	return readForbiddenNode(parsed.program)
}

/**
 * Reads the first forbidden protocol-family import beneath `src/`.
 *
 * @param root - The workspace root the published source glob resolves against.
 * @returns The offending `path:specifier` coordinate, or `undefined` when no published source names the family.
 * @throws Thrown when a globbed source file cannot be read, or when the parser reports an error for one.
 */
export function readForbiddenSource(root: string): string | undefined {
	for (const path of globSync(['src/**/*.ts', 'src/**/*.tsx', 'src/**/*.mts', 'src/**/*.cts'], {
		cwd: root,
	})) {
		const forbidden = readForbiddenImport(readFileSync(resolve(root, path), 'utf8'), path)
		if (forbidden !== undefined) return `${path}:${forbidden}`
	}
	return undefined
}

/**
 * Checks the string-message diagnostic form exposed by the installed public entry.
 *
 * @param value - The candidate diagnostic to check.
 * @returns True if the installed guards accept the value as a 3.17 string-message diagnostic; false otherwise.
 */
export function isInstalledDiagnostic(value: unknown): value is InstalledDiagnostic {
	return Diagnostic.is(value) && Diagnostic.is3_17(value)
}

/** Holds the parsed metaModel used to construct every conformance row at import time. */
export const CONFORMANCE_MODEL = readMetaModel(META_MODEL_PATH)

/**
 * Builds one method row from a fixed protocol coordinate.
 *
 * @param symbol - The local symbol the row's case titles name.
 * @param local - The method string this package declares.
 * @param method - The metaModel method name the row reads.
 * @param expected - The message direction the metaModel must declare.
 * @param installed - The method string the installed namespace exposes, omitted as `undefined` where the namespace exposes none.
 * @returns The row the method suites register.
 */
export function createMethodRow(
	symbol: string,
	local: string,
	method: string,
	expected: string,
	installed: string | undefined,
): ConformanceMethodRow {
	const authority = readMethod(CONFORMANCE_MODEL, method)
	return {
		symbol,
		local,
		model: authority?.method,
		direction: authority?.direction,
		expected,
		installed,
	}
}

/**
 * Builds one numeral row from fixed metaModel and runtime coordinates.
 *
 * @param symbol - The local symbol the row's case titles name.
 * @param local - The numeral this package declares.
 * @param enumeration - The metaModel enumeration holding the authoritative member.
 * @param member - The metaModel member name inside that enumeration.
 * @param installed - The numeral the installed namespace exposes.
 * @returns The row the numeral suites register.
 */
export function createNumeralRow(
	symbol: string,
	local: number,
	enumeration: string,
	member: string,
	installed: number | undefined,
): ConformanceNumeralRow {
	const model = readEnumeration(CONFORMANCE_MODEL, enumeration, member)
	return { symbol, local, model: typeof model === 'number' ? model : undefined, installed }
}

/**
 * Builds one protocol-value row from fixed metaModel and runtime coordinates.
 *
 * @param symbol - The local symbol the row's case titles name.
 * @param local - The protocol value this package declares, taken from a typed local coordinate.
 * @param enumeration - The metaModel enumeration holding the authoritative member.
 * @param member - The metaModel member name inside that enumeration.
 * @param installed - The value the installed namespace exposes.
 * @returns The row the value suites register.
 */
export function createValueRow(
	symbol: string,
	local: string | number,
	enumeration: string,
	member: string,
	installed: string | number | undefined,
): ConformanceValueRow {
	return {
		symbol,
		local,
		model: readEnumeration(CONFORMANCE_MODEL, enumeration, member),
		installed,
	}
}

/**
 * Builds one enumeration row holding both lists whole.
 *
 * @param symbol - The local symbol the row's case titles name.
 * @param local - The list this package declares.
 * @param enumeration - The metaModel enumeration the list mirrors.
 * @returns The row the enumeration suites register.
 */
export function createEnumerationRow(
	symbol: string,
	local: ReadonlyArray<string | number>,
	enumeration: string,
): ConformanceEnumerationRow {
	return {
		symbol,
		enumeration,
		local,
		model: readEnumerationValues(CONFORMANCE_MODEL, enumeration),
	}
}

/**
 * Builds one projected structure-member row.
 *
 * @param symbol - The local symbol the row's case titles name.
 * @param structure - The metaModel structure declaring the member directly.
 * @param member - The declared property name inside that structure.
 * @param optional - If `true`, the local projection declares the member optional; if `false`, it declares the member required.
 * @param base - The metaModel base type the member must declare. Omit it where the declared type is not a base type.
 * @returns The row the structure suites register.
 */
export function createStructureRow(
	symbol: string,
	structure: string,
	member: string,
	optional: boolean,
	base?: string,
): ConformanceStructureRow {
	return {
		symbol,
		structure,
		member,
		optional,
		base,
		authority: readModelMember(CONFORMANCE_MODEL, structure, member),
	}
}

/** Covers every protocol method the package sends or consumes. */
export const CONFORMANCE_METHODS: readonly ConformanceMethodRow[] = [
	createMethodRow(
		'LSP_METHODS.initialize',
		LSP_METHODS.initialize,
		'initialize',
		'clientToServer',
		InitializeRequest.method,
	),
	createMethodRow(
		'LSP_METHODS.initialized',
		LSP_METHODS.initialized,
		'initialized',
		'clientToServer',
		InitializedNotification.method,
	),
	createMethodRow(
		'LSP_METHODS.shutdown',
		LSP_METHODS.shutdown,
		'shutdown',
		'clientToServer',
		ShutdownRequest.method,
	),
	createMethodRow(
		'LSP_METHODS.exit',
		LSP_METHODS.exit,
		'exit',
		'clientToServer',
		ExitNotification.method,
	),
	createMethodRow('LSP_METHODS.cancel', LSP_METHODS.cancel, '$/cancelRequest', 'both', undefined),
	createMethodRow(
		'LSP_METHODS.open',
		LSP_METHODS.open,
		'textDocument/didOpen',
		'clientToServer',
		DidOpenTextDocumentNotification.method,
	),
	createMethodRow(
		'LSP_METHODS.close',
		LSP_METHODS.close,
		'textDocument/didClose',
		'clientToServer',
		DidCloseTextDocumentNotification.method,
	),
	createMethodRow(
		'LSP_METHODS.diagnostic',
		LSP_METHODS.diagnostic,
		'textDocument/diagnostic',
		'clientToServer',
		DocumentDiagnosticRequest.method,
	),
	createMethodRow(
		'LSP_METHODS.publish',
		LSP_METHODS.publish,
		'textDocument/publishDiagnostics',
		'serverToClient',
		PublishDiagnosticsNotification.method,
	),
	createMethodRow(
		'LSP_METHODS.tokens',
		LSP_METHODS.tokens,
		'textDocument/semanticTokens/full',
		'clientToServer',
		SemanticTokensRequest.method,
	),
]

/** Covers every declared JSON-RPC and LSP protocol error numeral. */
export const CONFORMANCE_NUMERALS: readonly ConformanceNumeralRow[] = [
	createNumeralRow(
		'JSONRPC_PARSE_ERROR',
		JSONRPC_PARSE_ERROR,
		'ErrorCodes',
		'ParseError',
		ErrorCodes.ParseError,
	),
	createNumeralRow(
		'JSONRPC_INVALID_REQUEST',
		JSONRPC_INVALID_REQUEST,
		'ErrorCodes',
		'InvalidRequest',
		ErrorCodes.InvalidRequest,
	),
	createNumeralRow(
		'JSONRPC_METHOD_NOT_FOUND',
		JSONRPC_METHOD_NOT_FOUND,
		'ErrorCodes',
		'MethodNotFound',
		ErrorCodes.MethodNotFound,
	),
	createNumeralRow(
		'JSONRPC_INVALID_PARAMS',
		JSONRPC_INVALID_PARAMS,
		'ErrorCodes',
		'InvalidParams',
		ErrorCodes.InvalidParams,
	),
	createNumeralRow(
		'JSONRPC_INTERNAL_ERROR',
		JSONRPC_INTERNAL_ERROR,
		'ErrorCodes',
		'InternalError',
		ErrorCodes.InternalError,
	),
	createNumeralRow(
		'LSP_REQUEST_CANCELLED',
		LSP_REQUEST_CANCELLED,
		'LSPErrorCodes',
		'RequestCancelled',
		LSPErrorCodes.RequestCancelled,
	),
	createNumeralRow(
		'LSP_CONTENT_MODIFIED',
		LSP_CONTENT_MODIFIED,
		'LSPErrorCodes',
		'ContentModified',
		LSPErrorCodes.ContentModified,
	),
	createNumeralRow(
		'LSP_SERVER_CANCELLED',
		LSP_SERVER_CANCELLED,
		'LSPErrorCodes',
		'ServerCancelled',
		LSPErrorCodes.ServerCancelled,
	),
	createNumeralRow(
		'LSP_REQUEST_FAILED',
		LSP_REQUEST_FAILED,
		'LSPErrorCodes',
		'RequestFailed',
		LSPErrorCodes.RequestFailed,
	),
]

/** Covers local closed protocol values without claiming closed custom string enumerations. */
export const CONFORMANCE_VALUES: readonly ConformanceValueRow[] = [
	createValueRow(
		'LSP_ENCODINGS.utf-8',
		LSP_ENCODINGS[0],
		'PositionEncodingKind',
		'UTF8',
		PositionEncodingKind.UTF8,
	),
	createValueRow(
		'LSP_ENCODINGS.utf-16',
		LSP_ENCODINGS[1],
		'PositionEncodingKind',
		'UTF16',
		PositionEncodingKind.UTF16,
	),
	createValueRow(
		'LSP_ENCODINGS.utf-32',
		LSP_ENCODINGS[2],
		'PositionEncodingKind',
		'UTF32',
		PositionEncodingKind.UTF32,
	),
	createValueRow(
		'LSPTextDocumentSyncKind.None',
		SYNC_NONE,
		'TextDocumentSyncKind',
		'None',
		TextDocumentSyncKind.None,
	),
	createValueRow(
		'LSPTextDocumentSyncKind.Full',
		SYNC_FULL,
		'TextDocumentSyncKind',
		'Full',
		TextDocumentSyncKind.Full,
	),
	createValueRow(
		'LSPTextDocumentSyncKind.Incremental',
		SYNC_INCREMENTAL,
		'TextDocumentSyncKind',
		'Incremental',
		TextDocumentSyncKind.Incremental,
	),
	createValueRow(
		'LSPDiagnosticSeverity.Error',
		SEVERITY_ERROR,
		'DiagnosticSeverity',
		'Error',
		DiagnosticSeverity.Error,
	),
	createValueRow(
		'LSPDiagnosticSeverity.Warning',
		SEVERITY_WARNING,
		'DiagnosticSeverity',
		'Warning',
		DiagnosticSeverity.Warning,
	),
	createValueRow(
		'LSPDiagnosticSeverity.Information',
		SEVERITY_INFORMATION,
		'DiagnosticSeverity',
		'Information',
		DiagnosticSeverity.Information,
	),
	createValueRow(
		'LSPDiagnosticSeverity.Hint',
		SEVERITY_HINT,
		'DiagnosticSeverity',
		'Hint',
		DiagnosticSeverity.Hint,
	),
	createValueRow(
		'LSPDiagnosticTag.Unnecessary',
		TAG_UNNECESSARY,
		'DiagnosticTag',
		'Unnecessary',
		DiagnosticTag.Unnecessary,
	),
	createValueRow(
		'LSPDiagnosticTag.Deprecated',
		TAG_DEPRECATED,
		'DiagnosticTag',
		'Deprecated',
		DiagnosticTag.Deprecated,
	),
	...LSP_TOKEN_TYPES.map((type) =>
		createValueRow(
			`LSP_TOKEN_TYPES.${type}`,
			type,
			'SemanticTokenTypes',
			type,
			SemanticTokenTypes[type],
		),
	),
	...LSP_TOKEN_MODIFIERS.map((modifier) =>
		createValueRow(
			`LSP_TOKEN_MODIFIERS.${modifier}`,
			modifier,
			'SemanticTokenModifiers',
			modifier,
			SemanticTokenModifiers[modifier],
		),
	),
]

/** Covers every protocol list the package declares whole, so an added or removed value drifts. */
export const CONFORMANCE_ENUMERATIONS: readonly ConformanceEnumerationRow[] = [
	createEnumerationRow('LSP_ENCODINGS', LSP_ENCODINGS, 'PositionEncodingKind'),
	createEnumerationRow(
		'LSP_DIAGNOSTIC_SEVERITIES',
		LSP_DIAGNOSTIC_SEVERITIES,
		'DiagnosticSeverity',
	),
	createEnumerationRow('LSP_DIAGNOSTIC_TAGS', LSP_DIAGNOSTIC_TAGS, 'DiagnosticTag'),
	createEnumerationRow('LSP_SYNC_KINDS', LSP_SYNC_KINDS, 'TextDocumentSyncKind'),
	createEnumerationRow('LSP_TOKEN_TYPES', LSP_TOKEN_TYPES, 'SemanticTokenTypes'),
	createEnumerationRow('LSP_TOKEN_MODIFIERS', LSP_TOKEN_MODIFIERS, 'SemanticTokenModifiers'),
]

/** Covers every projected local member of the wire structures the client produces or consumes. */
export const CONFORMANCE_STRUCTURES: readonly ConformanceStructureRow[] = [
	createStructureRow('LSPInitializeParams.processId', '_InitializeParams', 'processId', false),
	createStructureRow('LSPInitializeParams.clientInfo', '_InitializeParams', 'clientInfo', true),
	createStructureRow('LSPInitializeParams.rootUri', '_InitializeParams', 'rootUri', false),
	createStructureRow(
		'LSPInitializeParams.capabilities',
		'_InitializeParams',
		'capabilities',
		false,
	),
	createStructureRow('LSPClientCapabilities.general', 'ClientCapabilities', 'general', true),
	createStructureRow(
		'LSPClientCapabilities.textDocument',
		'ClientCapabilities',
		'textDocument',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.general.positionEncodings',
		'GeneralClientCapabilities',
		'positionEncodings',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.synchronization',
		'TextDocumentClientCapabilities',
		'synchronization',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.publishDiagnostics',
		'TextDocumentClientCapabilities',
		'publishDiagnostics',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.diagnostic',
		'TextDocumentClientCapabilities',
		'diagnostic',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.publishDiagnostics.relatedInformation',
		'DiagnosticsCapabilities',
		'relatedInformation',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.publishDiagnostics.tagSupport',
		'DiagnosticsCapabilities',
		'tagSupport',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.publishDiagnostics.tagSupport.valueSet',
		'ClientDiagnosticsTagOptions',
		'valueSet',
		false,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.publishDiagnostics.codeDescriptionSupport',
		'DiagnosticsCapabilities',
		'codeDescriptionSupport',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.diagnostic.relatedInformation',
		'DiagnosticsCapabilities',
		'relatedInformation',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.diagnostic.tagSupport',
		'DiagnosticsCapabilities',
		'tagSupport',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.diagnostic.tagSupport.valueSet',
		'ClientDiagnosticsTagOptions',
		'valueSet',
		false,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.diagnostic.codeDescriptionSupport',
		'DiagnosticsCapabilities',
		'codeDescriptionSupport',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens',
		'TextDocumentClientCapabilities',
		'semanticTokens',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.requests',
		'SemanticTokensClientCapabilities',
		'requests',
		false,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.requests.full',
		'ClientSemanticTokensRequestOptions',
		'full',
		true,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.requests.full.delta',
		'ClientSemanticTokensRequestFullDelta',
		'delta',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.tokenTypes',
		'SemanticTokensClientCapabilities',
		'tokenTypes',
		false,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.tokenModifiers',
		'SemanticTokensClientCapabilities',
		'tokenModifiers',
		false,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.formats',
		'SemanticTokensClientCapabilities',
		'formats',
		false,
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.overlappingTokenSupport',
		'SemanticTokensClientCapabilities',
		'overlappingTokenSupport',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPClientCapabilities.textDocument.semanticTokens.multilineTokenSupport',
		'SemanticTokensClientCapabilities',
		'multilineTokenSupport',
		true,
		'boolean',
	),
	createStructureRow('LSPInitializeResult.capabilities', 'InitializeResult', 'capabilities', false),
	createStructureRow('LSPInitializeResult.serverInfo', 'InitializeResult', 'serverInfo', true),
	createStructureRow('LSPIdentity.name (client)', 'ClientInfo', 'name', false, 'string'),
	createStructureRow('LSPIdentity.version (client)', 'ClientInfo', 'version', true, 'string'),
	createStructureRow('LSPIdentity.name (server)', 'ServerInfo', 'name', false, 'string'),
	createStructureRow('LSPIdentity.version (server)', 'ServerInfo', 'version', true, 'string'),
	createStructureRow(
		'LSPServerCapabilities.positionEncoding',
		'ServerCapabilities',
		'positionEncoding',
		true,
	),
	createStructureRow(
		'LSPServerCapabilities.textDocumentSync',
		'ServerCapabilities',
		'textDocumentSync',
		true,
	),
	createStructureRow(
		'LSPServerCapabilities.diagnosticProvider',
		'ServerCapabilities',
		'diagnosticProvider',
		true,
	),
	createStructureRow(
		'LSPServerCapabilities.semanticTokensProvider',
		'ServerCapabilities',
		'semanticTokensProvider',
		true,
	),
	createStructureRow('LSPSemanticTokensOptions.legend', 'SemanticTokensOptions', 'legend', false),
	createStructureRow('LSPSemanticTokensOptions.range', 'SemanticTokensOptions', 'range', true),
	createStructureRow('LSPSemanticTokensOptions.full', 'SemanticTokensOptions', 'full', true),
	createStructureRow(
		'LSPSemanticTokensOptions.full.delta',
		'SemanticTokensFullDelta',
		'delta',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPSemanticTokensLegend.tokenTypes',
		'SemanticTokensLegend',
		'tokenTypes',
		false,
	),
	createStructureRow(
		'LSPSemanticTokensLegend.tokenModifiers',
		'SemanticTokensLegend',
		'tokenModifiers',
		false,
	),
	createStructureRow(
		'LSP_METHODS.tokens.params.textDocument',
		'SemanticTokensParams',
		'textDocument',
		false,
	),
	createStructureRow('LSPSemanticTokens.resultId', 'SemanticTokens', 'resultId', true, 'string'),
	createStructureRow('LSPSemanticTokens.data', 'SemanticTokens', 'data', false),
	createStructureRow(
		'LSPTextDocumentSyncOptions.openClose',
		'TextDocumentSyncOptions',
		'openClose',
		true,
		'boolean',
	),
	createStructureRow(
		'LSPTextDocumentSyncOptions.change',
		'TextDocumentSyncOptions',
		'change',
		true,
	),
	createStructureRow(
		'LSPDiagnosticOptions.identifier',
		'DiagnosticOptions',
		'identifier',
		true,
		'string',
	),
	createStructureRow(
		'LSPDiagnosticOptions.interFileDependencies',
		'DiagnosticOptions',
		'interFileDependencies',
		false,
		'boolean',
	),
	createStructureRow(
		'LSPDiagnosticOptions.workspaceDiagnostics',
		'DiagnosticOptions',
		'workspaceDiagnostics',
		false,
		'boolean',
	),
	createStructureRow(
		'LSP_METHODS.open.params.textDocument',
		'DidOpenTextDocumentParams',
		'textDocument',
		false,
	),
	createStructureRow(
		'LSP_METHODS.close.params.textDocument',
		'DidCloseTextDocumentParams',
		'textDocument',
		false,
	),
	createStructureRow(
		'LSPDocumentDiagnosticParams.textDocument',
		'DocumentDiagnosticParams',
		'textDocument',
		false,
	),
	createStructureRow(
		'LSPDocumentDiagnosticParams.identifier',
		'DocumentDiagnosticParams',
		'identifier',
		true,
		'string',
	),
	createStructureRow(
		'LSPDocumentDiagnosticParams.previousResultId',
		'DocumentDiagnosticParams',
		'previousResultId',
		true,
		'string',
	),
	createStructureRow(
		'LSPDocumentDiagnosticReport.full.kind',
		'FullDocumentDiagnosticReport',
		'kind',
		false,
	),
	createStructureRow(
		'LSPDocumentDiagnosticReport.full.resultId',
		'FullDocumentDiagnosticReport',
		'resultId',
		true,
		'string',
	),
	createStructureRow(
		'LSPDocumentDiagnosticReport.full.items',
		'FullDocumentDiagnosticReport',
		'items',
		false,
	),
	createStructureRow(
		'LSPDocumentDiagnosticReport.unchanged.kind',
		'UnchangedDocumentDiagnosticReport',
		'kind',
		false,
	),
	createStructureRow(
		'LSPDocumentDiagnosticReport.unchanged.resultId',
		'UnchangedDocumentDiagnosticReport',
		'resultId',
		false,
		'string',
	),
	createStructureRow(
		'LSPPublishDiagnosticsParams.uri',
		'PublishDiagnosticsParams',
		'uri',
		false,
		'DocumentUri',
	),
	createStructureRow(
		'LSPPublishDiagnosticsParams.version',
		'PublishDiagnosticsParams',
		'version',
		true,
		'integer',
	),
	createStructureRow(
		'LSPPublishDiagnosticsParams.diagnostics',
		'PublishDiagnosticsParams',
		'diagnostics',
		false,
	),
	createStructureRow('LSPPosition.line', 'Position', 'line', false, 'uinteger'),
	createStructureRow('LSPPosition.character', 'Position', 'character', false, 'uinteger'),
	createStructureRow('LSPRange.start', 'Range', 'start', false),
	createStructureRow('LSPRange.end', 'Range', 'end', false),
	createStructureRow('LSPLocation.uri', 'Location', 'uri', false, 'DocumentUri'),
	createStructureRow('LSPLocation.range', 'Location', 'range', false),
	createStructureRow('LSPCodeDescription.href', 'CodeDescription', 'href', false, 'URI'),
	createStructureRow(
		'LSPDiagnosticRelated.location',
		'DiagnosticRelatedInformation',
		'location',
		false,
	),
	createStructureRow(
		'LSPDiagnosticRelated.message',
		'DiagnosticRelatedInformation',
		'message',
		false,
		'string',
	),
	createStructureRow('LSPDiagnostic.range', 'Diagnostic', 'range', false),
	createStructureRow('LSPDiagnostic.severity', 'Diagnostic', 'severity', true),
	createStructureRow('LSPDiagnostic.code', 'Diagnostic', 'code', true),
	createStructureRow('LSPDiagnostic.codeDescription', 'Diagnostic', 'codeDescription', true),
	createStructureRow('LSPDiagnostic.source', 'Diagnostic', 'source', true, 'string'),
	createStructureRow('LSPDiagnostic.message', 'Diagnostic', 'message', false),
	createStructureRow('LSPDiagnostic.tags', 'Diagnostic', 'tags', true),
	createStructureRow('LSPDiagnostic.relatedInformation', 'Diagnostic', 'relatedInformation', true),
	createStructureRow('LSPDiagnostic.data', 'Diagnostic', 'data', true),
	createStructureRow(
		'LSPTextDocumentIdentifier.uri',
		'TextDocumentIdentifier',
		'uri',
		false,
		'DocumentUri',
	),
	createStructureRow('LSPTextDocumentItem.uri', 'TextDocumentItem', 'uri', false, 'DocumentUri'),
	createStructureRow('LSPTextDocumentItem.languageId', 'TextDocumentItem', 'languageId', false),
	createStructureRow(
		'LSPTextDocumentItem.version',
		'TextDocumentItem',
		'version',
		false,
		'integer',
	),
	createStructureRow('LSPTextDocumentItem.text', 'TextDocumentItem', 'text', false, 'string'),
]

/** Records every member of a touched metaModel structure that the package leaves out, and why. */
export const CONFORMANCE_OMISSIONS: readonly ConformanceOmissionRow[] = [
	{
		structure: '_InitializeParams',
		members: ['locale', 'rootPath', 'initializationOptions', 'trace'],
		reason: 'no client option carries it, and rootPath is deprecated for rootUri',
	},
	{
		structure: 'InitializeParams',
		members: [],
		reason: 'declares no member of its own',
	},
	{
		structure: 'WorkspaceFoldersInitializeParams',
		members: ['workspaceFolders'],
		reason: 'the client names one workspace through rootUri',
	},
	{
		structure: 'ClientCapabilities',
		members: ['workspace', 'notebookDocument', 'window', 'experimental'],
		reason: 'the client implements none of these features',
	},
	{
		structure: 'GeneralClientCapabilities',
		members: ['staleRequestSupport', 'regularExpressions', 'markdown'],
		reason: 'the client retries no stale request and renders no pattern or markup',
	},
	{
		structure: 'TextDocumentClientCapabilities',
		members: [
			'filters',
			'completion',
			'hover',
			'signatureHelp',
			'declaration',
			'definition',
			'typeDefinition',
			'implementation',
			'references',
			'documentHighlight',
			'documentSymbol',
			'codeAction',
			'codeLens',
			'documentLink',
			'colorProvider',
			'formatting',
			'rangeFormatting',
			'onTypeFormatting',
			'rename',
			'foldingRange',
			'selectionRange',
			'callHierarchy',
			'linkedEditingRange',
			'moniker',
			'typeHierarchy',
			'inlineValue',
			'inlayHint',
			'inlineCompletion',
		],
		reason: 'the client sends no request for the feature',
	},
	{
		structure: 'TextDocumentSyncClientCapabilities',
		members: ['dynamicRegistration', 'willSave', 'willSaveWaitUntil', 'didSave'],
		reason: 'the client answers no registration and sends no save message',
	},
	{
		structure: 'DiagnosticsCapabilities',
		members: ['dataSupport'],
		reason: 'the member promises data back in a code action request the client never sends',
	},
	{
		structure: 'PublishDiagnosticsClientCapabilities',
		members: ['versionSupport'],
		reason: 'the client carries a published version and interprets none',
	},
	{
		structure: 'DiagnosticClientCapabilities',
		members: ['dynamicRegistration', 'relatedDocumentSupport', 'markupMessageSupport'],
		reason:
			'the client answers no registration, reads no related report, and admits string messages',
	},
	{
		structure: 'SemanticTokensClientCapabilities',
		members: ['dynamicRegistration', 'serverCancelSupport', 'augmentsSyntaxTokens'],
		reason: 'the client answers no registration, retries no cancelled request, and colors no text',
	},
	{
		structure: 'ClientSemanticTokensRequestOptions',
		members: ['range'],
		reason: 'the client requests whole documents',
	},
	{
		structure: 'ServerCapabilities',
		members: [
			'notebookDocumentSync',
			'completionProvider',
			'hoverProvider',
			'signatureHelpProvider',
			'declarationProvider',
			'definitionProvider',
			'typeDefinitionProvider',
			'implementationProvider',
			'referencesProvider',
			'documentHighlightProvider',
			'documentSymbolProvider',
			'codeActionProvider',
			'codeLensProvider',
			'documentLinkProvider',
			'colorProvider',
			'workspaceSymbolProvider',
			'documentFormattingProvider',
			'documentRangeFormattingProvider',
			'documentOnTypeFormattingProvider',
			'renameProvider',
			'foldingRangeProvider',
			'selectionRangeProvider',
			'executeCommandProvider',
			'callHierarchyProvider',
			'linkedEditingRangeProvider',
			'monikerProvider',
			'typeHierarchyProvider',
			'inlineValueProvider',
			'inlayHintProvider',
			'inlineCompletionProvider',
			'workspace',
			'experimental',
		],
		reason: 'the index signature carries it as an unread extension',
	},
	{
		structure: 'TextDocumentSyncOptions',
		members: ['willSave', 'willSaveWaitUntil', 'save'],
		reason: 'the client sends no save message',
	},
	{
		structure: 'WorkDoneProgressOptions',
		members: ['workDoneProgress'],
		reason: 'the client reports no progress',
	},
	{
		structure: 'WorkDoneProgressParams',
		members: ['workDoneToken'],
		reason: 'the client reports no progress',
	},
	{
		structure: 'PartialResultParams',
		members: ['partialResultToken'],
		reason: 'the client reads whole results',
	},
	{
		structure: 'RelatedFullDocumentDiagnosticReport',
		members: ['relatedDocuments'],
		reason: 'the client reads one document and advertises no relatedDocumentSupport',
	},
	{
		structure: 'RelatedUnchangedDocumentDiagnosticReport',
		members: ['relatedDocuments'],
		reason: 'the client reads one document and advertises no relatedDocumentSupport',
	},
	{
		structure: 'InitializeError',
		members: ['retry'],
		reason: 'a refused initialize carries it untyped under the error context value',
	},
	{
		structure: 'DiagnosticServerCancellationData',
		members: ['retriggerRequest'],
		reason: 'a cancelled pull carries it untyped under the error context value',
	},
]

/** Provides authority-shaped values for local and installed guard parity. */
export const CONFORMANCE_GUARDS: readonly ConformanceGuardRow[] = [
	{
		symbol: 'isLSPPosition',
		value: { line: 0, character: 0 },
		local: isLSPPosition,
		installed: Position.is,
	},
	{
		symbol: 'isLSPRange',
		value: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
		local: isLSPRange,
		installed: Range.is,
	},
	{
		symbol: 'isLSPLocation',
		value: {
			uri: 'file:///workspace/main.ts',
			range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
		},
		local: isLSPLocation,
		installed: Location.is,
	},
	{
		symbol: 'isLSPCodeDescription',
		value: { href: 'https://example.test/diagnostic' },
		local: isLSPCodeDescription,
		installed: CodeDescription.is,
	},
	{
		symbol: 'isLSPDiagnosticRelated',
		value: {
			location: {
				uri: 'file:///workspace/main.ts',
				range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
			},
			message: 'Related diagnostic',
		},
		local: isLSPDiagnosticRelated,
		installed: DiagnosticRelatedInformation.is,
	},
	{
		symbol: 'isLSPDiagnostic',
		value: {
			range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
			severity: DiagnosticSeverity.Error,
			code: 'example',
			codeDescription: { href: 'https://example.test/diagnostic' },
			source: 'example',
			message: 'Example diagnostic',
			tags: [DiagnosticTag.Unnecessary],
			relatedInformation: [
				{
					location: {
						uri: 'file:///workspace/main.ts',
						range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
					},
					message: 'Related diagnostic',
				},
			],
		},
		local: isLSPDiagnostic,
		installed: isInstalledDiagnostic,
	},
	{
		symbol: 'isLSPPublishDiagnosticsParams',
		value: { uri: 'file:///workspace/main.ts', version: 1, diagnostics: [] },
		local: isLSPPublishDiagnosticsParams,
		installed: undefined,
	},
	{
		symbol: 'isLSPDocumentDiagnosticReport',
		value: { kind: 'full', resultId: 'result', items: [] },
		local: isLSPDocumentDiagnosticReport,
		installed: undefined,
	},
	{
		symbol: 'isLSPIdentity',
		value: { name: 'Example server', version: '3.18.0' },
		local: isLSPIdentity,
		installed: undefined,
	},
	{
		symbol: 'isLSPTextDocumentSyncOptions',
		value: { openClose: true, change: TextDocumentSyncKind.Incremental },
		local: isLSPTextDocumentSyncOptions,
		installed: undefined,
	},
	{
		symbol: 'isLSPTextDocumentSyncKind',
		value: TextDocumentSyncKind.Incremental,
		local: isLSPTextDocumentSyncKind,
		installed: undefined,
	},
	{
		symbol: 'isLSPDiagnosticSeverity',
		value: DiagnosticSeverity.Hint,
		local: isLSPDiagnosticSeverity,
		installed: undefined,
	},
	{
		symbol: 'isLSPDiagnosticTag',
		value: DiagnosticTag.Deprecated,
		local: isLSPDiagnosticTag,
		installed: undefined,
	},
	{
		symbol: 'isLSPTokenType',
		value: SemanticTokenTypes.label,
		local: isLSPTokenType,
		installed: undefined,
	},
	{
		symbol: 'isLSPTokenModifier',
		value: SemanticTokenModifiers.defaultLibrary,
		local: isLSPTokenModifier,
		installed: undefined,
	},
	{
		symbol: 'isLSPSemanticTokensLegend',
		value: { tokenTypes: [SemanticTokenTypes.label], tokenModifiers: ['mutable'] },
		local: isLSPSemanticTokensLegend,
		installed: undefined,
	},
	{
		symbol: 'isLSPSemanticTokensOptions',
		value: {
			workDoneProgress: false,
			legend: { tokenTypes: ['keyword'], tokenModifiers: [] },
			range: {},
			full: { delta: true },
		},
		local: isLSPSemanticTokensOptions,
		installed: undefined,
	},
	{
		symbol: 'isLSPSemanticTokens',
		value: { resultId: 'result', data: [0, 0, 5, 0, 0] },
		local: isLSPSemanticTokens,
		installed: SemanticTokens.is,
	},
	{
		symbol: 'isLSPDiagnosticOptions',
		value: { identifier: 'example', interFileDependencies: false, workspaceDiagnostics: false },
		local: isLSPDiagnosticOptions,
		installed: undefined,
	},
	{
		symbol: 'isLSPServerCapabilities',
		value: {
			positionEncoding: PositionEncodingKind.UTF16,
			textDocumentSync: TextDocumentSyncKind.Incremental,
			diagnosticProvider: {
				identifier: 'example',
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		local: isLSPServerCapabilities,
		installed: undefined,
	},
	{
		symbol: 'isLSPInitializeResult',
		value: {
			capabilities: { positionEncoding: PositionEncodingKind.UTF16 },
			serverInfo: { name: 'Example server', version: '3.18.0' },
		},
		local: isLSPInitializeResult,
		installed: undefined,
	},
]

/** Reads the protocol version declared by the parsed metaModel. */
export const CONFORMANCE_META_VERSION =
	typeof CONFORMANCE_MODEL.metaData.version === 'string'
		? CONFORMANCE_MODEL.metaData.version
		: undefined

/** Reads the installed protocol release from its manifest. */
export const CONFORMANCE_INSTALLED_VERSION = readManifestMember(PROTOCOL_MANIFEST_PATH, 'version')

/** Reads the installed protocol release recorded by the workspace lockfile. */
export const CONFORMANCE_LOCK_VERSION = readLockVersion(WORKSPACE_LOCK_PATH)

/** Reads the workspace's declared protocol development range. */
export const CONFORMANCE_DECLARED_RANGE = readDeclaredDependency(
	WORKSPACE_MANIFEST_PATH,
	'devDependencies',
	'vscode-languageserver-protocol',
)

/** Reads the first forbidden runtime dependency from the workspace manifest. */
export const CONFORMANCE_FORBIDDEN_DEPENDENCY = readForbiddenDependency(WORKSPACE_MANIFEST_PATH)

/** Reads the first forbidden protocol-family import from published source. */
export const CONFORMANCE_FORBIDDEN_SOURCE = readForbiddenSource(WORKSPACE_PATH)

/** Reads the package name from a workspace manifest. */
export function readLSPPackageName(root: URL): string {
	const manifestPath = new URL('package.json', root)
	const contents: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
	if (
		typeof contents !== 'object' ||
		contents === null ||
		!('name' in contents) ||
		typeof contents.name !== 'string'
	) {
		throw new Error('package.json name must be a string')
	}
	return contents.name
}

/** Throws the listener fault used by the transport's error-channel proof. */
export function throwTransportListenerFault(): void {
	throw new Error('the chunk listener threw')
}

/** Lists every observable lifecycle state of an `LSPClient` instance. */
export const LSP_CLIENT_MATRIX_STATES = Object.freeze([
	'idle',
	'starting',
	'ready',
	'closed',
	'destroyed',
] as const)

/** Names an observable `LSPClient` lifecycle state in the matrix proof. */
export type LSPClientMatrixState = (typeof LSP_CLIENT_MATRIX_STATES)[number]

/** Lists every `LSPClient` operation or transport exit modeled as a matrix event. */
export const LSP_CLIENT_MATRIX_EVENTS = Object.freeze([
	'beginStart',
	'completeStart',
	'openPull',
	'openPush',
	'closeOpen',
	'closeMissing',
	'transportExit',
	'destroy',
] as const)

/** Names an `LSPClient` matrix event. */
export type LSPClientMatrixEvent = (typeof LSP_CLIENT_MATRIX_EVENTS)[number]

/** Maps domain concepts mentioned in `why` prose to the condition columns that must ground them. */
export const LSP_CLIENT_SPOKEN_RULES: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[/\b(?:idle|starting|ready|closed|destroyed)\b/iu, ['from']],
	[/\b(?:initialize|pull|push|didClose|shutdown|exit)\b/iu, ['event']],
])

function createMatrixClientFixture(
	fromState: LSPClientMatrixState,
	event: LSPClientMatrixEvent,
): {
	readonly transport: LSPFixtureTransport
	readonly client: LSPClient
} {
	const deferHandshake =
		fromState === 'starting' ||
		(event === 'beginStart' && (fromState === 'idle' || fromState === 'closed'))
	const transport = new LSPFixtureTransport({
		capabilities: {
			textDocumentSync: 1,
			...(event === 'openPull' || event === 'closeOpen'
				? {
						diagnosticProvider: {
							interFileDependencies: false,
							workspaceDiagnostics: false,
						},
					}
				: {}),
		},
		initialize: !deferHandshake,
		handler: (peer, message) => {
			if (isJSONRPCRequest(message) && message.method === LSP_METHODS.diagnostic) {
				peer.receive({
					jsonrpc: '2.0',
					id: message.id,
					result: { kind: 'full', resultId: 'r1', items: [] },
				})
				return
			}
			if (event === 'openPush' && 'method' in message && message.method === LSP_METHODS.open) {
				peer.receive({
					jsonrpc: '2.0',
					method: LSP_METHODS.publish,
					params: { uri: 'file:///workspace/push.ts', diagnostics: [] },
				})
			}
		},
	})
	const client = new LSPClient({
		transport,
		workspace: 'file:///workspace',
		timeout: 1_000,
	})
	return { transport, client }
}

function readObservedClientState(
	client: LSPClient,
	inFlightStart: Promise<void> | undefined,
	startSettled: boolean,
	exitsCount: number,
	everClosed: boolean,
): LSPClientMatrixState {
	if (client.emitter.destroyed) return 'destroyed'
	if (client.capabilities !== undefined) return 'ready'
	if (inFlightStart !== undefined && !startSettled && exitsCount === 0) return 'starting'
	if (exitsCount > 0 || everClosed) return 'closed'
	return 'idle'
}

/** Runs one real `LSPClient` transition scenario and records its observed outcome. */
export async function runLSPClientTransitionCase(
	fromState: LSPClientMatrixState,
	event: LSPClientMatrixEvent,
): Promise<MatrixCase> {
	const { transport, client } = createMatrixClientFixture(fromState, event)
	const recorders = createRecorders<LSPClientEventMap, keyof LSPClientEventMap>(client.emitter, [
		'notification',
		'exit',
		'error',
	])
	const pending = new LSPObservation<Promise<void> | undefined>(undefined)
	const startSettled = new LSPObservation(false)

	if (fromState === 'starting') {
		const started = client.start()
		started.then(
			() => {
				startSettled.value = true
			},
			() => {
				startSettled.value = true
			},
		)
		pending.value = started
		await waitForCondition(
			'initialize request in flight',
			() => transport.request(LSP_METHODS.initialize) !== undefined,
			{ budget: 1_000 },
		)
	} else if (fromState === 'ready') {
		await client.start()
		if (event === 'closeOpen') {
			await client.open(
				{
					uri: 'file:///workspace/open.ts',
					languageId: 'typescript',
					version: 1,
					text: 'const x = 1',
				},
				{ signal: AbortSignal.timeout(1_000) },
			)
		}
	} else if (fromState === 'closed') {
		transport.exit({ code: 1, signal: null })
	} else if (fromState === 'destroyed') {
		await client.destroy()
	}

	recorders.exit.clear()
	recorders.error.clear()
	recorders.notification.clear()

	const startsBefore = transport.starts
	const outcome = await executeClientEvent(
		client,
		transport,
		event,
		fromState,
		pending,
		startSettled,
		startsBefore,
	)

	const to = readObservedClientState(
		client,
		pending.value,
		startSettled.value,
		recorders.exit.count,
		fromState === 'closed',
	)
	const capabilities = client.capabilities === undefined ? 'absent' : 'present'
	const emits = recorders.exit.count > 0 ? 'exit' : 'none'

	if (!client.emitter.destroyed) await client.destroy()
	await pending.value?.catch(() => undefined)

	return {
		label: `${fromState}/${event}`,
		subject: { from: fromState, event },
		observed: { to, outcome, capabilities, emits },
	}
}

async function executeClientEvent(
	client: LSPClient,
	transport: LSPFixtureTransport,
	event: LSPClientMatrixEvent,
	fromState: LSPClientMatrixState,
	pending: LSPObservation<Promise<void> | undefined>,
	startSettled: LSPObservation<boolean>,
	startsBefore: number,
): Promise<string> {
	switch (event) {
		case 'beginStart': {
			if (fromState === 'starting') {
				const shared = client.start()
				return shared === pending.value ? 'shared' : 'unexpected-promise'
			}
			if (fromState === 'idle' || fromState === 'closed') {
				const started = client.start()
				started.then(
					() => {
						startSettled.value = true
					},
					() => {
						startSettled.value = true
					},
				)
				pending.value = started
				await waitForCondition(
					'initialize request in flight',
					() => transport.request(LSP_METHODS.initialize) !== undefined,
					{ budget: 1_000 },
				)
				return fromState === 'idle' ? 'starting' : 'restarting'
			}
			try {
				await client.start()
				return transport.starts === startsBefore ? 'noop' : 'unexpected-start'
			} catch (error: unknown) {
				if (isLSPError(error)) return error.code
				throw error
			}
		}
		case 'completeStart': {
			if (fromState !== 'starting') return 'ignored'
			const request = transport.request(LSP_METHODS.initialize)
			if (request === undefined) throw new Error('Expected pending initialize request')
			transport.receive({
				jsonrpc: '2.0',
				id: request.id,
				result: { capabilities: { textDocumentSync: 1 } },
			})
			await pending.value
			return 'started'
		}
		case 'openPull': {
			try {
				await client.open(
					{
						uri: 'file:///workspace/pull.ts',
						languageId: 'typescript',
						version: 1,
						text: 'const x = 1',
					},
					{ signal: AbortSignal.timeout(1_000) },
				)
				return 'diagnostics'
			} catch (error: unknown) {
				if (isLSPError(error)) return error.code
				throw error
			}
		}
		case 'openPush': {
			try {
				await client.open(
					{
						uri: 'file:///workspace/push.ts',
						languageId: 'typescript',
						version: 1,
						text: 'const x = 1',
					},
					{ signal: AbortSignal.timeout(1_000) },
				)
				return 'diagnostics'
			} catch (error: unknown) {
				if (isLSPError(error)) return error.code
				throw error
			}
		}
		case 'closeOpen': {
			try {
				await client.close('file:///workspace/open.ts')
				return 'released'
			} catch (error: unknown) {
				if (isLSPError(error)) return error.code
				throw error
			}
		}
		case 'closeMissing': {
			try {
				await client.close('file:///workspace/missing.ts')
				return 'unexpected-release'
			} catch (error: unknown) {
				if (isLSPError(error)) return error.code
				throw error
			}
		}
		case 'transportExit': {
			const destroyedBefore = client.emitter.destroyed
			transport.exit({ code: 1, signal: null })
			await pending.value?.catch(() => undefined)
			return destroyedBefore ? 'ignored' : 'exited'
		}
		case 'destroy': {
			await client.destroy()
			await pending.value?.catch(() => undefined)
			return 'destroyed'
		}
	}
}

/** Exercises every `(from, event)` pair on real `LSPClient` instances. */
export async function collectLSPClientTransitionCases(): Promise<readonly MatrixCase[]> {
	const results: MatrixCase[] = []
	for (const fromState of LSP_CLIENT_MATRIX_STATES) {
		for (const event of LSP_CLIENT_MATRIX_EVENTS) {
			results.push(await runLSPClientTransitionCase(fromState, event))
		}
	}
	return results
}

/** Owns the live `LSPClient` fixture driven by sequential `StateScenario` transitions. */
export interface LSPClientScenarioContext {
	readonly transport: LSPFixtureTransport
	readonly client: LSPClient
	readonly pending: LSPObservation<Promise<void> | undefined>
	readonly settled: LSPObservation<boolean>
	readonly exits: LSPObservation<number>
	readonly closed: LSPObservation<boolean>
}

/** Builds a fresh `LSPClient` scenario context for `executeScenarios`. */
export function createLSPClientScenarioContext(initialize = true): LSPClientScenarioContext {
	const transport = new LSPFixtureTransport({
		initialize,
		capabilities: {
			textDocumentSync: 1,
			diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
		},
		handler: (peer, message) => {
			if (isJSONRPCRequest(message) && message.method === LSP_METHODS.diagnostic) {
				peer.receive({
					jsonrpc: '2.0',
					id: message.id,
					result: { kind: 'full', resultId: 'r1', items: [] },
				})
			}
		},
	})
	const client = new LSPClient({
		transport,
		workspace: 'file:///workspace',
		timeout: 1_000,
	})
	const exits = new LSPObservation(0)
	client.emitter.on('exit', () => {
		exits.value += 1
	})
	return {
		transport,
		client,
		pending: new LSPObservation<Promise<void> | undefined>(undefined),
		settled: new LSPObservation(false),
		exits,
		closed: new LSPObservation(false),
	}
}

async function arrangeScenarioState(
	context: LSPClientScenarioContext,
	state: LSPClientMatrixState,
): Promise<void> {
	if (state === 'idle') return
	if (state === 'starting') {
		const started = context.client.start()
		started.then(
			() => {
				context.settled.value = true
			},
			() => {
				context.settled.value = true
			},
		)
		context.pending.value = started
		await waitForCondition(
			'initialize request sent',
			() => context.transport.request(LSP_METHODS.initialize) !== undefined,
			{ budget: 1_000 },
		)
		return
	}
	if (state === 'ready') {
		await context.client.start()
		await context.client.open(
			{
				uri: 'file:///workspace/open.ts',
				languageId: 'typescript',
				version: 1,
				text: 'const x = 1',
			},
			{ signal: AbortSignal.timeout(1_000) },
		)
		return
	}
	if (state === 'closed') {
		context.transport.exit({ code: 1, signal: null })
		context.exits.value = 0
		context.closed.value = true
		return
	}
	await context.client.destroy()
}

async function actScenarioEvent(
	context: LSPClientScenarioContext,
	event: LSPClientMatrixEvent,
): Promise<void> {
	context.exits.value = 0
	if (event === 'beginStart') {
		const started = context.client.start()
		started.then(
			() => {
				context.settled.value = true
			},
			() => {
				context.settled.value = true
			},
		)
		context.pending.value = started
		await waitForCondition(
			'initialize request sent',
			() => context.transport.request(LSP_METHODS.initialize) !== undefined,
			{ budget: 1_000 },
		).catch(() => undefined)
		return
	}
	if (event === 'completeStart') {
		const request = context.transport.request(LSP_METHODS.initialize)
		if (request !== undefined) {
			context.transport.receive({
				jsonrpc: '2.0',
				id: request.id,
				result: { capabilities: { textDocumentSync: 1 } },
			})
		}
		await context.pending.value?.catch(() => undefined)
		return
	}
	if (event === 'openPull') {
		await context.client
			.open(
				{
					uri: 'file:///workspace/pull.ts',
					languageId: 'typescript',
					version: 1,
					text: 'const y = 2',
				},
				{ signal: AbortSignal.timeout(1_000) },
			)
			.catch(() => undefined)
		return
	}
	if (event === 'closeOpen') {
		await context.client.close('file:///workspace/open.ts').catch(() => undefined)
		return
	}
	if (event === 'transportExit') {
		context.transport.exit({ code: 1, signal: null })
		await context.pending.value?.catch(() => undefined)
		return
	}
	if (event === 'destroy') {
		await context.client.destroy()
		await context.pending.value?.catch(() => undefined)
	}
}

async function assertScenarioState(
	context: LSPClientScenarioContext,
	expected: LSPClientMatrixState,
): Promise<void> {
	const actual = readObservedClientState(
		context.client,
		context.pending.value,
		context.settled.value,
		context.exits.value,
		context.closed.value,
	)
	if (actual !== expected) {
		throw new Error(`Expected LSPClient state ${expected} but observed ${actual}`)
	}
	if (!context.client.emitter.destroyed) await context.client.destroy()
	await context.pending.value?.catch(() => undefined)
	await waitForDelay(0)
}

/** Lists sequential statechart scenarios verifying representative LSPClient lifecycle paths. */
export const LSP_CLIENT_SCENARIOS: ReadonlyArray<
	StateScenario<LSPClientMatrixState, LSPClientMatrixEvent, LSPClientScenarioContext>
> = Object.freeze([
	{
		transition: {
			name: 'idle -> beginStart -> starting',
			from: 'idle',
			event: 'beginStart',
			to: 'starting',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'idle -> transportExit -> closed',
			from: 'idle',
			event: 'transportExit',
			to: 'closed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'idle -> destroy -> destroyed',
			from: 'idle',
			event: 'destroy',
			to: 'destroyed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'starting -> completeStart -> ready',
			from: 'starting',
			event: 'completeStart',
			to: 'ready',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'starting -> transportExit -> closed',
			from: 'starting',
			event: 'transportExit',
			to: 'closed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'starting -> destroy -> destroyed',
			from: 'starting',
			event: 'destroy',
			to: 'destroyed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'ready -> openPull -> ready',
			from: 'ready',
			event: 'openPull',
			to: 'ready',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'ready -> closeOpen -> ready',
			from: 'ready',
			event: 'closeOpen',
			to: 'ready',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'ready -> transportExit -> closed',
			from: 'ready',
			event: 'transportExit',
			to: 'closed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'ready -> destroy -> destroyed',
			from: 'ready',
			event: 'destroy',
			to: 'destroyed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'closed -> beginStart -> starting',
			from: 'closed',
			event: 'beginStart',
			to: 'starting',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'closed -> destroy -> destroyed',
			from: 'closed',
			event: 'destroy',
			to: 'destroyed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
	{
		transition: {
			name: 'destroyed -> beginStart -> destroyed',
			from: 'destroyed',
			event: 'beginStart',
			to: 'destroyed',
		},
		arrange: arrangeScenarioState,
		act: actScenarioEvent,
		assert: assertScenarioState,
	},
])

/** Describes one class of encoded token data the decoder matrix rules on. */
export interface LSPTokenInput {
	readonly name: string
	readonly data: readonly number[]
	readonly modifiers?: readonly string[]
}

/** Holds one representative of every token data class the decoder matrix names. */
export const LSP_TOKEN_INPUTS: readonly LSPTokenInput[] = Object.freeze([
	{ name: 'empty', data: [] },
	{ name: 'truncated', data: [0, 0, 5, 0] },
	{ name: 'overrun', data: [0, 0, 5, 0, 0, 0] },
	{ name: 'negative', data: [0, 0, 5, 0, 0, 0, -1, 5, 0, 0] },
	{ name: 'fractional', data: [0, 0.5, 5, 0, 0] },
	{ name: 'infinite', data: [0, 0, Infinity, 0, 0] },
	{ name: 'sparse', data: new Array<number>(5) },
	{ name: 'unsafe', data: [0, 1, Number.MAX_SAFE_INTEGER, 0, 0] },
	{ name: 'typeLast', data: [0, 0, 4, 2, 0] },
	{ name: 'typeOutside', data: [0, 0, 5, 3, 0] },
	{ name: 'modifierNone', data: [0, 0, 5, 0, 0] },
	{ name: 'modifierAll', data: [0, 0, 5, 1, 3] },
	{ name: 'modifierOutside', data: [0, 0, 5, 1, 4] },
	{ name: 'signOutside', data: [0, 0, 5, 1, 2 ** 31] },
	{
		name: 'signInside',
		data: [0, 0, 5, 1, 2 ** 31],
		modifiers: Array.from({ length: 32 }, (_, bit) => `bit${bit}`),
	},
	{ name: 'zeroLength', data: [0, 3, 0, 0, 0] },
	{ name: 'sameLine', data: [0, 4, 3, 0, 0, 0, 6, 2, 1, 0] },
	{ name: 'lineStep', data: [0, 4, 3, 0, 0, 2, 6, 2, 1, 0] },
	{ name: 'overlap', data: [0, 4, 9, 0, 0, 0, 1, 2, 1, 0] },
])

/** Maps each decoder refusal message to the name the decoder matrix gives it. */
export const LSP_TOKEN_REFUSALS: Readonly<Record<string, string>> = Object.freeze({
	'The LSP token data does not divide into five-integer tokens': 'length',
	'The LSP token data must contain non-negative integers': 'integer',
	'The LSP token position exceeds the safe integer range': 'position',
	'The LSP token type is outside the legend': 'type',
	'The LSP token modifiers are outside the legend': 'modifier',
})

/** Decodes one real token data class and records what the decoder matrix rules on. */
export function readLSPTokenCase(input: LSPTokenInput): MatrixCase {
	const subject = { data: input.name }
	const decoded = attempt(() =>
		readLSPTokens(input.data, {
			tokenTypes: LSP_TOKEN_LEGEND.tokenTypes,
			tokenModifiers: input.modifiers ?? LSP_TOKEN_LEGEND.tokenModifiers,
		}),
	)
	if (!decoded.success) {
		const error = decoded.error
		if (!isLSPError(error)) throw error
		return {
			label: input.name,
			subject,
			observed: {
				decoded: error.code,
				refusal: LSP_TOKEN_REFUSALS[error.message] ?? error.message,
			},
		}
	}
	const last = decoded.value.at(-1)
	if (last === undefined)
		return { label: input.name, subject, observed: { decoded: 'empty', refusal: 'none' } }
	const { start, end } = last.range
	return {
		label: input.name,
		subject,
		observed: {
			decoded: 'tokens',
			refusal: 'none',
			span: `${start.line}:${start.character} to ${end.line}:${end.character}`,
			named: [last.type, ...last.modifiers].join(' '),
		},
	}
}

/** Lists the client phases a token request can meet. */
export const LSP_TOKEN_PHASES = Object.freeze([
	'idle',
	'starting',
	'ready',
	'closed',
	'destroyed',
] as const)

/** Lists whether the requested URI was opened by the client. */
export const LSP_TOKEN_DOCUMENTS = Object.freeze(['open', 'missing'] as const)

/** Maps each provider form a server can report to the `full` member it carries. */
export const LSP_TOKEN_PROVIDERS: Readonly<Record<string, LSPSemanticTokensOptions | undefined>> =
	Object.freeze({
		absent: undefined,
		unstated: { legend: LSP_TOKEN_LEGEND, range: true },
		disabled: { legend: LSP_TOKEN_LEGEND, full: false },
		full: { legend: LSP_TOKEN_LEGEND, full: true },
		delta: { legend: LSP_TOKEN_LEGEND, full: { delta: true } },
	})

/** Lists when the call's signal aborts. */
export const LSP_TOKEN_SIGNALS = Object.freeze(['live', 'aborted', 'aborting'] as const)

/** Lists what the peer or the caller makes of a token request after it is written. */
export const LSP_TOKEN_SETTLEMENTS = Object.freeze([
	'tokens',
	'null',
	'malformed',
	'undecodable',
	'error',
	'unwritten',
	'release',
	'destroy',
	'exit',
] as const)

/** Names what settles a token request in the request matrix. */
export type LSPTokenSettlement = (typeof LSP_TOKEN_SETTLEMENTS)[number]

/** Names one combination of the request matrix axes. */
export interface LSPTokenSubject {
	readonly phase: (typeof LSP_TOKEN_PHASES)[number]
	readonly document: (typeof LSP_TOKEN_DOCUMENTS)[number]
	readonly provider: string
	readonly signal: (typeof LSP_TOKEN_SIGNALS)[number]
	readonly result: LSPTokenSettlement
}

/** Lists every combination of the request matrix axes. */
export const LSP_TOKEN_SUBJECTS: readonly LSPTokenSubject[] = LSP_TOKEN_PHASES.flatMap((phase) =>
	LSP_TOKEN_DOCUMENTS.flatMap((document) =>
		Object.keys(LSP_TOKEN_PROVIDERS).flatMap((provider) =>
			LSP_TOKEN_SIGNALS.flatMap((signal) =>
				LSP_TOKEN_SETTLEMENTS.map((result) => ({ phase, document, provider, signal, result })),
			),
		),
	),
)

/** Settles one written token request the way the subject names. */
export async function settleLSPTokenRequest(
	client: LSPClient,
	transport: LSPFixtureTransport,
	uri: string,
	result: LSPTokenSettlement,
): Promise<void> {
	const id = transport.request(LSP_METHODS.tokens)?.id
	switch (result) {
		case 'release':
			await client.close(uri).catch(() => undefined)
			return
		case 'destroy':
			await client.destroy()
			return
		case 'exit':
			transport.exit({ code: 1, signal: null })
			return
		case 'unwritten':
			return
		case 'error':
			if (id !== undefined)
				transport.receive({ jsonrpc: '2.0', id, error: { code: -32803, message: 'Refused' } })
			return
		case 'null':
			if (id !== undefined) transport.receive({ jsonrpc: '2.0', id, result: null })
			return
		case 'malformed':
			if (id !== undefined) transport.receive({ jsonrpc: '2.0', id, result: { data: [-1] } })
			return
		case 'undecodable':
			if (id !== undefined)
				transport.receive({ jsonrpc: '2.0', id, result: { data: [0, 0, 1, 99, 0] } })
			return
		case 'tokens':
			if (id !== undefined)
				transport.receive({ jsonrpc: '2.0', id, result: { data: [0, 0, 1, 0, 0] } })
	}
}

/** Names a token outcome: the list it resolved with, or the code it rejected with. */
export function readLSPTokenAnswer(tokens: Promise<readonly LSPToken[]>): Promise<string> {
	return tokens.then(
		(value) => (value.length === 0 ? 'empty' : 'tokens'),
		(error: unknown) => {
			if (isLSPError(error)) return error.code
			throw error
		},
	)
}

/** Drives one real `LSPClient` token request and records its answer and its wire traffic. */
export async function runLSPTokenCase(subject: LSPTokenSubject): Promise<MatrixCase> {
	const { phase, document, provider, signal, result } = subject
	const semanticTokensProvider = LSP_TOKEN_PROVIDERS[provider]
	const transport = new LSPFixtureTransport({
		capabilities: {
			textDocumentSync: 1,
			...(semanticTokensProvider === undefined ? {} : { semanticTokensProvider }),
		},
		initialize: phase !== 'starting',
		handler: answerFixtureOpen,
		...(result === 'unwritten' ? { send: { method: LSP_METHODS.tokens, fault: 'false' } } : {}),
	})
	const client = new LSPClient({ transport, workspace: 'file:///workspace', timeout: 1_000 })
	const uri = 'file:///workspace/open.ts'
	const live = new AbortController()
	const starting = phase === 'idle' ? undefined : client.start()
	starting?.catch(() => {})
	if (phase !== 'idle' && phase !== 'starting') {
		await starting
		await client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: live.signal },
		)
	}
	if (phase === 'closed') transport.exit({ code: 1, signal: null })
	if (phase === 'destroyed') await client.destroy()

	const controller = new AbortController()
	if (signal === 'aborted') controller.abort('stop')
	const asked = document === 'open' ? uri : 'file:///workspace/missing.ts'
	const answer = readLSPTokenAnswer(client.tokens(asked, { signal: controller.signal }))
	if (signal === 'aborting') controller.abort('stop')
	await settleLSPTokenRequest(client, transport, uri, result)
	const observed = {
		answer: await answer,
		wire: transport.operations.includes(LSP_METHODS.cancel)
			? 'cancel'
			: transport.operations.includes(LSP_METHODS.tokens)
				? 'request'
				: 'none',
	}
	await client.destroy()
	await starting?.catch(() => undefined)
	return { label: Object.values(subject).join('/'), subject: { ...subject }, observed }
}

/** Runs every combination of the request matrix axes on its own real `LSPClient`. */
export function collectLSPTokenCases(): Promise<readonly MatrixCase[]> {
	return Promise.all(LSP_TOKEN_SUBJECTS.map(runLSPTokenCase))
}

/** Lists what ends a request before its reply arrives, a request the client never sent included. */
export const LSP_REPLY_REQUESTS = Object.freeze([
	'live',
	'aborted',
	'released',
	'expired',
	'drained',
	'unknown',
] as const)

/** Lists whether the reply under test is the first for its id or a repeated one. */
export const LSP_REPLY_TURNS = Object.freeze(['first', 'repeated'] as const)

/** Lists what a reply carries. */
export const LSP_REPLY_FORMS = Object.freeze(['result', 'error'] as const)

/** Names one combination of the late reply matrix axes. */
export interface LSPReplySubject {
	readonly request: (typeof LSP_REPLY_REQUESTS)[number]
	readonly turn: (typeof LSP_REPLY_TURNS)[number]
	readonly reply: (typeof LSP_REPLY_FORMS)[number]
}

/** Lists every combination of the late reply matrix axes. */
export const LSP_REPLY_SUBJECTS: readonly LSPReplySubject[] = LSP_REPLY_REQUESTS.flatMap(
	(request) =>
		LSP_REPLY_TURNS.flatMap((turn) => LSP_REPLY_FORMS.map((reply) => ({ request, turn, reply }))),
)

/** Drives one real `LSPClient` request to its end, replies to it, and records what the last reply reports. */
export async function runLSPReplyCase(subject: LSPReplySubject): Promise<MatrixCase> {
	const { request, turn, reply } = subject
	const transport = new LSPFixtureTransport({
		capabilities: {
			textDocumentSync: 1,
			semanticTokensProvider: { legend: LSP_TOKEN_LEGEND, full: true },
		},
		initialize: request !== 'expired',
		shutdown: request !== 'drained',
		handler: answerFixtureOpen,
	})
	const teardown = new AbortController()
	const client = new LSPClient({
		transport,
		workspace: 'file:///workspace',
		timeout: 50,
		signal: teardown.signal,
	})
	const report = new LSPObservation('none')
	client.emitter.on('error', (error) => {
		report.value = isLSPError(error) ? error.code : 'unexpected'
	})
	const started = await client.start().then(
		() => true,
		() => false,
	)
	const uri = 'file:///workspace/open.ts'
	const controller = new AbortController()
	const answer = new LSPObservation<Promise<string> | undefined>(undefined)
	if (started) {
		await client.open(
			{ uri, languageId: 'typescript', version: 1, text: '' },
			{ signal: controller.signal },
		)
		answer.value = readLSPTokenAnswer(client.tokens(uri, { signal: controller.signal }))
	}
	if (request === 'aborted') controller.abort('stop')
	if (request === 'released') await client.close(uri)
	if (request === 'drained') teardown.abort('stop')

	const sent = transport.request(started ? LSP_METHODS.tokens : LSP_METHODS.initialize)
	const id = request === 'unknown' ? 9_999 : requireValue(sent).id
	const message: JSONRPCResponse =
		reply === 'result'
			? { jsonrpc: '2.0', id, result: null }
			: { jsonrpc: '2.0', id, error: { code: LSP_REQUEST_CANCELLED, message: 'Cancelled' } }
	if (turn === 'repeated') transport.receive(message)
	report.value = 'none'
	transport.receive(message)
	const observed = { report: report.value }
	await client.destroy()
	await answer.value
	return { label: Object.values(subject).join('/'), subject: { ...subject }, observed }
}

/** Runs every combination of the late reply matrix axes on its own real `LSPClient`. */
export function collectLSPReplyCases(): Promise<readonly MatrixCase[]> {
	return Promise.all(LSP_REPLY_SUBJECTS.map(runLSPReplyCase))
}

/** Maps domain concepts in the token tables' `why` prose to the columns that must ground them. */
export const LSP_TOKEN_SPOKEN_RULES: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[/\bsignal\b/iu, ['signal']],
	[/\bready\b/iu, ['phase']],
	[/\bprovider\b/iu, ['provider']],
	[/\bopened\b/iu, ['document']],
	[/\b(?:modifier|type index|length)\b/iu, ['data', 'result']],
])

/** Holds the package root directory path anchored from `tests/setupServer.ts`. */
export const PACKAGE_ROOT: string = fileURLToPath(WORKSPACE_ROOT)

/** Holds the TLA-ts fixtures directory path under `tests/fixtures/tla`. */
export const TLA_DIRECTORY: string = fileURLToPath(new URL('tests/fixtures/tla', WORKSPACE_ROOT))

/** Declares the bounded TLA-ts concurrency models verified by `tests/tree.test.ts`. */
export const TLA_CASES: readonly TLACase[] = Object.freeze([
	{
		name: 'lspClientLifecycle',
		subjects: ['src/core/LSPClient.ts'],
		deadlock: false,
		invariants: [
			'noLeakedTransportAfterDestroy',
			'noStaleCloseCorruptsNewSession',
			'noInitializeAfterSuperseded',
			'noPendingAfterDestroy',
			'noTokensAfterRelease',
			'noTokensAfterRetire',
			'noStaleResponseSettlesTokens',
		],
		states: 200,
		controls: [
			{
				target: 'noLeakedTransportAfterDestroy',
				from: "\t\tstate.inflightFirst = false\n\t\tstate.transportOpen = true\n\t\tif (state.phase === 'destroyed') {\n\t\t\tstate.transportOpen = false\n\t\t\treturn\n\t\t}",
				to: "\t\tstate.inflightFirst = false\n\t\tstate.transportOpen = true\n\t\tif (state.phase === 'destroyed') {\n\t\t\treturn\n\t\t}",
			},
			{
				target: 'noStaleCloseCorruptsNewSession',
				from: "\tif (state.closingGen !== state.sessionGen) {\n\t\tstate.closingGen = 'none'\n\t\treturn\n\t}\n\tstate.lastClose",
				to: '\tstate.lastClose',
			},
			{
				target: 'noInitializeAfterSuperseded',
				from: "\t\tif (state.phase !== 'starting' || state.gen !== 'first') return",
				to: "\t\tif (state.phase !== 'starting') return",
			},
			{
				target: 'noPendingAfterDestroy',
				from: "\tstate.phase = 'destroyed'\n\tstate.transportOpen = false\n\tstate.pending = false",
				to: "\tstate.phase = 'destroyed'\n\tstate.transportOpen = false",
			},
			{
				target: 'noTokensAfterRelease',
				from: "\tstate.closingGen = 'none'\n\tstate.tokensGen = 'none'\n",
				to: "\tstate.closingGen = 'none'\n",
			},
			{
				target: 'noTokensAfterRetire',
				from: "\tstate.phase = 'closed'\n\tstate.transportOpen = false\n\tstate.pending = false\n\tstate.tokensGen = 'none'\n",
				to: "\tstate.phase = 'closed'\n\tstate.transportOpen = false\n\tstate.pending = false\n",
			},
			{
				target: 'noStaleResponseSettlesTokens',
				from: '\tif (state.tokensGen !== target) return\n',
				to: '',
			},
		],
	},
	{
		name: 'lspStdioTransport',
		subjects: ['src/server/transports/LSPStdioTransport.ts'],
		deadlock: false,
		invariants: [
			'singleExitPerGeneration',
			'noStartWhileOwnedOrClosing',
			'noExitRetireDuringClose',
			'noStaleEventAfterRetire',
		],
		states: 64,
		controls: [
			{
				target: 'singleExitPerGeneration',
				from: "\tif (state.gen === 'first') {\n\t\tstate.exitFirst = state.exitFirst === 0 ? 1 : 2\n\t\tstate.gen = 'second'\n\t\treturn\n\t}",
				to: "\tif (state.gen === 'first') {\n\t\tstate.exitFirst = state.exitFirst === 0 ? 1 : 2\n\t\treturn\n\t}",
			},
			{
				target: 'noStartWhileOwnedOrClosing',
				from: '\tif (state.owned || state.closing) return\n\tstate.lastStart',
				to: '\tstate.lastStart',
			},
			{
				target: 'noExitRetireDuringClose',
				from: '\tif (!state.owned || state.closing) return\n\tif (target !== state.gen) return',
				to: '\tif (!state.owned) return\n\tif (target !== state.gen) return',
			},
			{
				target: 'noStaleEventAfterRetire',
				from: '\tif (!state.owned || target !== state.gen) return\n\tstate.lastEvent',
				to: '\tif (target !== state.gen) return\n\tstate.lastEvent',
			},
		],
	},
])
