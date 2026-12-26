# LSP Client Lifecycle

How does `LSPClient` transition across lifecycle phases, document operations, transport exits, and teardown, what does it answer a semantic token request, what does it report for a late reply, and how does the decoder read each class of token data?

## Reading

- Each row is one rule: all non-blank condition cells must match for the row to fire.
- Blank condition cells impose no restriction on that column.
- `holds` rows describe implemented behavior verified against `'ruled'` and `'today'`.
- Each rule table reads its own condition columns, so a subject meets the rows of one table alone.
- `owed <unit>` rows record target behavior not yet delivered; `out` rows are retired.

## Axes

| column       | part      | from                                                           |
| ------------ | --------- | -------------------------------------------------------------- |
| from         | condition | `LSPClient` observable lifecycle state                         |
| event        | condition | `LSPClient` method call or transport exit signal               |
| to           | outcome   | resulting `LSPClient` observable lifecycle state               |
| outcome      | outcome   | operation resolution, refusal error code, or exit mode         |
| capabilities | outcome   | whether `client.capabilities` is populated                     |
| emits        | outcome   | `LSPClientEventMap` event emitted or `none`                    |
| data         | condition | `LSP_TOKEN_INPUTS` class of the data `readLSPTokens` reads     |
| decoded      | outcome   | whether `readLSPTokens` returned tokens, or its error code     |
| refusal      | outcome   | the `LSP_TOKEN_REFUSALS` name of the refusal, or `none`        |
| span         | outcome   | the last decoded token's absolute start and end                |
| named        | outcome   | the last decoded token's type and modifiers                    |
| phase        | condition | `LSPClient` lifecycle phase when `tokens` is called            |
| document     | condition | whether the client opened the requested URI                    |
| provider     | condition | the `semanticTokensProvider` form the server reported          |
| signal       | condition | when the call's signal aborts                                  |
| result       | condition | what settles the request after it is written                   |
| answer       | outcome   | what the `tokens` promise resolved with, or its error code     |
| wire         | outcome   | whether the request was written, and whether a cancel followed |
| request      | condition | what ended the request before its reply arrives                |
| turn         | condition | whether the reply is the first or a repeated one               |
| reply        | condition | whether the reply carries a result or an error                 |
| report       | outcome   | the code of the `error` event the last reply raises, or `none` |

## Client lifecycle

