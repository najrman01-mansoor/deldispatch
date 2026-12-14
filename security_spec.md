# Security Specification & Red-Team TDD Matrix

## Data Invariants
1. Unauthenticated (`request.auth == null`) requests are unconditionally denied across all paths; admin operations additionally require `email_verified == true` and the verified owner email or `/admins/{uid}` record.
2. Every `dispatches/{dispatchId}` document must have `orgId == 'SHREEJI'`, `createdByUid == request.auth.uid` on create, `createdAt == request.time`, a valid `SHJ-YYYYMMDD-XXX` ID, `totalClients >= 1 && totalClients <= 200`, and strict `hasAll` + `hasOnly` keys.
3. Every `dispatches/{dispatchId}/clients/{clientEntryId}` subcollection document requires `existsAfter(/databases/$(database)/documents/dispatches/$(dispatchId))` (Master Gate + Atomicity), `orderQuantity > 0`, and valid 24-hour railway `calibrationTime` (`^([01][0-9]|2[0-3]):[0-5][0-9]$`).
4. `master_lists` and `workspace_config` are read-only for staff (`get`/`list` scoped to `orgId == 'SHREEJI'`), writable exclusively by the verified Admin (`isAdmin()`).
5. Terminal state lock: once a dispatch reaches `Cancelled`, only `isAdmin()` can modify it; creators can update allowed operational fields, and other staff can update status/audit fields with `updatedAt == request.time`.
6. No PII (`email`, `phone`, `address`) is stored in shared dispatch or master collections.
7. Every `/consignment_images/{dispatchId}` document is immutable, restricted to `orgId == 'SHREEJI'`, strictly size-capped (`<= 900000`), requires `existsAfter` parent dispatch on create, and denies `list` queries.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or write on `/dispatches/SHJ-20261213-001`.
2. Unverified or anonymous user attempting admin writes on `workspace_config/default` or `master_lists`.
3. Spoofed `createdByUid` (`createdByUid != request.auth.uid`) on dispatch creation.
4. Ghost field injection (`isAdmin: true` or `extraField: "hack"`) on dispatch create/update.
5. Path ID poisoning (`dispatchId` > 128 chars or invalid characters like `../bad`).
6. Invalid calibration time (`"01:30 PM"` instead of 24-hour railway time `"13:30"`).
7. Zero or negative `orderQuantity` (`0` or `-5`) in `DispatchClient`.
8. Orphaned `DispatchClient` or `ConsignmentImage` created without an existing parent `Dispatch` document.
9. Client-supplied fake `createdAt` or `updatedAt` timestamp not equal to `request.time`.
10. Non-admin staff attempting to overwrite `workspace_config/default` or `master_lists/clients/items/1`.
11. Non-admin staff attempting to modify a `Cancelled` dispatch or modify another creator's route/client details.
12. Blanket `list` query on `/dispatches` without `where('orgId', '==', 'SHREEJI')`, or any `list` query on `/consignment_images`.
