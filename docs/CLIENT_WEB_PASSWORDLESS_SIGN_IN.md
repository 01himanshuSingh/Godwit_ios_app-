# Godwit Client Website: Passwordless Email Sign-In

This document specifies passwordless email sign-in and sign-up for the Godwit client website (Next.js). It follows the same Firebase project, collections, fields, and Cloud Functions as the Godwit client app, so a client can sign in to the app or the website with the same email and reach the same data.

It covers:

- the current app flow, step by step
- every Firestore collection and field used for sign-in
- the Cloud Functions involved
- the recommended Next.js session design
- the security rules the website needs
- differences from the current app code
- an implementation checklist

This document describes the design only. It does not change any app, website, Cloud Function, or Firebase setting.

---

## Contents

1. [Overview](#1-overview)
2. [Current App Sign-In Flow](#2-current-app-sign-in-flow)
3. [Current App Sign-Up Flow](#3-current-app-sign-up-flow)
4. [Firestore Collections and Fields](#4-firestore-collections-and-fields)
5. [Firebase Auth and Custom Claims](#5-firebase-auth-and-custom-claims)
6. [Cloud Functions](#6-cloud-functions)
7. [Website Sign-In Flow](#7-website-sign-in-flow)
8. [Website Sign-Up Flow](#8-website-sign-up-flow)
9. [Session Handling in Next.js](#9-session-handling-in-nextjs)
10. [Resolving `clientId` and `adminId`](#10-resolving-clientid-and-adminid)
11. [Firebase Setup for the Website](#11-firebase-setup-for-the-website)
12. [Required Security Rules](#12-required-security-rules)
13. [Errors and User Messages](#13-errors-and-user-messages)
14. [Differences from the Current App Code](#14-differences-from-the-current-app-code)
15. [Implementation Checklist](#15-implementation-checklist)
16. [Acceptance Tests](#16-acceptance-tests)
17. [Source Files](#17-source-files)

---

## 1. Overview

| Item                     | Value                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in method           | Firebase Auth **Email link (passwordless)**. No password is stored or used.                                                           |
| Proof of email ownership | Firebase Auth. After the link is opened, the user is signed in and Firebase provides the `uid`.                                       |
| Proof of client access   | `app_users/{uid}` in Firestore. It maps the Firebase `uid` to `adminId` and `clientId`.                                               |
| Client record            | `admins/{adminId}/clients/{clientId}` (the CRM client).                                                                               |
| Session                  | Firebase Auth ID token, exchanged on the website for a secure server session cookie (see [Section 9](#9-session-handling-in-nextjs)). |
| Staging project          | `debug-godwit-3bd83`                                                                                                                  |
| Production project       | `godwittravel-ec131`                                                                                                                  |

**Identity rules:**

- The Firebase Auth `uid` is **not** the CRM `clientId`. Never use the `uid` as a `clientId`.
- The website must never trust a `clientId` or `adminId` sent from the browser. It always reads them from `app_users/{uid}` for the verified `uid`.
- Access is granted only when `app_users/{uid}` has `role == "client"`, `status == "active"`, and non-empty `adminId` and `clientId`.

```mermaid
flowchart LR
    A[Client enters email] --> B{Eligible client?}
    B -- No --> X[Show: email not registered]
    B -- Yes --> C[Firebase sends email link]
    C --> D[Client opens link]
    D --> E[Firebase Auth signs in: uid]
    E --> F[Read app_users/uid]
    F --> G{role client, status active,<br/>adminId and clientId present?}
    G -- No --> Y[Sign out and show message]
    G -- Yes --> H[Create session with adminId, clientId, name]
    H --> I[Client website home]
```

---

## 2. Current App Sign-In Flow

Source: `src/auth/providers/AuthProvider.tsx`, `src/auth/services/magicLink/`, `src/lib/firebase/appUsers/`.

1. **Enter email.** The app trims and lowercases the email and checks its format.
2. **Eligibility check.** `assertRegisteredClientEmail()` queries Firestore directly:
   ```text
   app_users where email == <normalized email> limit 5
   ```
   The email is accepted when at least one document has `role == "client"`, `status == "active"`, and non-empty `clientId` and `adminId`.
   - In development only, if no `app_users` document matches, the app searches CRM clients (`collectionGroup("clients")` where `contactEmail == email`). Production builds must not use this fallback.
3. **Send the link.** Firebase Auth `sendSignInLinkToEmail(email, actionCodeSettings)` with `handleCodeInApp: true`, `android.packageName`, `iOS.bundleId`, and fallback URL `https://{authDomain}/finishSignIn`.
4. **Save pending state.** The app stores the email, send time, and mode (`signin`) locally for up to 1 hour, with a 60-second resend cooldown.
5. **Open the link.** The link opens the app. The app checks `isSignInWithEmailLink(link)` and calls `signInWithEmailLink(email, link)`. Firebase Auth returns the user and `uid`.
6. **Refresh the token.** `getIdTokenResult(true)` so custom claims (`role`, `clientId`, `adminId`) are current.
7. **Entitlement check.** `validateClientAccess(uid)` reads `app_users/{uid}`:
   - missing document → sign out, "No Godwit client account found."
   - `role != "client"` or `status != "active"` → sign out, "Your account does not have mobile app access."
   - missing `clientId` or `adminId` → sign out, "No Godwit client account found."
8. **Record login.** The app writes `app_users/{uid}.lastLoginAt = serverTimestamp()` without blocking sign-in.
9. **Create the session.** The app stores `clientId`, `adminId`, `name`, and email locally. Firebase Auth keeps the real ID and refresh tokens.
10. **Restore on restart.** On app start, Firebase Auth restores the user, and the app repeats steps 6 to 9.
11. **Sign out.** The app signs out of Firebase Auth and clears all local session data.

The app does **not** call a Cloud Function during sign-in.

---

## 3. Current App Sign-Up Flow

Source: `src/auth/services/signup/clientSignupApi.ts`, `src/auth/services/magicLink/sendMagicLink.ts`, backend `client-app-auth`.

| Step | What happens                                  | Collection or function                                                                                                     |
| ---- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1    | Check the email is free                       | Callable `checkClientSignupEmail` → returns `{ available }`                                                                |
| 2    | Send the email link                           | Firebase Auth `sendSignInLinkToEmail`                                                                                      |
| 3    | Open the link                                 | Firebase Auth creates the user; `uid` exists, no client yet                                                                |
| 4    | Enter name, phone, country code, accept terms | —                                                                                                                          |
| 5    | Create the CRM client                         | Callable `registerClientAccount` writes `admins/{adminId}/clients/{clientId}`                                              |
| 6    | Provision access                              | Trigger `onClientCreated` runs `provisionClient`: writes `app_users/{uid}`, `client_app_map/{clientId}`, and custom claims |
| 7    | Confirm                                       | Callable `getMyRegistrationStatus`, then refresh token and read `app_users/{uid}`                                          |

`registerClientAccount` rejects sign-up when:

- the email already belongs to another `app_users` client → "This email is already linked to another client account."
- the email already exists on a CRM client (`contactEmail`) → "This email is already used on a CRM client. Contact Godwit support."
- the Firebase user has no verified email.

Provisioning is asynchronous. After `registerClientAccount` returns, `app_users/{uid}` may not exist for a short time. The app refreshes the token and reads `app_users/{uid}`; if provisioning has not finished, sign-in shows an error and the user retries.

---

## 4. Firestore Collections and Fields

### 4.1 `app_users/{uid}` — client access record

Document ID is the Firebase Auth `uid`. Written only by the backend (`provisionClient`, `changeEmail`, disable and enable functions). The website may update only `lastLoginAt`.

| Field             | Type      | Written by                       | Used for                                                                 |
| ----------------- | --------- | -------------------------------- | ------------------------------------------------------------------------ |
| `uid`             | string    | Backend                          | Same as document ID                                                      |
| `email`           | string    | Backend                          | Lowercase email; sign-in and sign-up checks query this field             |
| `clientId`        | string    | Backend                          | CRM client ID                                                            |
| `adminId`         | string    | Backend                          | CRM admin (tenant) ID                                                    |
| `role`            | string    | Backend                          | Must be `"client"`                                                       |
| `status`          | string    | Backend                          | `"active"`, `"pending"`, `"disabled"` (app type also lists `"inactive"`) |
| `permissions`     | array     | Backend                          | Reserved; empty for clients                                              |
| `name`            | string    | Not written by `provisionClient` | Optional display name; may be missing                                    |
| `createdAt`       | timestamp | Backend                          | Provisioning time                                                        |
| `provisionedAt`   | timestamp | Backend                          | Provisioning time                                                        |
| `provisionedBy`   | string    | Backend                          | `"system"`                                                               |
| `provisionSource` | string    | Backend                          | e.g. `"client_created"`, `"email_updated"`                               |
| `source`          | string    | Backend                          | `"client_app_signup"` for self sign-up                                   |
| `lastLoginAt`     | timestamp | App after sign-in                | Last successful sign-in                                                  |
| `updatedAt`       | timestamp | Backend                          | Last provisioning update                                                 |

**Website read:** after sign-in, read `app_users/{uid}` and require `role == "client"`, `status == "active"`, and non-empty `adminId` and `clientId`.

### 4.2 `admins/{adminId}/clients/{clientId}` — CRM client

Read for display data after the entitlement check. The website must not write to it during sign-in.

| Field                     | Type    | Used for                                                       |
| ------------------------- | ------- | -------------------------------------------------------------- |
| `clientId`                | string  | CRM client ID (same as document ID)                            |
| `adminId`                 | string  | CRM admin ID                                                   |
| `name`                    | string  | Display name and greeting                                      |
| `contactEmail`            | string  | Client email used for provisioning and sign-up conflict checks |
| `contactPhone`            | string  | Phone number                                                   |
| `contactPhoneCountryCode` | string  | Phone country code                                             |
| `primaryContactName`      | string  | Contact name                                                   |
| `type`                    | string  | `"individual"` for self sign-up                                |
| `status`                  | boolean | CRM active flag                                                |
| `active`                  | boolean | CRM active flag                                                |
| `appOwnerUid`             | string  | Firebase `uid` that created the client through self sign-up    |
| `accountSource`           | string  | `"client_app_signup"` for self sign-up                         |
| `registrationChannel`     | string  | `"crm"`, `"mobile_app"`, or `"web"`                            |
| `registrationStatus`      | string  | `"active"` after self sign-up                                  |

Sign-up also writes CRM defaults (`address`, `city`, `country`, `billingCurrency: "USD"`, ledger totals, `termsAcceptedAt`, `termsVersion`, `signupCompletedAt`, and others). See `buildAppSignupClientDoc.js`.

### 4.3 `client_app_map/{clientId}` — provisioning lock

Backend only. Maps a client to its Firebase `uid` and prevents duplicate provisioning.

| Field         | Type                  |
| ------------- | --------------------- |
| `uid`         | string                |
| `email`       | string                |
| `adminId`     | string                |
| `leaseUntil`  | number (milliseconds) |
| `updatedAtMs` | number (milliseconds) |

The website must not read or write this collection.

### 4.4 `app_provisioning_logs` — provisioning results

Backend only. Used by support to see why a client was or was not provisioned. The website must not read or write it.

### 4.5 Collections not used for website sign-in

| Collection                                     | Note                                                             |
| ---------------------------------------------- | ---------------------------------------------------------------- |
| `collectionGroup("clients")` by `contactEmail` | Development-only fallback in the app. Do not use on the website. |
| `admins/{adminId}/customers/{customerId}`      | Travellers, not client accounts.                                 |

---

## 5. Firebase Auth and Custom Claims

| Item                         | Value                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| Provider                     | Email/Password with **Email link** enabled                                                           |
| User record                  | Created by Firebase when the link is opened. No password.                                            |
| Custom claims set by backend | `role: "client"`, `clientId`, `adminId`                                                              |
| Claims refresh               | After sign-in and after sign-up, refresh the ID token (`getIdToken(true)`) so new claims are present |

Claims are a convenience for security rules. `app_users/{uid}` remains the source of truth, because claims can be stale until the token refreshes.

---

## 6. Cloud Functions

Package: `client-app-auth` in the Cloud Functions repository.

| Function                  | Type                        | Called by website?                     | Purpose                                                                                                |
| ------------------------- | --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `checkClientEmail`        | Callable                    | **Yes, before sending a sign-in link** | Returns `{ eligible }` for an active or pending client. Never returns `uid`, `clientId`, or `adminId`. |
| `checkClientSignupEmail`  | Callable                    | Yes, before sign-up                    | Returns `{ available }`                                                                                |
| `registerClientAccount`   | Callable (requires sign-in) | Yes, after email verification          | Creates the CRM client. Accepts `registrationChannel: "web"`.                                          |
| `getMyRegistrationStatus` | Callable (requires sign-in) | Yes                                    | Returns `registered`, `provisioned`, `adminId`, `clientId`, `appUserStatus`, `registrationStatus`      |
| `onClientCreated`         | Firestore trigger           | No                                     | Provisions `app_users` and claims when a client with `contactEmail` is created                         |
| `onClientUpdated`         | Firestore trigger           | No                                     | Re-provisions or changes email when `contactEmail` changes                                             |
| `disableClientApp`        | Callable                    | No (admin)                             | Disables access and revokes refresh tokens                                                             |
| `enableClientApp`         | Callable                    | No (admin)                             | Restores access                                                                                        |

**Region:** the app currently calls functions in `us-central1`. The chat design states that chat functions run in `asia-south2`. Confirm the deployed region of the `client-app-auth` functions and configure the website with the same region. A wrong region returns `functions/not-found`.

`registerClientAccount` input:

```json
{
  "name": "Client Name",
  "contactPhone": "9876543210",
  "contactPhoneCountryCode": "+91",
  "termsAccepted": true,
  "termsVersion": "v1",
  "registrationChannel": "web"
}
```

`getMyRegistrationStatus` response:

```json
{
  "registered": true,
  "provisioned": true,
  "adminId": "ADMIN_ID",
  "clientId": "CLIENT_ID",
  "appUserStatus": "active",
  "registrationStatus": "active"
}
```

---

## 7. Website Sign-In Flow

The website uses the same steps as the app, with the changes in [Section 14](#14-differences-from-the-current-app-code).

### 7.1 Request the link

1. Validate the email format; trim and lowercase it.
2. Call `checkClientEmail({ email })`.
   - `{ eligible: false }` → show "This email is not registered with Godwit." Offer sign-up.
   - Callable error → show a connection or retry message. Do not send a link.
3. Call `sendSignInLinkToEmail(auth, email, actionCodeSettings)` with:
   ```ts
   {
     url: `${window.location.origin}/auth/complete?mode=signin`,
     handleCodeInApp: true,
   }
   ```
4. Store the email and mode (`signin`) in `localStorage` under a website-specific key, with the send time.
5. Show "Check your email" with resend after 60 seconds.

### 7.2 Complete the link

The client opens the link on any device or browser and lands on `/auth/complete`.

1. Confirm `isSignInWithEmailLink(auth, window.location.href)`.
2. Read the saved email. If it is missing (link opened on another device or browser), ask the client to enter the same email again.
3. Call `signInWithEmailLink(auth, email, window.location.href)`.
4. Remove the saved email.
5. Get the ID token and create the server session ([Section 9](#9-session-handling-in-nextjs)).
6. The server verifies the token, reads `app_users/{uid}`, and checks entitlement.
7. If entitlement fails, delete the session, sign out of Firebase in the browser, and show the message.
8. If it passes, update `lastLoginAt` and redirect to the page the client originally requested, or to the home page.

### 7.3 Link opened in the mobile app by mistake

A link sent from the website opens the website. A link sent from the app opens the app. Keep the two continue URLs separate.

### 7.4 Expired or used links

Firebase email links expire and can be used once. On `auth/invalid-action-code` or `auth/expired-action-code`, show "This sign-in link has expired or was already used. Request a new link." and return to the email form.

---

## 8. Website Sign-Up Flow

| Step | Website action                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Enter email → call `checkClientSignupEmail({ email })`. If not available, direct the client to sign in or contact Godwit.            |
| 2    | Send the email link with continue URL `/auth/complete?mode=signup`; save email and mode `signup`.                                    |
| 3    | Client opens the link → `signInWithEmailLink`. The Firebase user exists but has no client access.                                    |
| 4    | Show the details form: name, phone, country code, terms acceptance.                                                                  |
| 5    | Call `registerClientAccount` with `registrationChannel: "web"`.                                                                      |
| 6    | Poll `getMyRegistrationStatus` every 2 seconds, up to about 30 seconds, until `provisioned == true` and `appUserStatus == "active"`. |
| 7    | Refresh the ID token, create the server session, and redirect to the home page.                                                      |

If provisioning does not finish within the timeout, show "Your account is being set up. Please try again in a minute." and allow retry. `registerClientAccount` is idempotent, so repeating the call is safe.

Sign-up on the website and the app create the same CRM client. A client who signed up in the app can sign in on the website with the same email, and the reverse.

---

## 9. Session Handling in Next.js

The Firebase JS SDK alone keeps the session only in the browser. For Next.js, use a **server session cookie** so Server Components, route handlers, and middleware can identify the client securely.

### 9.1 Components

| Component        | Package             | Responsibility                                                              |
| ---------------- | ------------------- | --------------------------------------------------------------------------- |
| Browser Firebase | `firebase` (JS SDK) | Send the link, complete the link, call callable functions, get the ID token |
| Server Firebase  | `firebase-admin`    | Verify ID tokens, create and verify session cookies, read `app_users/{uid}` |

Never put the Admin SDK credentials in browser code.

### 9.2 Create the session

After `signInWithEmailLink` succeeds:

1. Browser calls `user.getIdToken()` and sends it to `POST /api/auth/session`.
2. Server verifies the ID token with `verifyIdToken(idToken, true)` (checks revocation).
3. Server rejects tokens whose `auth_time` is older than 5 minutes, so only a fresh sign-in can create a session.
4. Server reads `app_users/{uid}` with the Admin SDK and applies the entitlement check.
5. Server creates a session cookie with `createSessionCookie(idToken, { expiresIn })`. Recommended lifetime: 5 to 14 days.
6. Server sets the cookie:
   ```text
   name:     __session          (required name if served through Firebase Hosting)
   HttpOnly: true
   Secure:   true
   SameSite: Lax
   Path:     /
   ```
7. Server returns `{ adminId, clientId, name, email }` for display only.

### 9.3 Use the session

- **Middleware or layout:** verify the session cookie on protected routes. If invalid, redirect to `/sign-in`.
- **Server code:** `verifySessionCookie(cookie, true)` returns the `uid`; read `clientId` and `adminId` from `app_users/{uid}` (cache per request).
- **Browser code that reads Firestore directly:** keep Firebase Auth signed in in the browser, so Firestore security rules apply.

### 9.4 Refresh and revoke

- On each protected request, `checkRevoked: true` detects disabled clients, because `disableClientApp` revokes refresh tokens.
- Re-check `app_users/{uid}.status` on session verification, or at a short interval, so a disabled client loses access promptly.

### 9.5 Sign out

1. Browser calls `POST /api/auth/signout`.
2. Server clears the session cookie and optionally calls `revokeRefreshTokens(uid)`.
3. Browser calls Firebase `signOut(auth)` and clears any local client data.

### 9.6 What the session stores

| Value                 | Where                                                  | Trusted?                    |
| --------------------- | ------------------------------------------------------ | --------------------------- |
| Session cookie        | `HttpOnly` cookie                                      | Yes, verified on the server |
| `uid`                 | From verified cookie                                   | Yes                         |
| `clientId`, `adminId` | Read on the server from `app_users/{uid}`              | Yes                         |
| `name`, `email`       | Returned for display, or read from the client document | Display only                |

Do not store `clientId` in `localStorage` as proof of identity.

---

## 10. Resolving `clientId` and `adminId`

| Source                                | Field                                  | Order                                                          |
| ------------------------------------- | -------------------------------------- | -------------------------------------------------------------- |
| `app_users/{uid}`                     | `adminId`, `clientId`                  | Primary. Required for access.                                  |
| ID token claims                       | `adminId`, `clientId`                  | Optional shortcut after token refresh. Must match `app_users`. |
| `admins/{adminId}/clients/{clientId}` | `name`, `contactEmail`, `contactPhone` | Display data after entitlement passes.                         |
| `app_users/{uid}.name`                | `name`                                 | May be empty, because `provisionClient` does not write it.     |

Display name order: `clients.name`, then `app_users.name`, then the email.

All client data paths use both IDs, for example:

```text
admins/{adminId}/clients/{clientId}
admins/{adminId}/enquiries/{enquiryId}            (filtered by clientId)
admins/{adminId}/conversations/{clientId}
```

---

## 11. Firebase Setup for the Website

1. In the Firebase project, register a **Web app** and use its config in the Next.js environment variables.
2. Authentication → Sign-in method → enable **Email/Password** and **Email link**.
3. Authentication → Settings → **Authorized domains**: add the website domain (for example `clients.godwit.example`) and `localhost` for development.
4. Use the same Firebase project as the app (`debug-godwit-3bd83` for staging, `godwittravel-ec131` for production).
5. Configure the callable functions region to match the deployed `client-app-auth` functions.
6. Store Admin SDK credentials only on the server (for example Vercel or Cloud Run secrets).
7. Set up the Firebase Hosting rewrite or custom domain only if the website is served through Firebase Hosting; otherwise the `__session` cookie name is still safe to use.

---

## 12. Required Security Rules

Rules currently in the local repositories do not define `app_users`. Before the website or app reads `app_users` in production, add rules like these to the merged ruleset:

```javascript
match /app_users/{uid} {
  // A client can read only their own access record.
  allow get: if request.auth != null && request.auth.uid == uid;

  // Clients must not list or search app_users.
  allow list: if false;

  // A client can update only their own last login time.
  allow update: if request.auth != null
    && request.auth.uid == uid
    && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['lastLoginAt'])
    && request.resource.data.lastLoginAt == request.time;

  allow create, delete: if false;
}

match /client_app_map/{clientId} {
  allow read, write: if false;
}

match /app_provisioning_logs/{logId} {
  allow read, write: if false;
}

match /admins/{adminId}/clients/{clientId} {
  // Example: a client can read only their own client document.
  allow get: if request.auth != null
    && exists(/databases/$(database)/documents/app_users/$(request.auth.uid))
    && get(/databases/$(database)/documents/app_users/$(request.auth.uid)).data.adminId == adminId
    && get(/databases/$(database)/documents/app_users/$(request.auth.uid)).data.clientId == clientId;
}
```

Merge these with the existing CRM staff rules; do not remove staff access. Test in the Firebase Emulator with a client, another client, and staff.

Because the server uses the Admin SDK, server-side reads bypass rules. The server must still apply the entitlement check itself.

---

## 13. Errors and User Messages

| Situation                          | Detection                                                | Website message                                                                                       |
| ---------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Invalid email format               | Local check                                              | "Enter a valid email address."                                                                        |
| Email not registered               | `checkClientEmail` → `eligible: false`                   | "This email is not registered with Godwit."                                                           |
| Email already registered (sign-up) | `checkClientSignupEmail` → `available: false`            | "An account with this email already exists. Please sign in."                                          |
| Link expired or used               | `auth/invalid-action-code`, `auth/expired-action-code`   | "This sign-in link has expired or was already used. Request a new link."                              |
| Different email than the link      | `auth/invalid-email`                                     | "Use the same email address the link was sent to."                                                    |
| Too many requests                  | `auth/too-many-requests`, `functions/resource-exhausted` | "Too many attempts. Please wait a few minutes and try again."                                         |
| No client access                   | `app_users/{uid}` missing                                | "No Godwit client account found."                                                                     |
| Access disabled                    | `status != "active"` or revoked token                    | "Your account does not have client access. Please contact Godwit."                                    |
| Missing client mapping             | Empty `clientId` or `adminId`                            | "No Godwit client account found."                                                                     |
| CRM email conflict at sign-up      | `functions/already-exists`                               | Show the function message, e.g. "This email is already used on a CRM client. Contact Godwit support." |
| Email not verified                 | `functions/failed-precondition`                          | "Please verify your email link before continuing."                                                    |
| Provisioning slow                  | `getMyRegistrationStatus` not provisioned after timeout  | "Your account is being set up. Please try again in a minute."                                         |
| Network or offline                 | Callable or Auth network error                           | "Connection issue. Check your internet and try again."                                                |
| Wrong functions region             | `functions/not-found`                                    | Show a generic error; fix configuration.                                                              |

Sign-in and sign-up responses should not reveal whether an email exists beyond what `checkClientEmail` and `checkClientSignupEmail` already return.

---

## 14. Differences from the Current App Code

| Area                | Current app                                                | Website requirement                                    | App follow-up                                                              |
| ------------------- | ---------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------- |
| Sign-in email check | Queries `app_users` by email directly from the client      | Call `checkClientEmail`                                | Switch the app to `checkClientEmail` so rules can deny listing `app_users` |
| CRM email fallback  | Development only                                           | Do not implement                                       | Keep development only                                                      |
| Testing email login | Development only, no Firebase Auth                         | Do not implement                                       | Keep development only                                                      |
| Continue URL        | App link with `https://{authDomain}/finishSignIn` fallback | Website URL `/auth/complete`                           | None                                                                       |
| Session storage     | Firebase Auth persistence on device                        | `HttpOnly` server session cookie                       | None                                                                       |
| Sign-up channel     | `mobile_app`                                               | `web`                                                  | None                                                                       |
| Provisioning wait   | Reads `app_users/{uid}` once after registration            | Poll `getMyRegistrationStatus`                         | Consider the same retry in the app                                         |
| `lastLoginAt`       | Updated by the app                                         | Update on the server or allow only this field in rules | None                                                                       |
| Display name        | `app_users.name`, often empty                              | Read `clients.name` after entitlement                  | Consider the same in the app                                               |

---

## 15. Implementation Checklist

**Firebase and backend**

- [ ] Confirm the deployed region of `checkClientEmail`, `checkClientSignupEmail`, `registerClientAccount`, and `getMyRegistrationStatus`.
- [ ] Register the website as a Firebase Web app in staging and production.
- [ ] Add the website domain to Authorized domains.
- [ ] Merge and deploy the `app_users`, `client_app_map`, and client document rules after emulator tests.

**Website**

- [ ] Browser Firebase setup with Auth, Firestore, and Functions (correct region).
- [ ] Sign-in page: email form → `checkClientEmail` → `sendSignInLinkToEmail`.
- [ ] `/auth/complete` page: complete sign-in or continue sign-up.
- [ ] Email re-entry when the saved email is missing.
- [ ] Sign-up details form → `registerClientAccount` with `registrationChannel: "web"` → poll `getMyRegistrationStatus`.
- [ ] `POST /api/auth/session`: verify token, check entitlement, set session cookie.
- [ ] `POST /api/auth/signout`: clear cookie, revoke if required, client `signOut`.
- [ ] Middleware or layout guard for protected routes.
- [ ] Server helper that returns `uid`, `adminId`, `clientId`, and display name.
- [ ] Error mapping from [Section 13](#13-errors-and-user-messages).

---

## 16. Acceptance Tests

- [ ] An active client receives the email link and lands signed in on the website.
- [ ] The session contains the same `adminId` and `clientId` as the app for the same email.
- [ ] An unregistered email receives no link.
- [ ] A client whose `app_users.status` is `disabled` cannot sign in, and an existing session stops working.
- [ ] A link opened in a different browser asks for the email and then signs in.
- [ ] An expired or reused link shows the correct message.
- [ ] A new client can sign up on the website with `registrationChannel: "web"` and then sign in to the app with the same email.
- [ ] A CRM client email that already exists cannot self sign up and sees the support message.
- [ ] Refreshing the page keeps the session; signing out clears it on the server and in the browser.
- [ ] Changing `clientId` in browser storage or requests does not grant access to another client's data.
- [ ] A signed-in client cannot read another client's `app_users` or client document.

---

## 17. Source Files

**Client app**

| Area                           | File                                                       |
| ------------------------------ | ---------------------------------------------------------- |
| Auth state and flows           | `src/auth/providers/AuthProvider.tsx`                      |
| Send sign-in and sign-up links | `src/auth/services/magicLink/sendMagicLink.ts`             |
| Complete link and entitlement  | `src/auth/services/magicLink/completeMagicLink.ts`         |
| App link settings              | `src/auth/services/magicLink/actionCodeSettings.ts`        |
| Pending link state             | `src/auth/services/pendingAuthStorage.ts`                  |
| Sign-in email check            | `src/lib/firebase/appUsers/assertRegisteredClientEmail.ts` |
| Entitlement check              | `src/lib/firebase/appUsers/validateClientAccess.ts`        |
| Access record type             | `src/lib/firebase/appUsers/appUserTypes.ts`                |
| Sign-up callables              | `src/auth/services/signup/clientSignupApi.ts`              |
| Firebase Auth wrapper          | `src/lib/firebase/firebaseAuth.ts`                         |
| Callable functions helper      | `src/lib/firebase/functions.ts`                            |
| Existing auth notes            | `docs/AUTH.md`                                             |

**Cloud Functions (`client-app-auth`)**

| Area                           | File                                          |
| ------------------------------ | --------------------------------------------- |
| Function exports               | `cloud/index.js`                              |
| Sign-in eligibility            | `src/checkClientEmail.js`                     |
| Sign-up email check            | `src/clientSignup/checkClientSignupEmail.js`  |
| Sign-up registration           | `src/clientSignup/registerClientAccount.js`   |
| Sign-up client document        | `src/clientSignup/buildAppSignupClientDoc.js` |
| Registration status            | `src/clientSignup/getMyRegistrationStatus.js` |
| Provisioning                   | `src/provisionClient.js`                      |
| Constants and allowed channels | `src/constants.js`                            |
| Document paths                 | `src/paths.js`                                |
