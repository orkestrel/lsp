// The consumer-side guides-parity drop-in: runs `@orkestrel/guide`'s checks against
// this repo's own `guides/README.md` manifest. The constants that follow are this
// package's own, as is the executed section that closes the file.

import { GuideCommand } from '@orkestrel/guide/server'
import { readInventory } from '@orkestrel/test/server'
import { createVitest } from 'vitest/node'

/** Every fence language this package's guides are allowed to use. */
const FENCE_LANGUAGES = Object.freeze(['ts'])
/** The fence language whose blocks count as worked examples. */
const EXAMPLE_LANGUAGE = 'ts'
/** The package identity that binds its manifest, module map, and README pitch. */
const PACKAGE_NAME = '@orkestrel/lsp'
/** The one guide this package sources, whose tagline the README pitch equals. */
const GUIDE_SPEC = 'guides/lsp.md'
/** Each import specifier this package's own guides may resolve against. */
const MODULES = Object.freeze({
	[PACKAGE_NAME]: 'src/core',
	'@orkestrel/lsp/server': 'src/server',
	'@src/core': 'src/core',
	'@src/server': 'src/server',
})
/**
 * Declarations deliberately kept out of the barrel, as `computeSymbolKey` strings.
 *
 * A class that one-class-per-file evicted from its single consumer cannot become a
 * local, so it stays exported without being public. Naming it here is what makes that
 * intentional rather than forgotten — and the assertion that follows it fails when a name
 * here stops being stranded, so the list cannot rot.
 */
const INTERNAL: readonly string[] = Object.freeze([])

