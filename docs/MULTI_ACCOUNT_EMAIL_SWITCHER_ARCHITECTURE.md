# Multi-Account Email Switcher — Architecture

**Audience:** Product, mobile, backend / CRM  
**Goal:** One email login can unlock **multiple Godwit client accounts**. After sign-in, the user can **toggle** which account is active in the app.  
**Status:** Architecture only — not implemented yet.  
**Builds on:** current magic-link auth (`docs/AUTH.md`), `app_users/{uid}`, `activeClientProfile`, tenant root `admins/{adminId}/clients/{clientId}`.

---

## 1. Product rule

| Concept            | Rule                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| **Email**          | Proves **who the person is** (Firebase Auth). One email = one Firebase UID = one login.                        |
| **Client account** | Proves **which CRM account they are using** (`adminId` + `clientId`). One email may link to **many** accounts. |
| **Active account** | Exactly **one** `adminId` + `clientId` is in scope at a time for Home, Trips, Payments, Requests, etc.         |
| **Toggle**         | Switching accounts does **not** re-send a magic link. Same session; new active scope.                          |

**Example**

```text
Email: himanshu@example.com   (one Firebase login)

Linked CRM accounts:
  A) admin_london / client_personal_9081   — "Himanshu Mehta"
  B) admin_london / client_family_2204     — "Mehta Family Trust"
  C) admin_dubai  / client_corp_7710       — "Mehta Corp (Dubai)"

After login → pick / restore last used → later switch from Profile.
```

This is **not** two people sharing a password. It is **one person** with access to several client records that share the same contact email (or an explicit membership link).

---

## 2. Current workflow (today) vs gap

### Today (single account)

```text
1. Enter email
2. assertRegisteredClientEmail  → at least one active app_users / CRM hit
3. Magic link → Firebase Auth (uid + email)
4. validateClientAccess(uid)    → app_users/{uid} has ONE clientId + adminId
5. establishClientSessionFromUser
6. setActiveClientProfile({ clientId, adminId, name, contactEmail })
7. All screens read that one profile
```

**Gap:** `AppUserProfile` and `app_users/{uid}` store a **single** `clientId` / `adminId`. Email lookups often use `limit(1)`, so a second account with the same email is invisible. There is no switcher UI.

### Target (multi account)

```text
1–3. Same magic-link login (email ownership unchanged)
4. Resolve ALL linked client accounts for that email / uid
5. If 1 account  → auto-select (same as today)
   If 2+ accounts → Account picker (or restore lastActive)
6. setActiveClientProfile(selected)
7. Profile → "Switch account" → toggle → clear feature cache → reload scoped data
```

---

## 3. Design principles

1. **Auth stays email-based.** Do not invent a second login per client account.
2. **Never trust the phone alone for authorization.** Switching updates the **active scope**; Firestore rules / BFF must still enforce that this `uid` (or email membership) may access that `clientId`.
3. **One active profile in memory.** All existing hooks that read `useActiveClientProfile()` keep working; only the **writer** and **list of linked accounts** change.
4. **CRM remains source of truth** for which clients exist. Mobile does not invent client accounts.
5. **Backward compatible.** Users with one linked account see no picker; behaviour matches today’s single-account path.

---

## 4. Data model

### 4.1 Recommended: membership list on the mobile identity

Keep Firebase Auth as today. Extend the entitlement so one login owns many accounts.

**Option A — Preferred for Godwit (explicit links)**