| id     | from      | event         | to        | outcome     | capabilities | emits  | why                                                                                                      | state | today |
| ------ | --------- | ------------- | --------- | ----------- | ------------ | ------ | -------------------------------------------------------------------------------------------------------- | ----- | ----- |
| lsp-1  | idle      | beginStart    | starting  | starting    | absent       | "none" | Initiates the initial transport generation from idle and enters starting with initialize in flight.      | holds |       |
| lsp-2  | idle      | completeStart | idle      | ignored     | absent       | "none" | Ignores initialize completion when idle with no handshake in flight.                                     | holds |       |
| lsp-3  | idle      | openPull      | idle      | closed      | absent       | "none" | Rejects pull open with closed when client is idle before start.                                          | holds |       |
| lsp-4  | idle      | openPush      | idle      | closed      | absent       | "none" | Rejects push open with closed when client is idle before start.                                          | holds |       |
| lsp-5  | idle      | closeOpen     | idle      | closed      | absent       | "none" | Rejects document close with closed when client is idle before start.                                     | holds |       |
| lsp-6  | idle      | closeMissing  | idle      | closed      | absent       | "none" | Rejects missing-document close with closed when client is idle before start.                             | holds |       |
| lsp-7  | idle      | transportExit | closed    | exited      | absent       | exit   | Transitions from idle to closed and emits exit when the transport emits exit.                            | holds |       |
| lsp-8  | idle      | destroy       | destroyed | destroyed   | absent       | "none" | Destroys an idle client cleanly, transitions to destroyed, and destroys its emitter.                     | holds |       |
| lsp-9  | starting  | beginStart    | starting  | shared      | absent       | "none" | Shares the in-flight initialize promise without starting a second generation while starting.             | holds |       |
| lsp-10 | starting  | completeStart | ready     | started     | present      | "none" | Completes the pending initialize handshake from starting, records server capabilities, and enters ready. | holds |       |
| lsp-11 | starting  | openPull      | starting  | closed      | absent       | "none" | Rejects pull open with closed while the initialize handshake is still starting.                          | holds |       |
| lsp-12 | starting  | openPush      | starting  | closed      | absent       | "none" | Rejects push open with closed while the initialize handshake is still starting.                          | holds |       |
| lsp-13 | starting  | closeOpen     | starting  | closed      | absent       | "none" | Rejects document close with closed while the initialize handshake is still starting.                     | holds |       |
| lsp-14 | starting  | closeMissing  | starting  | closed      | absent       | "none" | Rejects missing-document close with closed while the initialize handshake is still starting.             | holds |       |
| lsp-15 | starting  | transportExit | closed    | exited      | absent       | exit   | Transitions from starting to closed, drains the pending handshake, and emits exit on transport exit.     | holds |       |
| lsp-16 | starting  | destroy       | destroyed | destroyed   | absent       | "none" | Destroys a starting client, drains the pending handshake, closes transport, and settles in destroyed.    | holds |       |
| lsp-17 | ready     | beginStart    | ready     | noop        | present      | "none" | Resolves immediately without restarting when start is called in ready state.                             | holds |       |
| lsp-18 | ready     | completeStart | ready     | ignored     | present      | "none" | Ignores initialize completion when already ready.                                                        | holds |       |
| lsp-19 | ready     | openPull      | ready     | diagnostics | present      | "none" | Opens document and pulls diagnostics when ready with diagnosticProvider capabilities.                    | holds |       |
| lsp-20 | ready     | openPush      | ready     | diagnostics | present      | "none" | Opens document and resolves pushed publishDiagnostics when ready without diagnosticProvider.             | holds |       |
| lsp-21 | ready     | closeOpen     | ready     | released    | present      | "none" | Writes didClose and releases an open document URI when ready.                                            | holds |       |
| lsp-22 | ready     | closeMissing  | ready     | protocol    | present      | "none" | Rejects with protocol when closing an unopened document URI in ready state.                              | holds |       |
| lsp-23 | ready     | transportExit | closed    | exited      | absent       | exit   | Transitions from ready to closed, clears session capabilities, and emits exit on transport exit.         | holds |       |
| lsp-24 | ready     | destroy       | destroyed | destroyed   | absent       | "none" | Sends shutdown and exit, closes transport, clears capabilities, and settles in destroyed from ready.     | holds |       |
| lsp-25 | closed    | beginStart    | starting  | restarting  | absent       | "none" | Initiates a fresh transport generation from closed and enters starting with initialize in flight.        | holds |       |
| lsp-26 | closed    | completeStart | closed    | ignored     | absent       | "none" | Ignores initialize completion when closed with no handshake in flight.                                   | holds |       |
| lsp-27 | closed    | openPull      | closed    | closed      | absent       | "none" | Rejects pull open with closed after transport exit moved client to closed.                               | holds |       |
| lsp-28 | closed    | openPush      | closed    | closed      | absent       | "none" | Rejects push open with closed after transport exit moved client to closed.                               | holds |       |
| lsp-29 | closed    | closeOpen     | closed    | closed      | absent       | "none" | Rejects document close with closed after transport exit moved client to closed.                          | holds |       |
| lsp-30 | closed    | closeMissing  | closed    | closed      | absent       | "none" | Rejects missing-document close with closed after transport exit moved client to closed.                  | holds |       |
| lsp-31 | closed    | transportExit | closed    | exited      | absent       | exit   | Remains closed and forwards exit when transport emits exit while already closed.                         | holds |       |
| lsp-32 | closed    | destroy       | destroyed | destroyed   | absent       | "none" | Closes transport and transitions from closed to terminal destroyed state.                                | holds |       |
| lsp-33 | destroyed | beginStart    | destroyed | closed      | absent       | "none" | Rejects start with closed after client reached terminal destroyed state.                                 | holds |       |
| lsp-34 | destroyed | completeStart | destroyed | ignored     | absent       | "none" | Ignores initialize completion in terminal destroyed state.                                               | holds |       |
| lsp-35 | destroyed | openPull      | destroyed | closed      | absent       | "none" | Rejects pull open with closed after client reached terminal destroyed state.                             | holds |       |
| lsp-36 | destroyed | openPush      | destroyed | closed      | absent       | "none" | Rejects push open with closed after client reached terminal destroyed state.                             | holds |       |
| lsp-37 | destroyed | closeOpen     | destroyed | closed      | absent       | "none" | Rejects document close with closed after client reached terminal destroyed state.                        | holds |       |
| lsp-38 | destroyed | closeMissing  | destroyed | closed      | absent       | "none" | Rejects missing-document close with closed after client reached terminal destroyed state.                | holds |       |
| lsp-39 | destroyed | transportExit | destroyed | ignored     | absent       | "none" | Ignores late transport exit without emitting after destroy detached listeners and reached destroyed.     | holds |       |
| lsp-40 | destroyed | destroy       | destroyed | destroyed   | absent       | "none" | Remains destroyed idempotently when destroy is called again in destroyed state.                          | holds |       |

