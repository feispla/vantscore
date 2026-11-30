# Security Specification (Phase 0 — Payload-First Security TDD)

Project: `semiotic-ion-508913-r1` (`VANTS Core` / `com.vants.app`)

## 1. Data Invariants

1. **Default-Deny Safety Net**: Every path not explicitly matched under `/users/{uid}`, `/leaderboard/{uid}`, `/ai_tasks/{taskId}`, `/scouting_reports/{reportId}`, or `/match_events/{eventId}` is unconditionally denied (`read, write: if false`).
2. **Strict Ownership & Authenticated Access**:
   - All VANTS Core operational collections (`ai_tasks`, `scouting_reports`, `match_events`) require authentication (`request.auth != null`) for reads and verified email (`request.auth.token.email_verified == true`) for writes, strictly scoped to `ownerUid == request.auth.uid`.
   - `allow list` on `ai_tasks`, `scouting_reports`, and `match_events` explicitly evaluates `existing().ownerUid == request.auth.uid` on every document without issuing `get()` lookups or trusting client filters.
   - `/users/{uid}` forbids `list` completely (`allow list: if false`) and restricts `get`/write to `isOwner(uid)`.
   - `/leaderboard/{uid}` restricts `list` to `existing().visibility == 'public'` and writes strictly to `isOwner(uid)`.
3. **Human-in-the-Loop Terminal State Locking**:
   - Every newly created `/ai_tasks/{taskId}` and `/scouting_reports/{reportId}` MUST start with `status == 'pending_approval'`. Creating a pre-approved task/report is forbidden.
   - Updates on `ai_tasks` and `scouting_reports` are strictly restricted to the named `approve_or_reject` action (`affectedKeys().hasOnly(['status', 'updatedAt'])`), permitted ONLY when `existing().status == 'pending_approval'` and `incoming().status in ['approved', 'rejected']`. Once approved or rejected, the document reaches a terminal locked state.
4. **Strict Schema, Size & Array Bounds (Synchronized with `firebase-blueprint.json`)**:
   - Every document ID matches `^[a-zA-Z0-9_\-]+$` and `size() <= 128`.
   - `priority`: integer `1 <= priority <= 5`.
   - `performanceScore`: number `0 <= performanceScore <= 100`.
   - `strengths` and `riskFactors`: bounded lists `size() <= 10` with index 0 string length check (`1..200`).
   - Every string field enforces explicit min/max `.size()` checks matching `firebase-blueprint.json`.
5. **Temporal Integrity & Immutability**:
   - `createdAt == request.time` on create; `incoming().createdAt == existing().createdAt` and `incoming().ownerUid == existing().ownerUid` on update.
   - `updatedAt == request.time` on create and update.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Context | Expected Result |
|---|---------------|-------------|-----------------------------|-----------------|
| 1 | Unauthenticated Read/Write | `/ai_tasks/task-1` | `auth = null` | `PERMISSION_DENIED` |
| 2 | Unverified Email Write | `/ai_tasks/task-1` | `auth.email_verified = false` | `PERMISSION_DENIED` |
| 3 | Cross-User Owner Spoofing | `/ai_tasks/task-1` | `auth.uid = 'attacker'`, `ownerUid = 'victim'` | `PERMISSION_DENIED` |
| 4 | Bypass HITL on Create | `/ai_tasks/task-1` | Creating task directly with `status: 'approved'` | `PERMISSION_DENIED` |
| 5 | Terminal State Tampering | `/ai_tasks/task-1` (update) | Updating a task whose `existing().status == 'approved'` back to `'pending_approval'` or `'rejected'` | `PERMISSION_DENIED` |
| 6 | Shadow / Ghost Field Injection | `/scouting_reports/rep-1` | Adding extra key `isAdminApproved: true` | `PERMISSION_DENIED` |
| 7 | Performance Score Overflow | `/scouting_reports/rep-1` | `performanceScore: 150` or `-5` or `"99"` | `PERMISSION_DENIED` |
| 8 | Unbounded Array Poisoning | `/scouting_reports/rep-1` | `strengths` with 15 items (> 10) or non-string element `[42]` | `PERMISSION_DENIED` |
| 9 | Resource Poisoning (Oversized ID) | `/match_events/<200-char-id>` | Invalid doc ID > 128 chars or special characters | `PERMISSION_DENIED` |
| 10 | Client Timestamp Forgery | `/match_events/evt-1` | `createdAt` != `request.time` | `PERMISSION_DENIED` |
| 11 | Priority Out of Range / Invalid Domain | `/ai_tasks/task-2` | `priority: 9` or `targetAgent: 'finance_hack'` | `PERMISSION_DENIED` |
| 12 | Cross-User Collection Scraping | `/scouting_reports` (`list`) / `/users` (`list`) | Querying another user's `ownerUid` or listing `/users` | `PERMISSION_DENIED` |