await new GuideCommand({
	root: new URL('../', import.meta.url),
	patterns: ['src/**/*.ts', 'tests/**/*.ts', 'guides/*.md', '*.md', 'package.json'],
	modules: MODULES,
	languages: FENCE_LANGUAGES,
	language: EXAMPLE_LANGUAGE,
	reader: readInventory,
	runner: createVitest,
}).execute(async ({ files, report, rows }) => {
	const { isRecord, parseJSON } = await import('@orkestrel/contract')
	const { computeSymbolKey, findMissingSymbols } = await import('@orkestrel/guide')
	const { requireValue } = await import('@orkestrel/test')
	const {
		encodeLSPMessage,
		LSP_CAPABILITIES,
		readLSPBody,
		readLSPHeader,
		readLSPTokens,
		scanLSPBoundary,
	} = await import('@src/core')
	const { isJSONRPCNotification } = await import('@orkestrel/jsonrpc')
	const { describe, expect, it } = await import('vitest')
	const own = requireValue(
		rows.find((row) => row.entry.spec === GUIDE_SPEC),
		`Missing manifest row: ${GUIDE_SPEC}`,
	)
	const manifest = parseJSON(requireValue(files['package.json'], 'Missing inventory: package.json'))
	if (!isRecord(manifest)) throw new Error('Invalid package manifest: package.json')

	it('lists at least one guide in the manifest', () => {
		expect(report.input).toEqual([])
		expect(rows.length).toBeGreaterThan(0)
		expect(own.entry.spec).toBe(GUIDE_SPEC)
	})

	// The example half of the equality case is silent over an empty population: with no
	// title on both sides `findDrift` compares no pair and the case passes on the summaries
	// alone. This pins the population this repository's own guide contributes, so removing
	// every `@example` title reddens the suite instead of quietly retiring half the gate.
	// The failure names both title sets, because a pin reporting only its own emptiness
	// leaves the reader to work out which side dropped the title.
	it('pairs at least one example title across the guide and the source', () => {
		expect(report.examples.titles.filter((finding) => finding.spec === GUIDE_SPEC)).toEqual([])
	})

	// The README's pitch and the guide's tagline are one text, each read as the blockquote
	// under its file's H1. The native report owns their comparison. The manifest assertion
	// binds that report to this package rather than allowing an unrelated package identity.
	it('opens the README with the guide tagline', () => {
		expect(manifest.name).toBe(PACKAGE_NAME)
		expect(report.pitch).toEqual([])
	})

	describe.for(rows)('$entry.concept', ({ entry, guide, source }) => {
		it('uses only listed fence languages', () => {
			expect(report.fences.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('extracts a non-empty documented surface', () => {
			expect(guide.surface().length).toBeGreaterThan(0)
		})
		it('re-exports every direct declaration that is not named internal', () => {
			const stranded = findMissingSymbols(source.exports(), source.surface())
			expect(stranded.filter((key) => !INTERNAL.includes(key))).toEqual([])
		})
		it('names no symbol internal that the barrel already exports', () => {
			const stranded = findMissingSymbols(source.exports(), source.surface())
			expect(INTERNAL.filter((key) => !stranded.includes(key))).toEqual([])
		})
		it('re-exports only direct declarations', () => {
			expect(findMissingSymbols(source.surface(), source.exports())).toEqual([])
		})
		it('documents every barrel export', () => {
			expect(findMissingSymbols(source.surface(), guide.surface())).toEqual([])
		})
		it('documents only barrel exports', () => {
			expect(findMissingSymbols(guide.surface(), source.surface())).toEqual([])
		})

		it('exposes no hidden module-scope declarations', () => {
			expect(source.hidden().map(computeSymbolKey)).toEqual([])
		})

		it('documents populated method groups', () => {
			expect(report.sections.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('keeps behavioral interfaces and implementing classes in parity', () => {
			expect(report.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
			expect(report.declarations.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		// The equality gate: a `Summary` cell against its export's description paragraph, a
		// titled fence against the `@example` of that title. `findDrift` owns the comparison
		// and names both sides; converge the two sides through the native entry, never by
		// weakening this assertion. `findDrift` pairs an example only where a title is
		// present on both sides, so an untitled `@example` block is outside this case. Each
		// collected line is the spec, the key, and each side's text or `absent` — the same
		// worklist the native entry prints, so a failure here is read the way that command's
		// output is.
		it('keeps every compared summary and example equal to its source', () => {
			expect(report.drift.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('documents an example for every Surface function', () => {
			expect(report.examples.functions.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('documents an example for every method', () => {
			expect(report.examples.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('imports only real exports in every ```ts fence', () => {
			expect(report.imports.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('resolves every relative link', () => {
			expect(report.links.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})
		it('links only to test files that exist', () => {
			expect(report.tests.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})
	})

	// The EXECUTED half. Every preceding check reads a name — from the guide text or
	// from the barrel — and a name that resolves proves nothing about the sentence
	// beside it, so a fence whose comment claims a value the code contradicts passes
	// all of them. The cases here run the flagship fences and assert the values their
	// comments claim. Change a fence, change the transcription beside it.

	// Parity proves a name resolves, never that a sentence about behavior is true. The client guide
	// claims the client advertises `utf-16` alone, so the executed assertion reads the advertisement
	// the client actually sends and the substring check guards only the sentence's presence.
	describe('advertised position encodings', () => {
		it('advertises utf-16 alone', () => {
			expect(LSP_CAPABILITIES.general.positionEncodings).toStrictEqual(['utf-16'])
		})

		it('states that advertisement in the client guide', () => {
			expect(requireValue(files[GUIDE_SPEC], `Missing file: ${GUIDE_SPEC}`)).toContain(
				'The client advertises `utf-16` as its only position encoding.',
			)
		})
	})

	// The decoding fence claims the absolute starts and the modifier names three encoded tokens yield.
	describe('decoding semantic token data', () => {
		it('reads the starts and the modifiers the decoding fence states', () => {
			const legend = {
				tokenTypes: ['keyword', 'variable'],
				tokenModifiers: ['declaration', 'readonly'],
			}
			const tokens = readLSPTokens([0, 0, 5, 0, 0, 0, 6, 5, 1, 3, 1, 2, 6, 0, 0], legend)

			expect(tokens.map((token) => token.range.start)).toStrictEqual([
				{ line: 0, character: 0 },
				{ line: 0, character: 6 },
				{ line: 1, character: 2 },
			])
			expect(tokens[1]?.modifiers).toStrictEqual(['declaration', 'readonly'])
		})

		it('states those values in the guide', () => {
			const text = requireValue(files[GUIDE_SPEC], `Missing file: ${GUIDE_SPEC}`).replace(
				/\s+/g,
				' ',
			)
			expect(text).toContain(
				'`starts` reads `{ line: 0, character: 0 }`, `{ line: 0, character: 6 }`, and `{ line: 1, character: 2 }`, and `modifiers` reads `declaration` and `readonly`.',
			)
		})
	})

	// The framing guide's own-framing fence claims the offsets a caller slices a frame at, and the two
	// values that slicing yields. Parity proves those names resolve, so the fence is transcribed here
	// and its claimed values are asserted against what the codec returns.
	describe('framing bytes yourself', () => {
		it('reads the declared length and the framed message at the boundary offsets', () => {
			const frame = encodeLSPMessage({ jsonrpc: '2.0', method: 'initialized' })
			const boundary = requireValue(scanLSPBoundary(frame), 'Missing header boundary')
			const length = readLSPHeader(frame.subarray(0, boundary))
			const message = readLSPBody(frame.subarray(boundary + 4, boundary + 4 + length))

			expect(length).toBe(40)
			expect(isJSONRPCNotification(message) ? message.method : undefined).toBe('initialized')
		})

		it('states those offsets in the framing guide', () => {
			const text = requireValue(files[GUIDE_SPEC], `Missing file: ${GUIDE_SPEC}`).replace(
				/\s+/g,
				' ',
			)
			expect(text).toContain(
				'`bytes.subarray(0, boundary)` is the block `readLSPHeader()` reads and the body starts at `boundary + 4`.',
			)
		})
	})
})