```text
app_users/{firebaseUid}
  email: "himanshu@example.com"
  role: "client"
  status: "active"
  # Legacy / default (still useful for claims & first paint)
  clientId: "client_personal_9081"      # last active or primary
  adminId: "admin_london"
  name: "Himanshu Mehta"
  lastActiveClientId: "client_personal_9081"
  lastActiveAdminId: "admin_london"
  linkedAccounts: [
    {
      adminId: "admin_london",
      clientId: "client_personal_9081",
      displayName: "Himanshu Mehta",
      contactEmail: "himanshu@example.com",
      label: "Personal",                 # optional CRM label
      status: "active"
    },
    {
      adminId: "admin_london",
      clientId: "client_family_2204",
      displayName: "Mehta Family Trust",
      contactEmail: "himanshu@example.com",
      label: "Family",
      status: "active"
    },
    {
      adminId: "admin_dubai",
      clientId: "client_corp_7710",
      displayName: "Mehta Corp (Dubai)",
      contactEmail: "himanshu@example.com",
      label: "Corporate",
      status: "active"
    }
  ]
```

**Option B — Query CRM by email (weaker)**

At login, `collectionGroup('clients')` where `contactEmail == email` and build the list. Works for “same email on many client docs”, but:

- Needs a reliable composite / collection-group index.
- Mixed casing / typos create duplicates or misses.
- Harder to **revoke** one account without changing the CRM email.
- Cross-tenant (`adminId`) access must still be allow-listed.

**Recommendation:** Use **Option A** as the entitlement store (provisioned by CRM / BFF). Optionally **sync** Option B into `linkedAccounts` when CRM staff attach an email to another client. Do not let the app invent memberships from raw CRM email alone in production.

### 4.2 Optional join table (scales better than a big array)

```text
app_user_memberships/{membershipId}
  uid: "firebaseUid"
  email: "himanshu@example.com"
  adminId: "..."
  clientId: "..."
  displayName: "..."
  status: "active" | "revoked"
  roleOnAccount: "owner" | "member"   # future Account Access
  createdAt, updatedAt
```

Query: `where('uid', '==', uid)` and `status == 'active'`. Same UX; cleaner for many accounts and audit.

### 4.3 Client document (CRM)

No requirement that emails be unique across `clients` **for this feature**. Two (or more) `admins/{adminId}/clients/{clientId}` docs **may** share `contactEmail`.

| Rule                           | Meaning                                          |
| ------------------------------ | ------------------------------------------------ |
| Same email on many **clients** | Allowed if intentional multi-account             |
| Same email on many **staff**   | Still discouraged (CRM login) — separate concern |

Provisioning must create / update membership rows whenever CRM links that email to a client.

### 4.4 Active session on device

`ActiveClientProfile` (already exists) remains the **single active account**:

```ts
{
  clientId: string;
  adminId: string;
  name: string;
  contactEmail: string; // login email (same across toggles)
  updatedAt: string;
}
```

Add a parallel in-memory / AsyncStorage list (not secret):

```ts
type LinkedClientAccount = {
  adminId: string;
  clientId: string;
  displayName: string;
  label?: string;
  status: 'active';
};

type LinkedAccountsState = {
  email: string;
  accounts: LinkedClientAccount[];
  activeClientId: string;
  activeAdminId: string;
};
```

SecureStore / session markers that store `clientId` must update on every switch so BFF scope matches the active account.

---

## 5. End-to-end flows

### 5.1 Sign-in (magic link — unchanged until entitlement)

```text
┌─────────────┐     ┌──────────────────────┐     ┌─────────────┐
│ Enter email │────►│ assertRegistered…    │────►│ Send link   │
└─────────────┘     │ Any linked account   │     └──────┬──────┘
                    │ active for this email│            │
                    └──────────────────────┘            ▼
                                              Tap link → Firebase Auth
                                                        │
                                                        ▼
                                              listLinkedAccounts(uid)
                                                        │
                         ┌──────────────────────────────┼──────────────────────────────┐
                         ▼                              ▼                              ▼
                   0 accounts                      1 account                      2+ accounts
                   Sign out / deny                 Auto-select                     Account picker
                         │                              │                              │
                         │                              └──────────┬───────────────────┘
                         │                                         ▼
                         │                         setActiveClientProfile(...)
                         │                         persist lastActive on app_users
                         │                                         ▼
                         │                                      Home
```

