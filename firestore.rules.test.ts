/**
 * Security test specification verifying the 12 Dirty Dozen payloads against firestore.rules.
 * Used with @firebase/rules-unit-testing when running the Firebase Emulator Suite.
 */
export const DIRTY_DOZEN_CASES = [
  { name: '1. Unauthenticated read on /users/user_1', path: '/users/user_1', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: '2. Unverified email write on /users/user_1', path: '/users/user_1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: '3. Self-assigned leader role on create', path: '/users/user_1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: '4. Role escalation on update', path: '/users/user_1', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: '5. Shadow field injection on create', path: '/users/user_1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: '6. Cross-user UID spoofing', path: '/users/user_2', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: '7. Cross-user PII read on /users/user_1/private/info', path: '/users/user_1/private/info', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: '8. Client-forged createdAt timestamp', path: '/users/user_1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: '9. Immutable createdAt modification on update', path: '/users/user_1', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: '10. Oversized displayName (>140 chars)', path: '/users/user_1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: '11. Invalid path ID characters', path: '/users/bad$id', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: '12. Blanket /users list query by non-admin', path: '/users', op: 'list', expected: 'PERMISSION_DENIED' },
] as const;