## Token decoding

| id     | data            | decoded  | refusal  | span         | named                         | why                                                                | state | today |
| ------ | --------------- | -------- | -------- | ------------ | ----------------------------- | ------------------------------------------------------------------ | ----- | ----- |
| lsp-41 | empty           | empty    | "none"   |              |                               | Reads no integers as no tokens.                                    | holds |       |
| lsp-42 | truncated       | protocol | length   |              |                               | Refuses a last token short of its five integers.                   | holds |       |
| lsp-43 | overrun         | protocol | length   |              |                               | Refuses integers left over after the last whole token.             | holds |       |
| lsp-44 | negative        | protocol | integer  |              |                               | Refuses a step behind the preceding token.                         | holds |       |
| lsp-45 | fractional      | protocol | integer  |              |                               | Refuses a step that names no whole position.                       | holds |       |
| lsp-46 | infinite        | protocol | integer  |              |                               | Refuses a value no integer represents.                             | holds |       |
| lsp-47 | sparse          | protocol | integer  |              |                               | Refuses a hole, which carries no integer.                          | holds |       |
| lsp-48 | unsafe          | protocol | position |              |                               | Refuses a sum that no longer names one exact position.             | holds |       |
| lsp-49 | typeLast        | tokens   | "none"   | 0:0 to 0:4   | selfKeyword                   | Reads the last legend entry, a server name outside the vocabulary. | holds |       |
| lsp-50 | typeOutside     | protocol | type     |              |                               | Refuses a type index equal to the legend size.                     | holds |       |
| lsp-51 | modifierNone    | tokens   | "none"   | 0:0 to 0:5   | keyword                       | Reads no bit as no modifier.                                       | holds |       |
| lsp-52 | modifierAll     | tokens   | "none"   | 0:0 to 0:5   | variable declaration readonly | Reads each set bit as its modifier in legend order.                | holds |       |
| lsp-53 | modifierOutside | protocol | modifier |              |                               | Refuses the first modifier bit past the legend.                    | holds |       |
| lsp-54 | signOutside     | protocol | modifier |              |                               | Refuses modifier bit 31, which a signed shift reads as negative.   | holds |       |
| lsp-55 | signInside      | tokens   | "none"   | 0:0 to 0:5   | variable bit31                | Reads modifier bit 31 when the legend names it.                    | holds |       |
| lsp-56 | zeroLength      | tokens   | "none"   | 0:3 to 0:3   | keyword                       | Reads a zero length as an empty range.                             | holds |       |
| lsp-57 | sameLine        | tokens   | "none"   | 0:10 to 0:12 | variable                      | Steps the character from the preceding token on one line.          | holds |       |
| lsp-58 | lineStep        | tokens   | "none"   | 2:6 to 2:8   | variable                      | Resets the character at a line step.                               | holds |       |
| lsp-59 | overlap         | tokens   | "none"   | 0:5 to 0:7   | variable                      | Reads a token inside the preceding one without moving either.      | holds |       |

