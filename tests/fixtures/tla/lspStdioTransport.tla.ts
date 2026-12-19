// Traces: src/server/transports/LSPStdioTransport.ts:92-259
interface LSPStdioTransportState {
	owned: boolean
	closing: boolean
	gen: 'first' | 'second' | 'done'
	exitFirst: 0 | 1 | 2
	exitSecond: 0 | 1 | 2
	lastStart: 'none' | 'clean' | 'whileOwnedOrClosing'
	lastRetire: 'none' | 'clean' | 'duringClose'
	lastEvent: 'none' | 'owned' | 'stale'
}

const state: LSPStdioTransportState = {
	owned: false,
	closing: false,
	gen: 'first',
	exitFirst: 0,
	exitSecond: 0,
	lastStart: 'none',
	lastRetire: 'none',
	lastEvent: 'none',
}

export function start(): void {
	if (state.gen === 'done') return
	if (state.owned || state.closing) return
	state.lastStart = state.owned || state.closing ? 'whileOwnedOrClosing' : 'clean'
	state.owned = true
}

export function beginClose(): void {
	if (!state.owned || state.closing) return
	state.closing = true
}

export function finishClose(): void {
	if (!state.closing) return
	state.closing = false
	state.owned = false
	if (state.gen === 'first') {
		state.exitFirst = state.exitFirst === 0 ? 1 : 2
		state.gen = 'second'
		return
	}
	state.exitSecond = state.exitSecond === 0 ? 1 : 2
	state.gen = 'done'
}

export function nativeExit(target: 'first' | 'second'): void {
	if (!state.owned || state.closing) return
	if (target !== state.gen) return
	state.lastRetire = state.closing ? 'duringClose' : 'clean'
	state.owned = false
	if (target === 'first') {
		state.exitFirst = state.exitFirst === 0 ? 1 : 2
		state.gen = 'second'
		return
	}
	state.exitSecond = state.exitSecond === 0 ? 1 : 2
	state.gen = 'done'
}

export function deliverEvent(target: 'first' | 'second'): void {
	if (!state.owned || target !== state.gen) return
	state.lastEvent = state.owned && target === state.gen ? 'owned' : 'stale'
}

export function singleExitPerGeneration(): boolean {
	return state.exitFirst !== 2 && state.exitSecond !== 2
}

export function noStartWhileOwnedOrClosing(): boolean {
	return state.lastStart !== 'whileOwnedOrClosing'
}

export function noExitRetireDuringClose(): boolean {
	return state.lastRetire !== 'duringClose'
}

export function noStaleEventAfterRetire(): boolean {
	return state.lastEvent !== 'stale'
}
