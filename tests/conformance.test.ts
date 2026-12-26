import * as core from '@src/core'
import * as jsonrpc from '@orkestrel/jsonrpc'
import { LSP_ENCODINGS, LSP_METHODS } from '@src/core'
import {
	collectStructureFamily,
	CONFORMANCE_DECLARED_RANGE,
	CONFORMANCE_ENUMERATIONS,
	CONFORMANCE_FORBIDDEN_DEPENDENCY,
	CONFORMANCE_FORBIDDEN_SOURCE,
	CONFORMANCE_GUARDS,
	CONFORMANCE_INSTALLED_VERSION,
	CONFORMANCE_LOCK_VERSION,
	CONFORMANCE_META_VERSION,
	CONFORMANCE_METHODS,
	CONFORMANCE_MODEL,
	CONFORMANCE_NUMERALS,
	CONFORMANCE_OMISSIONS,
	CONFORMANCE_STRUCTURES,
	CONFORMANCE_VALUES,
	META_MODEL_DIGEST,
	META_MODEL_PATH,
	META_MODEL_VERSION,
	PROTOCOL_DECLARED_RANGE,
	PROTOCOL_RELEASE_LINE,
	readConformanceDrift,
	readFileDigest,
	scanStructureClosure,
} from './setupServer.js'
import { describe, expect, it } from 'vitest'

describe('LSP method conformance', () => {
	it('covers the exact LSP_METHODS symbol set', () => {
		expect(new Set(CONFORMANCE_METHODS.map((row) => row.symbol))).toStrictEqual(
			new Set(Object.keys(LSP_METHODS).map((key) => `LSP_METHODS.${key}`)),
		)
	})

	it.each(CONFORMANCE_METHODS)('`$symbol` matches the metaModel method', (row) => {
		expect(readConformanceDrift(row.symbol, row.local, 'metaModel', row.model)).toBeUndefined()
	})

	it.each(CONFORMANCE_METHODS)('`$symbol` matches the metaModel direction', (row) => {
		expect(
			readConformanceDrift(row.symbol, row.expected, 'metaModel messageDirection', row.direction),
		).toBeUndefined()
	})

	it.each(CONFORMANCE_METHODS.filter((row) => row.installed !== undefined))(
		'`$symbol` matches the installed method namespace',
		(row) => {
			expect(
				readConformanceDrift(row.symbol, row.model, 'installed', row.installed),
			).toBeUndefined()
		},
	)
})

describe('LSP numeral conformance', () => {
	it('covers every negative numeral the core barrel exports or imports from @orkestrel/jsonrpc', () => {
		expect(new Set(CONFORMANCE_NUMERALS.map((row) => row.symbol))).toStrictEqual(
			new Set(
				[...Object.entries(core), ...Object.entries(jsonrpc)]
					.filter(([, value]) => typeof value === 'number' && value < 0)
					.map(([name]) => name),
			),
		)
	})

	it.each(CONFORMANCE_NUMERALS)('`$symbol` matches the installed namespace', (row) => {
		expect(readConformanceDrift(row.symbol, row.local, 'installed', row.installed)).toBeUndefined()
	})

	it.each(CONFORMANCE_NUMERALS)('`$symbol` matches the metaModel enumeration', (row) => {
		expect(readConformanceDrift(row.symbol, row.local, 'metaModel', row.model)).toBeUndefined()
	})
})

describe('LSP value conformance', () => {
	it('covers the declared LSP_ENCODINGS symbols without claiming string-enumeration closure', () => {
		expect(
			new Set(
				CONFORMANCE_VALUES.filter((row) => row.symbol.startsWith('LSP_ENCODINGS.')).map(
					(row) => row.symbol,
				),
			),
		).toStrictEqual(new Set(LSP_ENCODINGS.map((encoding) => `LSP_ENCODINGS.${encoding}`)))
	})

	it.each(CONFORMANCE_VALUES)('`$symbol` matches the installed namespace', (row) => {
		expect(readConformanceDrift(row.symbol, row.local, 'installed', row.installed)).toBeUndefined()
	})

	it.each(CONFORMANCE_VALUES)('`$symbol` matches the metaModel enumeration', (row) => {
		expect(readConformanceDrift(row.symbol, row.local, 'metaModel', row.model)).toBeUndefined()
	})
})

describe('LSP enumeration conformance', () => {
	it('covers every protocol list the core barrel exports', () => {
		expect(new Set(CONFORMANCE_ENUMERATIONS.map((row) => row.symbol))).toStrictEqual(
			new Set(
				Object.entries(core)
					.filter(([name, value]) => Array.isArray(value) && name !== 'LSP_ERROR_CODES')
					.map(([name]) => name),
			),
		)
	})

	it.each(CONFORMANCE_ENUMERATIONS)(
		'`$symbol` lists every `$enumeration` value in metaModel order',
		(row) => {
			expect(row.model.length).toBeGreaterThan(0)
			expect(row.local).toStrictEqual(row.model)
		},
	)
})

