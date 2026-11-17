# Security Specification (OmniaDesk Cloud Sync)

## 1. Data Invariants
1. Every document in `/users/{userId}` and its subcollections (`orders`, `templates`, `rules`, `logs`) belongs strictly to the authenticated and email-verified user `request.auth.uid == userId`.
2. Every subcollection document stores an immutable `ownerId` matching `request.auth.uid`.
3. `createdAt` and `updatedAt` are server timestamps validated against `request.time`. `createdAt`, `id`, and `ownerId` are immutable after creation.
4. All document IDs (`userId`, `orderId`, `templateId`, `ruleId`, `logId`) must match `^[a-zA-Z0-9_\-]+$` and be <= 128 characters.
5. No shadow/arbitrary keys are allowed on create (`keys().hasOnly(...)`) or update (`affectedKeys().hasOnly(...)`).
6. PII (`emails`, `telefoni`, `credenziali`, `user.email`) is strictly isolated to `isOwner(userId)` — never readable by other authenticated users.
7. `allow list` rules evaluate `resource.data.ownerId == request.auth.uid` without `get()` or `exists()`.

## 2. Adversarial Audit Cases (Dirty Dozen)
1. Unauthenticated read/write on `/users/{uid}/orders/{id}` -> PERMISSION_DENIED.
2. Authenticated user A reading user B's orders (`get` or `list`) -> PERMISSION_DENIED.
3. Authenticated user with `email_verified == false` writing/reading -> PERMISSION_DENIED.
4. Injecting ghost field `isAdmin: true` on `create` or `update` -> PERMISSION_DENIED.
5. Spoofing `ownerId` to another UID on `create` -> PERMISSION_DENIED.
6. Modifying immutable `ownerId` or `createdAt` on `update` -> PERMISSION_DENIED.
7. Faking `createdAt` or `updatedAt` with client timestamp != `request.time` -> PERMISSION_DENIED.
8. Injecting oversized string (> maxLength) into `nomeComune` or `note` -> PERMISSION_DENIED.
9. Passing invalid document ID (e.g., > 128 chars or containing spaces/slashes) -> PERMISSION_DENIED.
10. Unbounded array injection (`emails.size() > 30` or `telefoni.size() > 20`) -> PERMISSION_DENIED.
11. Listing `/users` root collection -> PERMISSION_DENIED.
12. Deleting another user's order or template -> PERMISSION_DENIED.
