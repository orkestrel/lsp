import {
	createLSPClient,
	isLSPTokenModifier,
	isLSPTokenType,
	LSP_TOKEN_MODIFIERS,
	LSP_TOKEN_TYPES,
} from '@src/core'
import { LSPObservation } from './setup.js'
import { createLSPStdioTransport } from '@src/server'
import {
	appendMatrixConflict,
	collectMatrixOwed,
	dropMatrixRow,
	executeScenarios,
	filterMatrixDistinct,
	filterMatrixRows,
	parseMatrix,
	replaceMatrixObserved,
	replaceMatrixOutcome,
	replaceMatrixWhy,
	requireValue,
	scanMatrix,
	scanMatrixCases,
	scanMatrixConflicts,
	scanMatrixIdle,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { destroyScratch, createScratch, isRunning, readMatrix } from '@orkestrel/test/server'
import {
	collectLSPClientTransitionCases,
	collectLSPReplyCases,
	collectLSPTokenCases,
	createLSPClientScenarioContext,
	createTypeScriptOptions,
	LSP_CLIENT_MATRIX_EVENTS,
	LSP_CLIENT_MATRIX_STATES,
	LSP_CLIENT_SCENARIOS,
	LSP_CLIENT_SPOKEN_RULES,
	LSP_REPLY_FORMS,
	LSP_REPLY_REQUESTS,
	LSP_REPLY_SUBJECTS,
	LSP_REPLY_TURNS,
	LSP_TOKEN_DOCUMENTS,
	LSP_TOKEN_INPUTS,
	LSP_TOKEN_PHASES,
	LSP_TOKEN_PROVIDERS,
	LSP_TOKEN_REFUSALS,
	LSP_TOKEN_SETTLEMENTS,
	LSP_TOKEN_SIGNALS,
	LSP_TOKEN_SPOKEN_RULES,
	LSP_TOKEN_SUBJECTS,
	OXLINT_CODE,
	OXLINT_DOCUMENT,
	OXLINT_FILES,
	createOxlintOptions,
	readLSPTokenCase,
	TYPESCRIPT_DOCUMENT,
	TYPESCRIPT_FILES,
	waitForReaped,
} from './setupServer.js'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

describe('core client over the server stdio transport', () => {
	// Spawning an interpreter, loading the linter, linting a document, and tearing the session down
	// are four real host operations, so this budget is sized for a contended run rather than an
	// idle one.
	it('reads a real Oxlint diagnostic through the client and leaves no child behind', async () => {
		const scratch = createScratch({ prefix: 'lsp-oxlint-', files: OXLINT_FILES })
		const transport = createLSPStdioTransport(createOxlintOptions(scratch.path, 2_000))
		const client = createLSPClient({
			transport,
			workspace: pathToFileURL(scratch.path).href,
			timeout: 10_000,
		})
		expect(transport.pid).toBeUndefined()
		// The identifier is read while the generation is live, because retirement clears it and the
		// reaping wait below needs the number the host gave this child.
		const server = new LSPObservation<number | undefined>(undefined)
		try {
			await client.start()
			server.value = requireValue(
				transport.pid,
				'the transport reported no language-server identifier',
			)
			expect(isRunning(server.value)).toBe(true)
			expect(client.capabilities?.textDocumentSync).toStrictEqual({
				openClose: true,
				change: 1,
				save: { includeText: false },
			})
			expect(client.encoding).toBe('utf-16')
			const diagnostics = await client.open(
				{
					uri: pathToFileURL(join(scratch.path, 'main.js')).href,
					languageId: 'javascript',
					version: 1,
					text: OXLINT_DOCUMENT,
				},
				{ signal: AbortSignal.timeout(10_000) },
			)
			expect(diagnostics).toHaveLength(1)
			expect(diagnostics[0]?.code).toBe(OXLINT_CODE)
			expect(diagnostics[0]?.severity).toBe(1)
			expect(diagnostics[0]?.range).toStrictEqual({
				start: { line: 0, character: 0 },
				end: { line: 0, character: 8 },
			})
		} finally {
			// Teardown and reaping run whatever the assertions did, so a failed expectation reports
			// itself instead of leaving a language server behind for the next proof to meet.
			await client.destroy()
			await (server.value !== undefined ? waitForReaped(server.value) : Promise.resolve())
			await destroyScratch(scratch)
		}
		expect(transport.pid).toBeUndefined()
	}, 30_000)

	// The TypeScript server fits its legend and its diagnostic tags to the client's advertisement, so
	// an advertisement that names neither empties the legend and drops the `Deprecated` tag.
	it('reads real TypeScript semantic tokens and a deprecation tag through the client', async () => {
		const scratch = createScratch({ prefix: 'lsp-typescript-', files: TYPESCRIPT_FILES })
		const transport = createLSPStdioTransport(createTypeScriptOptions(scratch.path, 2_000))
		const client = createLSPClient({
			transport,
			workspace: pathToFileURL(scratch.path).href,
			timeout: 10_000,
		})
		const uri = pathToFileURL(join(scratch.path, 'main.ts')).href
		const lines = TYPESCRIPT_DOCUMENT.split('\n')
		try {
			await client.start()
			const legend = client.capabilities?.semanticTokensProvider?.legend
			expect(legend?.tokenTypes.length).toBeGreaterThan(0)
			expect(legend?.tokenTypes.every(isLSPTokenType)).toBe(true)
			expect(legend?.tokenModifiers.every(isLSPTokenModifier)).toBe(true)
			expect(legend?.tokenTypes.length).toBeLessThanOrEqual(LSP_TOKEN_TYPES.length)
			expect(legend?.tokenModifiers.length).toBeLessThanOrEqual(LSP_TOKEN_MODIFIERS.length)

			const signal = AbortSignal.timeout(10_000)
			const diagnostics = await client.open(
				{ uri, languageId: 'typescript', version: 1, text: TYPESCRIPT_DOCUMENT },
				{ signal },
			)
			expect(diagnostics.flatMap((diagnostic) => diagnostic.tags ?? [])).toContain(2)

			const tokens = await client.tokens(uri, { signal })
			expect(
				tokens.map(({ range, type, modifiers }) =>
					[
						lines[range.start.line]?.slice(range.start.character, range.end.character),
						type,
						...modifiers,
					].join(' '),
				),
			).toStrictEqual([
				'legacy function declaration',
				'value parameter declaration',
				'value parameter',
				'length property readonly defaultLibrary',
				'total variable declaration readonly',
				'legacy function',
			])
			await client.close(uri)
			await expect(client.tokens(uri, { signal })).rejects.toMatchObject({ code: 'protocol' })
		} finally {
			await client.destroy()
			await destroyScratch(scratch)
		}
	}, 30_000)
})

const MATRIX_DIRECTORY = fileURLToPath(new URL('./fixtures/matrices', import.meta.url))
const LSP_MATRIX = readMatrix(MATRIX_DIRECTORY, 'lsp')
const LIFECYCLE_MATRIX = filterMatrixRows(LSP_MATRIX, (row) => row.section === 'Client lifecycle')
const DECODER_MATRIX = filterMatrixRows(LSP_MATRIX, (row) => row.section === 'Token decoding')
const REQUEST_MATRIX = filterMatrixRows(LSP_MATRIX, (row) => row.section === 'Token request')
const REPLY_MATRIX = filterMatrixRows(LSP_MATRIX, (row) => row.section === 'Late reply')

describe('LSP client decision matrix', () => {
	it('passes structural and static conflict scans across ruled and today views', () => {
		expect(LIFECYCLE_MATRIX.rows).toHaveLength(40)
		expect(DECODER_MATRIX.rows).toHaveLength(LSP_TOKEN_INPUTS.length)
		expect(LSP_MATRIX.rows).toStrictEqual([
			...LIFECYCLE_MATRIX.rows,
			...DECODER_MATRIX.rows,
			...REQUEST_MATRIX.rows,
			...REPLY_MATRIX.rows,
		])
		expect(LSP_MATRIX.findings).toEqual([])
		expect(scanMatrix(LSP_MATRIX)).toEqual([])
		expect(scanMatrixConflicts(LSP_MATRIX.rows, 'ruled')).toEqual([])
		expect(scanMatrixConflicts(LSP_MATRIX.rows, 'today')).toEqual([])
		expect(collectMatrixOwed([LSP_MATRIX])).toEqual([])
	})

	it('proves state-event completeness, determinism, reachability, and zero sinks', () => {
		expect(
			scanMatrixTransitions(LIFECYCLE_MATRIX, {
				states: LSP_CLIENT_MATRIX_STATES,
				events: LSP_CLIENT_MATRIX_EVENTS,
				initial: ['idle'],
				terminal: ['destroyed'],
				time: 'ruled',
			}),
		).toEqual([])
		expect(
			scanMatrixTransitions(LIFECYCLE_MATRIX, {
				states: LSP_CLIENT_MATRIX_STATES,
				events: LSP_CLIENT_MATRIX_EVENTS,
				initial: ['idle'],
				terminal: ['destroyed'],
				time: 'today',
			}),
		).toEqual([])
	})

	it('covers every declared lifecycle state and event catalog value', () => {
		expect(scanMatrixUnlisted(LIFECYCLE_MATRIX, 'from', LSP_CLIENT_MATRIX_STATES)).toEqual([])
		expect(scanMatrixUnlisted(LIFECYCLE_MATRIX, 'event', LSP_CLIENT_MATRIX_EVENTS)).toEqual([])
	})

	it('matches real LSPClient executions with zero silent or idle rows', async () => {
		const cases = filterMatrixDistinct(await collectLSPClientTransitionCases())
		const subjects = cases.map((entry) => entry.subject)

		expect(cases).toHaveLength(40)
		expect(scanMatrixCases(LIFECYCLE_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixCases(LIFECYCLE_MATRIX, cases, 'ruled')).toEqual([])
		expect(scanMatrixSilent(LIFECYCLE_MATRIX, subjects, 'to', 'today')).toEqual([])
		expect(scanMatrixSilent(LIFECYCLE_MATRIX, subjects, 'outcome', 'today')).toEqual([])
		expect(scanMatrixSilent(LIFECYCLE_MATRIX, subjects, 'capabilities', 'today')).toEqual([])
		expect(scanMatrixSilent(LIFECYCLE_MATRIX, subjects, 'emits', 'today')).toEqual([])
		expect(scanMatrixIdle(LIFECYCLE_MATRIX, subjects, 'today')).toEqual([])
		expect(scanMatrixIdle(LIFECYCLE_MATRIX, subjects, 'ruled')).toEqual([])
	})

	it('grounds every prose rationale concept in its checked condition columns', () => {
		expect(scanMatrixSpoken(LIFECYCLE_MATRIX, LSP_CLIENT_SPOKEN_RULES)).toEqual([])
	})

	it('executes sequential statechart scenarios against real LSPClient instances', async () => {
		await expect(
			executeScenarios(LSP_CLIENT_SCENARIOS, (scenario) =>
				createLSPClientScenarioContext(
					scenario.transition.from !== 'starting' && scenario.transition.event !== 'beginStart',
				),
			),
		).resolves.toBeUndefined()
	})
})

describe('LSP matrix planted-fault negative controls', () => {
	it('catches a dropped transition row through transition and case scanners', async () => {
		const mutated = dropMatrixRow(LIFECYCLE_MATRIX, 'lsp-1')
		const transitionFindings = scanMatrixTransitions(mutated, {
			states: LSP_CLIENT_MATRIX_STATES,
			events: LSP_CLIENT_MATRIX_EVENTS,
			initial: ['idle'],
			terminal: ['destroyed'],
			time: 'ruled',
		})
		const caseFindings = scanMatrixCases(mutated, await collectLSPClientTransitionCases(), 'today')

		expect(transitionFindings.some((finding) => finding.id === 'idle/beginStart')).toBe(true)
		expect(caseFindings.some((finding) => finding.rule === 'outcome')).toBe(true)
	})

	it('catches a planted conflicting outcome through scanMatrix', () => {
		const mutated = appendMatrixConflict(LIFECYCLE_MATRIX, 'lsp-1', 'outcome', 'closed', 'lsp-999')
		const findings = scanMatrix(mutated)

		expect(findings.some((finding) => finding.rule === 'conflict')).toBe(true)
	})

	it('catches an unlisted catalog value through scanMatrixUnlisted', () => {
		const findings = scanMatrixUnlisted(LIFECYCLE_MATRIX, 'event', [
			...LSP_CLIENT_MATRIX_EVENTS,
			'reconnect',
		])

		expect(findings.map((finding) => finding.id)).toEqual(['reconnect'])
	})

	it('catches an unreachable state through scanMatrixTransitions', () => {
		const findings = scanMatrixTransitions(LIFECYCLE_MATRIX, {
			states: [...LSP_CLIENT_MATRIX_STATES, 'orphaned'],
			events: LSP_CLIENT_MATRIX_EVENTS,
			initial: ['idle'],
			terminal: ['destroyed'],
			time: 'ruled',
		})

		expect(
			findings.some(
				(finding) =>
					finding.id === 'orphaned' && finding.detail === 'state is unreachable from initial',
			),
		).toBe(true)
	})

	it('catches a terminal-state exit through scanMatrixTransitions', () => {
		const mutated = replaceMatrixOutcome(LIFECYCLE_MATRIX, 'lsp-33', 'to', 'ready')
		const findings = scanMatrixTransitions(mutated, {
			states: LSP_CLIENT_MATRIX_STATES,
			events: LSP_CLIENT_MATRIX_EVENTS,
			initial: ['idle'],
			terminal: ['destroyed'],
			time: 'ruled',
		})

		expect(
			findings.some(
				(finding) =>
					finding.id === 'destroyed/beginStart' &&
					finding.detail.includes('terminal state transitions to ready'),
			),
		).toBe(true)
	})

	it('catches an ungrounded prose concept through scanMatrixSpoken', () => {
		const mutated = replaceMatrixWhy(
			LIFECYCLE_MATRIX,
			'lsp-1',
			'Sends notification without naming an event.',
		)
		const withRule = scanMatrixSpoken(mutated, [
			...LSP_CLIENT_SPOKEN_RULES,
			[/\bnotification\b/iu, ['capabilities']],
		])

		expect(withRule.some((finding) => finding.id === 'lsp-1' && finding.rule === 'condition')).toBe(
			true,
		)
	})

	it('catches diverged subject outcomes through scanMatrixCases', async () => {
		const cases = await collectLSPClientTransitionCases()
		const target = cases.find((entry) => entry.label === 'ready/destroy')
		expect(target).toBeDefined()

		const diverged =
			target !== undefined ? replaceMatrixObserved(target, 'emits', 'exit') : undefined
		const findings =
			diverged !== undefined ? scanMatrixCases(LIFECYCLE_MATRIX, [diverged], 'today') : []

		expect(
			findings.some(
				(finding) =>
					finding.id === 'lsp-24' && finding.rule === 'outcome' && finding.detail.includes('emits'),
			),
		).toBe(true)
	})
})

describe('LSP token decoding matrix', () => {
	const cases = LSP_TOKEN_INPUTS.map(readLSPTokenCase)
	const subjects = cases.map((entry) => entry.subject)

	it('rules on every data class and every refusal the decoder makes', () => {
		expect(
			scanMatrixUnlisted(
				DECODER_MATRIX,
				'data',
				LSP_TOKEN_INPUTS.map((input) => input.name),
			),
		).toEqual([])
		expect(new Set(cases.map((entry) => entry.observed.refusal))).toStrictEqual(
			new Set(['none', ...Object.values(LSP_TOKEN_REFUSALS)]),
		)
	})

	it('matches the real decoder with zero silent or idle rows', () => {
		expect(scanMatrixCases(DECODER_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixSilent(DECODER_MATRIX, subjects, 'decoded', 'today')).toEqual([])
		expect(scanMatrixSilent(DECODER_MATRIX, subjects, 'refusal', 'today')).toEqual([])
		expect(scanMatrixIdle(DECODER_MATRIX, subjects, 'today')).toEqual([])
		expect(scanMatrixSpoken(DECODER_MATRIX, LSP_TOKEN_SPOKEN_RULES)).toEqual([])
	})

	it.each(DECODER_MATRIX.rows)('catches the loss of row $id', (row) => {
		const findings = scanMatrixCases(dropMatrixRow(DECODER_MATRIX, row.id), cases, 'today')

		expect(findings).toHaveLength(1)
		expect(findings[0]?.detail).toContain('no row matches')
	})

	it('catches an extra row and a changed outcome', () => {
		const extra = parseMatrix(
			'lsp',
			[
				'# Token decoding',
				'Which class is unknown?',
				'## Reading',
				'- One row.',
				'## Axes',
				'| column | part | from |',
				'| --- | --- | --- |',
				'| data | condition | planted |',
				'| decoded | outcome | planted |',
				'## Token decoding',
				'| id | data | decoded | why | state | today |',
				'| --- | --- | --- | --- | --- | --- |',
				'| lsp-999 | reversed | tokens | Names a class no input supplies. | holds | |',
			]
				.join('\n\n')
				.replaceAll('|\n\n|', '|\n|'),
		)
		expect(extra.rows).toHaveLength(1)
		const widened = { ...DECODER_MATRIX, rows: [...DECODER_MATRIX.rows, ...extra.rows] }
		expect(scanMatrixIdle(widened, subjects, 'today').map((finding) => finding.id)).toEqual([
			'lsp-999',
		])

		const changed = replaceMatrixOutcome(DECODER_MATRIX, 'lsp-58', 'span', '2:12 to 2:14')
		expect(scanMatrixCases(changed, cases, 'today').map((finding) => finding.id)).toEqual([
			'lsp-58',
		])
	})
})

describe('LSP late reply matrix', () => {
	it('matches a real client at every combination and catches each planted fault', async () => {
		const cases = await collectLSPReplyCases()
		const subjects = cases.map((entry) => entry.subject)

		expect(LSP_REPLY_SUBJECTS).toHaveLength(
			LSP_REPLY_REQUESTS.length * LSP_REPLY_TURNS.length * LSP_REPLY_FORMS.length,
		)
		expect(scanMatrixUnlisted(REPLY_MATRIX, 'request', LSP_REPLY_REQUESTS)).toEqual([])
		expect(scanMatrixCases(REPLY_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixSilent(REPLY_MATRIX, subjects, 'report', 'today')).toEqual([])
		expect(scanMatrixIdle(REPLY_MATRIX, subjects, 'today')).toEqual([])
		for (const row of REPLY_MATRIX.rows) {
			const dropped = scanMatrixCases(dropMatrixRow(REPLY_MATRIX, row.id), cases, 'today')
			expect(dropped.length).toBeGreaterThan(0)
			expect(dropped.every((finding) => finding.detail.includes('no row matches'))).toBe(true)
			const changed = replaceMatrixOutcome(REPLY_MATRIX, row.id, 'report', 'planted')
			const findings = scanMatrixCases(changed, cases, 'today')
			expect(findings.length).toBeGreaterThan(0)
			expect(findings.every((finding) => finding.id === row.id)).toBe(true)
		}
	})
})

describe('LSP token request matrix', () => {
	it('rules on every value of every request axis', () => {
		const axes = [
			['phase', LSP_TOKEN_PHASES],
			['document', LSP_TOKEN_DOCUMENTS],
			['provider', Object.keys(LSP_TOKEN_PROVIDERS)],
			['signal', LSP_TOKEN_SIGNALS],
			['result', LSP_TOKEN_SETTLEMENTS],
		] as const
		for (const [column, values] of axes) {
			const named = new Set(LSP_TOKEN_SUBJECTS.map((subject) => subject[column]))
			expect(named).toStrictEqual(new Set(values))
		}
		expect(LSP_TOKEN_SUBJECTS).toHaveLength(
			axes.reduce((size, [, values]) => size * values.length, 1),
		)
		expect(scanMatrixUnlisted(REQUEST_MATRIX, 'result', LSP_TOKEN_SETTLEMENTS)).toEqual([])
		expect(
			scanMatrixUnlisted(REQUEST_MATRIX, 'provider', Object.keys(LSP_TOKEN_PROVIDERS)),
		).toEqual([])
		expect(scanMatrixSpoken(REQUEST_MATRIX, LSP_TOKEN_SPOKEN_RULES)).toEqual([])
	})

	it('matches a real client at every combination and catches each planted fault', async () => {
		const cases = await collectLSPTokenCases()
		const subjects = cases.map((entry) => entry.subject)

		expect(scanMatrixCases(REQUEST_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixSilent(REQUEST_MATRIX, subjects, 'answer', 'today')).toEqual([])
		expect(scanMatrixSilent(REQUEST_MATRIX, subjects, 'wire', 'today')).toEqual([])
		expect(scanMatrixIdle(REQUEST_MATRIX, subjects, 'today')).toEqual([])
		for (const row of REQUEST_MATRIX.rows) {
			const dropped = scanMatrixCases(dropMatrixRow(REQUEST_MATRIX, row.id), cases, 'today')
			expect(dropped.length).toBeGreaterThan(0)
			expect(dropped.every((finding) => finding.detail.includes('no row matches'))).toBe(true)
			const changed = replaceMatrixOutcome(REQUEST_MATRIX, row.id, 'answer', 'planted')
			expect(
				scanMatrixCases(changed, cases, 'today').every((finding) => finding.id === row.id),
			).toBe(true)
			expect(scanMatrixCases(changed, cases, 'today').length).toBeGreaterThan(0)
		}
	}, 30_000)
})
