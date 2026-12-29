# MesaLab Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants
1. **Default Deny**: Any path not explicitly matched (`/users/{userId}`, `/accessGrants/{grantId}`, `/appConfig/{configId}`) must deny all reads and writes.
2. **PII Isolation**: `/users/{userId}` contains `email` (PII). Non-admin users can only `get` their own document (`userId == request.auth.uid`) and can never `list` `/users`.
3. **No Self-Privilege-Escalation**: A non-admin user creating `/users/{userId}` can only assign `role == 'geral'` unless they are the verified bootstrapped admin (`contato@renatonogueira.mus.br`, `email_verified == true`) or possess an exact matching `/accessGrants/{grantId}` document whose stored `email` matches `request.auth.token.email` and whose `role` matches `incoming().role`.
4. **Immutable Ownership & Timestamps**: `uid`, `email`, `createdAt`, `grantId`, and `createdByUid` cannot be altered after creation. `createdAt` and `updatedAt` must equal `request.time`.
5. **Strict Schema & Bounds**: Every string has explicit `.size()` bounds, IDs match `^[a-zA-Z0-9_\-]+$`, and `hasAll`/`hasOnly`/`affectedKeys().hasOnly()` reject any shadow or ghost fields.
6. **Verified Auth Required for Writes**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
7. **Admin-Only Configuration**: Only verified admins can create or update `/appConfig/global` or manage `/accessGrants`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Admin Registration**: Non-admin user attempts `create /users/attacker_uid` with `{ role: "admin" }` without grant.
2. **Self-Role Escalation on Update**: Existing `geral` user attempts `update /users/user_uid` changing `role` from `"geral"` to `"especial"`.
3. **Email Spoofing Admin Bypass**: Attacker with `email: "contato@renatonogueira.mus.br"` and `email_verified: false` attempts `list /users`.
4. **Cross-User PII Read**: Authenticated `especial` user attempts `get /users/other_uid`.
5. **User Collection Scraping**: Authenticated `especial` user attempts `list /users`.
6. **Shadow/Ghost Field Injection**: User attempts `create /users/user_uid` with extra ghost field `isAdmin: true`.
7. **Client-Forged Timestamp**: User attempts `create /users/user_uid` with `createdAt` != `request.time`.
8. **Immutable Field Mutation**: Admin attempts `update /users/user_uid` modifying `createdAt` or `email`.
9. **ID Poisoning Attack**: Attacker attempts `create /users/invalid$id!with.dots` or 200-char ID.
10. **Unauthorized Grant Creation**: `especial` user attempts `create /accessGrants/victim_example_com` with `role: "admin"`.
11. **Cross-User Grant Read**: User `alice@example.com` attempts `get /accessGrants/bob_example_com`.
12. **Unauthorized Global Config Flip**: Non-admin attempts `update /appConfig/global` setting `onlyLvlActive: false` or invalid type `onlyLvlActive: "false"`.
