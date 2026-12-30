# Godwit Mobile Chat Architecture

| Item       | Details                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform   | React Native (Expo) client app, Firebase JS SDK                                                                                                                                             |
| Version    | 3.1                                                                                                                                                                                         |
| Date       | 30 December 2026                                                                                                                                                                            |
| Supersedes | Production Chat Module and Workflow v3.0 (29 December 2026)                                                                                                                                 |
| Basis      | Godwit Mobile Chat Architecture v3.0, corrected against staging data and deployed functions                                                                                                 |
| Status     | App work for releases 1 and 2, Ask Godwit, and the in-chat sale picker is built. Sale-picker rules still need emulator testing and deploy before release. External work is in section 12.2. |
| Staging    | `debug-godwit-3bd83`                                                                                                                                                                        |
| Production | `godwittravel-ec131`                                                                                                                                                                        |

This document describes how the Messages screen works with the chat data that the CRM and Cloud Functions already use. **The app adds no Firestore collections or fields, and no stored data has to be migrated.** Migration happens only in app code.

Each client has one conversation with their Godwit team. The app and the CRM share the same Firestore documents. The app never calls a chat Cloud Function directly.

## Contents

1. [Verified Staging Facts](#1-verified-staging-facts)
2. [Architecture Decisions](#2-architecture-decisions)
3. [System Architecture](#3-system-architecture)
4. [Data Model Used by the App](#4-data-model-used-by-the-app)
5. [Cloud Functions](#5-cloud-functions)
6. [Mobile Workflows](#6-mobile-workflows)
7. [Code Reference](#7-code-reference)
8. [Security Rules and Index](#8-security-rules-and-index)
9. [Screen States](#9-screen-states)
10. [App Migration Plan](#10-app-migration-plan)
11. [Scale, Reliability, and Monitoring](#11-scale-reliability-and-monitoring)
12. [Acceptance Tests and Dependencies](#12-acceptance-tests-and-dependencies)

---

## 1. Verified Staging Facts

Checked read-only on `debug-godwit-3bd83` on 29 December 2026: 9 `app_users`, 4 conversations, and 38 messages. Production was not inspected and must be checked before release.

| Question                                | Finding                                                                                    | Effect on the app                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------- |
| Which message fields exist?             | All 38 messages use `sender.kind` and `visibility`. None has `senderType` or `isInternal`. | Use `sender.kind` and `visibility` only.      |
| What do the deployed functions test?    | `sender.kind` and `visibility`. All three are active in `asia-south2`.                     | Keep the current write shape.                 |
| Is the Auth UID the same as `clientId`? | No. All 9 accounts are mapped through `app_users/{uid}`.                                   | Resolve identity from `app_users/{uid}`.      |
| Where is the client's name?             | `admins/{adminId}/clients/{clientId}.name`. No `app_users` document has `name`.            | Read the name from the client record.         |
| Where is the client push token read?    | `admins/{adminId}/clients/{clientId}.fcmToken`, a single string.                           | Write that field.                             |
| Must the app write `chatLog`?           | No. The CRM writes it for card and media sends, deletions, and team changes.               | Never read or write it.                       |
| Who assigns staff?                      | The CRM. Saving a team also creates or updates the conversation. Functions assign nobody.  | Never choose staff.                           |
| Are deleted messages in use?            | 4 messages have `deletedAt`; 3 are client-visible and still hold their content.            | Show a placeholder.                           |
| Is the index ready?                     | `visibility` ascending, `createdAt` descending is ready.                                   | Keep the current query.                       |
| Are security rules enforced?            | No. Staging allows every read and write.                                                   | Deploy the rules in section 8 before release. |

---

## 2. Architecture Decisions

| Topic                | Decision                                                                              |
| -------------------- | ------------------------------------------------------------------------------------- |
| Message sender       | `sender.kind` is `client` or `godwit`.                                                |
| Internal notes       | Query `visibility == 'client'`, enforce it in rules, and check again in the mapper.   |
| Client unread count  | The CRM increments `unreadByClientCount`. The app only resets it.                     |
| `awaitingStaffReply` | The app sets `true` when sending. The CRM and `onStaffMessage` clear it on a reply.   |
| Staff unread count   | `onClientMessage` increments the `unreadByStaff` map.                                 |
| Deleted messages     | Read `deletedAt` and show "This message was deleted".                                 |
| Audit log            | `chatLog` is staff-only.                                                              |
| File path            | `chat-media/{adminId}/{clientId}/{domain}/{entityId}/{fileName}`.                     |
| Push token           | `clients/{clientId}.fcmToken`. One device per client until the backend supports more. |
| Archived state       | `status == 'archived'`.                                                               |
| Preview sender       | `lastMessageSenderKind`.                                                              |
| Firebase SDK         | JS SDK for Auth, Firestore, and Storage. Native SDK only for push.                    |
| Send method          | Transaction with an ID fixed before the first attempt, so retries cannot duplicate.   |

Do not add `senderType`, `senderId`, `isInternal`, `lastMessageBy`, `isActive`, or `fcmTokens`. Neither the CRM nor the deployed functions use them.

---

## 3. System Architecture

```mermaid
flowchart LR
    UI[MessagesScreen and HomeTabBar] --> H[ChatProvider and useChatMessages]
    H --> O[outbox.ts]
    O --> A[(AsyncStorage)]
    O --> R[chatRepository]
    H --> R
    R <--> F[(Firestore)]
    CRM[Godwit CRM] <--> F
    F --> CF[Cloud Functions]
    CF --> F
    CF --> P[FCM]
    P --> UI
    P --> CRM
```

### 3.1 Layer rules

1. Screens and components never call Firebase. Firebase imports stay in `src/lib/firebase/`.
2. The repository turns Firestore documents into normalized `ChatConversation` and `ChatMessage` objects. Raw snapshots never leave it.
3. The mapper turns normalized messages into `MessageThreadItemData`. Components know only that model.
4. `ChatProvider` owns everything that lives for the whole session. `useChatMessages` owns what lives while the screen is open.

### 3.2 Files

All paths are under `src/`.

| File                                           | Status         | Responsibility                                          |
| ---------------------------------------------- | -------------- | ------------------------------------------------------- |
| `lib/firebase/chat/chatTypes.ts`               | Update         | Normalized types, limits, and error codes               |
| `lib/firebase/chat/chatPaths.ts`               | Keep           | Document references and session checks                  |
| `lib/firebase/chat/chatSession.ts`             | Update         | Resolve, cache, and watch the session                   |
| `lib/firebase/chat/chatRepository.ts`          | Update         | Listen, paginate, send, mark read                       |
| `lib/firebase/chat/chatUpload.ts`              | New, release 2 | Attachment upload                                       |
| `lib/firebase/chat/chatPush.ts`                | New, release 2 | Push token and notification handling                    |
| `features/messages/chatFlags.ts`               | New            | Feature flag                                            |
| `features/messages/chatLifecycle.ts`           | Keep           | Logout bridge between `AuthProvider` and `ChatProvider` |
| `features/messages/data/mapChatMessage.ts`     | Update         | Normalized message to UI model, merging, timeline       |
| `features/messages/providers/ChatProvider.tsx` | Update         | Conversation listener, badge, outbox lifecycle          |
| `features/messages/hooks/useChatMessages.ts`   | Update         | Live window and older pages                             |
| `features/messages/outbox.ts`                  | Update         | Persistent queue and retries                            |
| `features/messages/schemas/messageTypes.ts`    | Update         | UI model                                                |
| `features/messages/screens/MessagesScreen.tsx` | Update         | Screen states and user actions                          |
| `features/messages/components/`                | Update         | Bubbles, cards, attachments, composer                   |

`ChatProvider` is mounted inside `AuthProvider` in `src/providers/AppProviders.tsx`. Chat reuses `validateClientAccess`, `useActiveClientProfile`, `HomeTabBar`, `requestMainTab`, and `src/ui/feedback/`.

### 3.3 Release scope

| Release | Features                                                                                                                                                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | Session, live text chat, pagination, unread badge, read status, offline queue, retry, archived and deleted states, logout cleanup, feature flag. The basic cards and attachment rows already built stay available. |
| 2       | Richer invoice, price, and trip cards; image thumbnails; push notifications; client uploads                                                                                                                        |
| Later   | Ask Godwit with linked record context                                                                                                                                                                              |

---

## 4. Data Model Used by the App

```text
app_users/{uid}                          role, status, adminId, clientId
admins/{adminId}/
  clients/{clientId}                     name, assignment fields, fcmToken
  conversations/{clientId}
    messages/{messageId}
    chatLog/{logId}                      staff-only audit trail

Storage: chat-media/{adminId}/{clientId}/{domain}/{entityId}/{timestamp}_{filename}
```

### 4.1 Conversation fields

| Field                                                                                                      | App reads | App writes                    |
| ---------------------------------------------------------------------------------------------------------- | --------- | ----------------------------- |
| `conversationId`, `adminId`, `clientId`, `clientName`                                                      | Yes       | On create                     |
| `lastMessageId`, `lastMessageText` (max 160), `lastMessageAt`                                              | Yes       | With each send                |
| `lastMessageSenderKind`, `lastMessageSenderName`, `lastMessageKind`, `lastMessageContextType`, `updatedAt` | Yes       | With each send                |
| `awaitingStaffReply`                                                                                       | Yes       | `true` with each send         |
| `unreadByClientCount`, `clientLastReadAt`                                                                  | Yes       | Reset only                    |
| `status`, `team`, `primaryRmStaffId`, `assignedStaffIds`, `createdAt`                                      | Yes       | On create                     |
| `unreadByStaffCount`, `unreadByStaff`, `unreadInternalByStaff`, `staffLastReadBy`                          | Never     | Empty defaults on create only |
| `lastInternalNoteAt`                                                                                       | Never     | Never                         |

Treat every field as optional when reading. Some existing conversations have no `lastMessageSenderName` or `unreadByStaff`.

### 4.2 Message fields written by the app

| Field                                                  | Value                                                                             |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `messageId`, `clientGeneratedId`                       | Generated once; equals the document ID                                            |
| `conversationId`, `adminId`, `clientId`                | From the session                                                                  |
| `sender`                                               | `{ kind: 'client', clientUserId: uid, name, initials }`                           |
| `visibility`                                           | `'client'`                                                                        |
| `channel`                                              | `'app'`                                                                           |
| `type`                                                 | `'media'` with files, else `'<domain>_query'` with a linked record, else `'text'` |
| `text`                                                 | Trimmed, 1 to 8,000 characters; may be empty for media                            |
| `attachments`                                          | `[]`, or up to 5 uploaded files (section 6.4)                                     |
| `linkedContext`                                        | `null`, or the record chosen with Ask Godwit or the sale picker                   |
| `invoiceDetailCard`, `tripDetailCard`, `priceRateCard` | `null`                                                                            |
| `createdAt`                                            | `serverTimestamp()`                                                               |

`name` is the exact value of `clients/{clientId}.name`, or `'Client'` if that value is missing or empty. The app does not write `deletedAt` or `deletedByStaffId`; a missing `deletedAt` means the message is not deleted.

### 4.3 Content written by the CRM

| Object              | Fields used by the app                                                                                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sender`            | `kind`, `staffId`, `name`, `title`, `initials`                                                                                                                                                  |
| `attachments[]`     | `id`, `name`, `mimeType`, `sizeBytes`, `storagePath`, `url`, `thumbnailUrl`                                                                                                                     |
| `linkedContext`     | `domain`, `entityId`, `referenceCode`, `title`, `subtitle`                                                                                                                                      |
| `invoiceDetailCard` | `billingKind`, `invoiceNo`, `eyebrow`, `statusBadge`, `title`, `billedToLabel`, `serviceDateLabel`, `issuedDateLabel`, `currency`, `totalAmount`, `billingNotes`, `documentUrl`, `documentName` |
| `priceRateCard`     | `serviceType`, `eyebrow`, `title`, `datesLabel`, `currency`, `validUntil`, `rateOptions[]` (`optionId`, `name`, `rateLabel`, `totalAmount`, `inclusions`)                                       |
| `tripDetailCard`    | `serviceType`, `eyebrow`, `title`, `datesLabel`, `status`, `highlights[]`, `confirmationNo`, `voucherUrl`                                                                                       |

Cards are read-only. The invoice card has no line items, and the app does not write `clientActionState` or `selectedOptionId`.

### 4.4 Rendering

Check these conditions in order:

| Condition                      | Show                                         |
| ------------------------------ | -------------------------------------------- |
| `visibility` is not `'client'` | Nothing                                      |
| `deletedAt` is set             | "This message was deleted"                   |
| `invoiceDetailCard` is present | Invoice card with total and document action  |
| `priceRateCard` is present     | Price card with one row per rate option      |
| `tripDetailCard` is present    | Trip card with highlights and voucher action |
| `attachments` is not empty     | Image thumbnails and file rows               |
| `text` is not empty            | Text bubble                                  |
| Anything else                  | "Godwit shared an update."                   |

A card or attachment message keeps its `text` and `linkedContext` alongside the main content. `sender.kind == 'client'` is the client; every other sender is Godwit. Open only HTTPS links.

---

## 5. Cloud Functions

These functions are deployed on staging in `asia-south2`. Their source is not in the local backend repository, so recover it before anyone redeploys them.

| Function                 | Trigger                                                | What it does today                                                                                                                                                                       | What the app does                |
| ------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `onClientMessage`        | New message with `sender.kind == 'client'`             | Sets `awaitingStaffReply`, rewrites preview fields, increments `unreadByStaff` for assigned staff, and pushes to team members or the primary RM                                          | Writes the message               |
| `onStaffMessage`         | New message with `sender.kind == 'godwit'`             | For visible replies: clears `awaitingStaffReply`, rewrites preview fields, updates staff counters, and pushes to `clients.fcmToken`. For internal notes: updates internal metadata only. | Shows the badge and handles taps |
| `onConversationAssigned` | `assignedStaffIds` changes on an existing conversation | Pushes to added and removed members                                                                                                                                                      | Shows the updated team header    |

- Functions run after the write and do not retry on failure. The message stays saved even if a count or push is lost.
- **Sent** means Firestore accepted the message, not that staff received or read it.
- Only the CRM increments `unreadByClientCount`. `onStaffMessage` must not start doing so.
- Resetting the count to zero can hide a reply that lands just before the reset. This is accepted for release 1.
- The push payload is `{ adminId, clientId, type: 'client_message' }`. It has no `messageId`.

---

## 6. Mobile Workflows

### 6.1 Start session

1. Restore the Firebase login. `AuthProvider` validates access through `validateClientAccess`.
2. Check the feature flag. If chat is off, start nothing.
3. Read `app_users/{uid}`, require `role == 'client'` and `status == 'active'`, and match `adminId` and `clientId` with the active profile.
4. Save the verified session under `chat-session:{uid}` in AsyncStorage.
5. Start one listener on `app_users/{uid}` and one on the conversation. Restore the outbox and flush it.
6. Stop chat and clear the cached session if access is removed or the mapping changes.

**Offline start.** If the read fails because of the network, use the cached session only when the same UID is signed in and the cached IDs match the active profile. A cached session can show and extend the outbox, but cannot read or write Firestore. On reconnect, verify the session again before flushing.

### 6.2 Open and read

1. Listen to the newest 50 messages while the screen is focused and the app is active.
2. Show the welcome state only when the server confirms an empty result. Opening the screen writes nothing.
3. Load 30 older messages at a time and merge by ID.
4. Keep loaded messages in memory for the session when the client switches tabs. If the next live window does not overlap them, reset to that window.
5. Mark read only when the latest messages are visible and `unreadByClientCount > 0`, after a 600 ms debounce. Retry on reconnect and focus.
6. Older pages are not live. A deletion there appears after the history is reloaded.

### 6.3 Send

1. Validate the text, create `messageId`, save it to the outbox, and only then clear the input.
2. Flush one message at a time, in order, each in its own transaction.
3. If the message already exists from this user, treat the retry as successful.
4. If no conversation exists, create it in the same transaction. Copy `primaryRmStaffId`, `assignedStaffIds`, and `assignedTeam` unchanged from the client record, as the CRM does. Rules reject any other value, so the client still cannot choose staff. Use `status: 'pending'`.
5. On success, remove the item from storage and keep the bubble until the listener delivers it.
6. Retry network and transient errors with backoff from 1 second up to 60 seconds, plus jitter.
7. Mark permission, validation, and archived errors as failed.
8. A failed message pauses the queue. Later messages show "Waiting to Send". The failed one offers **Retry** and **Remove**.

### 6.4 Attachments (release 2)

1. Allow up to 5 files: JPEG, PNG, or WebP up to 10 MB and PDF up to 20 MB. Convert HEIC to JPEG.
2. Copy picked files into app storage so they survive a restart.
3. Fix each path when the file is queued:

   ```text
   chat-media/{adminId}/{clientId}/general/client-uploads/{messageId}_{index}_{safeFileName}
   ```

   The separate `client-uploads` folder keeps client uploads apart from CRM files, because the CRM stores internal-note files in the same `chat-media` tree.

4. Read the file as a Blob and upload with `uploadBytesResumable`. On retry, reuse a file that already exists at that path.
5. After every upload finishes, send one `media` message. Each attachment uses the CRM shape, with `domain: 'general'`, `linkedEntityId: null`, and `docKind: 'other'`.
6. Delete the local copies after sending, removing, or logging out.

### 6.5 Push (release 2)

1. Explain why notifications help, then ask for permission on iOS and Android 13 or later.
2. Get the FCM token and save it to `clients/{clientId}.fcmToken`. Save it again on token refresh.
3. Register `setBackgroundMessageHandler` in a custom entry file that then loads `expo-router/entry`.
4. Handle `onMessage`, `onNotificationOpenedApp`, and `getInitialNotification`.
5. Accept only `type == 'client_message'` with matching `adminId` and `clientId`, then call `requestMainTab('messages')`. Hold the tap until the session is ready, and deduplicate by the FCM message ID.
6. Show no banner while the chat is open.

This needs `@react-native-firebase/app`, `@react-native-firebase/messaging`, and a development or EAS build. Version 26 is used because version 27 does not support the app's static iOS frameworks.

Put `GoogleService-Info.plist` and `google-services.json` in `firebase/<APP_ENV>/` or the repo root, or supply them through the `GOOGLE_SERVICES_PLIST` and `GOOGLE_SERVICES_JSON` EAS file variables. iOS also needs an APNs key in Firebase. Without these files, and in Expo Go, the app runs with push turned off.

### 6.6 Logout or account switch

1. Warn if messages are unsent.
2. Stop the outbox and listeners, and revoke the session so late callbacks are ignored.
3. In release 2, clear `fcmToken` only if it still equals this device's token, with a short timeout. Then delete the local token.
4. Clear the outbox, cached session, cached history, drafts, and local files.
5. Sign out.

### 6.7 Ask Godwit (later)

Open the same conversation with a removable context chip. The message carries `linkedContext` and the matching `enquiry_query`, `sale_query`, or `invoice_query` type, and the preview carries `lastMessageContextType`. The chip applies to the next message only. With files attached, the type stays `media` and `linkedContext` is kept.

| Entry point               | `domain`  | `entityId`               |
| ------------------------- | --------- | ------------------------ |
| Trip detail               | `sale`    | `saleId`                 |
| Invoice detail            | `invoice` | `invoiceId`, or `saleId` |
| Request sent confirmation | `enquiry` | `enquiryId`              |
| Messages, sale picker     | `sale`    | `saleId`                 |

### 6.8 In-chat sale reference

On Messages, the client picks a current or upcoming sale, the sale sits as a removable chip, then they type a question and send. Staff see the same linked-trip chip they already get from Ask Godwit. This reuses the send path, outbox, and chip. It adds no collection and no message field. The client must not write `tripDetailCard`, `chatLog`, or staff fields.

Trip-detail **Ask Godwit** already builds this context. The missing piece is choosing the sale inside chat.

#### Flow

```text
Messages
  tap "Ask about a trip" next to the attach button
    -> load current and upcoming sales for this adminId + clientId
    -> pick one sale
    -> show chip: TRIP · confirmationNo · title
  type question (required)
  Send
    -> queue message with linkedContext
    -> transaction writes:
         type: sale_query
         lastMessageKind: sale_query
         lastMessageContextType: sale
         linkedContext: {
           domain: sale,
           entityId: saleId,
           referenceCode: confirmationNo or empty,
           title: displayTitle,
           subtitle: date · city   // omitted when there is no date or city
         }
         text: the question
    -> CRM inbox shows TRIP
    -> staff open the thread and see the chip + question
```

The chip attaches to the next message only, same as Ask Godwit. With files attached, the type stays `media` and `linkedContext` is kept.

#### Sales list

Read `admins/{adminId}/clients/{clientId}/sales/{saleId}` through the existing sales helpers. Do not add a collection.

`getClientUpcomingSales` already returns current trips. Its default is `includeCurrent: true`, so a trip whose travel date is today is included with later dates. Cancelled sales stay hidden unless `includeCancelled` is true. Trips with no travel date stay out, because their bucket is `unknown`. `getClientUpcomingSalesPage` uses the same default when the mode is `upcoming`. Past trips are out of scope for this picker.

Use only fields already on `ClientSaleTrip`:

| Field           | Source                                                  |
| --------------- | ------------------------------------------------------- |
| `entityId`      | `saleId`                                                |
| `referenceCode` | `confirmationNo`, or `''`                               |
| `title`         | `displayTitle`                                          |
| `subtitle`      | Travel date and city, only when at least one is present |

Never send `undefined`. Firestore rejects it. If there is no date or city, leave `subtitle` out of the queued context. The writer may then store `null`, matching the CRM.

Ask Godwit on trip detail and the chat picker must call one shared mapper, so the same sale produces an identical `linkedContext`.

#### App work

1. Messages: an **Ask about a trip** action next to the attach button.
2. A picker sheet that lists current and upcoming sales for this session's `adminId` and `clientId`.
3. The picker has loading, empty, error, and offline states. Offline uses only sales already loaded in this session; it does not invent a sale.
4. Reuse the composer chip, outbox, and send. Attach the picked `ChatLinkedContext`.
5. Clear the chip once the message is queued, and again on account switch. A chip kept for the previous client must not appear for the next one.
6. Keep `linkedContext` on the stored queue entry, so a retry after a restart still has it. The current outbox already stores and resends that field; do not drop it.
7. Keep Ask Godwit on trip detail.

#### Rules, emulator, and release order

Do not rely on open staging. If staging accepts every write, a successful test only proves the screen and the CRM, not that the message will pass real rules.

Write the rules with the picker, test them in the emulator, and deploy them before the app release. Rules must allow all of these:

- Message `type: 'sale_query'` with `linkedContext`
- Preview `lastMessageKind: 'sale_query'`
- Preview `lastMessageContextType: 'sale'`
- The sale document exists under this client's `sales` path

Plain text messages must still require `linkedContext == null`.

Sale-reference checks to add, not the full rule:

```javascript
let c = request.resource.data.linkedContext;

c.keys().hasOnly(['domain','entityId','referenceCode','title','subtitle'])
&& c.domain == 'sale'
&& c.entityId is string
&& c.title is string
&& exists(/databases/$(database)/documents/admins/$(adminId)/clients/$(clientId)/sales/$(c.entityId))
```

`sendChatMessage` writes only `domain`, `entityId`, `referenceCode`, `title`, and `subtitle` when a subtitle exists. A missing reference is stored as `null`. A missing subtitle is left out. The emulator must use this exact object. A made-up `saleId` must be rejected. Older client messages may still contain the CRM null fields `serviceType`, `statusBadge`, and `amountLabel`; rules apply to new writes only.

The section 8 preview rule already sets `lastMessageKind` from the message type and `lastMessageContextType` from `linkedContext.domain`. Keep that. Do not leave the sale query allowed only because staging is open.

Suggested order: picker and rules together, emulator tests, deploy rules, then the staging checks in section 12.1.

#### Outside the app

- Backend owns the rule deploy. Section 8 proposed rules have not been run in the emulator.
- CRM needs no UI change if it already shows the client linked-context chip. Inbox tags `sale` or `sale_query` as `TRIP`. The thread chip shows `domain`, `referenceCode`, `title`, and `subtitle`.
- `onClientMessage` must still raise the staff count and send the staff push for `sale_query`.

---

## 7. Code Reference

The existing functions in `chatRepository.ts` remain the base. The snippets below show only the changes.

### 7.1 Types

```ts
// chatTypes.ts
export type ChatMessage = {
  // ...existing fields
  isDeleted: boolean;
};

// messageTypes.ts
export type MessageThreadItemData = {
  // ...existing fields
  isDeleted?: boolean;
};
```

### 7.2 Normalize a document

```ts
// chatRepository.ts, inside mapDocument
if (data.visibility !== 'client' || !matchesScope(s, data)) return null;

const sender = record(data.sender) ?? {};
const kind: ChatSenderKind = sender.kind === 'client' ? 'client' : 'godwit';
const isDeleted = data.deletedAt != null;

// When isDeleted, drop the content here so it never reaches UI state.
return {
  // ...existing identity, sender, and cursor fields
  isDeleted,
  text: isDeleted ? '' : str(data.text),
  attachments: isDeleted ? [] : mapAttachments(data.attachments),
  linkedContext: isDeleted ? null : mapContext(data.linkedContext),
  invoiceDetailCard: isDeleted ? null : mapInvoice(data.invoiceDetailCard),
  tripDetailCard: isDeleted ? null : mapTrip(data.tripDetailCard),
  priceRateCard: isDeleted ? null : mapPrice(data.priceRateCard),
};
```

### 7.3 Send

```ts
// chatRepository.ts, inside the sendChatText transaction
const sent = await tx.get(msg);
const current = await tx.get(conv);
const client = record((await tx.get(clientRef(s))).data()) ?? {};
assertChatSession(s);
// ...existing duplicate, scope, and archived checks

const name = str(client.name) || 'Client';
// Use `name` for sender.name, sender.initials, lastMessageSenderName, and clientName.

if (!current.exists()) {
  tx.set(conv, {
    ...preview,
    // ...existing defaults
    clientName: name,
    primaryRmStaffId: client.primaryRmStaffId ?? null,
    assignedStaffIds: client.assignedStaffIds ?? [],
    team: client.assignedTeam ?? [],
  });
}
```

### 7.4 Listen, paginate, mark read

```ts
const visible = (s: ChatSession) =>
  query(messagesRef(s), where('visibility', '==', 'client'), orderBy('createdAt', 'desc'));

// listenLatestMessages: limit(51), { includeMetadataChanges: true }
// loadOlderMessages:    startAfter(snapshot), limit(31)
// The extra document only tells whether more history exists.

// markChatConversationRead, inside a transaction when unreadByClientCount > 0:
tx.update(ref, { unreadByClientCount: 0, clientLastReadAt: serverTimestamp() });
```

### 7.5 Push token

```ts
await updateDoc(clientRef(s), { fcmToken: token });

// Logout: do not remove a token that another device has saved since.
await runTransaction(db, async (tx) => {
  const snap = await tx.get(ref);
  if (snap.data()?.fcmToken === token) tx.update(ref, { fcmToken: null });
});
```

---

## 8. Security Rules and Index

### 8.1 Firestore rules

These are proposed client rules and have not been run in the Emulator. Merge them into the full production rules inside `match /databases/{database}/documents`, keep staff permissions, and remove the open `/{document=**}` rule. Any broader matching rule overrides these limits. The rest of the app also needs its own rules before that open rule is removed.

```javascript
function userPath() {
  return /databases/$(database)/documents/app_users/$(request.auth.uid);
}
function isChatClient(adminId, clientId) {
  return request.auth != null && exists(userPath())
    && get(userPath()).data.role == 'client'
    && get(userPath()).data.status == 'active'
    && get(userPath()).data.adminId == adminId
    && get(userPath()).data.clientId == clientId;
}
function previewFields() {
  return ['lastMessageId', 'lastMessageText', 'lastMessageAt',
    'lastMessageSenderKind', 'lastMessageSenderName', 'lastMessageKind',
    'lastMessageContextType', 'awaitingStaffReply', 'updatedAt'];
}

match /app_users/{uid} {
  allow get: if request.auth != null && request.auth.uid == uid;
}

// Release 2. Read access to the client record comes from the app's existing rules.
match /admins/{adminId}/clients/{clientId} {
  allow update: if isChatClient(adminId, clientId)
    && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['fcmToken'])
    && (request.resource.data.fcmToken == null
      || (request.resource.data.fcmToken is string
        && request.resource.data.fcmToken.size() > 0
        && request.resource.data.fcmToken.size() <= 4096));
}

match /admins/{adminId}/conversations/{clientId} {
  function client() {
    return get(/databases/$(database)/documents/admins/$(adminId)/clients/$(clientId)).data;
  }
  function clientName() {
    let n = client().get('name', '');
    return n is string && n != '' ? n : 'Client';
  }
  function orDefault(field, fallback) {
    let v = client().get(field, fallback);
    return v == null ? fallback : v;
  }
  function writesOwnNewMessage() {
    let d = request.resource.data;
    let p = /databases/$(database)/documents/admins/$(adminId)/conversations/$(clientId)/messages/$(d.lastMessageId);
    return !exists(p) && existsAfter(p)
      && getAfter(p).data.sender.clientUserId == request.auth.uid
      && d.lastMessageSenderKind == 'client'
      && d.lastMessageSenderName == clientName()
      && d.lastMessageText is string && d.lastMessageText.size() <= 160
      && d.lastMessageKind == getAfter(p).data.type
      && d.lastMessageContextType == (getAfter(p).data.linkedContext == null
           ? null : getAfter(p).data.linkedContext.domain)
      && d.lastMessageAt == request.time && d.updatedAt == request.time
      && d.awaitingStaffReply == true;
  }

  allow get: if isChatClient(adminId, clientId);

  allow create: if isChatClient(adminId, clientId)
    && request.resource.data.keys().hasOnly(previewFields().concat([
      'conversationId', 'adminId', 'clientId', 'clientName', 'status',
      'primaryRmStaffId', 'assignedStaffIds', 'team', 'unreadByClientCount',
      'unreadByStaffCount', 'unreadByStaff', 'unreadInternalByStaff',
      'staffLastReadBy', 'clientLastReadAt', 'createdAt']))
    && request.resource.data.conversationId == clientId
    && request.resource.data.adminId == adminId
    && request.resource.data.clientId == clientId
    && request.resource.data.clientName == clientName()
    && request.resource.data.status == 'pending'
    && request.resource.data.primaryRmStaffId == orDefault('primaryRmStaffId', null)
    && request.resource.data.assignedStaffIds == orDefault('assignedStaffIds', [])
    && request.resource.data.team == orDefault('assignedTeam', [])
    && request.resource.data.unreadByClientCount == 0
    && request.resource.data.unreadByStaffCount == 0
    && request.resource.data.unreadByStaff == {}
    && request.resource.data.unreadInternalByStaff == {}
    && request.resource.data.staffLastReadBy == {}
    && request.resource.data.clientLastReadAt == null
    && request.resource.data.createdAt == request.time
    && writesOwnNewMessage();

  allow update: if isChatClient(adminId, clientId) && (
    (request.resource.data.diff(resource.data).affectedKeys()
       .hasOnly(['unreadByClientCount', 'clientLastReadAt'])
     && request.resource.data.unreadByClientCount == 0
     && request.resource.data.clientLastReadAt == request.time)
    ||
    (resource.data.get('status', 'pending') != 'archived'
     && request.resource.data.diff(resource.data).affectedKeys().hasOnly(previewFields())
     && writesOwnNewMessage()));

  match /messages/{messageId} {
    function optText(v) { return v == null || (v is string && v.size() <= 200); }
    function validContext(c) {
      return c == null || (c is map
        && c.keys().hasOnly(['domain', 'entityId', 'referenceCode', 'serviceType',
             'title', 'subtitle', 'statusBadge', 'amountLabel'])
        && c.domain in ['enquiry', 'sale', 'invoice']
        && c.entityId is string && c.entityId.size() > 0 && c.entityId.size() <= 200
        && c.title is string && c.title.size() > 0 && c.title.size() <= 200
        && optText(c.referenceCode) && optText(c.subtitle)
        && c.serviceType == null && c.statusBadge == null && c.amountLabel == null);
    }
    function validFile(a) {
      let prefix = 'chat-media/' + adminId + '/' + clientId + '/general/client-uploads/' + messageId + '_';
      return a.keys().hasOnly(['id', 'domain', 'linkedEntityId', 'docKind', 'name',
             'mimeType', 'sizeBytes', 'storagePath', 'url', 'thumbnailUrl'])
        && a.domain == 'general' && a.linkedEntityId == null && a.docKind == 'other'
        && a.thumbnailUrl == null
        && a.name is string && a.name.size() <= 120
        && a.mimeType in ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
        && a.sizeBytes is number && a.sizeBytes > 0 && a.sizeBytes <= 20 * 1024 * 1024
        && a.storagePath is string && a.storagePath[0:prefix.size()] == prefix
        && a.url is string
        && a.url.matches('https://firebasestorage[.]googleapis[.]com/v0/b/[^/]+/o/chat-media%2F'
             + adminId + '%2F' + clientId + '%2Fgeneral%2Fclient-uploads%2F.*');
    }
    function validFiles(f) {
      return f.size() >= 1 && f.size() <= 5 && validFile(f[0])
        && (f.size() < 2 || validFile(f[1])) && (f.size() < 3 || validFile(f[2]))
        && (f.size() < 4 || validFile(f[3])) && (f.size() < 5 || validFile(f[4]));
    }
    function validContent(d) {
      return d.text is string && d.text.size() <= 8000
        && d.attachments is list && validContext(d.linkedContext)
        && ((d.type == 'media' && validFiles(d.attachments))
          || (d.attachments.size() == 0 && d.text.size() > 0
            && d.type == (d.linkedContext == null ? 'text' : d.linkedContext.domain + '_query')));
    }

    allow get: if isChatClient(adminId, clientId)
      && (resource == null || resource.data.visibility == 'client');
    allow list: if isChatClient(adminId, clientId)
      && resource.data.visibility == 'client';

    allow create: if isChatClient(adminId, clientId)
      && request.resource.data.keys().hasOnly(['messageId',
        'clientGeneratedId', 'conversationId', 'adminId', 'clientId', 'sender',
        'visibility', 'channel', 'type', 'text', 'attachments', 'linkedContext',
        'invoiceDetailCard', 'tripDetailCard', 'priceRateCard', 'createdAt'])
      && request.resource.data.messageId == messageId
      && request.resource.data.clientGeneratedId == messageId
      && request.resource.data.conversationId == clientId
      && request.resource.data.adminId == adminId
      && request.resource.data.clientId == clientId
      && request.resource.data.sender.keys().hasOnly(['kind', 'clientUserId', 'name', 'initials'])
      && request.resource.data.sender.kind == 'client'
      && request.resource.data.sender.clientUserId == request.auth.uid
      && request.resource.data.sender.name == clientName()
      && request.resource.data.sender.initials is string
      && request.resource.data.sender.initials.size() <= 2
      && request.resource.data.visibility == 'client'
      && request.resource.data.channel == 'app'
      && validContent(request.resource.data)
      && request.resource.data.invoiceDetailCard == null
      && request.resource.data.tripDetailCard == null
      && request.resource.data.priceRateCard == null
      && request.resource.data.createdAt == request.time
      && getAfter(/databases/$(database)/documents/admins/$(adminId)/conversations/$(clientId))
           .data.lastMessageId == messageId;

    allow update, delete: if false;
  }

  match /chatLog/{logId} {
    allow read, write: if false;
  }
}
```

Test the media rule with five files in the Emulator, because Firestore limits how many expressions one request may evaluate. Pin the bucket name in `validFile` before deploying.

For the in-chat sale picker, also test these in the Emulator before deploy. Do not treat an open staging project as proof:

- A `sale_query` whose `linkedContext.entityId` is a real sale of this client is accepted, and the preview may set `lastMessageKind: 'sale_query'` and `lastMessageContextType: 'sale'`.
- A made-up sale ID is rejected.
- A plain text message with `linkedContext` set is rejected.
- A plain text message with `linkedContext == null` is still accepted.
- The context object under test is the exact object `sendChatMessage` writes. See section 6.8 for the key-list mismatch between the proposed `hasOnly` check and the current writer.

In the merged rules, staff keep access to `chatLog` and need a narrow update rule that allows only the soft delete.

### 8.2 Storage rules (release 2)

The app opens CRM files through the HTTPS `url` stored on the message, so clients get no direct access to the wider `chat-media` tree.

```javascript
match /chat-media/{adminId}/{clientId}/general/client-uploads/{fileName} {
  function own() {
    let u = firestore.get(
      /databases/(default)/documents/app_users/$(request.auth.uid)).data;
    return request.auth != null && u.role == 'client' && u.status == 'active'
      && u.adminId == adminId && u.clientId == clientId;
  }
  allow get: if own();
  allow create: if own() && resource == null
    && ((request.resource.contentType.matches('image/(jpeg|png|webp)')
         && request.resource.size <= 10 * 1024 * 1024)
      || (request.resource.contentType == 'application/pdf'
         && request.resource.size <= 20 * 1024 * 1024));
  allow update, delete: if false;
}
```

### 8.3 Index

```json
{
  "collectionGroup": "messages",
  "queryScope": "COLLECTION",
  "fields": [
    { "fieldPath": "visibility", "order": "ASCENDING" },
    { "fieldPath": "createdAt", "order": "DESCENDING" }
  ]
}
```

Add this to the index file that is deployed, so a later deploy does not drop it.

### 8.4 Known privacy gaps

- Rules cannot hide single fields, so a client can read the whole conversation document.
- All five CRM send methods copy internal-note text into `lastMessageText`. The app hides `[Internal]` previews, but only a CRM fix and a cleanup of old previews close the gap.
- Deleted messages keep their content in Firestore. The CRM should clear it on delete.
- Anyone holding a download URL can open the file. Never log these URLs.

---

## 9. Screen States

| State                   | Behavior                                                                    |
| ----------------------- | --------------------------------------------------------------------------- |
| Loading                 | Loading indicator                                                           |
| Empty, server confirmed | Welcome card; opening writes nothing                                        |
| Offline                 | Banner; queued messages stay visible. History is not kept after a restart.  |
| Sending, Waiting, Sent  | Delivery label under the bubble                                             |
| Failed                  | Label with **Retry** and **Remove**                                         |
| Deleted                 | Muted placeholder in the same position                                      |
| Archived                | History only; a notice replaces the input                                   |
| Listener error          | Error card with **Retry**; loaded messages stay visible                     |
| Permission denied       | Ask the client to sign in again or contact Godwit                           |
| Feature disabled        | Unavailable screen; no listeners and no badge                               |
| Sale picker loading     | Indicator in the sheet; the composer stays usable                           |
| Sale picker empty       | Say there is no current or upcoming trip to ask about                       |
| Sale picker error       | Message with **Retry**; do not keep a half-selected sale                    |
| Sale picker offline     | Say the trip list needs a connection, unless this session already loaded it |

Keep the current theme: forest `#1B2915`, sand `#D8CDB8`, background `#EDECEA`, Cormorant Garamond headings, and Manrope body. Client bubbles sit on the right, Godwit messages on the left with avatar and name, with date separators and the input above the keyboard and tab bar.

---

## 10. App Migration Plan

### 10.1 Already built

Session resolution and watching, live messages, pagination, idempotent sending, conversation creation, unread badge, mark as read, persistent outbox with backoff, the Waiting state, server-confirmed empty state, archived state, basic cards, attachment rows, and logout cleanup.

### 10.2 Release 1 changes

| Step | Files                                                                                                | Change                                                                                                                                            | Done when                                                          |
| ---- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1    | `chatTypes.ts`, `chatRepository.ts`, `mapChatMessage.ts`, `messageTypes.ts`, `MessageThreadItem.tsx` | Handle `deletedAt` and strip deleted content in the repository                                                                                    | The 3 deleted client-visible staging messages show the placeholder |
| 2    | `chatSession.ts`, `chatRepository.ts`                                                                | Take the sender name from `clients/{clientId}.name` inside the transaction. Stop reading `app_users.name`.                                        | New messages carry the client's name                               |
| 3    | `chatRepository.ts`                                                                                  | Copy existing assignment fields when creating a conversation                                                                                      | A new conversation reaches the assigned team                       |
| 4    | `chatRepository.ts`, `mapChatMessage.ts`                                                             | Choose cards by content, treat other senders as Godwit, and use the shared fallback                                                               | No visible message is silently dropped                             |
| 5    | `AuthProvider.tsx`, `chatSession.ts`, `ChatProvider.tsx`, `outbox.ts`                                | Keep the stored session on a network error at startup and add the cached chat session. Purge queues only after a real sign-out or account change. | Queued messages survive an offline restart                         |
| 6    | `ChatProvider.tsx`, `useChatMessages.ts`                                                             | Hold loaded history outside the screen, because switching tabs unmounts it. Bound it to about 300 messages.                                       | Returning to Messages keeps older pages                            |
| 7    | `ChatProvider.tsx`, `MessageComposerBar.tsx`, `HomeTabBar.tsx`                                       | Keep the draft local to the composer and expose the unread count separately                                                                       | Typing does not re-render the tab bar                              |
| 8    | `chatFlags.ts`, `ChatProvider.tsx`, `MessagesScreen.tsx`                                             | Add the feature flag                                                                                                                              | Turning it off stops listeners and keeps queued messages           |
| 9    | `chatRepository.ts`, `outbox.ts`                                                                     | Add jitter to backoff and report error codes to Sentry                                                                                            | Errors appear without message content                              |
| 10   | Test files                                                                                           | Unit tests for mapping, merging, and the outbox                                                                                                   | `npm test`, `npm run typecheck`, and `npm run lint` pass           |

**Feature flag.** The app has no remote configuration today. Hide the source behind `chatFlags.ts` so the provider does not depend on it. The recommended source is a Firebase Remote Config boolean, `chat_enabled`, which needs no Firestore collection. Confirm that the chosen SDK supports React Native. Cache the last known value and fall back to a per-build default.

**Rollout order.** Ship steps 1 to 3 before enforcing the rules in section 8, because older builds write an empty sender name.

### 10.3 Later releases

The app code for these steps is in place. Verify each one on a device build.

| Step | Work                                                                                                  | Done when                                                                        |
| ---- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 11   | Richer cards and `expo-image` thumbnails                                                              | Every CRM card type renders on staging                                           |
| 12   | `chatUpload.ts`, media entries in the outbox, attachment picker                                       | A retried upload creates one message                                             |
| 13   | `chatPush.ts` and a custom entry file                                                                 | A tap opens Messages from a closed app on iOS and Android                        |
| 14   | Ask Godwit                                                                                            | The linked record appears in the CRM                                             |
| 15   | In-chat sale picker. App code is in place. Rules still need the emulator and a deploy before release. | A picked sale survives a restart retry and is rejected when the sale ID is fake. |

---

## 11. Scale, Reliability, and Monitoring

### 11.1 Cost and performance

- Each signed-in client holds at most three listeners: `app_users`, the conversation, and the live window. The live window runs only while Messages is open.
- Opening chat reads at most 51 messages, and each older page at most 31, however long the history is.
- Data is partitioned per conversation, so growth in clients does not slow a single chat.
- Keep FlashList virtualization. Include the content kind (text, card, media, deleted) in `getItemType` and memoize mapped items by ID.
- Give thumbnails a fixed aspect ratio so loading images do not shift the list.

### 11.2 Extending chat

- **New message type:** add a normalizer in the repository and an entry in a mapper registry. Older app versions show the fallback.
- **New outgoing type:** add an optional `kind` to queued items and treat a missing `kind` as `text`, so queues saved by older builds still load. Keep extra fields when retrying.
- **Schema changes:** keep all Firestore field names inside `src/lib/firebase/chat/`.

### 11.3 Monitoring and rollback

- `logChatError` currently logs only in development. Send the scope and error code to Sentry in production. Never send message text, file URLs, or tokens.
- Watch send failures, permission errors, and outbox storage failures.
- Roll back by turning off the feature flag. Stored messages are untouched.

---

## 12. Acceptance Tests and Dependencies

### 12.1 Acceptance tests

- [ ] A client reads only their own conversation and never an internal note or `chatLog`.
- [ ] Staff messages from the real CRM appear in the app.
- [ ] Client messages appear in the CRM with the client's name.
- [ ] One client message raises the staff count once, and one staff reply raises the client count once.
- [ ] Repeated taps and retries create one message.
- [ ] Offline messages survive an offline restart and send in order.
- [ ] An empty chat writes nothing. The first message creates the conversation and reaches staff.
- [ ] Older pages load without gaps.
- [ ] Deleted messages show the placeholder, including a deletion made while the chat is open.
- [ ] Archived conversations reject sends.
- [ ] Logout leaves no data, listener, or device token when online.
- [ ] Turning off the feature flag stops all chat listeners.
- [ ] The CRM inbox shows `TRIP` and the thread shows the sale chip for a chat-picker `sale_query`.
- [ ] `onClientMessage` still updates the staff count and sends a push for `sale_query`.
- [ ] Ask Godwit and the chat picker produce identical `linkedContext` for the same sale.
- [ ] The emulator rejects a made-up sale ID.
- [ ] The chip clears after the message is queued, and it does not carry over to another account.
- [ ] A queued sale reference still has `linkedContext` after an app restart and retry.
- [ ] The sale picker shows loading, empty, error, and offline states.

### 12.2 Dependencies outside the app

| Owner   | Needed                                                                                                                                                           | Before                             |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Backend | Deploy full security rules and the index; confirm the functions exist in production                                                                              | Release 1                          |
| CRM     | Stop writing internal notes into the shared preview and clean old previews                                                                                       | Release 1                          |
| CRM     | Load the newest messages. Current listeners load the oldest 50 or 300.                                                                                           | Release 1                          |
| CRM     | Name an owner for conversations from clients with no assigned team. Only the admin "All" inbox shows them.                                                       | Release 1                          |
| CRM     | Clear content when deleting a message                                                                                                                            | Release 1                          |
| Backend | Recover the function source. Optionally record processed events and ignore stale preview updates.                                                                | Release 1                          |
| Backend | Replace message text in client pushes with generic text                                                                                                          | Release 2                          |
| Backend | Deploy the section 8 rules for `media` and linked messages, and remove abandoned uploads                                                                         | Release 2                          |
| Backend | Keep the media preview in `onClientMessage`; it currently blanks `lastMessageText` when there is no caption                                                      | Release 2                          |
| Backend | Emulator-test and deploy sale-picker rules: `sale_query`, `lastMessageKind`, `lastMessageContextType`, sale ownership, and `linkedContext == null` on plain text | Before the sale-picker app release |
| Backend | Confirm `onClientMessage` still counts and pushes a `sale_query`                                                                                                 | Before the sale-picker app release |
| Backend | Register the iOS and Android apps in Firebase and add an APNs key                                                                                                | Release 2                          |
| Backend | Support several devices per client, if required                                                                                                                  | Later                              |