describe('LSP structure conformance', () => {
	it('accounts for every member of every metaModel structure this package touches', () => {
		const touched = collectStructureFamily(CONFORMANCE_MODEL, [
			...CONFORMANCE_STRUCTURES.map((row) => row.structure),
			...CONFORMANCE_OMISSIONS.map((row) => row.structure),
		])
		expect(
			touched.flatMap((structure) =>
				scanStructureClosure(
					CONFORMANCE_MODEL,
					structure,
					CONFORMANCE_STRUCTURES.filter((row) => row.structure === structure).map(
						(row) => row.member,
					),
					CONFORMANCE_OMISSIONS.filter((row) => row.structure === structure).flatMap(
						(row) => row.members,
					),
				),
			),
		).toStrictEqual([])
	})

	it('covers exactly the projected structure members this package speaks', () => {
		expect(new Set(CONFORMANCE_STRUCTURES.map((row) => row.symbol))).toStrictEqual(
			new Set([
				'LSPInitializeParams.processId',
				'LSPInitializeParams.clientInfo',
				'LSPInitializeParams.rootUri',
				'LSPInitializeParams.capabilities',
				'LSPClientCapabilities.general',
				'LSPClientCapabilities.textDocument',
				'LSPClientCapabilities.general.positionEncodings',
				'LSPClientCapabilities.textDocument.synchronization',
				'LSPClientCapabilities.textDocument.publishDiagnostics',
				'LSPClientCapabilities.textDocument.diagnostic',
				'LSPClientCapabilities.textDocument.publishDiagnostics.relatedInformation',
				'LSPClientCapabilities.textDocument.publishDiagnostics.tagSupport',
				'LSPClientCapabilities.textDocument.publishDiagnostics.tagSupport.valueSet',
				'LSPClientCapabilities.textDocument.publishDiagnostics.codeDescriptionSupport',
				'LSPClientCapabilities.textDocument.diagnostic.relatedInformation',
				'LSPClientCapabilities.textDocument.diagnostic.tagSupport',
				'LSPClientCapabilities.textDocument.diagnostic.tagSupport.valueSet',
				'LSPClientCapabilities.textDocument.diagnostic.codeDescriptionSupport',
				'LSPClientCapabilities.textDocument.semanticTokens',
				'LSPClientCapabilities.textDocument.semanticTokens.requests',
				'LSPClientCapabilities.textDocument.semanticTokens.requests.full',
				'LSPClientCapabilities.textDocument.semanticTokens.requests.full.delta',
				'LSPClientCapabilities.textDocument.semanticTokens.tokenTypes',
				'LSPClientCapabilities.textDocument.semanticTokens.tokenModifiers',
				'LSPClientCapabilities.textDocument.semanticTokens.formats',
				'LSPClientCapabilities.textDocument.semanticTokens.overlappingTokenSupport',
				'LSPClientCapabilities.textDocument.semanticTokens.multilineTokenSupport',
				'LSPInitializeResult.capabilities',
				'LSPInitializeResult.serverInfo',
				'LSPIdentity.name (client)',
				'LSPIdentity.version (client)',
				'LSPIdentity.name (server)',
				'LSPIdentity.version (server)',
				'LSPServerCapabilities.positionEncoding',
				'LSPServerCapabilities.textDocumentSync',
				'LSPServerCapabilities.diagnosticProvider',
				'LSPServerCapabilities.semanticTokensProvider',
				'LSPSemanticTokensOptions.legend',
				'LSPSemanticTokensOptions.range',
				'LSPSemanticTokensOptions.full',
				'LSPSemanticTokensOptions.full.delta',
				'LSPSemanticTokensLegend.tokenTypes',
				'LSPSemanticTokensLegend.tokenModifiers',
				'LSP_METHODS.tokens.params.textDocument',
				'LSPSemanticTokens.resultId',
				'LSPSemanticTokens.data',
				'LSPTextDocumentSyncOptions.openClose',
				'LSPTextDocumentSyncOptions.change',
				'LSPDiagnosticOptions.identifier',
				'LSPDiagnosticOptions.interFileDependencies',
				'LSPDiagnosticOptions.workspaceDiagnostics',
				'LSP_METHODS.open.params.textDocument',
				'LSP_METHODS.close.params.textDocument',
				'LSPDocumentDiagnosticParams.textDocument',
				'LSPDocumentDiagnosticParams.identifier',
				'LSPDocumentDiagnosticParams.previousResultId',
				'LSPDocumentDiagnosticReport.full.kind',
				'LSPDocumentDiagnosticReport.full.resultId',
				'LSPDocumentDiagnosticReport.full.items',
				'LSPDocumentDiagnosticReport.unchanged.kind',
				'LSPDocumentDiagnosticReport.unchanged.resultId',
				'LSPPublishDiagnosticsParams.uri',
				'LSPPublishDiagnosticsParams.version',
				'LSPPublishDiagnosticsParams.diagnostics',
				'LSPPosition.line',
				'LSPPosition.character',
				'LSPRange.start',
				'LSPRange.end',
				'LSPLocation.uri',
				'LSPLocation.range',
				'LSPCodeDescription.href',
				'LSPDiagnosticRelated.location',
				'LSPDiagnosticRelated.message',
				'LSPDiagnostic.range',
				'LSPDiagnostic.severity',
				'LSPDiagnostic.code',
				'LSPDiagnostic.codeDescription',
				'LSPDiagnostic.source',
				'LSPDiagnostic.message',
				'LSPDiagnostic.tags',
				'LSPDiagnostic.relatedInformation',
				'LSPDiagnostic.data',
				'LSPTextDocumentIdentifier.uri',
				'LSPTextDocumentItem.uri',
				'LSPTextDocumentItem.languageId',
				'LSPTextDocumentItem.version',
				'LSPTextDocumentItem.text',
			]),
		)
	})

	it.each(CONFORMANCE_STRUCTURES)('`$symbol` exists in the named metaModel structure', (row) => {
		expect(
			readConformanceDrift(
				row.symbol,
				row.authority !== undefined,
				`${row.structure}.${row.member} present`,
				true,
			),
		).toBeUndefined()
	})

	it.each(CONFORMANCE_STRUCTURES)('`$symbol` matches metaModel requiredness', (row) => {
		expect(
			readConformanceDrift(row.symbol, row.optional, 'metaModel optional', row.authority?.optional),
		).toBeUndefined()
	})

	it.each(CONFORMANCE_STRUCTURES.filter((row) => row.base !== undefined))(
		'`$symbol` matches the metaModel base type',
		(row) => {
			expect(
				readConformanceDrift(row.symbol, row.base, 'metaModel base', row.authority?.base),
			).toBeUndefined()
		},
	)
})

