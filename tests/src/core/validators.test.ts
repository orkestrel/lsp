import {
	isLSPCodeDescription,
	isLSPDiagnostic,
	isLSPDiagnosticOptions,
	isLSPDiagnosticRelated,
	isLSPDiagnosticSeverity,
	isLSPDiagnosticTag,
	isLSPDocumentDiagnosticReport,
	isLSPError,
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
	LSP_TOKEN_MODIFIERS,
	LSP_TOKEN_TYPES,
	LSPError,
} from '@src/core'
import { describe, expect, it } from 'vitest'

import { LookalikeError, LSP_TOKEN_LEGEND, WireRange } from '../../setup.js'

describe('LSP wire guards', () => {
	it('accepts the diagnostic and initialization structures this client reads', () => {
		const position = { line: 0, character: 2 }
		const range = { start: position, end: { line: 0, character: 4 } }
		const location = { uri: 'file:///workspace/main.ts', range }
		const related = { location, message: 'Related declaration' }
		const diagnostic = {
			range,
			severity: 2,
			code: 'unused',
			codeDescription: { href: 'https://example.invalid/unused' },
			source: 'fixture',
			message: 'Unused declaration',
			tags: [1],
			relatedInformation: [related],
			data: { fixable: true },
		}

		expect(isLSPPosition(position)).toBe(true)
		expect(isLSPRange(range)).toBe(true)
		expect(isLSPLocation(location)).toBe(true)
		expect(isLSPCodeDescription(diagnostic.codeDescription)).toBe(true)
		expect(isLSPDiagnosticRelated(related)).toBe(true)
		expect(isLSPDiagnostic(diagnostic)).toBe(true)
		expect(
			isLSPPublishDiagnosticsParams({
				uri: 'file:///workspace/main.ts',
				version: 1,
				diagnostics: [diagnostic],
			}),
		).toBe(true)
		expect(
			isLSPDocumentDiagnosticReport({ kind: 'full', resultId: 'r1', items: [diagnostic] }),
		).toBe(true)
		expect(isLSPDocumentDiagnosticReport({ kind: 'unchanged', resultId: 'r1' })).toBe(true)
		expect(isLSPIdentity({ name: 'fixture', version: '1.0.0' })).toBe(true)
		expect(isLSPTextDocumentSyncOptions({ openClose: true, change: 1 })).toBe(true)
		expect(
			isLSPDiagnosticOptions({
				identifier: 'fixture',
				interFileDependencies: false,
				workspaceDiagnostics: false,
			}),
		).toBe(true)
		expect(
			isLSPServerCapabilities({
				positionEncoding: 'utf-16',
				textDocumentSync: { openClose: true, change: 1 },
				diagnosticProvider: {
					interFileDependencies: false,
					workspaceDiagnostics: false,
				},
				experimental: { fixture: true },
			}),
		).toBe(true)
		expect(
			isLSPInitializeResult({
				capabilities: { positionEncoding: 'utf-16' },
				serverInfo: { name: 'fixture' },
			}),
		).toBe(true)
	})

	it('returns false for hostile and wrong-typed wire values without throwing', () => {
		const revocable = Proxy.revocable({}, {})
		revocable.revoke()
		for (const value of [null, false, 4, 'diagnostic', [], revocable.proxy]) {
			expect(() => isLSPDiagnostic(value)).not.toThrow()
			expect(isLSPDiagnostic(value)).toBe(false)
			expect(() => isLSPPublishDiagnosticsParams(value)).not.toThrow()
			expect(isLSPPublishDiagnosticsParams(value)).toBe(false)
			expect(() => isLSPDocumentDiagnosticReport(value)).not.toThrow()
			expect(isLSPDocumentDiagnosticReport(value)).toBe(false)
			expect(() => isLSPInitializeResult(value)).not.toThrow()
			expect(isLSPInitializeResult(value)).toBe(false)
		}
		expect(
			isLSPDiagnostic({
				range: { start: { line: -1, character: 0 }, end: { line: 0, character: 0 } },
				message: 'Invalid range',
			}),
		).toBe(false)
		expect(isLSPPublishDiagnosticsParams({ uri: 1, diagnostics: 'not an array' })).toBe(false)
		expect(isLSPDocumentDiagnosticReport({ kind: 'unchanged', resultId: 1 })).toBe(false)
		expect(isLSPInitializeResult({ capabilities: { textDocumentSync: 4 } })).toBe(false)
	})

	it('recognizes branded package errors and refuses lookalikes', () => {
		const error = new LSPError('Invalid frame', {
			code: 'framing',
			context: { code: -32700 },
		})
		expect(isLSPError(error)).toBe(true)
		expect(error.code).toBe('framing')
		expect(error.context).toEqual({ code: -32700 })
		expect(isLSPError(new Error('Invalid frame'))).toBe(false)
		expect(isLSPError({ name: 'LSPError', code: 'framing' })).toBe(false)
		expect(isLSPError(null)).toBe(false)
		expect(isLSPError(new LookalikeError('Invalid frame'))).toBe(false)
		// The brand is installed non-configurable, so the code-membership vector redefines `code`,
		// which the constructor assigns as an ordinary writable data property.
		const miscoded = new LSPError('Invalid frame', { code: 'framing' })
		Object.defineProperty(miscoded, 'code', { value: 'invented' })
		expect(isLSPError(miscoded)).toBe(false)
	})
})