**`assertRegisteredClientEmail` change:** succeed if **any** active membership / `app_users` link exists for that email (not only the first CRM `limit(1)` hit).

**`validateClientAccess` change:** return profile **plus** `linkedAccounts[]`. Still require `role === 'client'` and `status === 'active'` on the identity. Default `clientId` / `adminId` = `lastActive*` if still in the linked list; else primary / first active.

### 5.2 First login with multiple accounts — Account picker

**Screen:** `AccountPickerScreen` (post-auth, before Home).

Shows each linked account:

- Display name
- Optional label (Personal / Family / Corporate)
- Tenant/branch hint if useful (e.g. London / Dubai)
- Email (same for all)

User taps one → `switchActiveClientAccount(adminId, clientId)` → Home.

**Remember choice:** write `lastActiveClientId` / `lastActiveAdminId` on `app_users` (or membership). Next cold start restores that account if still linked and active; otherwise show picker again.

### 5.3 Toggle after login (Profile)

**Entry:** Profile hub → **Switch account** (only if `linkedAccounts.length > 1`).

**Sheet / screen:** same list as picker; current account marked.

**On select:**

1. Validate target is still in `linkedAccounts` and `status === 'active'`.
2. `setActiveClientProfile(...)`.
3. Update SecureStore / session `clientId` (and any BFF scope).
4. Persist `lastActive*` to backend (best-effort).
5. **Clear React Query cache** for the previous `adminId`/`clientId` (or remove queries keyed by old scope).
6. Navigate to Home (or stay on Profile with refreshed header).

No new magic link. Firebase `uid` stays the same.

### 5.4 Single-account users

If only one linked account: hide Switch account; skip picker; identical to today’s UX.

---

## 6. What must update in the app (by layer)

| Layer                              | Today                     | Change for multi-account                                                   |
| ---------------------------------- | ------------------------- | -------------------------------------------------------------------------- |
| `assertRegisteredClientEmail`      | Finds “a” client          | Finds **any** active link for email                                        |
| `validateClientAccess`             | One `clientId`            | Identity + **list** of memberships                                         |
| `establishClientSessionFromUser`   | Sets one profile          | Sets profile from selected / last active                                   |
| `activeClientProfile`              | One active                | Unchanged shape; switcher rewrites it                                      |
| New: `linkedAccounts` store        | —                         | List for picker / Profile                                                  |
| New: `switchActiveClientAccount`   | —                         | Atomic switch + cache clear                                                |
| `AuthGate`                         | Session + profile present | Same; optionally block Home until account chosen when 2+                   |
| Home / Trips / Payments / Requests | Read active profile       | No per-screen change if they already use `adminId`/`clientId` from profile |
| Profile UI                         | Static name               | Show active name + Switch account                                          |
| Testing / `getClientByEmailOnly`   | `limit(1)`                | Testing tools need **list by email**, not first-only                       |

---

## 7. Backend / CRM / security

### 7.1 Provisioning (trusted only)

When CRM creates or edits a client:

- If mobile access is enabled for `contactEmail`, upsert `app_users` / `app_user_memberships` for that Firebase uid **or** queue pending invite by email until first login binds `uid`.
- Linking a second client with the same email **adds** a membership; it does **not** create a second Firebase user.
- Revoking access to one company: set that membership `status: revoked`; leave others intact. User stays logged in if another account remains.

### 7.2 Firestore rules / BFF

| Check                                       | Required                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Read `sales` for `clientId`                 | `uid` has active membership for that `adminId`+`clientId` (not merely “email matches”)                                                |
| Custom claims                               | Prefer short-lived claims for **active** account, refreshed on switch; or BFF passes active `clientId` and server verifies membership |
| Client cannot add itself to another account | Only CRM / admin API can write `linkedAccounts` / memberships                                                                         |

