# Delete Client Account — Cloud Function Handoff

**Audience:** Cloud Functions architect and implementer  
**Status:** Design handoff from the mobile app. No function exists yet.  
**Date:** 31 December 2026  
**Mobile project:** `Godwit_ios_app-`  
**Functions package:** `client-app-auth` in the separate Cloud Functions repository  
**Callable region used by the app:** `us-central1`  
**Staging Firebase project:** `debug-godwit-3bd83`  
**Production Firebase project:** `godwittravel-ec131`

This document specifies the Cloud Function the mobile app will call when a signed-in client taps **Delete Account**.

It does **not** change app code, Cloud Functions, Firestore rules, or production data.

Related documents:

- [AUTH.md](./AUTH.md) — current mobile sign-in flow
- [CLIENT_WEB_PASSWORDLESS_SIGN_IN.md](./CLIENT_WEB_PASSWORDLESS_SIGN_IN.md) — `app_users` entitlement and existing auth callables

---

## Contents

1. [What the function must do](#1-what-the-function-must-do)
2. [Sign Out versus Delete](#2-sign-out-versus-delete)
3. [Data safety rule](#3-data-safety-rule)
4. [Delete architecture](#4-delete-architecture)
5. [Callable contract](#5-callable-contract)
6. [Firestore write](#6-firestore-write)
7. [What must not be written or deleted](#7-what-must-not-be-written-or-deleted)
8. [Auth session close](#8-auth-session-close)
9. [What happens after delete](#9-what-happens-after-delete)
10. [Why the app cannot do this itself](#10-why-the-app-cannot-do-this-itself)
11. [Do not reuse admin `disableClientApp` from the client](#11-do-not-reuse-admin-disableclientapp-from-the-client)
12. [Suggested files in the Functions repo](#12-suggested-files-in-the-functions-repo)
13. [Errors the app can map](#13-errors-the-app-can-map)
14. [How the mobile app will use this](#14-how-the-mobile-app-will-use-this)
15. [Acceptance tests](#15-acceptance-tests)
16. [Out of scope](#16-out-of-scope)

---

## 1. What the function must do

Create one authenticated HTTPS callable:

```text
deleteMyClientAccount
```

When a signed-in client confirms Delete Account, the function must:

1. Identify the caller only from `request.auth.uid`.
2. Soft-close mobile access by setting `app_users/{uid}.status` to `"disabled"`.
3. Keep every client record in the database.
4. Close the current Auth session so the old login cannot continue.
5. Return success so the app can sign out locally.

This is **access revocation**, not data deletion.

Do **not** set `app_users.status` to boolean `false`. That field is a string. Current sign-in allows only `"active"`.

---

## 2. Sign Out versus Delete

These are different actions. The function is only for Delete.

| Action             | Who runs it                        | What changes                                   | Can the client log in later?                    |
| ------------------ | ---------------------------------- | ---------------------------------------------- | ----------------------------------------------- |
| **Sign Out**       | App only. No Cloud Function.       | Clears the local login session.                | Yes. Same email can sign in again.              |
| **Delete Account** | App calls `deleteMyClientAccount`. | Sets `app_users/{uid}.status` to `"disabled"`. | No. Same email cannot sign in or sign up again. |

Sign Out must stay as it is. Delete must not reuse Sign Out as the only step.

---

## 3. Data safety rule

**All client data must remain safe in the database after Delete.**

The function must not hard-delete, overwrite, or empty:

- the CRM client document
- travellers / customers
- trips / sales
- invoices, payments, credits
- chat conversations and messages
- passport and visa files
- `app_users/{uid}` itself
- `client_app_map/{clientId}`
- Firebase Auth user record

Godwit staff and CRM must still be able to see the client after the app account is closed.

The only required Firestore update is:

```text
app_users/{uid}
  status: "disabled"
```

Keep `email`, `clientId`, `adminId`, and `role` on that document. Sign-up stays blocked because the email still belongs to an `app_users` row.

---

## 4. Delete architecture

```text
Profile
  Sign Out  → clear local session → Sign In screen
              app_users unchanged
              client can sign in again

  Delete Account
       → client confirms
       → app calls deleteMyClientAccount
              |
              +--> require request.auth.uid
              +--> read app_users/{uid}
              +--> set status = "disabled"
              +--> disable Firebase Auth user
              +--> revoke refresh tokens
              |
              X  do not touch CRM client, travellers, sales, chat, docs
       → app signs out locally
       → Sign In screen

Later sign-in
  app_users.status != "active"  → refuse

Later sign-up
  app_users email still exists  → refuse
```

The source of truth for mobile access is `app_users/{uid}`, not `admins/{adminId}/clients/{clientId}.status` and not `clients.active`.

---

## 5. Callable contract

| Item     | Value                                                            |
| -------- | ---------------------------------------------------------------- |
| Name     | `deleteMyClientAccount`                                          |
| Type     | HTTPS callable                                                   |
| Auth     | Required. Reject if `request.auth` is missing.                   |
| Region   | `us-central1`, same as the other `client-app-auth` app callables |
| Input    | None. Ignore any body the app might send.                        |
| Identity | `request.auth.uid` only                                          |

The app must **not** send `uid`, `clientId`, `adminId`, or email. The function resolves those from `app_users/{uid}`.

Suggested success response:

```json
{
  "ok": true,
  "alreadyDisabled": false
}
```

If the account is already `"disabled"`, return success. The action is idempotent:

```json
{
  "ok": true,
  "alreadyDisabled": true
}
```

Do not return CRM ids, tokens, or other client secrets.

---

## 6. Firestore write

**Path**

```text
app_users/{uid}
```

`uid` is the Firebase Auth uid of the signed-in caller.

**Required checks before write**

| Check                            | Failure               |
| -------------------------------- | --------------------- |
| `request.auth.uid` present       | `unauthenticated`     |
| `app_users/{uid}` exists         | `failed-precondition` |
| `role == "client"`               | `permission-denied`   |
| `clientId` and `adminId` present | `failed-precondition` |

**Merge write**

```js
{
  status: 'disabled',
  disabledAt: FieldValue.serverTimestamp(),
  disabledBy: 'client_self_delete'
}
```

Use merge. Do not replace the document. Do not clear `email`, `clientId`, `adminId`, `role`, or other existing fields.

`status` must be the string `"disabled"`. Allowed existing values in this system are `"active"`, `"pending"`, `"disabled"`, and `"inactive"`. Delete writes `"disabled"`.

---

## 7. What must not be written or deleted

The function must not:

| Target                                    | Rule                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `admins/{adminId}/clients/{clientId}`     | Do not update `status`, `active`, `contactEmail`, or any other field. Do not delete the document. |
| `admins/{adminId}/customers/{customerId}` | Leave travellers untouched.                                                                       |
| sales, invoices, payments                 | Leave finance records untouched.                                                                  |
| chat paths                                | Leave conversations and messages untouched.                                                       |
| Storage passport / visa files             | Do not delete files.                                                                              |
| `client_app_map/{clientId}`               | Leave the uid mapping in place.                                                                   |
| `app_users/{uid}`                         | Do not delete the document. Only disable it.                                                      |
| Firebase Auth user                        | Do not delete the user. Disable and revoke only.                                                  |

CRM boolean fields `clients.status` and `clients.active` are **not** the delete switch. Mobile access is controlled by `app_users.status`.

---

## 8. Auth session close

After the Firestore disable write, the function should also:

1. `auth.updateUser(uid, { disabled: true })`
2. `auth.revokeRefreshTokens(uid)`

This matches the existing admin `disableClientApp` session close, without using that callable from the client.

If the Firestore write succeeds and Auth disable fails, the function should still treat access as closed because sign-in already requires `app_users.status == "active"`. Prefer retrying Auth disable rather than rolling `status` back to `"active"`.

The mobile app will then run its existing local Sign Out and clear the on-device session.

---

## 9. What happens after delete

### Sign-in

Current app gates already refuse a non-active account:

- Before the magic link: `app_users` must have `role == "client"`, `status == "active"`, `clientId`, and `adminId`.
- After the link: `validateClientAccess` requires `status == "active"`.

A deleted account therefore cannot sign in.

### Sign-up

`checkClientSignupEmail` returns `available: false` if any `app_users` row already owns that email, regardless of status. Because Delete keeps the `app_users` document, the same email cannot sign up again.

### Auto provision

`provisionClient` already skips a disabled `app_users` record (`SKIPPED_DISABLED`). A later CRM edit must not silently set the account back to `"active"`.

### Re-open

Only Godwit staff may restore access, using the existing admin enable path:

- `enableClientApp`
- `app_users.status` back to `"active"`
- Auth user enabled

The client Delete button has no undo.

---

## 10. Why the app cannot do this itself

The mobile client must not write `app_users.status`.

Current entitlement rules allow the signed-in client to update only `lastLoginAt`. Create and delete of `app_users` are denied. The Cloud Function uses the Admin SDK and must still enforce the entitlement checks itself.

The app will only:

1. Call `deleteMyClientAccount`
2. On success, run the existing local Sign Out

---

## 11. Do not reuse admin `disableClientApp` from the client

`disableClientApp` already exists. It sets `status: "disabled"`, disables Auth, and revokes tokens. It is **not** the client Delete API.

Reasons:

- It is an admin / operations callable.
- It accepts `clientId` and optional `uid` from the caller.
- The current callable only checks that some user is authenticated. It does not prove the caller owns that `clientId`.

`deleteMyClientAccount` must ignore caller-supplied ids and act only on `request.auth.uid`.

Leave `disableClientApp` and `enableClientApp` unchanged for staff use.

---

## 12. Suggested files in the Functions repo

Package: `client-app-auth`

| File                                        | Change                                                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `src/clientSignup/deleteMyClientAccount.js` | **New.** Core logic for the signed-in uid.                                                              |
| `src/clientSignup/index.js`                 | Export `deleteMyClientAccount`.                                                                         |
| `src/index.js`                              | Export `deleteMyClientAccount`.                                                                         |
| `cloud/index.js`                            | Add callable `deleteMyClientAccount`. Require `req.auth`. Map errors with the existing `mapHttpsError`. |

Suggested core steps:

```text
deleteMyClientAccount(uid)
  1. reject if uid missing
  2. read app_users/{uid}
  3. reject if missing, role != client, or clientId/adminId missing
  4. if status already disabled → return { ok: true, alreadyDisabled: true }
  5. merge status=disabled, disabledAt, disabledBy=client_self_delete
  6. disable Auth user and revoke refresh tokens
  7. return { ok: true, alreadyDisabled: false }
```

Do not edit these existing functions as part of this work unless a later task asks for it:

- `checkClientEmail`
- `checkClientSignupEmail`
- `registerClientAccount`
- `getMyRegistrationStatus`
- `disableClientApp`
- `enableClientApp`
- `onClientCreated` / `provisionClient`

Those already support the post-delete behaviour described above.

---

## 13. Errors the app can map

Use existing callable codes. Do not leak stack traces.

| Situation                         | Code                  | Suggested message                              |
| --------------------------------- | --------------------- | ---------------------------------------------- |
| No auth session                   | `unauthenticated`     | Please sign in again.                          |
| `app_users` missing or incomplete | `failed-precondition` | Couldn’t close this account. Please try again. |
| `role` is not `client`            | `permission-denied`   | This account cannot be closed from the app.    |
| Unexpected failure                | `internal`            | Couldn’t close this account. Please try again. |

If the account is already disabled, return success, not an error. The app can then finish local Sign Out.

---

## 14. How the mobile app will use this

The app is not changing in this handoff. After the function is deployed, the app will:

1. Keep **Sign Out** as it is.
2. Add **Delete Account** on Profile, below Sign Out.
3. Ask the client to confirm. Copy should say app access will close and Godwit will keep the travel records.
4. Call `deleteMyClientAccount` with an empty body.
5. On success, run the existing Sign Out path and open Sign In.
6. On failure, stay signed in and show a retry message.

The app will not send `clientId` or `uid`. The app will not write Firestore for this action.

---

## 15. Acceptance tests

1. Signed-in active client calls `deleteMyClientAccount` → `app_users/{uid}.status` becomes `"disabled"`.
2. Same call again → success, `alreadyDisabled: true`, no other data change.
3. CRM client document is unchanged after delete.
4. Travellers, sales, invoices, chat, and document files are unchanged.
5. `app_users/{uid}` still exists, with the same `email`, `clientId`, and `adminId`.
6. Deleted client cannot sign in.
7. Deleted email cannot sign up.
8. Sign Out without Delete still allows the same client to sign in again.
9. Unauthenticated call is rejected.
10. Caller cannot disable another client by sending a different `clientId` or `uid`.
11. Staff `enableClientApp` can restore `"active"` later. Auto provision cannot.

---

## 16. Out of scope

- Hard delete of any client data
- Client self-restore
- Website UI
- Changing Sign Out
- Changing CRM `clients.status` or `clients.active`
- App implementation, until this function is created and deployed

The Cloud Functions mate should create and deploy `deleteMyClientAccount`. The mobile app will call that function only after it is live.