describe('LSP guard conformance', () => {
	it('covers exactly the protocol guards the core barrel exports', () => {
		expect(new Set(CONFORMANCE_GUARDS.map((row) => row.symbol))).toStrictEqual(
			new Set(
				Object.keys(core).filter((name) => name.startsWith('isLSP') && name !== 'isLSPError'),
			),
		)
	})

	it.each(CONFORMANCE_GUARDS)('`$symbol` accepts an authority-shaped value', (row) => {
		expect(
			readConformanceDrift(row.symbol, row.local(row.value), 'metaModel shape', true),
		).toBeUndefined()
	})

	it.each(CONFORMANCE_GUARDS.filter((row) => row.installed !== undefined))(
		'`$symbol` matches the installed executable guard',
		(row) => {
			expect(
				readConformanceDrift(row.symbol, row.installed?.(row.value), 'installed guard', true),
			).toBeUndefined()
		},
	)
})

describe('LSP dependency conformance', () => {
	it('keeps the upstream protocol family out of published dependency fields', () => {
		expect(
			readConformanceDrift(
				'package.json dependencies',
				CONFORMANCE_FORBIDDEN_DEPENDENCY,
				'boundary',
				undefined,
			),
		).toBeUndefined()
	})

	it('keeps the upstream protocol family out of src imports', () => {
		expect(
			readConformanceDrift('src imports', CONFORMANCE_FORBIDDEN_SOURCE, 'boundary', undefined),
		).toBeUndefined()
	})
})

describe('LSP authority pins', () => {
	it('pins the metaModel raw-byte digest before parsing', () => {
		expect(
			readConformanceDrift(
				'metaModel bytes',
				readFileDigest(META_MODEL_PATH),
				'SHA-256',
				META_MODEL_DIGEST,
			),
		).toBeUndefined()
	})

	it('pins the metaModel protocol version', () => {
		expect(
			readConformanceDrift(
				'metaData.version',
				CONFORMANCE_META_VERSION,
				'metaModel',
				META_MODEL_VERSION,
			),
		).toBeUndefined()
	})

	it('pins the installed release to the 3.18 line', () => {
		expect(
			readConformanceDrift(
				'installed release',
				PROTOCOL_RELEASE_LINE.test(CONFORMANCE_INSTALLED_VERSION ?? ''),
				'release line 3.18.x',
				true,
			),
		).toBeUndefined()
	})

	it('pins the lockfile to the installed release', () => {
		expect(
			readConformanceDrift(
				'package-lock.json release',
				CONFORMANCE_LOCK_VERSION,
				'installed',
				CONFORMANCE_INSTALLED_VERSION,
			),
		).toBeUndefined()
	})

	it('pins the workspace declaration to the approved range', () => {
		expect(
			readConformanceDrift(
				'package.json range',
				CONFORMANCE_DECLARED_RANGE,
				'declared',
				PROTOCOL_DECLARED_RANGE,
			),
		).toBeUndefined()
	})
})
