# Godwit Client App — Production Chat Module and Workflow

| Item             | Details                                                                  |
| ---------------- | ------------------------------------------------------------------------ |
| Platform         | React Native, Expo, Firebase                                             |
| Version          | 2.0                                                                      |
| Date             | 28 December 2026                                                         |
| Status           | Proposed specification; not implemented or tested on staging             |
| Scope            | Two-way chat between a logged-in client and their Godwit team in the CRM |
| Related document | `docs/CLIENT_CHAT_SYSTEM_DESIGN.md`                                      |

This document is the implementation specification for the Messages screen. Where it differs from the earlier design document, this document takes precedence.

## Contents

1. [Overview and Principles](#1-overview-and-principles)
2. [Architecture](#2-architecture)
3. [Firebase Data Model](#3-firebase-data-model)
4. [Messages Screen Design](#4-messages-screen-design)
5. [Operations and Triggers](#5-operations-and-triggers)
6. [End-to-End Workflows](#6-end-to-end-workflows)
7. [Mobile Implementation Reference](#7-mobile-implementation-reference)
8. [Backend and Cloud Functions](#8-backend-and-cloud-functions)
9. [Security Rules and Indexes](#9-security-rules-and-indexes)
10. [Errors, Offline Behavior, and Monitoring](#10-errors-offline-behavior-and-monitoring)
11. [Build Plan](#11-build-plan)
12. [Testing and Release Checklist](#12-testing-and-release-checklist)
13. [Decisions and Release Dependencies](#13-decisions-and-release-dependencies)

---

## 1. Overview and Principles

Each client has **one conversation** with their Godwit team. The mobile app and the CRM read and write the same Firestore documents. The app reuses the current login, active client profile, and Messages tab. There is no REST API, and the mobile app does not call Cloud Functions directly.

The client communicates with the assigned Relationship Manager and team members in this shared conversation. The CRM controls team assignments. Client-to-client messaging and separate conversations with individual staff members are outside the scope.

### 1.1 Environments

| Environment | Firebase project     | Usage              |
| ----------- | -------------------- | ------------------ |
| Staging     | `debug-godwit-3bd83` | Development and QA |
| Production  | `godwittravel-ec131` | Live data only     |

Keep the two environments in separate build profiles. The app and CRM must use the same project to exchange messages.

### 1.2 Engineering rules

1. **Screens never call Firebase.** Only the data layer does.
2. **One message has one `messageId`**, created once and reused on every retry.
3. **Server time orders messages.** Use `serverTimestamp()` instead of the phone clock.
4. **Every counter and preview field has exactly one writer** for each operation.
5. **Security rules enforce privacy.** Filtering in the app is only a second check.

### 1.3 Release scope

| Release        | Features                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| First release  | Authenticated session, live two-way text chat, pagination, unread badge, read status, offline queue, retries, archived state, logout cleanup |
| Second release | Display of invoice, quote, and trip cards; display of images and PDFs; push notifications; client uploads                                    |
| Later release  | **Ask Godwit** from trips, enquiries, and invoices, with linked context                                                                      |

Typing indicators, online presence, editing, and deleting sent messages are not part of the current data model.

### 1.4 Changes from the earlier design

| Area                         | Current specification                                                                                         | Owner           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------- |
| Message ordering             | `serverTimestamp()`; rules require `createdAt == request.time`                                                | Mobile and CRM  |
| Archived conversations       | Message and preview must be written together; archived conversations reject both                              | Rules           |
| Message validation           | Only listed fields are allowed; sender name must match `app_users`; client text messages cannot contain cards | Rules           |
| Duplicate prevention         | Transaction reads the message document directly; no duplicate-check query                                     | Mobile          |
| Counters and previews        | Single writer defined for each field                                                                          | CRM and backend |
| Repeated or delayed triggers | Process each message once using a marker document                                                             | Backend         |
| File uploads                 | Convert the local file URI into bytes or a Blob before uploading                                              | Mobile          |
| Push notifications           | React Native Firebase Messaging on Android and iOS                                                            | Mobile          |

---

## 2. Architecture

```mermaid
flowchart LR
    UI[Messages Screen and HomeTabBar] --> H[ChatProvider and Hooks]
    H --> O[Local Outbox]
    H --> R[Chat Data Layer]
    O --> R
    R <--> F[(Firestore)]
    CRM[Godwit CRM] <--> F
    R --> S[Firebase Storage]
    F --> CF[Cloud Functions]
    CF --> F
    CF --> P[Firebase Cloud Messaging]
    P --> UI
```

### 2.1 Files

| File                                               | Status              | Responsibility                                              |
| -------------------------------------------------- | ------------------- | ----------------------------------------------------------- |
| `src/lib/firebase/chat/chatTypes.ts`               | New                 | Firestore conversation and message types                    |
| `src/lib/firebase/chat/chatPaths.ts`               | New                 | Session type, document references, session validation       |
| `src/lib/firebase/chat/chatSession.ts`             | New                 | Resolve and verify the chat session from `app_users/{uid}`  |
| `src/lib/firebase/chat/chatRepository.ts`          | New                 | Listeners, pagination, sending, marking as read             |
| `src/lib/firebase/chat/chatUpload.ts`              | New, second release | Attachment upload                                           |
| `src/lib/firebase/chat/chatPush.ts`                | New, second release | Push token registration and notification taps               |
| `src/features/messages/data/mapChatMessage.ts`     | New                 | Convert Firestore documents into UI models                  |
| `src/features/messages/providers/ChatProvider.tsx` | New                 | Session-wide conversation listener, badge, outbox lifecycle |
| `src/features/messages/hooks/useChatMessages.ts`   | New                 | Live message window and pagination                          |
| `src/features/messages/outbox.ts`                  | New                 | Persistent offline queue and retries                        |
| `src/features/messages/screens/MessagesScreen.tsx` | Existing            | Replace static data with live chat                          |
| `src/features/messages/schemas/messageTypes.ts`    | Existing            | Add delivery status, attachments, and card types            |
| `src/features/messages/components/`                | Existing            | Reuse bubbles, cards, avatars, and composer                 |
| `src/features/home/components/HomeTabBar.tsx`      | Existing            | Display unread badge                                        |
| `src/providers/AppProviders.tsx`                   | Existing            | Mount `ChatProvider` inside `AuthProvider`                  |
| `src/auth/providers/AuthProvider.tsx`              | Existing            | Clean up chat before logout                                 |

### 2.2 Existing modules to reuse

- `src/lib/firebase/app.ts`, `firestore.ts`, and `firebaseAuth.ts`: existing Firebase JS SDK.
- `src/lib/firebase/appUsers/validateClientAccess.ts`: existing client access validation.
- `src/lib/session/useActiveClientProfile.ts`: active client profile.
- `src/features/home/screens/MainTabScreen.tsx`: renders the Messages tab.
- `src/features/home/tabBar/mainTabSelection.ts`: `requestMainTab('messages')`.
- `src/ui/feedback/`: Godwit toasts, confirmation dialogs, and error cards.

### 2.3 Dependencies

The first release uses installed packages: Firebase, AsyncStorage, NetInfo, FlashList, Reanimated, and date-fns.

For push notifications in the second release:

```bash
npx expo install @react-native-firebase/app @react-native-firebase/messaging expo-notifications expo-build-properties @react-native-async-storage/async-storage
```

- Add both React Native Firebase config plugins and the environment-specific `google-services.json` and `GoogleService-Info.plist` in the app configuration.
- On iOS, upload the APNs key to Firebase and enable Push Notifications and Background Modes.
- Follow the native setup instructions for the installed React Native Firebase version, and test an iOS build early.
- Push requires a development or EAS build and testing on real devices.
- Keep the Firebase JS SDK for Auth, Firestore, and Storage. Use React Native Firebase only for push.

---

## 3. Firebase Data Model

### 3.1 Paths

```text
app_users/{uid}
admins/{adminId}/
  clients/{clientId}
  staff/{staffId}
  conversations/{clientId}
    messages/{messageId}
  chatEvents/{eventId}                 # proposed backend-only processing markers

Firebase Storage:
chat-attachments/{adminId}/{clientId}/{messageId}/{attachmentId}_{safeFileName}
```

The conversation ID is always equal to the CRM client ID. The Firebase Auth UID and the CRM client ID are different values.

The mobile chat itself uses existing CRM collections and fields. The proposed backend adds `admins/{adminId}/chatEvents/{eventId}` to prevent duplicate processing. A future multi-device notification design could add `admins/{adminId}/clients/{clientId}/devices/{deviceId}`; it is not required for launch.

### 3.2 Identity and related collections

| Path                                  | Fields used                                                                | Purpose                                                         |
| ------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `app_users/{uid}`                     | `role`, `status`, `adminId`, `clientId`, `name`                            | Verify an active client and resolve the chat session            |
| `admins/{adminId}/clients/{clientId}` | `name`, `primaryRmStaffId`, `assignedStaffIds`, `assignedTeam`, `fcmToken` | Backend assignment lookup and push token                        |
| `admins/{adminId}/staff/{staffId}`    | `fcmToken`                                                                 | Backend staff notifications; mobile never reads this collection |

### 3.3 Conversation document

**Path:** `admins/{adminId}/conversations/{clientId}`

| Field                    | Type                                            | Description                                                                     |
| ------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `conversationId`         | string                                          | Same as `clientId`                                                              |
| `adminId`                | string                                          | Organization ID                                                                 |
| `clientId`               | string                                          | CRM client ID                                                                   |
| `clientName`             | string                                          | Client display name                                                             |
| `primaryRmStaffId`       | string or null                                  | Primary Relationship Manager                                                    |
| `assignedStaffIds`       | string[]                                        | Assigned staff IDs                                                              |
| `team`                   | array                                           | Objects containing `staffId`, `role` (`rm` or `member`), `name`, and `initials` |
| `lastMessageId`          | string or null                                  | Latest message ID                                                               |
| `lastMessageText`        | string                                          | Preview, maximum 160 characters                                                 |
| `lastMessageAt`          | Timestamp or null                               | Time of the latest client-visible message                                       |
| `lastMessageSenderKind`  | `client`, `godwit`, or null                     | Sender of the latest message                                                    |
| `lastMessageSenderName`  | string or null                                  | Name of the latest sender                                                       |
| `lastMessageKind`        | message type or null                            | Type of the latest message                                                      |
| `lastMessageContextType` | `enquiry`, `sale`, `invoice`, `ledger`, or null | Context of the latest message                                                   |
| `awaitingStaffReply`     | boolean                                         | Whether the client is waiting for staff                                         |
| `status`                 | `pending`, `active`, `archived`                 | Conversation state                                                              |
| `unreadByClientCount`    | number                                          | Unread messages for the client                                                  |
| `unreadByStaff`          | map                                             | Unread messages per staff member                                                |
| `unreadByStaffCount`     | number                                          | Existing CRM aggregate counter                                                  |
| `unreadInternalByStaff`  | map                                             | Internal unread notes per staff member                                          |
| `staffLastReadBy`        | map                                             | Last read time per staff member                                                 |
| `clientLastReadAt`       | Timestamp or null                               | Last time the client read the chat                                              |
| `lastInternalNoteAt`     | Timestamp, optional                             | Internal staff metadata; never displayed                                        |
| `createdAt`              | Timestamp                                       | Creation time                                                                   |
| `updatedAt`              | Timestamp                                       | Last update time                                                                |

### 3.4 Message document

**Path:** `admins/{adminId}/conversations/{clientId}/messages/{messageId}`

| Field                 | Type                                                    | Mobile value                                                  |
| --------------------- | ------------------------------------------------------- | ------------------------------------------------------------- |
| `messageId`           | string                                                  | Generated once; same as document ID                           |
| `clientGeneratedId`   | string                                                  | Same as `messageId`                                           |
| `conversationId`      | string                                                  | `clientId`                                                    |
| `adminId`             | string                                                  | Session `adminId`                                             |
| `clientId`            | string                                                  | Session `clientId`                                            |
| `sender.kind`         | `client` or `godwit`                                    | `client`                                                      |
| `sender.clientUserId` | string                                                  | Firebase Auth UID                                             |
| `sender.staffId`      | string, optional                                        | Only on staff messages                                        |
| `sender.name`         | string                                                  | Exact `app_users/{uid}.name`                                  |
| `sender.title`        | string, optional                                        | Staff title; omitted by mobile                                |
| `sender.initials`     | string                                                  | One or two characters                                         |
| `visibility`          | `client` or `internal`                                  | Always `client`                                               |
| `channel`             | `app`, `crm`, `whatsapp_log`, `email_log`, `phone_note` | Always `app`                                                  |
| `type`                | string                                                  | `text` in the first release; `media` when uploads are enabled |
| `text`                | string                                                  | Trimmed text, 1–8,000 characters; optional caption for media  |
| `attachments`         | array                                                   | Empty for text                                                |
| `linkedContext`       | object or null                                          | `null` until Ask Godwit is enabled                            |
| `invoiceDetailCard`   | object or null                                          | Always `null` for client messages                             |
| `tripDetailCard`      | object or null                                          | Always `null` for client messages                             |
| `priceRateCard`       | object or null                                          | Always `null` for client messages                             |
| `createdAt`           | Timestamp                                               | `serverTimestamp()`                                           |

Messages are immutable after creation. Sending and failed states exist only on the device.

### 3.5 Nested content

| Object              | Fields                                                                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Attachment          | `id`, `name`, `mimeType`, `sizeBytes`, `url`, `storagePath`, optional `thumbnailUrl`; CRM also uses `domain`, `linkedEntityId`, and `docKind`             |
| `linkedContext`     | `domain` (`enquiry`, `sale`, `invoice`, `ledger`), `entityId`, `referenceCode`, `title`; optional `serviceType`, `subtitle`, `statusBadge`, `amountLabel` |
| `invoiceDetailCard` | `invoiceNo`, `title`, `billedToLabel`, `currency`, `totalAmount`, `documentUrl`; optional CRM billing details                                             |
| `tripDetailCard`    | `saleId`, `serviceType`, `title`, `datesLabel`, `status`, `highlights`, optional `confirmationNo` and `voucherUrl`                                        |
| `priceRateCard`     | `serviceType`, `title`, `currency`, `rateOptions`, optional `datesLabel` and `validUntil`                                                                 |

### 3.6 Field ownership

| Field or operation                                  | Only writer                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------- |
| Preview fields and `awaitingStaffReply`             | The sender, in the same atomic write as the message              |
| Increase `unreadByClientCount`                      | CRM, in the staff message batch                                  |
| Reset `unreadByClientCount`; set `clientLastReadAt` | Mobile app                                                       |
| Increase `unreadByStaff` for client messages        | `onClientMessage`                                                |
| Staff read state and internal note counters         | CRM, or the existing function, but not both                      |
| Team and status                                     | CRM; `onClientMessage` only when initializing a new conversation |
| Client `fcmToken`                                   | Mobile app for its own client record                             |
| `chatEvents`                                        | Cloud Functions                                                  |

---

## 4. Messages Screen Design

### 4.1 Layout

```text
┌──────────────────────────────────────┐
│ Messages                             │
│ Your Godwit travel team              │
│ [AV] Relationship Manager + 2 members│
├──────────────────────────────────────┤
│ Offline banner (only when offline)   │
│                                      │
│              Today                   │
│  (AV) Godwit staff message           │
│                                      │
│                 Client message       │
│                          10:42 · Sent│
│                                      │
│                 [ New Messages ↓ ]   │
├──────────────────────────────────────┤
│ Related record chip (optional)       │
│ [Attach] [ Message Godwit      ] [>] │
├──────────────────────────────────────┤
│ Floating HomeTabBar                  │
└──────────────────────────────────────┘
```

Keep the existing Godwit theme: forest green `#1B2915`, sand `#D8CDB8`, background `#EDECEA`, Cormorant Garamond for headings, and Manrope for body text. Use Title Case for headings.

- Client messages appear on the right in forest-green bubbles.
- Godwit messages appear on the left with the sender's avatar and name.
- Insert date separators: **Today**, **Yesterday**, or a localized date.
- Keep the composer above the keyboard on iOS and Android and clear of the floating tab bar.
- Support small phones and tablets with the existing centered content width.
- Allow multiline input that grows to a limited height. Show a character count when approaching 8,000 characters.
- Hide the attachment button in the first release until uploads are implemented.

### 4.2 Message rendering

| Type                                           | Rendering                                            |
| ---------------------------------------------- | ---------------------------------------------------- |
| `text`                                         | Plain text bubble                                    |
| `enquiry_query`, `invoice_query`, `sale_query` | Plain text bubble and linked-context chip if present |
| `invoice_detail`                               | Invoice card with amount and PDF action              |
| `media`                                        | Image previews and document rows                     |
| `trip_detail`                                  | Trip card                                            |
| `price_rate`                                   | Quote card                                           |
| Unknown type or missing card data              | Plain text fallback                                  |

In the first release, structured messages can use the text fallback. If a non-text message has no text, show a short neutral description such as "Godwit shared a document."

The mapper must discard every message whose `visibility` is not `client`. Open only valid HTTPS links. Verify access before opening a linked record.

### 4.3 Screen states

| State                          | Display                                                          |
| ------------------------------ | ---------------------------------------------------------------- |
| Resolving session or loading   | Message skeleton                                                 |
| Chat unavailable for account   | Explanation and option to contact support                        |
| No conversation or no messages | Welcome state: invite the client to message their Godwit team    |
| Loaded                         | Conversation with newest message at the bottom                   |
| Loading older messages         | Small loader at the top                                          |
| Beginning of history           | No further pagination requests                                   |
| Offline                        | Inline banner; queued messages remain visible                    |
| Listener error                 | Godwit error card with **Retry**                                 |
| Permission denied              | Error card asking the client to sign in again or contact support |
| Archived                       | Read-only history and a notice replacing the composer            |
| Feature disabled               | Unavailable state; no chat listeners                             |

### 4.4 Delivery indicators

| Local state | Meaning                                                         | User action             |
| ----------- | --------------------------------------------------------------- | ----------------------- |
| Sending     | Saved locally and waiting for, or undergoing, a Firestore write | None                    |
| Sent        | Firestore confirmed the message                                 | None                    |
| Failed      | Validation or permission error                                  | **Retry** or **Remove** |

**Sent** does not mean the staff member has read the message.

---

## 5. Operations and Triggers

| Event                                   | Operation                                           | Firebase effect                             |
| --------------------------------------- | --------------------------------------------------- | ------------------------------------------- |
| Login or restored session validated     | Mount `ChatProvider`; `listenConversation`          | One conversation listener for the session   |
| Session ready, second release           | `registerPush`, `onChatPushTap`                     | Save push token and handle notifications    |
| Session ready                           | Restore outbox and `flush`                          | Send queued messages for this user          |
| Messages focused and app active         | `useChatMessages(session, true)`                    | Listen to newest 50 client-visible messages |
| User scrolls to oldest loaded message   | `loadMore`                                          | Read 30 older messages                      |
| New messages visible                    | `markRead`                                          | Reset `unreadByClientCount`                 |
| User taps Send                          | `enqueue`, then `flush`                             | One transaction writes message and preview  |
| User taps Retry                         | Retry the same message ID, then `flush`             | No duplicate message                        |
| Network returns or app foregrounds      | `flush`                                             | Send queued messages in order               |
| Messages loses focus or app backgrounds | Set `active = false`                                | Stop message listener                       |
| User attaches a file                    | `uploadChatFile`, then send media message           | Upload to Storage, then write Firestore     |
| User taps push notification             | `onChatPushTap`                                     | Open Messages                               |
| Logout or account switch                | Warn, unregister push, clear outbox, stop listeners | Remove token and local session data         |

---

## 6. End-to-End Workflows

### 6.1 Login and session initialization

```mermaid
sequenceDiagram
    participant U as Client
    participant A as Mobile App
    participant F as Firestore
    U->>A: Sign in or reopen app
    A->>F: Read app_users/{uid}
    F-->>A: Role, status, adminId, clientId, name
    A->>A: Verify active client and profile
    A->>F: Listen to own conversation
    F-->>A: Team, status, unread count
    A-->>U: Show unread badge on Messages tab
```

1. The client signs in using the existing app login, or the app restores an existing Firebase session.
2. The existing `validateClientAccess(uid)` confirms that the user is an active client.
3. The chat data layer reads `app_users/{uid}` and builds:

   ```ts
   type ChatSession = {
     uid: string;
     adminId: string;
     clientId: string;
     clientName: string;
   };
   ```

4. `clientName` must be the exact value of `app_users/{uid}.name`, because security rules compare the two.
5. Compare `adminId` and `clientId` with the active client profile. If they differ, do not start chat until the profile is refreshed.
6. Do not enable chat for the development email fallback or for testing sessions without Firebase Auth.
7. Mount the provider inside `AuthProvider` in `AppProviders`, keyed by `uid`, `adminId`, and `clientId`.
8. Start one conversation listener. `HomeTabBar` reads the unread count from this provider.
9. Restore this user's outbox and flush it.
10. In the second release, register push notifications.

Monitor `app_users/{uid}` or revalidate when the app returns to the foreground. If the account becomes inactive or its client mapping changes, stop the current chat session.

### 6.2 Open Messages

1. The client taps **Messages**, and `MainTabScreen` displays `MessagesScreen`.
2. The screen is active only when the Messages tab is selected, the root screen is focused, and `AppState` is `active`.
3. Show a skeleton and start listening to the newest 50 messages with `visibility == 'client'`, ordered by `createdAt` descending.
4. If there is no conversation or there are no messages, show the welcome state. **Opening the screen writes nothing.**
5. Show team names from `conversation.team`. If no team is assigned, show "Your Godwit Team".
6. Display messages with the newest at the bottom.
7. If the conversation is archived, show history and disable the composer.
8. Mark visible incoming messages as read according to section 6.6.

### 6.3 Client sends a text message

```mermaid
sequenceDiagram
    participant U as Client
    participant A as Mobile App
    participant F as Firestore
    participant CF as onClientMessage
    participant C as CRM
    U->>A: Tap Send
    A->>A: Validate and persist message in outbox
    A-->>U: Show Sending
    A->>F: Transaction: message + conversation preview
    F-->>A: Commit confirmed
    F-->>C: Live CRM listener
    F->>CF: Message created
    CF->>F: Increment staff unread counts once
    CF-->>C: Push notification
```

1. Trim the draft. Ignore whitespace-only input and reject text longer than 8,000 characters.
2. Generate the ID once:

   ```ts
   const messageId = `app_${session.uid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
   ```

   The timestamp in the ID is only part of the identifier. It is not used to order messages.

3. Persist the message to the outbox before clearing the composer. If local storage fails, keep the draft and show an error.
4. Show the local message as **Sending**.
5. `flush` starts a Firestore transaction.
6. The transaction reads the message document and the conversation document.
7. If the message already exists, finish successfully without writing again.
8. If the conversation is archived, mark the message as failed.
9. Otherwise, write the message and update the conversation preview atomically using server timestamps.
10. After confirmation, remove the item from the outbox only when the saved message is available to the UI, or retain it temporarily in memory until the listener delivers it. This prevents the bubble from flickering.
11. Merge saved and local messages by `messageId`, so each message appears once.
12. The CRM receives the message through its Firestore listener.
13. Firestore triggers `onClientMessage`, which updates staff unread counts and sends notifications.

### 6.4 First message when no conversation exists

1. The same transaction detects that the conversation does not exist.
2. It creates the conversation with `status: 'pending'`, empty team assignments, and zero unread counters.
3. It writes the first message in that transaction.
4. `onClientMessage` reads the client's CRM record and copies `primaryRmStaffId`, `assignedStaffIds`, and `assignedTeam` into the conversation.
5. If members are assigned, the function sets the status to `active`. Otherwise, the conversation remains `pending`.
6. The function notifies the assigned staff.
7. If nobody is assigned, the backend logs an alert, and the CRM must make the conversation visible to the team responsible for unassigned conversations.

The client never assigns staff. If a conversation already exists, sending a message must preserve its team and status.

### 6.5 Staff replies from the CRM

1. Staff opens the client's conversation in the CRM.
2. The CRM writes one batch containing:
   - A new message with `sender.kind = 'godwit'`, `channel = 'crm'`, `visibility = 'client'`, and `createdAt = serverTimestamp()`.
   - Updated conversation preview fields.
   - `awaitingStaffReply = false`.
   - `unreadByClientCount = increment(1)`.
3. The mobile listener receives the message and displays it on the left.
4. If the client is viewing the latest messages, scroll to the new message. If the client has scrolled up, show **New Messages**.
5. `onStaffMessage` sends a push notification to the client. Under the single-writer design, it does not change the preview or the client unread counter.
6. If the chat is visible, the app marks the message as read. Otherwise, the tab badge increases.

### 6.6 Mark as read

1. Mark as read only when all conditions are true:
   - The Messages screen is focused.
   - The app is in the foreground.
   - The latest incoming messages are visible on screen.
   - The conversation exists and `unreadByClientCount > 0`.
2. Debounce the update briefly to combine several incoming messages.
3. Run a transaction that sets `unreadByClientCount` to `0` and `clientLastReadAt` to `serverTimestamp()`.
4. The conversation listener updates the tab badge.

If the client is reading older history, do not clear unread messages that they have not seen. Never create a conversation just to mark it as read.

### 6.7 Internal staff notes

1. Staff creates a message with `visibility = 'internal'`.
2. The mobile query excludes internal messages, and Firestore rules deny access to them.
3. The CRM updates only internal-note metadata.
4. Internal notes must never change `lastMessageText` or any other shared preview field.
5. No notification is sent to the client.

The current CRM `sendStaffText()` writes internal-note text into the shared preview. Fix this in the CRM and clean up existing `[Internal]` previews before launch.

### 6.8 Load older messages

1. The client scrolls near the oldest loaded message.
2. If another page is already loading or the beginning of history has been reached, do nothing.
3. Read 30 older client-visible messages using the oldest loaded document snapshot as the cursor.
4. Merge the results by document ID while preserving the current scroll position.
5. If fewer than 30 messages return, mark the beginning of history.

When new messages arrive, retain previously loaded messages that move out of the live 50-message window. If a new live snapshot has no overlap with the previous window, reset to the latest window and allow the client to paginate again, preventing hidden gaps.

### 6.9 Offline sending and retry

```mermaid
stateDiagram-v2
    [*] --> Sending: User taps Send
    Sending --> Sent: Transaction confirmed
    Sending --> Sending: Offline or transient error
    Sending --> Failed: Permission or validation error
    Failed --> Sending: Retry with same ID
    Failed --> [*]: Remove from local outbox
```

1. If the device is offline, keep the message in AsyncStorage and show the offline banner.
2. When the network returns, the app foregrounds, or the user retries, call `flush`.
3. Send messages sequentially in the order they were created.
4. Use exponential backoff for transient failures while online.
5. If a message fails permanently, pause later messages behind it by default, preserving order. The client can retry or remove the failed message.
6. Retrying keeps the same ID and the same position in the queue.
7. Removing a failed message removes only the local queued item. If an earlier attempt may have reached Firestore, check the live conversation before assuming it was never sent.
8. If the app closes, restore the queue on the next launch for the same user.

### 6.10 Receive and open push notifications

1. After login, briefly explain why notifications are useful and request permission.
2. Obtain the FCM token through React Native Firebase Messaging.
3. Save the token and subscribe to token refreshes.
4. On Android, create the `chat` notification channel.
5. If the app is in the background or closed, the operating system displays the notification.
6. When tapped, validate that `type == 'client_message'` and that `adminId` and `clientId` match the active session.
7. If login is still loading, store the pending tap and process it after the session is ready.
8. Navigate to the main screen and call `requestMainTab('messages')`.
9. If the client is already viewing the chat, do not show a banner.
10. Use generic lock-screen text, such as "You have a new message", without message content.

The existing schema stores one token per client, so only the most recently registered device receives push notifications.

### 6.11 Send attachments

1. The client selects images or PDF documents.
2. Validate the proposed limits: up to 5 files, 10 MB per image, and 20 MB per PDF. Confirm these limits with the CRM team.
3. Convert HEIC images to JPEG so they display in CRM browsers.
4. Show previews and allow the client to remove files before sending.
5. Generate one message ID and upload each file to:

   ```text
   chat-attachments/{adminId}/{clientId}/{messageId}/{attachmentId}_{safeFileName}
   ```

6. Display upload progress.
7. After every upload succeeds, write one `media` message and update the conversation preview atomically.
8. On retry, reuse completed uploads.
9. A scheduled backend job removes uploaded files that were never attached to a message.

Before enabling uploads, extend security rules to validate every attachment's Storage path, type, and size.

### 6.12 Ask Godwit about a record

1. The client taps **Ask Godwit** on a trip, enquiry, or invoice.
2. The app opens the same Messages conversation and displays a removable context chip.
3. The client writes and sends a message.
4. The message includes `linkedContext` with `domain`, `entityId`, `referenceCode`, and `title`.
5. The conversation preview stores the corresponding `lastMessageContextType`.
6. The CRM displays the message with the related record.
7. When the client taps the context in chat, the app checks access before opening the record.

### 6.13 Team changes and archived conversations

- When the CRM changes the team, the conversation listener updates the header immediately.
- `onConversationAssigned` notifies added and removed staff members.
- The client keeps the same conversation and history.
- If the CRM archives the conversation, the app disables the composer and keeps history visible.
- If a queued message is sent after the conversation was archived, the transaction fails and the message shows as failed.
- The client can send again only if the CRM reopens the conversation. Confirm this default with the product team.

### 6.14 Logout and account switching

```mermaid
flowchart TD
    A[Logout or account switch requested] --> B{Unsent messages?}
    B -->|Yes| C[Warn client]
    C -->|Cancel| D[Keep current session]
    C -->|Continue| E[Stop outbox processing]
    B -->|No| E
    E --> F[Unregister push with timeout]
    F --> G[Clear user outbox, drafts, and listeners]
    G --> H[Sign out or switch account]
```

1. Before voluntary logout or account switching, check for unsent messages and ask the client to confirm.
2. Stop processing the outbox and invalidate the current session generation.
3. Remove the device push token before Firebase signs out, using a short timeout.
4. Clear `chat-outbox:*` entries, drafts, and in-memory messages for that user.
5. Stop all chat listeners.
6. Complete the existing sign-out or account-switch flow.
7. If the session expires unexpectedly, perform cleanup without blocking sign-out.
8. Ignore callbacks from any previous session.

If logout happens offline, the old push token may remain on the server. Generic notification text limits exposure. Delete the local FCM token when possible, and never open a notification belonging to another account.

`AuthProvider` is above `ChatProvider`, so implement cleanup through a registered cleanup callback or a shared chat-session service. Do not create a circular dependency between the two providers.

---

## 7. Mobile Implementation Reference

### 7.1 Paths and session checks

```ts
// src/lib/firebase/chat/chatPaths.ts
import { collection, doc } from 'firebase/firestore';

import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';
import { db } from '@/lib/firebase/firestore';

export type ChatSession = {
  uid: string;
  adminId: string;
  clientId: string;
  clientName: string;
};

export const conversationRef = (s: ChatSession) =>
  doc(db, 'admins', s.adminId, 'conversations', s.clientId);

export const messagesRef = (s: ChatSession) => collection(conversationRef(s), 'messages');

export const clientRef = (s: ChatSession) => doc(db, 'admins', s.adminId, 'clients', s.clientId);

export function assertSession(s: ChatSession) {
  if (getFirebaseAuth().currentUser?.uid !== s.uid) {
    throw new Error('session-changed');
  }
}
```

Also verify the active client profile when checking the session, because one Firebase user could switch between client accounts.

### 7.2 Listeners and pagination

```ts
import {
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

export function listenConversation(
  s: ChatSession,
  onData: (data: Record<string, unknown> | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    conversationRef(s),
    (snap) => onData(snap.exists() ? snap.data() : null),
    onError,
  );
}

export function listenLatest(
  s: ChatSession,
  onDocs: (docs: QueryDocumentSnapshot[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    query(
      messagesRef(s),
      where('visibility', '==', 'client'),
      orderBy('createdAt', 'desc'),
      limit(50),
    ),
    (snap) => onDocs(snap.docs),
    onError,
  );
}

export function loadOlder(s: ChatSession, oldest: QueryDocumentSnapshot) {
  return getDocs(
    query(
      messagesRef(s),
      where('visibility', '==', 'client'),
      orderBy('createdAt', 'desc'),
      startAfter(oldest),
      limit(30),
    ),
  );
}
```

Read timestamps with `data({ serverTimestamps: 'estimate' })` and handle missing timestamps safely. Do not call `toMillis()` on a possibly null value.

### 7.3 Send a text message

```ts
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';

export type Outgoing = {
  messageId: string;
  text: string;
};

export async function sendText(s: ChatSession, out: Outgoing, initials: string) {
  assertSession(s);

  const text = out.text.trim();
  if (!text || text.length > 8000) throw new Error('invalid-text');

  const conv = conversationRef(s);
  const msg = doc(messagesRef(s), out.messageId);

  await runTransaction(db, async (tx) => {
    assertSession(s);

    const sent = await tx.get(msg);
    const current = await tx.get(conv);

    if (sent.exists()) return;
    if (current.data()?.status === 'archived') throw new Error('archived');

    const now = serverTimestamp();

    tx.set(msg, {
      messageId: out.messageId,
      clientGeneratedId: out.messageId,
      conversationId: s.clientId,
      adminId: s.adminId,
      clientId: s.clientId,
      sender: {
        kind: 'client',
        clientUserId: s.uid,
        name: s.clientName,
        initials,
      },
      visibility: 'client',
      channel: 'app',
      type: 'text',
      text,
      attachments: [],
      linkedContext: null,
      invoiceDetailCard: null,
      tripDetailCard: null,
      priceRateCard: null,
      createdAt: now,
    });

    const preview = {
      lastMessageId: out.messageId,
      lastMessageText: text.slice(0, 160),
      lastMessageAt: now,
      lastMessageSenderKind: 'client',
      lastMessageSenderName: s.clientName,
      lastMessageKind: 'text',
      lastMessageContextType: null,
      awaitingStaffReply: true,
      updatedAt: now,
    };

    if (current.exists()) {
      tx.update(conv, preview);
    } else {
      tx.set(conv, {
        ...preview,
        conversationId: s.clientId,
        adminId: s.adminId,
        clientId: s.clientId,
        clientName: s.clientName,
        status: 'pending',
        primaryRmStaffId: null,
        assignedStaffIds: [],
        team: [],
        unreadByClientCount: 0,
        unreadByStaffCount: 0,
        unreadByStaff: {},
        unreadInternalByStaff: {},
        staffLastReadBy: {},
        clientLastReadAt: null,
        createdAt: now,
      });
    }
  });
}
```

### 7.4 Mark as read

```ts
export async function markRead(s: ChatSession) {
  assertSession(s);
  const ref = conversationRef(s);

  await runTransaction(db, async (tx) => {
    assertSession(s);
    const snap = await tx.get(ref);
    if (!snap.exists() || !(snap.data().unreadByClientCount > 0)) return;

    tx.update(ref, {
      unreadByClientCount: 0,
      clientLastReadAt: serverTimestamp(),
    });
  });
}
```

### 7.5 Outbox requirements

Store each user's queue under:

```text
chat-outbox:{uid}:{adminId}:{clientId}
```

Each entry contains `messageId`, `text`, local creation time for display, and `state` (`sending` or `failed`).

- Serialize all storage updates so concurrent writes do not lose messages.
- Use one flush process per session. If `flush` is requested while another flush is running, schedule another pass before exiting.
- Check NetInfo before sending. If offline, leave messages queued.
- Treat `unavailable`, `deadline-exceeded`, `aborted`, and network failures as retryable.
- Treat permission and validation errors as failed.
- Keep the original queue position when retrying.
- On logout, prevent an in-flight operation from recreating a cleared queue.
- Do not log queued message content.

### 7.6 Provider and list requirements

- Memoize the session object so listeners do not restart on every render.
- Clear conversation state whenever the session changes.
- Add a retry mechanism that recreates a listener after an error.
- Use FlashList with bottom anchoring or an inverted layout, depending on the installed FlashList version.
- Preserve the existing tab-bar scroll behavior.
- Derive loading and reset state without violating the project's React Compiler lint rules.
- Ignore pagination responses that return after the screen was reset or the session changed.

### 7.7 Upload and push requirements

For uploads, read the local URI into a Blob or byte array, verify the session again after reading, and upload with `uploadBytesResumable`. Report progress only when `totalBytes` is greater than zero. Write the Firestore message only after all uploads finish.

For push, handle both `onNotificationOpenedApp` and `getInitialNotification`. Deduplicate notification taps so a cold start opens Messages only once.

---

## 8. Backend and Cloud Functions

The mobile app never calls Cloud Functions directly. All functions run in **asia-south2**.

| Function                 | Trigger                         | Responsibility                                                                      |
| ------------------------ | ------------------------------- | ----------------------------------------------------------------------------------- |
| `onClientMessage`        | Message created by client       | Initialize team for a new conversation, increment staff unread counts, notify staff |
| `onStaffMessage`         | Message created by staff        | Notify the client of a visible reply; preserve existing internal-note handling      |
| `onConversationAssigned` | Conversation assignment changes | Notify added and removed staff                                                      |

These functions are documented as already deployed, but their source was not found in the local backend repository. **Locate the deployed source before changing anything.** Deploying replacement functions with the same names would overwrite existing behavior.

### 8.1 `onClientMessage` workflow

1. Return if the message is not from a client or is not client-visible.
2. Start a transaction and read `admins/{adminId}/chatEvents/client_{messageId}`.
3. If the marker exists, stop because the event was already processed.
4. Read the conversation.
5. If the conversation is newly created and has no assigned team, copy the assignment from the client document.
6. Increment `unreadByStaff.{staffId}` for each assigned staff member.
7. Create the marker with an expiration time seven days later.
8. After committing, send push notifications to assigned team members. If there are no members, notify all assigned staff, preserving the existing routing.
9. If no staff are assigned, record an alert.

### 8.2 `onStaffMessage` workflow

1. For internal notes, preserve the existing staff-only behavior and send no client notification.
2. For client-visible messages, create a unique processing marker.
3. Read the client's push token.
4. Send a generic notification with:

   ```json
   {
     "adminId": "ADMIN_ID",
     "clientId": "CLIENT_ID",
     "type": "client_message"
   }
   ```

5. Do not increment `unreadByClientCount` again, because the CRM already increments it.

### 8.3 Compatibility requirements

- Preserve existing notification payloads. The original guide defines staff notifications as `type: 'new_client_message'`; do not change this to `staff_message` unless the CRM is updated.
- Remove duplicate preview and counter writes from existing functions only when the CRM and mobile app have both moved to the single-writer design.
- Add a Firestore TTL policy on `chatEvents.expireAt`.
- A crash after the database transaction and before sending a push can lose that notification. The message remains saved. If notification delivery must be more reliable, add a separate retryable notification state.
- Coordinate the switch to server timestamps across CRM and mobile. Existing messages with client timestamps remain readable because both are Firestore Timestamp values.

---

## 9. Security Rules and Indexes

### 9.1 Permissions

| Operation                            | Client permission                                                 |
| ------------------------------------ | ----------------------------------------------------------------- |
| Read own conversation                | Allowed                                                           |
| Create own conversation              | Allowed only with the first message and without staff assignments |
| Update conversation preview          | Allowed only with a new message and only if not archived          |
| Mark own conversation as read        | Allowed                                                           |
| Change team or status                | Denied                                                            |
| Read own client-visible messages     | Allowed                                                           |
| Read internal messages               | Denied                                                            |
| Create valid text message            | Allowed                                                           |
| Edit or delete messages              | Denied                                                            |
| Access another client's conversation | Denied                                                            |
| Read `chatEvents`                    | Denied                                                            |

### 9.2 Proposed Firestore rules

Merge these client rules into the active CRM rules and preserve staff permissions. Firestore rules are additive: any broader matching rule overrides these restrictions. Remove permissive development rules from production.

```javascript
function userPath() {
  return /databases/$(database)/documents/app_users/$(request.auth.uid);
}

function isChatClient(adminId, clientId) {
  return request.auth != null
    && exists(userPath())
    && get(userPath()).data.role == 'client'
    && get(userPath()).data.status == 'active'
    && get(userPath()).data.adminId == adminId
    && get(userPath()).data.clientId == clientId;
}

function previewFields() {
  return [
    'lastMessageId', 'lastMessageText', 'lastMessageAt',
    'lastMessageSenderKind', 'lastMessageSenderName',
    'lastMessageKind', 'lastMessageContextType',
    'awaitingStaffReply', 'updatedAt'
  ];
}

match /admins/{adminId}/conversations/{clientId} {
  function writesOwnNewMessage() {
    let d = request.resource.data;
    let p = /databases/$(database)/documents/admins/$(adminId)/conversations/$(clientId)/messages/$(d.lastMessageId);
    return !exists(p) && existsAfter(p)
      && getAfter(p).data.sender.clientUserId == request.auth.uid
      && d.lastMessageSenderKind == 'client'
      && d.lastMessageSenderName == get(userPath()).data.name
      && d.lastMessageText is string && d.lastMessageText.size() <= 160
      && d.lastMessageKind == 'text'
      && d.lastMessageContextType == null
      && d.lastMessageAt == request.time
      && d.updatedAt == request.time
      && d.awaitingStaffReply == true;
  }

  allow get: if isChatClient(adminId, clientId);

  allow create: if isChatClient(adminId, clientId)
    && request.resource.data.keys().hasOnly(previewFields().concat([
      'conversationId', 'adminId', 'clientId', 'clientName', 'status',
      'primaryRmStaffId', 'assignedStaffIds', 'team', 'unreadByClientCount',
      'unreadByStaffCount', 'unreadByStaff', 'unreadInternalByStaff',
      'staffLastReadBy', 'clientLastReadAt', 'createdAt'
    ]))
    && request.resource.data.conversationId == clientId
    && request.resource.data.clientId == clientId
    && request.resource.data.adminId == adminId
    && request.resource.data.clientName == get(userPath()).data.name
    && request.resource.data.status == 'pending'
    && request.resource.data.primaryRmStaffId == null
    && request.resource.data.assignedStaffIds == []
    && request.resource.data.team == []
    && request.resource.data.unreadByClientCount == 0
    && request.resource.data.unreadByStaffCount == 0
    && request.resource.data.unreadByStaff == {}
    && request.resource.data.unreadInternalByStaff == {}
    && request.resource.data.staffLastReadBy == {}
    && request.resource.data.clientLastReadAt == null
    && request.resource.data.createdAt == request.time
    && writesOwnNewMessage();

  allow update: if isChatClient(adminId, clientId) && (
    (
      request.resource.data.diff(resource.data).affectedKeys()
        .hasOnly(['unreadByClientCount', 'clientLastReadAt'])
      && request.resource.data.unreadByClientCount == 0
      && request.resource.data.clientLastReadAt == request.time
    )
    ||
    (
      resource.data.get('status', 'pending') != 'archived'
      && request.resource.data.diff(resource.data).affectedKeys()
        .hasOnly(previewFields())
      && writesOwnNewMessage()
    )
  );

  match /messages/{messageId} {
    function validText() {
      let m = request.resource.data;
      return m.keys().hasOnly([
          'messageId', 'clientGeneratedId', 'conversationId',
          'adminId', 'clientId', 'sender', 'visibility', 'channel',
          'type', 'text', 'attachments', 'linkedContext',
          'invoiceDetailCard', 'tripDetailCard', 'priceRateCard', 'createdAt'
        ])
        && m.messageId == messageId
        && m.clientGeneratedId == messageId
        && m.conversationId == clientId
        && m.clientId == clientId
        && m.adminId == adminId
        && m.sender.keys().hasOnly(['kind', 'clientUserId', 'name', 'initials'])
        && m.sender.kind == 'client'
        && m.sender.clientUserId == request.auth.uid
        && m.sender.name == get(userPath()).data.name
        && m.sender.initials is string
        && m.sender.initials.size() <= 2
        && m.visibility == 'client'
        && m.channel == 'app'
        && m.type == 'text'
        && m.text is string
        && m.text.size() > 0
        && m.text.size() <= 8000
        && m.attachments == []
        && m.linkedContext == null
        && m.invoiceDetailCard == null
        && m.tripDetailCard == null
        && m.priceRateCard == null
        && m.createdAt == request.time;
    }

    allow get: if isChatClient(adminId, clientId)
      && (resource == null || resource.data.visibility == 'client');

    allow list: if isChatClient(adminId, clientId)
      && resource.data.visibility == 'client';

    allow create: if isChatClient(adminId, clientId)
      && validText()
      && getAfter(/databases/$(database)/documents/admins/$(adminId)/conversations/$(clientId))
           .data.lastMessageId == messageId;

    allow update, delete: if false;
  }
}

match /admins/{adminId}/chatEvents/{eventId} {
  allow read, write: if false;
}
```

The message-to-conversation link also means that a transaction must always update the conversation preview when creating a message. The server-timestamp transaction in section 7.3 does this.

Extend the rules before enabling media or linked context. Test the merged rules in the Firebase Emulator, including existing staff operations.

### 9.3 Push token privacy

The client document contains internal and billing information. Prefer storing push tokens separately, for example in `admins/{adminId}/clients/{clientId}/devices/{deviceId}`, with access limited to the client and backend.

This is a proposed schema change. If implemented, update the Cloud Functions to read the new location and migrate existing tokens. Until then, if the existing `clients/{clientId}.fcmToken` is used, allow the client to update only that field. Do not grant the client access to the entire client document solely for chat.

### 9.4 Storage rules

```javascript
match /chat-attachments/{adminId}/{clientId}/{messageId}/{fileName} {
  function isChatClient() {
    let u = firestore.get(
      /databases/(default)/documents/app_users/$(request.auth.uid)
    ).data;
    return request.auth != null
      && u.role == 'client'
      && u.status == 'active'
      && u.adminId == adminId
      && u.clientId == clientId;
  }

  allow read: if isChatClient();

  allow create: if isChatClient() && resource == null
    && (
      (request.resource.contentType.matches('image/(jpeg|png|webp|heic)')
        && request.resource.size <= 10 * 1024 * 1024)
      ||
      (request.resource.contentType == 'application/pdf'
        && request.resource.size <= 20 * 1024 * 1024)
    );

  allow update, delete: if false;
}
```

Add separate Storage permissions for authorized CRM staff. Do not log Firebase download URLs, because anyone with such a URL can access the file.

### 9.5 Index

Merge this index into the existing Firestore index configuration:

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

No additional index is needed for duplicate checking.

---

## 10. Errors, Offline Behavior, and Monitoring

| Situation                | Behavior                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Offline                  | Show banner and keep outgoing messages in the outbox                                                                 |
| Cold start while offline | Show queued messages; history loads after reconnecting because the JS SDK does not persist Firestore data by default |
| Transient network error  | Keep message queued and retry with backoff                                                                           |
| Permission denied        | Show error card; do not retry automatically                                                                          |
| Listener error           | Show error card with Retry, which restarts the listener                                                              |
| Missing index            | Log the error code and show a recoverable error                                                                      |
| Archived conversation    | Show history and disable sending                                                                                     |
| Session changed          | Stop all operations for the previous session                                                                         |
| Local storage failure    | Preserve the draft and inform the client                                                                             |

### Monitoring and cost

- Report error codes to Sentry. Never include message text, file URLs, or push tokens.
- Alert on Cloud Function failures, unassigned conversations, and client messages left unanswered beyond the service target.
- Maintain at most one conversation listener per session and one message listener while the chat is active.
- Set a Firebase budget alert.
- Plan Firebase App Check before a wide release.
- Use a remote feature flag to disable chat without releasing a new app version. Reuse an existing configuration mechanism if available; otherwise agree on where the flag will be stored.

---

## 11. Build Plan

| Step | Work                                                         | Completion criteria                                        |
| ---- | ------------------------------------------------------------ | ---------------------------------------------------------- |
| 1    | Verify staging rules, functions, indexes, and CRM behavior   | Emulator rules tests pass and backend source is located    |
| 2    | Build paths, session resolution, repository, and mapper      | Send and read work against the emulator                    |
| 3    | Build provider, hooks, outbox, and live Messages screen      | Two-way text chat works with the CRM                       |
| 4    | Add cards, media display, and fallback rendering             | All message types render safely                            |
| 5    | Add push notifications, then client uploads                  | Notification taps work from a closed app on both platforms |
| 6    | Add Ask Godwit entry points                                  | Linked context appears in the CRM                          |
| 7    | Enable feature flag, run staff pilot, and roll out gradually | Release checklist is complete                              |

The first release includes steps 1–3, basic fallback rendering, and the feature flag.

### Rollback

Disable the remote feature flag to stop chat activity. Keep existing Firestore messages unchanged. Deploy backend changes in a way that remains compatible with the current CRM and previously released app versions.

---

## 12. Testing and Release Checklist

### Automated tests

- Unit tests for mapping, visibility filtering, initials, date separators, and merging queued messages.
- Unit tests for outbox ordering, persistence, retry, and logout cleanup.
- Emulator tests for transactions, first conversation creation, archived conversations, and read status.
- Emulator tests for Firestore and Storage security rules.
- TypeScript and ESLint checks.

### Acceptance tests

- [ ] A client can read only their own conversation.
- [ ] Internal notes and their previews never appear in the app.
- [ ] A client cannot write extra fields, another sender name, or a custom timestamp.
- [ ] Opening an empty chat writes nothing.
- [ ] The first message creates a conversation and notifies the assigned team.
- [ ] Client messages appear in the CRM in real time.
- [ ] CRM replies appear in the app in real time.
- [ ] Retrying or tapping Send repeatedly creates only one message.
- [ ] Messages sent offline remain queued and send in order after reconnecting.
- [ ] Queued messages survive an app restart for the same user.
- [ ] A conversation with more than 50 messages opens at the latest message and loads older pages without gaps.
- [ ] The unread badge updates on all tabs and clears only when messages are viewed.
- [ ] Archived conversations reject new messages.
- [ ] The keyboard does not cover the composer on iOS or Android.
- [ ] Push notifications work in foreground, background, and closed states.
- [ ] Logout and account switching leave no previous user's data or listeners.
- [ ] A repeated Cloud Function event does not increase a counter twice.
- [ ] Existing CRM conversations still load correctly.

---

## 13. Decisions and Release Dependencies

| Decision                                                      | Default or required action                                             |
| ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Can a client message an archived conversation?                | No, unless the product team decides otherwise                          |
| Will the CRM use server timestamps and single-writer fields?  | Required for consistent ordering and unread counts                     |
| Is one push device per client acceptable?                     | Acceptable for launch; separate token storage is preferred for privacy |
| Who handles unassigned conversations?                         | CRM team must assign an owner                                          |
| Where is the deployed Cloud Function source?                  | Backend team must locate it before deployment                          |
| Are internal-note previews removed from shared conversations? | CRM must fix future writes and clean existing previews before launch   |
| Are security rules and indexes deployed to staging?           | Required before end-to-end testing                                     |