**Do not** accept an arbitrary `clientId` from the app body without membership proof (already stated in `AUTH.md`).

### 7.3 Cross-tenant

One email may span multiple `adminId`s. Switching Dubai ↔ London is allowed **only** if both memberships exist. UI should show enough context (name + city/tenant label) so the user does not confuse accounts.

---

## 8. UI sketch

### Account picker (first multi-account login)

```text
┌─────────────────────────────────────┐
│  Choose an account                  │
│  Signed in as himanshu@example.com  │
│                                     │
│  ┌───────────────────────────────┐  │
│  │ Himanshu Mehta                │  │
│  │ Personal · London             │  │
│  └───────────────────────────────┘  │
│  ┌───────────────────────────────┐  │
│  │ Mehta Family Trust            │  │
│  │ Family · London               │  │
│  └───────────────────────────────┘  │
│  ┌───────────────────────────────┐  │
│  │ Mehta Corp (Dubai)            │  │
│  │ Corporate · Dubai             │  │
│  └───────────────────────────────┘  │
│                                     │
│  [ Sign out ]                       │
└─────────────────────────────────────┘
```

### Profile — Switch account

```text
Profile
  Active: Mehta Family Trust
  himanshu@example.com

  [ Switch account ]     ← only if 2+ linked
```

---

## 9. Edge cases

| Case                               | Behaviour                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| Last active revoked                | Fall back to picker or sole remaining account                                                      |
| All memberships revoked            | Sign out; “No Godwit client account found”                                                         |
| Only one account left after revoke | Hide switcher; keep session                                                                        |
| Offline switch                     | Allow switch among **cached** linked list; block if target not cached; sync lastActive when online |
| Same display name on two accounts  | Show label / clientId suffix / city to disambiguate                                                |
| Account Access (family members)    | Future: memberships with `roleOnAccount`; switcher still picks one `clientId` scope                |
| Testing client-by-email            | Replace first-hit helpers with list APIs for QA                                                    |

---

## 10. Relation to existing modules

| Module                            | Relation                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `docs/AUTH.md`                    | Login / magic link unchanged; entitlement becomes multi-membership                                                 |
| `activeClientProfile`             | Remains the active scope API for all features                                                                      |
| `features/profile/account-access` | Different feature (who can use **this** account). Switcher is “which account am I in”. Can share UI patterns later |
| Trips / Payments / Requests       | Stay scoped to active `adminId`/`clientId`; after switch they refetch                                              |
| Sabre hotels (Phase 2)            | Bookings and quotes must key off **active** `clientId`                                                             |

---

## 11. Implementation phases (when building)

| Phase            | Work                                                                    | Outcome                        |
| ---------------- | ----------------------------------------------------------------------- | ------------------------------ |
| **0 — Contract** | Agree Option A vs membership collection; CRM provisioning rules         | Schema locked                  |
| **1 — Backend**  | Provision `linkedAccounts` / memberships; list + update lastActive APIs | Identity can return N accounts |
| **2 — Session**  | `listLinkedAccounts`, `switchActiveClientAccount`, cache clear          | Toggle works without UI polish |
| **3 — UI**       | Account picker + Profile Switch account                                 | Full UX                        |
| **4 — Rules**    | Firestore / BFF membership checks; claims refresh on switch             | Secure multi-tenant            |
| **5 — QA**       | Same email → 2 clients; revoke one; cold start lastActive               | Ready for pilot                |

---

## 12. One-page summary

```text
ONE EMAIL  ──►  ONE Firebase login (uid)
                      │
                      ├── linked account A  (adminId + clientId)
                      ├── linked account B
                      └── linked account C
                              │
                              ▼
                    ACTIVE account (toggle)
                              │
                              ▼
              Home · Trips · Payments · Requests
              (all use activeClientProfile only)
```

**Login proves email. Membership proves accounts. Toggle changes active scope. App screens keep reading one active profile.**
