# Firestore Security Specification (Phase 0)

## Data Invariants
1. Every document under `/users/{userId}/raceArchives/{archiveId}`, `/users/{userId}/simArchives/{simId}`, and `/users/{userId}/preferences/{prefId}` belongs strictly to `userId` (`ownerId == request.auth.uid == userId`).
2. Only authenticated users with verified emails (`request.auth.token.email_verified == true`) may read, list, create, update, or delete their own archive documents.
3. Document IDs (`userId`, `archiveId`, `simId`, `prefId`) must strictly satisfy `^[a-zA-Z0-9_-]+$` and length `<= 128`.
4. `top4Predictions` is strictly bounded to `<= 4` entries, `officialTop6` to `<= 6` entries, and `rows` to `<= 24` entries.
5. `createdAt` and `updatedAt` must equal `request.time` on creation; `createdAt` and `ownerId` are immutable on update and `updatedAt` must equal `request.time`.
6. Every document under `/winningCoupons/{couponId}` (`ekonomik`, `genis`, `riskli`, `bot_ekonomik`, `bot_genis`) must have `dateStr >= '20261204'`, strictly 6 legs, verified creator `ownerId`, and allows updates only to `payoutTl`, `payoutLabel`, and `updatedAt`.
7. Every document under `/ganyanBotAnalyses/{analysisId}` is strictly non-PII, write-once immutable (`allow update: if false; allow delete: if false`), requires verified owner on creation, bounds `payloadJson <= 24000`, and allows public `get`/`list` only for `dateStr >= '20261204'`.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1/raceArchives/20261123_ANTALYA_1`.
2. Unverified email token (`email_verified: false`) attempting create/update/read.
3. Cross-user read/list/write (`auth.uid = "uid2"` targeting `/users/uid1/raceArchives/...`).
4. Identity spoofing (`ownerId: "uid1"` when `request.auth.uid == "uid2"`).
5. Ghost/shadow field injection (`isAdmin: true` or `extraField: "x"`) rejected by `hasOnly(...)`.
6. Oversized document ID (`archiveId` > 128 chars or containing `/` or `.`).
7. Invalid `raceDate` format (`"2026-11-23"` instead of `"20261123"`).
8. Unbounded array injection (`top4Predictions` with 5+ elements or `officialTop6` with 7+ elements).
9. Malicious string payload (`hippodromeName` > 100 chars or `city` > 80 chars).
10. Client-forged timestamps (`createdAt` or `updatedAt` != `request.time`).
11. Mutating immutable fields (`createdAt` or `ownerId` changed during update), or updating/deleting `/ganyanBotAnalyses/{analysisId}`.
12. Unscoped list query (`allow list` without `resource.data.ownerId == request.auth.uid` on private collections, or `dateStr >= '20261204'` on public collections).
