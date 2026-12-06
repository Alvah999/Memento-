# Agent 03 — Auth / approval API contract

Source of truth for registration decide + manager multi-brand memberships.
Owned by Auth / Super Admin (this PR). Consume from Admin UI and any Agent 03 callers.

## Auth gates

| Helper | Rule |
|--------|------|
| `admin_require_super()` | Active `super_admin` membership (board triage; no MFA). |
| `admin_require_super_mfa()` | Super + JWT `aal2` (`require_privileged_mfa`). |
| Client | Before privilege-grant RPCs, call `supabaseMfaPrepareGate()` → enroll or challenge → verify → retry. |

`rpc_admin_control_board` stays readable at aal1. Decide / brand set / PII table RPCs require aal2.

## `rpc_registration_decide`

```
rpc_registration_decide(
  p_request_id uuid,
  p_action text,                 -- 'approve' | 'reject'
  p_role text default 'employee',-- approve: employee|manager|ceo|client
  p_reason text default '',
  p_brand_id uuid default null,  -- legacy single brand
  p_brand_ids uuid[] default null
) → jsonb
```

- Requires `admin_require_super_mfa()` (AAL2).
- Brand resolution: if `p_brand_ids` is non-null, use distinct non-null entries; else if `p_brand_id` set, use `[p_brand_id]`; else `{}`.
- All brand IDs must belong to the caller's org (`brand_not_found` otherwise).
- Approve: marks request approved, upserts `memberships`, inserts `brand_members` for each brand (`on conflict do nothing`). Managers may receive **multiple** brands in one call.
- Reject: terminal reject + notify; brands ignored.
- Errors: `invalid_action`, `not_found`, `conflict`, `validation`, `brand_not_found`, `mfa_required` / `42501`.

Approve response shape:

```json
{
  "id": "<request_uuid>",
  "status": "approved",
  "role": "manager",
  "brand_ids": ["…", "…"],
  "brands_assigned": 2
}
```

Reject response: `{ "id", "status": "rejected" }`.

### Frontend caller

```ts
decideRegistration(requestId, "approve", {
  role: "manager",
  brandIds: ["…", "…"], // preferred
  brandId: "…",         // optional legacy single
});
```

## `rpc_admin_set_brand_memberships`

```
rpc_admin_set_brand_memberships(
  p_user_id uuid,
  p_brand_ids uuid[]
) → jsonb
```

- Requires `admin_require_super_mfa()`.
- Target must have active org membership.
- Atomically **replaces** org-scoped `brand_members` for that user with `p_brand_ids` (delete missing + upsert listed). Empty array clears org brand memberships.
- RLS on `brand_members` remains enforced for direct DML; this RPC is `SECURITY DEFINER` after MFA gate.

Response:

```json
{
  "user_id": "…",
  "brand_ids": ["…"],
  "inserted": 1,
  "memberships": [{ "brand_id": "…", "name": "…" }]
}
```

### Frontend caller

```ts
supabaseAdminSetBrandMemberships(userId, brandIds);
```

## Client MFA helpers (`frontend/src/lib/supabase/mfa.ts`)

| Export | Purpose |
|--------|---------|
| `supabaseMfaStatus` | `{ aal, enrolled, factorId }` |
| `supabaseMfaStartEnroll` / `VerifyEnroll` / `CancelEnroll` | TOTP enroll |
| `supabaseMfaVerifyChallenge` | Step-up enrolled factor → aal2 |
| `supabaseMfaPrepareGate` | `ready` \| `challenge` \| `enroll` |

Admin Requests panel auto-prompts MFA on approve/reject when session is not aal2.

## Do not

- Call 5-arg `rpc_registration_decide(uuid,text,text,text,uuid)` — dropped.
- Grant decide / set-brand without aal2.
- Write `brand_members` from Agent 03 without the atomic RPC when replacing a manager's set.
