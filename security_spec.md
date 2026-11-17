# Security Specification (PCC Desk Cloud Sync)

## 1. Data Invariants
1. Every document in `/users/{userId}` and its subcollections (`orders`, `templates`, `rules`, `logs`, `placeholders`, `driveTargets`, `security`) has `ownerId == userId`, where `userId` is the canonical workspace owner UID (`birredda@gmail.com` for the primary personal workspace).
2. A primary workspace owner can explicitly authorize secondary Google accounts (e.g., their work email) via bounded `authorizedEmails` (max 5 verified email addresses) on `/users/{userId}` and a deterministic `/workspaceAccess/{accessId}` pointer (`allow list: if false`).
3. Every subcollection `get`, `create`, `update`, and `delete` checks `isWorkspaceMember(userId)` via `get(/databases/$(database)/documents/users/$(userId))`, guaranteeing immediate revocation if the email is removed from `authorizedEmails`.
4. `createdAt` and `updatedAt` are server timestamps validated against `request.time`. `createdAt`, `id`, and `ownerId` are immutable after creation.
5. All document IDs (`userId`, `orderId`, `templateId`, `ruleId`, `logId`, `placeholderId`, `targetId`, `configId`, `accessId`) must match `^[a-zA-Z0-9_\-]+$` and be <= 128 characters.
6. No shadow/arbitrary keys are allowed on create (`keys().hasOnly(...)`) or update (`affectedKeys().hasOnly(...)`).
7. PII (`emails`, `telefoni`, `credenziali`, `user.email`, `collaboratorEmail`) is strictly isolated to the workspace owner or explicitly authorized verified collaborator — never readable by unrelated authenticated users.
8. `allow list` rules evaluate `resource.data` directly (`resource.data.ownerId == request.auth.uid || request.auth.token.email in resource.data.authorizedEmails`) without `get()` or `exists()`.
9. Email sending uses the separate work Outlook address (`outlookSenderEmail`), while Firebase admin control (`isAdmin()` and `/appConfig/global_lock`) belongs strictly to `birredda@gmail.com`.

## 2. Adversarial Audit Cases (Dirty Dozen)
1. Unauthenticated read/write on `/users/{uid}/orders/{id}` -> PERMISSION_DENIED.
2. Authenticated user C (not owner and not in `authorizedEmails`) reading user A's orders (`get` or `list`) -> PERMISSION_DENIED.
3. Authenticated user with `email_verified == false` writing/reading -> PERMISSION_DENIED.
4. Injecting ghost field `isAdmin: true` on `create` or `update` -> PERMISSION_DENIED.
5. Spoofing `ownerId` to another UID on `create` -> PERMISSION_DENIED.
6. Modifying immutable `ownerId` or `createdAt` on `update` -> PERMISSION_DENIED.
7. Faking `createdAt` or `updatedAt` with client timestamp != `request.time` -> PERMISSION_DENIED.
8. Injecting oversized string (> maxLength) into `nomeComune` or `note` -> PERMISSION_DENIED.
9. Passing invalid document ID (e.g., > 128 chars or containing spaces/slashes) -> PERMISSION_DENIED.
10. Unbounded array injection (`emails.size() > 30`, `telefoni.size() > 20`, or `authorizedEmails.size() > 5`) -> PERMISSION_DENIED.
11. Listing `/users` or `/workspaceAccess` root collections -> PERMISSION_DENIED.
12. Collaborator trying to alter `/users/{ownerId}` permissions (`authorizedEmails`), `/appConfig/global_lock`, or `/users/{ownerId}/security/main` -> PERMISSION_DENIED.
