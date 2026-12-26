# Security Specification & Red Team Audit Spec

## 1. Data Invariants
1. **Tenant Isolation**: Every document under `/studios/{uid}/...` belongs strictly to `uid`. No studio can read, list, create, update, or delete another studio's shows, transactions, packages, or settings.
2. **License Integrity**: A studio user can only register with `plan: 'trial'`, `isLocked: false`, and `expiresAt <= request.time + 8 days`. Users cannot extend their own `expiresAt`, change their own `plan`, or unlock `isLocked` — only the verified Super Admin (`PhanHoangTrong1997@gmail.com` with `email_verified == true`) can mutate licensing fields.
3. **Lock Enforcement**: When `studios/{uid}.isLocked == true`, the studio owner cannot create, update, or delete shows/transactions/packages.
4. **Timestamp Integrity**: `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on both create and update.
5. **PII Protection**: `/studios/{uid}` contains `email` and `phone` and is strictly readable only by the owner (`request.auth.uid == uid`) or verified Super Admin. `/appConfig/billing` stores only business bank QR receiving info and excludes personal email addresses.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Cross-Tenant Read**: Studio A (`uidA`) calls `get(/studios/uidB/shows/SH-123)`. -> DENIED.
2. **Cross-Tenant Write**: Studio A (`uidA`) creates a show at `/studios/uidB/shows/SH-999` with `ownerUid: uidA`. -> DENIED.
3. **Self-Upgrade License**: Studio A updates `/studios/uidA` changing `plan` from `'trial'` to `'lifetime'`. -> DENIED.
4. **Self-Extend Trial**: Studio A creates `/studios/uidA` with `expiresAt` set to year 2099. -> DENIED.
5. **Self-Unlock**: Locked Studio A updates `/studios/uidA` setting `isLocked: false`. -> DENIED.
6. **Admin Email Spoof**: Unverified user with `email: 'PhanHoangTrong1997@gmail.com'` and `email_verified: false` tries to list `/studios` or update `/appConfig/billing`. -> DENIED.
7. **Shadow Ghost Field**: Studio A creates a show with an extra ghost field `{ isVerifiedAdmin: true }`. -> DENIED (`keys().hasOnly(...)`).
8. **ID Poisoning**: Studio A tries to create a show at `/studios/uidA/shows/../../admin` or a 500-char ID. -> DENIED (`isValidId`).
9. **Locked Tenant Write**: Locked Studio A tries to create a transaction under `/studios/uidA/transactions/TC-1`. -> DENIED (Master Gate checks `isLocked == false`).
10. **Immutable Field Tamper**: Studio A updates a show and changes `createdAt` or `ownerUid`. -> DENIED.
11. **Terminal State Bypass**: Studio A tries to update a show that already has `trangThai == 'Hoàn tất'` without admin override (wait: what if studio needs to edit a note or un-complete? Let's ensure legitimate studio edits are allowed OR only lock `'Hủy'` / allow explicit status transitions while blocking value poisoning!). Let's verify in `DRAFT_firestore.rules` whether a user in `Index.html` can edit a completed show (e.g., to mark `daChiTho: true` from Sổ Thu Chi!). YES — in `Index_2f610cfa.html`, `saveTransactionsBatch` updates `lichChiTiet` (marking `daChiTho: true`) even on a show that might already be `Hoàn tất` or `Đã chụp`, and users can click "Sửa" on any show! So we should guard state validity via `trangThai in ['Đã cọc', 'Đã chụp', 'Hoàn tất', 'Hủy']` and validate `affectedKeys()` cleanly rather than locking owners out of marking crew paid!
12. **Array / String Exhaustion**: Studio A creates a show with `lichChiTiet` containing 100 items or `ghiChu` with 50KB string. -> DENIED (`size()` limits).
