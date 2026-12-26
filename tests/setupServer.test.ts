import type { JSONRPCMessage } from '@orkestrel/jsonrpc'
import { encodeLSPMessage, LSP_METHODS, LSP_TOKEN_TYPES } from '@src/core'
import { isRecord } from '@orkestrel/contract'
import { createScratch, destroyScratch } from '@orkestrel/test/server'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseSync } from 'vite'
import { describe, expect, it } from 'vitest'
import {
	collectLSPClientTransitionCases,
	collectPeerMessages,
	collectStructureFamily,
	CONFORMANCE_MODEL,
	createEnumerationRow,
	createHolderOptions,
	createLSPClientScenarioContext,
	createMethodRow,
	createNumeralRow,
	createOxlintOptions,
	createPeerOptions,
	createStructureRow,
	createTypeScriptOptions,
	createValueRow,
	formatConformanceDrift,
	formatConformanceValue,
	isInstalledDiagnostic,
	isSyntaxNode,
	LSP_TOKEN_SUBJECTS,
	META_MODEL_DIGEST,
	META_MODEL_PATH,
	PACKAGE_ROOT,
	readConformanceDrift,
	readDeclaredDependency,
	readEnumeration,
	readEnumerationValues,
	readFileDigest,
	readForbiddenDependency,
	readForbiddenImport,
	readForbiddenNode,
	readForbiddenSource,
	readLockVersion,
	readLSPPackageName,
	readLSPTokenAnswer,
	readLSPTokenCase,
	readManifestMember,
	readMetaModel,
	readMethod,
	readModelMember,
	readNodeSpecifier,
	readPeerNumber,
	readPeerPid,
	readPeerResult,
	readPeerShapes,
	readProtocolSpecifier,
	readStructure,
	runLSPClientTransitionCase,
	runLSPReplyCase,
	runLSPTokenCase,
	scanStructureClosure,
	throwTransportListenerFault,
	TLA_CASES,
	TLA_DIRECTORY,
	waitForReaped,
	WORKSPACE_MANIFEST_PATH,
	WORKSPACE_PATH,
} from './setupServer.js'
import { WORKSPACE_ROOT } from './setup.js'

const REPORTS: readonly JSONRPCMessage[] = [
	{ jsonrpc: '2.0', method: 'probe/report', params: { shape: 'holder' } },
	{ jsonrpc: '2.0', id: 1, result: { pid: 4242, grandchild: 4243, label: 'held' } },
]

describe('peer fixture helpers', () => {
	it('builds peer, holder, and oxlint stdio options', () => {
		const peer = createPeerOptions({ stubborn: true, directory: '/tmp', grace: 500 })
		const holder = createHolderOptions('/tmp/release', 200)
		const oxlint = createOxlintOptions('/tmp/ws', 300)
		const typescript = createTypeScriptOptions('/tmp/ts', 400)

		expect(peer.server.command).toContain('--stubborn')
		expect(peer.server.directory).toBe('/tmp')
		expect(peer.grace).toBe(500)
		expect(holder.server.command).toContain('/tmp/release')
		expect(holder.grace).toBe(200)
		expect(oxlint.server.command).toContain('--lsp')
		expect(oxlint.server.directory).toBe('/tmp/ws')
		expect(typescript.server.command.slice(-2)).toEqual(['--lsp', '--stdio'])
		expect(typescript.server.directory).toBe('/tmp/ts')
		expect(typescript.grace).toBe(400)
	})

	it('decodes framed peer messages across chunk boundaries', () => {
		const frame = encodeLSPMessage({ jsonrpc: '2.0', id: 1, result: { pid: 99 } })
		const mid = Math.floor(frame.length / 2)
		const messages = collectPeerMessages([frame.subarray(0, mid), frame.subarray(mid)])

		expect(messages).toEqual([{ jsonrpc: '2.0', id: 1, result: { pid: 99 } }])
	})

	it('reads result members, pid, and shapes from decoded peer messages', () => {
		expect(readPeerResult(REPORTS, 'label')).toBe('held')
		expect(readPeerResult(REPORTS, 'missing')).toBeUndefined()
		expect(readPeerNumber(REPORTS, 'pid')).toBe(4242)
		expect(readPeerPid(REPORTS)).toBe(4242)
		expect(readPeerShapes(REPORTS)).toEqual(['holder'])
	})

	it('refuses a member the peer never reported and one it reported off-shape', () => {
		expect(() => readPeerNumber(REPORTS, 'orphan')).toThrow('numeric orphan member')
		expect(() => readPeerNumber(REPORTS, 'label')).toThrow('numeric label member')
		expect(() => readPeerNumber([], 'pid')).toThrow('numeric pid member')
	})

	it('waits for an exited process identifier to be reaped', async () => {
		const child = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], {
			encoding: 'utf8',
		})
		const pid = Number(child.stdout)
		expect(Number.isInteger(pid) && pid > 0).toBe(true)
		await expect(waitForReaped(pid, 1_000)).resolves.toBeUndefined()
	})

	it('throws the transport listener fault when invoked', () => {
		expect(() => throwTransportListenerFault()).toThrow('the chunk listener threw')
	})
})

