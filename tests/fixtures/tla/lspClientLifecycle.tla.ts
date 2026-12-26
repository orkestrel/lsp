// Traces: src/core/LSPClient.ts:140-439
// Traces: src/core/LSPClient.ts:501-538
// Traces: src/core/LSPClient.ts:646-733
interface LSPClientLifecycleState {
	phase: 'idle' | 'starting' | 'ready' | 'closed' | 'destroyed'
	gen: 'none' | 'first' | 'second'
	inflightFirst: boolean
	inflightSecond: boolean
	transportOpen: boolean
	pending: boolean
	sessionGen: 'none' | 'first' | 'second'
	closingGen: 'none' | 'first' | 'second'
	tokensGen: 'none' | 'first' | 'second'
	lastInit: 'none' | 'owned' | 'superseded'
	lastClose: 'none' | 'owned' | 'stale'
	lastTokens: 'none' | 'owned' | 'stale'
}

const state: LSPClientLifecycleState = {
	phase: 'idle',
	gen: 'none',
	inflightFirst: false,
	inflightSecond: false,
	transportOpen: false,
	pending: false,
	sessionGen: 'none',
	closingGen: 'none',
	tokensGen: 'none',
	lastInit: 'none',
	lastClose: 'none',
	lastTokens: 'none',
}

export function start(): void {
	if (state.phase === 'ready' || state.phase === 'starting' || state.phase === 'destroyed') return
	if (state.gen === 'none') {
		state.gen = 'first'
		state.inflightFirst = true
		state.phase = 'starting'
		return
	}
	if (state.gen === 'first') {
		state.gen = 'second'
		state.inflightSecond = true
		state.phase = 'starting'
	}
}

export function resolveStart(target: 'first' | 'second'): void {
	if (target === 'first') {
		if (!state.inflightFirst) return
		state.inflightFirst = false
		state.transportOpen = true
		if (state.phase === 'destroyed') {
			state.transportOpen = false
			return
		}
		if (state.phase !== 'starting' || state.gen !== 'first') return
		state.lastInit = state.gen === 'first' ? 'owned' : 'superseded'
		state.sessionGen = 'first'
		state.pending = true
		state.phase = 'ready'
		return
	}
	if (!state.inflightSecond) return
	state.inflightSecond = false
	state.transportOpen = true
	if (state.phase === 'destroyed') {
		state.transportOpen = false
		return
	}
	if (state.phase !== 'starting' || state.gen !== 'second') return
	state.lastInit = state.gen === 'second' ? 'owned' : 'superseded'
	state.sessionGen = 'second'
	state.pending = true
	state.phase = 'ready'
}

export function requestTokens(): void {
	if (state.phase !== 'ready' || state.tokensGen !== 'none') return
	state.tokensGen = state.sessionGen
}

export function respondTokens(target: 'first' | 'second'): void {
	if (state.tokensGen !== target) return
	state.lastTokens = target === state.sessionGen ? 'owned' : 'stale'
	state.tokensGen = 'none'
}

export function transportExit(): void {
	if (state.phase === 'destroyed' || state.phase === 'closed') return
	state.phase = 'closed'
	state.transportOpen = false
	state.pending = false
	state.tokensGen = 'none'
	state.sessionGen = 'none'
}

export function beginClose(): void {
	if (state.phase !== 'ready' || state.closingGen !== 'none') return
	state.closingGen = state.sessionGen
}

export function finishClose(): void {
	if (state.closingGen === 'none') return
	if (state.closingGen !== state.sessionGen) {
		state.closingGen = 'none'
		return
	}
	state.lastClose = state.closingGen === state.sessionGen ? 'owned' : 'stale'
	state.closingGen = 'none'
	state.tokensGen = 'none'
	state.sessionGen = 'none'
}

export function destroy(): void {
	if (state.phase === 'destroyed') return
	state.phase = 'destroyed'
	state.transportOpen = false
	state.pending = false
	state.tokensGen = 'none'
	state.sessionGen = 'none'
}

export function noLeakedTransportAfterDestroy(): boolean {
	return state.phase !== 'destroyed' || !state.transportOpen
}

export function noStaleCloseCorruptsNewSession(): boolean {
	return state.lastClose !== 'stale'
}

export function noInitializeAfterSuperseded(): boolean {
	return state.lastInit !== 'superseded'
}

export function noPendingAfterDestroy(): boolean {
	return state.phase !== 'destroyed' || !state.pending
}

export function noTokensAfterRelease(): boolean {
	return (
		state.phase !== 'ready' || state.tokensGen === 'none' || state.tokensGen === state.sessionGen
	)
}

export function noTokensAfterRetire(): boolean {
	return state.phase === 'ready' || state.tokensGen === 'none'
}

export function noStaleResponseSettlesTokens(): boolean {
	return state.lastTokens !== 'stale'
}