describe('LSP wire element and literal boundaries', () => {
	const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } }
	const diagnostic = { range, message: 'Unused declaration' }

	it('refuses a sparse element array and accepts its dense counterpart', () => {
		const sparseTags: unknown[] = new Array<unknown>(3)
		sparseTags[0] = 1
		sparseTags[2] = 2
		const sparseDiagnostics: unknown[] = new Array<unknown>(2)
		sparseDiagnostics[1] = diagnostic

		expect(isLSPDiagnostic({ ...diagnostic, tags: sparseTags })).toBe(false)
		expect(isLSPDiagnostic({ ...diagnostic, tags: [1, 2] })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, tags: [] })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, tags: 'error' })).toBe(false)
		const uri = 'file:///workspace/main.ts'
		expect(isLSPPublishDiagnosticsParams({ uri, diagnostics: sparseDiagnostics })).toBe(false)
		expect(isLSPPublishDiagnosticsParams({ uri, diagnostics: [diagnostic] })).toBe(true)
		expect(isLSPDocumentDiagnosticReport({ kind: 'full', items: sparseDiagnostics })).toBe(false)
		expect(isLSPDocumentDiagnosticReport({ kind: 'full', items: [diagnostic] })).toBe(true)
	})

	it('bounds every literal member set and keeps a present undefined optional', () => {
		expect(isLSPDiagnostic({ ...diagnostic, severity: 4 })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, severity: 5 })).toBe(false)
		expect(isLSPDiagnostic({ ...diagnostic, severity: 0 })).toBe(false)
		expect(isLSPDiagnostic({ ...diagnostic, severity: '1' })).toBe(false)
		expect(isLSPDiagnostic({ ...diagnostic, severity: undefined })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, tags: [2] })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, tags: [3] })).toBe(false)
		expect(isLSPDiagnostic({ ...diagnostic, tags: [undefined] })).toBe(false)
		expect(
			isLSPDiagnostic({ ...diagnostic, relatedInformation: [{ message: 'Missing location' }] }),
		).toBe(false)
		expect(isLSPTextDocumentSyncOptions({ change: 2 })).toBe(true)
		expect(isLSPTextDocumentSyncOptions({ change: 3 })).toBe(false)
		expect(isLSPTextDocumentSyncOptions({ change: undefined })).toBe(true)
		expect(isLSPServerCapabilities({ textDocumentSync: 0 })).toBe(true)
		expect(isLSPServerCapabilities({ textDocumentSync: 3 })).toBe(false)
		expect(isLSPServerCapabilities({ textDocumentSync: { openClose: true } })).toBe(true)
		expect(isLSPServerCapabilities({ textDocumentSync: { change: 3 } })).toBe(false)
		expect(isLSPServerCapabilities({ textDocumentSync: undefined })).toBe(true)
	})

	it('accepts either diagnostic code type and refuses a third', () => {
		expect(isLSPDiagnostic({ ...diagnostic, code: 'TS2304' })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, code: 2304 })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, code: true })).toBe(false)
	})

	it('refuses a prototype-carrying instance and accepts an unknown extra member', () => {
		expect(isLSPRange(new WireRange())).toBe(false)
		expect(isLSPRange({ ...new WireRange() })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, severity: 1, extra: { fixable: true } })).toBe(true)
		expect(isLSPDiagnostic({ ...diagnostic, tags: [1], extra: 'unknown member' })).toBe(true)
	})
})