describe('conformance infrastructure', () => {
	it('loads the pinned metaModel mirror and verifies its digest', () => {
		expect(readFileDigest(META_MODEL_PATH)).toBe(META_MODEL_DIGEST)
		expect(readMetaModel(META_MODEL_PATH).metaData.version).toBe('3.18.0')
	})

	it('reads a method, enumeration, structure, and property hit and miss', () => {
		expect(readMethod(CONFORMANCE_MODEL, 'initialize')?.method).toBe('initialize')
		expect(readMethod(CONFORMANCE_MODEL, 'example/missing')).toBeUndefined()
		expect(readEnumeration(CONFORMANCE_MODEL, 'ErrorCodes', 'ParseError')).toBe(-32700)
		expect(readEnumeration(CONFORMANCE_MODEL, 'ErrorCodes', 'Missing')).toBeUndefined()
		expect(readStructure(CONFORMANCE_MODEL, 'Position')?.name).toBe('Position')
		expect(readStructure(CONFORMANCE_MODEL, 'Missing')).toBeUndefined()
		expect(readModelMember(CONFORMANCE_MODEL, 'Position', 'line')?.base).toBe('uinteger')
		expect(readModelMember(CONFORMANCE_MODEL, 'Position', 'column')).toBeUndefined()
	})

	it('builds conformance rows for methods, numerals, values, and structures', () => {
		expect(
			createMethodRow(
				'LSP_METHODS.initialize',
				LSP_METHODS.initialize,
				'initialize',
				'clientToServer',
				'initialize',
			),
		).toMatchObject({ symbol: 'LSP_METHODS.initialize', model: 'initialize' })
		expect(
			createNumeralRow('JSONRPC_PARSE_ERROR', -32700, 'ErrorCodes', 'ParseError', -32700),
		).toMatchObject({
			model: -32700,
		})
		expect(
			createValueRow('LSPTextDocumentSyncKind.Full', 1, 'TextDocumentSyncKind', 'Full', 1),
		).toMatchObject({ model: 1 })
		expect(
			createStructureRow('LSPPosition.line', 'Position', 'line', false, 'uinteger'),
		).toMatchObject({
			optional: false,
			base: 'uinteger',
		})
	})

	it('drifts when a metaModel enumeration gains, loses, or reorders a value', () => {
		const row = createEnumerationRow('LSP_TOKEN_TYPES', LSP_TOKEN_TYPES, 'SemanticTokenTypes')
		expect(row.local).toStrictEqual(row.model)
		expect(readEnumerationValues(CONFORMANCE_MODEL, 'Missing')).toStrictEqual([])

		const values = row.model.map((value) => ({ name: value, value }))
		for (const planted of [
			[...values, { name: 'planted', value: 'planted' }],
			values.slice(1),
			values.toReversed(),
		]) {
			const model = {
				...CONFORMANCE_MODEL,
				enumerations: CONFORMANCE_MODEL.enumerations.map((entry) =>
					isRecord(entry) && entry.name === 'SemanticTokenTypes'
						? { ...entry, values: planted }
						: entry,
				),
			}
			expect(readEnumerationValues(model, 'SemanticTokenTypes')).not.toStrictEqual([
				...LSP_TOKEN_TYPES,
			])
		}
	})

	it('reports an unrecorded, doubly recorded, or undeclared structure member', () => {
		expect(scanStructureClosure(CONFORMANCE_MODEL, 'Position', ['line', 'character'], [])).toEqual(
			[],
		)
		expect(scanStructureClosure(CONFORMANCE_MODEL, 'Position', ['line'], [])).toEqual([
			'Position.character is neither spoken nor recorded as omitted',
		])
		expect(
			scanStructureClosure(
				CONFORMANCE_MODEL,
				'Position',
				['line', 'character'],
				['line', 'column'],
			),
		).toEqual([
			'Position.line is both spoken and recorded as omitted',
			'Position.column is recorded as omitted and undeclared',
		])
	})

	it('collects a structure with every structure it extends or mixes in', () => {
		expect(
			collectStructureFamily(CONFORMANCE_MODEL, ['SemanticTokensRegistrationOptions']),
		).toEqual([
			'SemanticTokensRegistrationOptions',
			'TextDocumentRegistrationOptions',
			'SemanticTokensOptions',
			'StaticRegistrationOptions',
			'WorkDoneProgressOptions',
		])
	})

	it('reads workspace manifest, dependencies, lockfile version, and package name', () => {
		expect(readLSPPackageName(WORKSPACE_ROOT)).toBe('@orkestrel/lsp')
		expect(readManifestMember(WORKSPACE_MANIFEST_PATH, 'name')).toBe('@orkestrel/lsp')
		expect(
			readDeclaredDependency(WORKSPACE_MANIFEST_PATH, 'devDependencies', 'typescript'),
		).toBeDefined()
		expect(readLockVersion(resolve(WORKSPACE_PATH, 'package-lock.json'))).toBeDefined()
		expect(readForbiddenDependency(WORKSPACE_MANIFEST_PATH)).toBeUndefined()
		expect(readForbiddenSource(WORKSPACE_PATH)).toBeUndefined()
	})

	it('identifies protocol-family module specifiers and installed diagnostics', () => {
		expect(readProtocolSpecifier('vscode-jsonrpc')).toBe('vscode-jsonrpc')
		expect(readProtocolSpecifier('vscode-jsonrpc/lib/node/main')).toBe(
			'vscode-jsonrpc/lib/node/main',
		)
		expect(readProtocolSpecifier('@orkestrel/contract')).toBeUndefined()
		expect(
			isInstalledDiagnostic({
				range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
				message: 'err',
			}),
		).toBe(true)
		expect(isInstalledDiagnostic({})).toBe(false)
	})

	it('reports drift messages and formats non-JSON values', () => {
		expect(
			readConformanceDrift(
				'LSP_METHODS.initialize',
				'initialize/control',
				'metaModel',
				'initialize',
			),
		).toBe('LSP_METHODS.initialize drifted; metaModel=initialize')
		const property = readModelMember(CONFORMANCE_MODEL, 'Position', 'column')
		expect(formatConformanceDrift('LSPPosition.column', 'Position.column', property)).toBe(
			'LSPPosition.column drifted; Position.column=undefined',
		)
		expect(formatConformanceValue(9007199254740993n)).toBe('9007199254740993')
	})

	it('refuses a byte-perturbed mirror copy before parsing', async () => {
		const scratch = createScratch({ prefix: 'conformance-' })
		try {
			const text = readFileSync(META_MODEL_PATH, 'utf8')
			const path = scratch.write(
				'metaModel.json',
				`${text.startsWith('{') ? '[' : '{'}${text.slice(1)}`,
			)
			expect(() => readMetaModel(path, META_MODEL_DIGEST)).toThrow(
				`metaModel bytes drifted; SHA-256=${META_MODEL_DIGEST}`,
			)
		} finally {
			await destroyScratch(scratch)
		}
	})

	it('detects forbidden imports across all module declaration forms', () => {
		expect(readForbiddenImport("import { Message } from 'vscode-jsonrpc'\n")).toBe('vscode-jsonrpc')
		expect(readForbiddenImport("import type { Message } from 'vscode-jsonrpc'\n")).toBe(
			'vscode-jsonrpc',
		)
		expect(readForbiddenImport("import 'vscode-jsonrpc'\n")).toBe('vscode-jsonrpc')
		expect(readForbiddenImport("export { Message } from 'vscode-jsonrpc'\n")).toBe('vscode-jsonrpc')
		expect(readForbiddenImport("import rpc = require('vscode-jsonrpc')\n")).toBe('vscode-jsonrpc')
		expect(readForbiddenImport("const load = () => import('vscode-jsonrpc')\n")).toBe(
			'vscode-jsonrpc',
		)
		expect(readForbiddenImport("import { isRecord } from '@orkestrel/contract'\n")).toBeUndefined()
		expect(() => readForbiddenImport("import { from 'vscode-jsonrpc'\n", 'broken.ts')).toThrow(
			'The parser refused broken.ts:',
		)
	})

	it('reads a family specifier beneath a node carrying a parent back-link', () => {
		const program: Record<string, unknown> = { type: 'Program' }
		const statement = {
			type: 'ExpressionStatement',
			parent: program,
			expression: {
				type: 'ImportExpression',
				source: { type: 'Literal', value: 'vscode-jsonrpc' },
			},
		}
		program.body = [statement]
		expect(readForbiddenNode(program)).toBe('vscode-jsonrpc')
	})

	it('checks syntax nodes and reads specifiers from parsed declarations', () => {
		expect(isSyntaxNode({ type: 'ImportDeclaration' })).toBe(true)
		expect(isSyntaxNode(null)).toBe(false)
		const source = ["import { Message } from 'vscode-jsonrpc'", 'export const local = 1'].join('\n')
		expect(parseSync('source.ts', `${source}\n`).program.body.map(readNodeSpecifier)).toEqual([
			'vscode-jsonrpc',
			undefined,
		])
	})
})