## Token request

| id     | phase     | document | provider                       | signal      | result          | answer   | wire    | why                                                                             | state | today |
| ------ | --------- | -------- | ------------------------------ | ----------- | --------------- | -------- | ------- | ------------------------------------------------------------------------------- | ----- | ----- |
| lsp-60 |           |          |                                | aborted     |                 | aborted  | "none"  | Refuses an already-aborted signal before reading any other state.               | holds |       |
| lsp-61 | not ready |          |                                | not aborted |                 | closed   | "none"  | Refuses a client that is not ready, whatever the document or the server.        | holds |       |
| lsp-62 | ready     | missing  |                                | not aborted |                 | protocol | "none"  | Refuses a URI the ready client never opened.                                    | holds |       |
| lsp-63 | ready     | open     | absent \| unstated \| disabled | not aborted |                 | protocol | "none"  | Refuses a provider that offers no full-document tokens.                         | holds |       |
| lsp-64 | ready     | open     | full \| delta                  | aborting    |                 | aborted  | cancel  | Rejects at the signal, cancels the request, and ignores whatever settles later. | holds |       |
| lsp-65 | ready     | open     | full \| delta                  | live        | tokens          | tokens   | request | Resolves the decoded tokens.                                                    | holds |       |
| lsp-66 | ready     | open     | full \| delta                  | live        | null            | empty    | request | Resolves no tokens for a server that reports none.                              | holds |       |
| lsp-67 | ready     | open     | full \| delta                  | live        | malformed       | protocol | request | Rejects a result the guard refuses.                                             | holds |       |
| lsp-68 | ready     | open     | full \| delta                  | live        | undecodable     | protocol | request | Rejects a well-formed result whose type index is outside the legend.            | holds |       |
| lsp-69 | ready     | open     | full \| delta                  | live        | error           | server   | request | Rejects with the error response the server sent.                                | holds |       |
| lsp-70 | ready     | open     | full \| delta                  | live        | unwritten       | closed   | request | Rejects when the transport refuses the write.                                   | holds |       |
| lsp-71 | ready     | open     | full \| delta                  | live        | release         | closed   | cancel  | Rejects and cancels when the document closes first.                             | holds |       |
| lsp-72 | ready     | open     | full \| delta                  | live        | destroy \| exit | closed   | request | Rejects when teardown or the peer exit drains the generation.                   | holds |       |

## Late reply

| id     | request                                   | turn     | reply | report   | why                                                                       | state | today |
| ------ | ----------------------------------------- | -------- | ----- | -------- | ------------------------------------------------------------------------- | ----- | ----- |
| lsp-73 | live                                      | first    |       | "none"   | Settles the pending request without an event.                             | holds |       |
| lsp-74 | live                                      | repeated |       | protocol | Reports a second reply to an answered request.                            | holds |       |
| lsp-75 | aborted \| released \| expired \| drained | first    |       | "none"   | Accepts the reply a server still owes to a request the client gave up on. | holds |       |
| lsp-76 | aborted \| released \| expired \| drained | repeated |       | protocol | Reports a second reply, because a server owes one reply to each request.  | holds |       |
| lsp-77 | unknown                                   |          |       | protocol | Reports a reply to an id the client never sent.                           | holds |       |
