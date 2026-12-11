# MA² Security Specification

## 1. Data Invariants
1. No unverified or unauthenticated user can read or write any collection.
2. Only verified emails (`request.auth.token.email_verified == true`) may interact with Firestore.
3. Non-admin users cannot self-assign `role: 'admin'` or `status: 'approved'` when creating `profiles/{uid}` or `memberships/{uid}`—every member registration requires a valid, unrevoked invitation code in `/invitations/{code}` with remaining uses.
4. Pending, rejected, and suspended accounts cannot read or write conversations, messages, posts, media, comments, likes, announcements, events, or other members' profiles.
5. PII (`email`) is strictly isolated in `/profiles/{uid}/private/account`, readable only by the owner or verified admins.
6. Only admins can create, revoke, or delete invitations, approve/reject/suspend/restore members, manage announcements, resolve reports, or update platform settings.
7. Chat participants can only read/write conversations and messages where they are listed in `participantIds` and `isApprovedMember()` is true.
8. Authors can only delete their own posts, comments, or mark their own messages as deleted (`senderId == request.auth.uid`), while admins retain moderation rights.
9. All document IDs (`isValidId`) are bounded `<= 128` chars matching `^[a-zA-Z0-9_\-]+$`, and all timestamps (`createdAt`, `updatedAt`) match `request.time`.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Self-promotion on signup: `profiles/{uid}` create with `role: 'admin'` by non-bootstrapped user -> `PERMISSION_DENIED`.
2. Self-approval on signup: `profiles/{uid}` create with `status: 'approved'` by non-bootstrapped user -> `PERMISSION_DENIED`.
3. Missing/fake invite code on signup: `profiles/{uid}` create with `inviteCode: 'FAKE'` -> `PERMISSION_DENIED`.
4. Unverified email spoof: `email: 'nithileshvarbk@gmail.com'` with `email_verified: false` -> `PERMISSION_DENIED`.
5. Shadow field injection: `posts/{id}` create with `{ ..., isFeatured: true }` -> `PERMISSION_DENIED`.
6. Pending user reading private chat: `conversations/{id}/messages` read while `status == 'pending'` -> `PERMISSION_DENIED`.
7. Non-participant reading DM: `conversations/{id}` get where `uid` not in `participantIds` -> `PERMISSION_DENIED`.
8. Member publishing announcement: `announcements/{id}` create by non-admin -> `PERMISSION_DENIED`.
9. PII scrape: `profiles/{otherUid}/private/account` read by non-admin non-owner -> `PERMISSION_DENIED`.
10. ID poisoning: `posts/{1500_char_id}` create -> `PERMISSION_DENIED`.
11. Timestamp backdating: `messages/{id}` create with client-forged `createdAt` != `request.time` -> `PERMISSION_DENIED`.
12. Deleting another member's post: `posts/{id}` delete where `authorId != request.auth.uid` by non-admin -> `PERMISSION_DENIED`.
13. E2EE user overwrite/delete: `users/{otherUid}` create/update or any `users/{uid}` delete -> `PERMISSION_DENIED`.
14. E2EE non-participant chat/message access: `chats/{chatId}` or `chats/{chatId}/messages/{messageId}` read/create by non-participant -> `PERMISSION_DENIED`.
15. E2EE participant list tampering: `chats/{chatId}` update modifying `participants` or creating chat with `participants.size() != 2` -> `PERMISSION_DENIED`.
16. E2EE message forgery/mutation: `chats/{chatId}/messages/{messageId}` create with spoofed `senderId` or missing `ciphertext`/`iv`, or any `update`/`delete` -> `PERMISSION_DENIED`.