describe('matrix verification helpers', () => {
	it('runs a single LSPClient transition case and records its observed outcome', async () => {
		const entry = await runLSPClientTransitionCase('idle', 'beginStart')

		expect(entry).toEqual({
			label: 'idle/beginStart',
			subject: { from: 'idle', event: 'beginStart' },
			observed: {
				to: 'starting',
				outcome: 'starting',
				capabilities: 'absent',
				emits: 'none',
			},
		})
	})

	it('collects all 40 LSPClient transition cases', async () => {
		const cases = await collectLSPClientTransitionCases()
		expect(cases).toHaveLength(40)
	})

	it('records what one token data class decodes to', () => {
		expect(readLSPTokenCase({ name: 'planted', data: [2, 3, 4, 1, 2] })).toEqual({
			label: 'planted',
			subject: { data: 'planted' },
			observed: {
				decoded: 'tokens',
				refusal: 'none',
				span: '2:3 to 2:7',
				named: 'variable readonly',
			},
		})
		expect(readLSPTokenCase({ name: 'planted', data: [2] }).observed).toEqual({
			decoded: 'protocol',
			refusal: 'length',
		})
	})

	it('records the answer and the wire traffic of one token request', async () => {
		expect(new Set(LSP_TOKEN_SUBJECTS.map((subject) => JSON.stringify(subject))).size).toBe(
			LSP_TOKEN_SUBJECTS.length,
		)
		const subject = {
			phase: 'ready',
			document: 'open',
			provider: 'full',
			signal: 'live',
			result: 'release',
		} as const
		await expect(runLSPTokenCase(subject)).resolves.toEqual({
			label: 'ready/open/full/live/release',
			subject,
			observed: { answer: 'closed', wire: 'cancel' },
		})
		await expect(readLSPTokenAnswer(Promise.resolve([]))).resolves.toBe('empty')
		await expect(readLSPTokenAnswer(Promise.reject(new Error('planted')))).rejects.toThrow(
			'planted',
		)
	})

	it('records what the last reply to one request reports', async () => {
		const subject = { request: 'aborted', turn: 'repeated', reply: 'error' } as const
		await expect(runLSPReplyCase(subject)).resolves.toEqual({
			label: 'aborted/repeated/error',
			subject,
			observed: { report: 'protocol' },
		})
	})

	it('creates a scenario context for StateScenario execution', async () => {
		const context = createLSPClientScenarioContext()
		expect(context.client.capabilities).toBeUndefined()
		expect(context.exits.value).toBe(0)
		await context.client.destroy()
	})
})

describe('TLA_CASES', () => {
	it('freezes TLA_CASES with one control per invariant and resolves existing fixture directories', () => {
		expect(Object.isFrozen(TLA_CASES)).toBe(true)
		expect(existsSync(PACKAGE_ROOT)).toBe(true)
		expect(existsSync(TLA_DIRECTORY)).toBe(true)
		expect(TLA_DIRECTORY.endsWith('tla')).toBe(true)
		expect(TLA_CASES.map((entry) => entry.name)).toStrictEqual([
			'lspClientLifecycle',
			'lspStdioTransport',
		])
		for (const entry of TLA_CASES) {
			expect(entry.controls.map((control) => control.target)).toStrictEqual([...entry.invariants])
		}
	})
})
