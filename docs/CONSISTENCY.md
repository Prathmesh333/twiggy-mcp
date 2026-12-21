# Checkout under retries, concurrency and failure

This is the implementation guide for the [architecture](../ARCHITECTURE.md). One subject has one active cart across all tabs and assistants. The database is authoritative. A disabled button improves usability but cannot prevent a second client from submitting.

## What changes and what stays fixed

| Operation | Cart | Preview and conversation |
|---|---|---|
| First add | Create revision 1 from empty revision 0 | Clear any pending approval |
| Set to current quantity | Return unchanged revision | No new approval inferred |
| Swap | Validate candidate after removing old line in memory, then commit once | Invalidate old previews on success |
| Remove final line | Empty lines, null kitchen, clear request constraints, increment revision | Invalidate previews. Stored profile remains |
| Failed edit | Preserve all lines and revision | Genie abandons pending yes on any edit request, even a rejected edit |
| Profile or pin update | Retain lines and show conflicts, bump profile version | Invalidate all outstanding handles. Revalidate before quoting |
| Successful checkout | Empty the same cart, advance revision monotonically | Consumed preview and immutable receipt |
| Cancel | Leave current cart untouched | Preserve receipt and append terminal event |

A failed edit cannot revoke a handle held by another client unless the server records revocation. For Genie, mark the conversation abandoned before editing and never reuse its pending handle. External callers must discard prior approval after changing intent. A future revoke-preview operation would provide stronger cross-client guarantees.

## Transaction recipe

1. Resolve the authenticated subject and validate the input. Create a permanent per-user cart row with the user so even the first edit has something to lock.
2. Start a short transaction. Lock profile, cart, pending preview, restaurant and dishes in stable ID order as applicable. All paths affecting these records follow the same order. Never call a model, external API or stream writer inside the transaction.
3. Check any existing operation receipt under the same subject and key. Identical normalized payload returns the original outcome, even if revision advanced. Different payload returns IDEMPOTENCY_CONFLICT. A receipt describes the original operation, so refresh before rendering current state.
4. Validate revision and ownership. For checkout check pending stage, snapshot and expiry using current database wall time **after** waiting for locks. Exactly at expiry is expired. Recalculate all lines including closure, dietary rules and totals. Reject any changed quote.
5. Execute a conditional transition from the expected state. Require exactly one affected row. Insert order, lines, event sequence 1 and receipt together on final success. Commit before responding. On any exception roll back the entire unit.
6. Retry only known rolled-back serialization failures with bounded jitter. An unknown commit result requires reconciliation. Publish events from durable rows after commit. Never imply that closing a browser tab stops an in-flight transaction.

## Approval state machine

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Quoted : preview
    Quoted --> Placed : yes and total at most 2000
    Quoted --> Recheck : yes and total above 2000
    Recheck --> Placed : distinct yes before deadline
    Quoted --> Draft : edit or expiry or decline
    Recheck --> Draft : edit or expiry or decline
    Placed --> [*]
```

A snapshot includes user, cart revision, profile version, destination, line IDs and quantities, prices, effective limits, ETA, total, issuing time and deadline. Compare ordered canonical fields, never floating point display strings. Stage two inherits the original deadline. Enforce one active preview per subject by superseding previous rows under the cart lock. Enforce one order per consumed preview with a unique constraint. Do not use a global “last confirmation” variable.

Store only handle digests for lookup. Genie needs the actual pending value across a reload, so keep it in an access-controlled encrypted server-side record with the same expiry and remove it on completion. Never include it in the transcript. For a lost second-stage response, start a fresh preview with two fresh approvals. For a lost final response, the same consumed handle may retrieve the existing owner's receipt as a replay, never create another order. Distinguish an intermediate consumed handle from a final receipt.

## Storage checks

- Use foreign keys for line ownership, composite uniqueness on (cart owner, dish), (order, event sequence), (owner, operation, request key) and (conversation, turn ID). Check positive line quantities and nonnegative prices. Keep historical receipts independent of mutable menu fields.
- Index active worker jobs by next_due_at and order ID, receipts by owner and creation time, and expiration cleanup by expires_at. Use bounded batch sizes. Logical expiry is immediate even if cleanup is delayed.
- Advancing the simulator and cancelling share the order row lock. Read status after lock acquisition. Concurrent workers may skip a locked row and revisit it later. SSE consumers deduplicate by order ID and sequence, detect gaps and refresh a complete snapshot.
- Avoid deleting an active receipt while a client's retry window is open. Define and publish the retry horizon before rollout. Keep unique order linkage after operation-cache cleanup.

## Race tests with two independent connections

Use barriers around lock acquisition and commit, not arbitrary sleeps. Assert final database counts as well as responses.

| Interleaving | Expected invariant |
|---|---|
| Two set operations at revision 4 | One commits revision 5, one STALE_CART |
| Two identical add requests sharing a key | One quantity increase and one matching operation receipt |
| Two distinct previews of the same cart | Only latest pending handle valid |
| Same first high-value handle submitted twice | At most one transition to stage two, zero orders |
| Two final approvals at once | Exactly one order, initial event and cart clear |
| Checkout queued behind a lock until expiry | No order, original lines retained |
| Restaurant closes or profile changes before checkout wins lock | Revalidation fails, no partial order |
| Crash after commit before response | Reconciliation finds one durable receipt |
| Cancellation races PREPARING | Either CANCELLED or PREPARING wins, never an event after cancellation |
