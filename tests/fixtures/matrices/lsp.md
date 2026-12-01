# LSP Client Lifecycle

How does `LSPClient` transition across lifecycle phases, document operations, transport exits, and teardown?

## Reading

- Each row is one rule: all non-blank condition cells must match for the row to fire.
- Blank condition cells impose no restriction on that column.
- `holds` rows describe implemented behavior verified against `'ruled'` and `'today'`.
- `owed <unit>` rows record target behavior not yet delivered; `out` rows are retired.

## Axes

| column       | part      | from                                                   |
| ------------ | --------- | ------------------------------------------------------ |
| from         | condition | `LSPClient` observable lifecycle state                 |
| event        | condition | `LSPClient` method call or transport exit signal       |
| to           | outcome   | resulting `LSPClient` observable lifecycle state       |
| outcome      | outcome   | operation resolution, refusal error code, or exit mode |
| capabilities | outcome   | whether `client.capabilities` is populated             |
| emits        | outcome   | `LSPClientEventMap` event emitted or `none`            |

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