describe('LSP semantic token guards', () => {
	it('accepts every vocabulary member and refuses a name outside it', () => {
		expect(LSP_TOKEN_TYPES.every(isLSPTokenType)).toBe(true)
		expect(LSP_TOKEN_MODIFIERS.every(isLSPTokenModifier)).toBe(true)
		for (const value of ['selfKeyword', 'Keyword', '', 0, null, undefined, ['keyword']]) {
			expect(isLSPTokenType(value)).toBe(false)
			expect(isLSPTokenModifier(value)).toBe(false)
		}
		expect(isLSPTokenType('readonly')).toBe(false)
		expect(isLSPTokenModifier('keyword')).toBe(false)
	})

	it('accepts a legend of server names and refuses a partial or mistyped one', () => {
		expect(isLSPSemanticTokensLegend(LSP_TOKEN_LEGEND)).toBe(true)
		expect(isLSPSemanticTokensLegend({ tokenTypes: [], tokenModifiers: [] })).toBe(true)
		expect(isLSPSemanticTokensLegend({ tokenTypes: ['keyword'] })).toBe(false)
		expect(isLSPSemanticTokensLegend({ tokenModifiers: ['readonly'] })).toBe(false)
		expect(isLSPSemanticTokensLegend({ tokenTypes: [1], tokenModifiers: [] })).toBe(false)
		expect(isLSPSemanticTokensLegend({ tokenTypes: new Array(1), tokenModifiers: [] })).toBe(false)
	})

	it('accepts each provider form the protocol declares and refuses the rest', () => {
		const legend = LSP_TOKEN_LEGEND
		for (const full of [undefined, true, false, {}, { delta: true }, { delta: undefined }])
			expect(isLSPSemanticTokensOptions({ legend, full })).toBe(true)
		for (const range of [undefined, true, false, {}])
			expect(isLSPSemanticTokensOptions({ legend, range })).toBe(true)
		for (const full of [null, 1, 'full', [], { delta: 'yes' }])
			expect(isLSPSemanticTokensOptions({ legend, full })).toBe(false)
		for (const range of [null, 1, 'range', []])
			expect(isLSPSemanticTokensOptions({ legend, range })).toBe(false)
		expect(isLSPSemanticTokensOptions({ full: true })).toBe(false)
	})

	it('refuses server capabilities carrying an invalid token provider', () => {
		const legend = LSP_TOKEN_LEGEND
		expect(isLSPServerCapabilities({ semanticTokensProvider: { legend, full: true } })).toBe(true)
		expect(isLSPServerCapabilities({ semanticTokensProvider: undefined })).toBe(true)
		expect(isLSPServerCapabilities({ semanticTokensProvider: true })).toBe(false)
		expect(isLSPServerCapabilities({ semanticTokensProvider: { full: true } })).toBe(false)
	})

	it('accepts an encoded result of non-negative integers alone', () => {
		expect(isLSPSemanticTokens({ data: [] })).toBe(true)
		expect(isLSPSemanticTokens({ resultId: 'result-a', data: [0, 0, 5, 0, 0] })).toBe(true)
		expect(isLSPSemanticTokens({ resultId: 1, data: [] })).toBe(false)
		expect(isLSPSemanticTokens({ resultId: 'result-a' })).toBe(false)
		for (const data of [[-1], [0.5], [NaN], ['0'], new Array(5), new Uint32Array(5), null])
			expect(isLSPSemanticTokens({ data })).toBe(false)
	})

	it('returns false for hostile values without throwing', () => {
		const revocable = Proxy.revocable({}, {})
		revocable.revoke()
		const guards = [
			isLSPDiagnosticSeverity,
			isLSPDiagnosticTag,
			isLSPTextDocumentSyncKind,
			isLSPTokenType,
			isLSPTokenModifier,
			isLSPSemanticTokensLegend,
			isLSPSemanticTokensOptions,
			isLSPSemanticTokens,
		]
		for (const value of [null, false, 'tokens', [], revocable.proxy, { data: revocable.proxy }]) {
			for (const guard of guards) {
				expect(() => guard(value)).not.toThrow()
				expect(guard(value)).toBe(false)
			}
		}
	})
})
