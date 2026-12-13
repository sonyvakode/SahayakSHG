# SahayakSHG Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` must have `uid == request.auth.uid`, valid bounded string lengths, and server-verified timestamps (`createdAt == request.time`, `updatedAt == request.time`).
2. Self-registration in `/users/{userId}` may only set `role` to `'member'` or `'customer'` (never `'leader'`, unless the caller is a verified admin).
3. `uid` and `createdAt` are immutable once created, and `role` cannot be escalated on update by non-admin callers.
4. PII (`email`, `organizationName`) is isolated in `/users/{userId}/private/info`, gated by parent existence (`exists(/databases/$(database)/documents/users/$(userId))`) and strictly readable/writable only by the owner (`request.auth.uid == userId`) or verified admin.
5. Unverified email tokens (`email_verified != true`) are rejected on all user profile and private reads/writes.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/users/user_1`**: `auth = null`.
2. **Unverified email write on `/users/user_1`**: `auth.token.email_verified = false`.
3. **Self-assigned leader escalation on create**: `{ uid: "user_1", displayName: "Attacker", role: "leader", preferredLanguage: "en", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`.
4. **Role escalation on update**: Updating `role` from `"member"` to `"leader"` as non-admin.
5. **Shadow / ghost field injection on create**: Including `"isVerified": true` or `"isAdmin": true` on `/users/user_1`.
6. **Cross-user UID spoofing**: User `"user_2"` creating `/users/user_2` with `uid: "user_1"`.
7. **Cross-user PII read**: User `"user_2"` reading `/users/user_1/private/info`.
8. **Client-forged timestamp on create**: Setting `createdAt` to a client `Timestamp` instead of `request.time`.
9. **Immutable `createdAt` mutation on update**: Modifying `createdAt` during an update to `/users/user_1`.
10. **Oversized string / resource exhaustion**: Setting `displayName` to a 500-character string (`> 140`).
11. **Invalid path variable ID**: Writing to `/users/bad$id!@#` violating `isValidId()`.
12. **Blanket collection list scraping**: Running `getDocs(collection(db, "users"))` as non-admin `"user_1"`.
