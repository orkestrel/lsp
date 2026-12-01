import { createLSPClient } from '@src/core'
import { LSPObservation } from './setup.js'
import { createLSPStdioTransport } from '@src/server'
import {
	appendMatrixConflict,
	collectMatrixOwed,
	dropMatrixRow,
	executeScenarios,
	filterMatrixDistinct,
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
	cloneMatrixCaseWithObserved,
	collectLSPClientTransitionCases,
	createLSPClientScenarioContext,
	LSP_CLIENT_MATRIX_EVENTS,
	LSP_CLIENT_MATRIX_STATES,
	LSP_CLIENT_SCENARIOS,
	LSP_CLIENT_SPOKEN_RULES,
	OXLINT_CODE,
	OXLINT_DOCUMENT,
	OXLINT_FILES,
	createOxlintOptions,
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
})

const MATRIX_DIRECTORY = fileURLToPath(new URL('./fixtures/matrices', import.meta.url))
const LSP_MATRIX = readMatrix(MATRIX_DIRECTORY, 'lsp')

describe('LSP client decision matrix', () => {
	it('passes structural and static conflict scans across ruled and today views', () => {
		expect(LSP_MATRIX.rows).toHaveLength(40)
		expect(LSP_MATRIX.findings).toEqual([])
		expect(scanMatrix(LSP_MATRIX)).toEqual([])
		expect(scanMatrixConflicts(LSP_MATRIX.rows, 'ruled')).toEqual([])
		expect(scanMatrixConflicts(LSP_MATRIX.rows, 'today')).toEqual([])
		expect(collectMatrixOwed([LSP_MATRIX])).toEqual([])
	})

	it('proves state-event completeness, determinism, reachability, and zero sinks', () => {
		expect(
			scanMatrixTransitions(LSP_MATRIX, {
				states: LSP_CLIENT_MATRIX_STATES,
				events: LSP_CLIENT_MATRIX_EVENTS,
				initial: ['idle'],
				terminal: ['destroyed'],
				time: 'ruled',
			}),
		).toEqual([])
		expect(
			scanMatrixTransitions(LSP_MATRIX, {
				states: LSP_CLIENT_MATRIX_STATES,
				events: LSP_CLIENT_MATRIX_EVENTS,
				initial: ['idle'],
				terminal: ['destroyed'],
				time: 'today',
			}),
		).toEqual([])
	})

	it('covers every declared lifecycle state and event catalog value', () => {
		expect(scanMatrixUnlisted(LSP_MATRIX, 'from', LSP_CLIENT_MATRIX_STATES)).toEqual([])
		expect(scanMatrixUnlisted(LSP_MATRIX, 'event', LSP_CLIENT_MATRIX_EVENTS)).toEqual([])
	})

	it('matches real LSPClient executions with zero silent or idle rows', async () => {
		const cases = filterMatrixDistinct(await collectLSPClientTransitionCases())
		const subjects = cases.map((entry) => entry.subject)

		expect(cases).toHaveLength(40)
		expect(scanMatrixCases(LSP_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixCases(LSP_MATRIX, cases, 'ruled')).toEqual([])
		expect(scanMatrixSilent(LSP_MATRIX, subjects, 'to', 'today')).toEqual([])
		expect(scanMatrixSilent(LSP_MATRIX, subjects, 'outcome', 'today')).toEqual([])
		expect(scanMatrixSilent(LSP_MATRIX, subjects, 'capabilities', 'today')).toEqual([])
		expect(scanMatrixSilent(LSP_MATRIX, subjects, 'emits', 'today')).toEqual([])
		expect(scanMatrixIdle(LSP_MATRIX, subjects, 'today')).toEqual([])
		expect(scanMatrixIdle(LSP_MATRIX, subjects, 'ruled')).toEqual([])
	})

	it('grounds every prose rationale concept in its checked condition columns', () => {
		expect(scanMatrixSpoken(LSP_MATRIX, LSP_CLIENT_SPOKEN_RULES)).toEqual([])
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
		const mutated = dropMatrixRow(LSP_MATRIX, 'lsp-1')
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
		const mutated = appendMatrixConflict(LSP_MATRIX, 'lsp-1', 'outcome', 'closed', 'lsp-999')
		const findings = scanMatrix(mutated)

		expect(findings.some((finding) => finding.rule === 'conflict')).toBe(true)
	})

	it('catches an unlisted catalog value through scanMatrixUnlisted', () => {
		const findings = scanMatrixUnlisted(LSP_MATRIX, 'event', [
			...LSP_CLIENT_MATRIX_EVENTS,
			'reconnect',
		])

		expect(findings.map((finding) => finding.id)).toEqual(['reconnect'])
	})

	it('catches an unreachable state through scanMatrixTransitions', () => {
		const findings = scanMatrixTransitions(LSP_MATRIX, {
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
		const mutated = replaceMatrixOutcome(LSP_MATRIX, 'lsp-33', 'to', 'ready')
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
			LSP_MATRIX,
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
			target !== undefined ? cloneMatrixCaseWithObserved(target, 'emits', 'exit') : undefined
		const findings = diverged !== undefined ? scanMatrixCases(LSP_MATRIX, [diverged], 'today') : []

		expect(
			findings.some(
				(finding) =>
					finding.id === 'lsp-24' && finding.rule === 'outcome' && finding.detail.includes('emits'),
			),
		).toBe(true)
	})
})
