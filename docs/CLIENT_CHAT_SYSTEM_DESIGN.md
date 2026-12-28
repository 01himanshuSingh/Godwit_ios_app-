# Godwit Client App — Chat System Design

**Status:** Proposed design — not yet implemented  
**Scope:** Two-way chat between a logged-in client in the Godwit mobile app and the client's Godwit team in the CRM  
**Data source:** Firebase Firestore, Firebase Storage, Firebase Cloud Messaging, and Firestore-triggered Cloud Functions  
**References:** Godwit Chat Module — Backend & Mobile Integration Guide; CRM `src/app/services/chat.service.ts`, `ChatMessageModel.ts`, and `ConversationModel.ts`

## 1. Overview

Each client has **one conversation** with their Godwit team. The mobile app and the CRM read and write the same Firestore documents, and real-time listeners keep both sides synchronized.

```text
admins/{adminId}/conversations/{clientId}
admins/{adminId}/conversations/{clientId}/messages/{messageId}
```

The conversation ID is always the client's CRM ID. There is no separate thread ID.

- The client can chat with the assigned Relationship Manager (RM) and team members in this shared conversation.
- The CRM assigns and changes the team. The client cannot assign staff.
- The current design does not support client-to-client chat or separate private chats with individual staff members.
- Travellers linked to a client do not get separate conversations through this module.
- Staff can write internal notes. Clients must never receive or see them.

The existing Messages tab (`src/features/messages/screens/MessagesScreen.tsx`) currently displays static messages. This design connects that screen to live data while preserving the Godwit theme.

### 1.1 Environments

| Environment | Firebase project     | Usage              |
| ----------- | -------------------- | ------------------ |
| Staging     | `debug-godwit-3bd83` | Development and QA |
| Production  | `godwittravel-ec131` | Live data only     |

The mobile app and CRM must use the same Firebase project for messages to sync. The mobile app reads its configuration from `EXPO_PUBLIC_FIREBASE_*` in `src/lib/firebase/app.ts`.

## 2. Architecture

```mermaid
flowchart LR
    A[Godwit Mobile App] <-->|Firestore reads, writes, listeners| F[(Firestore)]
    C[Godwit CRM] <-->|Firestore reads, writes, listeners| F
    A -->|Upload and download| S[Firebase Storage]
    C -->|Upload and download| S
    F -->|onCreate message| CF[Cloud Functions]
    F -->|onUpdate conversation| CF
    CF -->|Update metadata and unread counts| F
    CF --> P[Firebase Cloud Messaging]
    P --> A
    P --> C
```

Messages sync directly through Firestore. Cloud Functions handle unread counts, conversation metadata, and push notifications. The mobile app **never calls these functions directly**. No REST API is required.

### 2.1 Mobile layers

```text
MessagesScreen and message components
        ↓
Chat hooks (conversation, messages, sending, read status, attachments)
        ↓
ChatProvider (one instance per authenticated session)
        ↓
Chat repository and Firestore mappers
        ↓
Existing Firebase app, Auth, and Firestore instance
```

| Layer         | Proposed files                                        | Responsibility                                      |
| ------------- | ----------------------------------------------------- | --------------------------------------------------- |
| Firebase data | `src/lib/firebase/chat/chatTypes.ts`                  | Firestore document types                            |
| Firebase data | `src/lib/firebase/chat/chatPaths.ts`                  | Build conversation, message, and Storage paths      |
| Firebase data | `src/lib/firebase/chat/chatRepository.ts`             | All chat reads, listeners, and writes               |
| Firebase data | `src/lib/firebase/chat/chatUpload.ts`                 | Validate and upload attachments                     |
| Firebase data | `src/lib/firebase/chat/mapChatMessage.ts`             | Convert Firestore documents into safe UI models     |
| State         | `src/features/messages/providers/ChatProvider.tsx`    | Session-wide conversation listener and unread badge |
| State         | `src/features/messages/hooks/useChatMessages.ts`      | Live messages and older-message pagination          |
| State         | `src/features/messages/hooks/useSendChatMessage.ts`   | Optimistic sending and retries                      |
| Notifications | `src/features/messages/hooks/useChatNotifications.ts` | Token registration and notification navigation      |
| UI            | Existing `src/features/messages/components/`          | Render the conversation                             |

UI components must not call Firestore directly. This keeps visibility filtering, validation, and session checks in one place.

### 2.2 Existing app code to reuse

| Existing code                                                                       | Use in chat                                               |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `src/lib/firebase/app.ts`, `firestore.ts`, `firebaseAuth.ts`                        | Shared Firebase initialization and authentication         |
| `src/lib/firebase/appUsers/validateClientAccess.ts`                                 | Resolve the logged-in user to an active client            |
| `src/lib/session/useActiveClientProfile.ts`                                         | Read the active `adminId`, `clientId`, and client name    |
| `src/auth/providers/AuthProvider.tsx`                                               | Start and stop chat on login, logout, and account changes |
| `src/features/home/screens/MainTabScreen.tsx`                                       | Host the Messages tab                                     |
| `src/features/home/tabBar/mainTabSelection.ts`                                      | Open Messages through `requestMainTab('messages')`        |
| `src/features/home/components/HomeTabBar.tsx`                                       | Show the unread badge                                     |
| `MessageTextBubble`, `MessageStructuredCard`, `MessageComposerBar`, `MessageAvatar` | Existing Godwit message UI                                |
| `src/ui/feedback/`                                                                  | Toasts, dialogs, and error cards                          |
| `expo-image-picker`, `expo-document-picker`, `expo-image`, `expo-web-browser`       | Select, preview, and open attachments                     |
| `@shopify/flash-list`                                                               | Virtualized message history                               |
| `@react-native-community/netinfo`                                                   | Offline detection                                         |
| `expo-notifications`                                                                | Notification permissions and handling                     |
| `@sentry/react-native`                                                              | Error monitoring without recording message content        |

## 3. Firebase Data Model

### 3.1 Collections

| Path                                                                    | Purpose                                                                | Mobile access                                     |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------- |
| `app_users/{uid}`                                                       | Maps a Firebase Auth user to an organization and CRM client            | Read own record                                   |
| `admins/{adminId}`                                                      | Organization root                                                      | No chat-specific access                           |
| `admins/{adminId}/conversations/{clientId}`                             | Conversation state, assigned team, last-message preview, unread counts | Read own; limited create and update               |
| `admins/{adminId}/conversations/{clientId}/messages/{messageId}`        | Immutable messages                                                     | Read client-visible messages; create own messages |
| `admins/{adminId}/clients/{clientId}`                                   | Client profile, team assignment, client push token                     | Read own; update only own `fcmToken` for chat     |
| `admins/{adminId}/staff/{staffId}`                                      | Staff profile and staff push token                                     | No access; backend only                           |
| `admins/{adminId}/clientAssignments/{id}`                               | CRM audit record for team assignments                                  | No access                                         |
| Storage: `chat-attachments/{adminId}/{clientId}/{messageId}/{fileName}` | Chat files                                                             | Read and upload own conversation files            |

Linked records remain in their existing collections. Opening a linked invoice, enquiry, or trip must use the app's existing access checks for that record.

### 3.2 Identity fields

**`app_users/{uid}`**

| Field      | Type   | Use                                         |
| ---------- | ------ | ------------------------------------------- |
| `role`     | string | Must be `client`                            |
| `status`   | string | Must be `active`                            |
| `adminId`  | string | Organization for all chat paths             |
| `clientId` | string | CRM client ID and conversation ID           |
| `name`     | string | Display name                                |
| `email`    | string | Account email; not written to chat messages |

The Firebase Auth UID is different from the CRM `clientId`. The UID is stored in `sender.clientUserId`.

**`admins/{adminId}/clients/{clientId}`**

| Field                | Type               | Use                                               |
| -------------------- | ------------------ | ------------------------------------------------- |
| `clientId`           | string             | CRM client identifier                             |
| `name`               | string             | Client display name                               |
| `fcmToken`           | string             | Native FCM token used to notify the client        |
| `primaryRmStaffId`   | string, optional   | Primary RM                                        |
| `primaryRmStaffName` | string, optional   | Primary RM display name                           |
| `assignedStaffIds`   | string[], optional | Staff assigned to the client                      |
| `assignedTeam`       | array, optional    | Team snapshot copied into the conversation by CRM |
| `status`             | boolean            | Existing client status                            |

**`admins/{adminId}/staff/{staffId}`**

| Field      | Type   | Use                                          |
| ---------- | ------ | -------------------------------------------- |
| `fcmToken` | string | Read only by Cloud Functions to notify staff |

The app displays staff names from the conversation's `team` array and from message sender data. It does not read staff documents.

### 3.3 Conversation document

**Path:** `admins/{adminId}/conversations/{clientId}`

| Field                   | Type                            | Description                                                                 | Written by                                  |
| ----------------------- | ------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------- |
| `conversationId`        | string                          | Same as `clientId`                                                          | Creator, once                               |
| `adminId`               | string                          | Organization ID                                                             | Creator, once                               |
| `clientId`              | string                          | CRM client ID                                                               | Creator, once                               |
| `clientName`            | string                          | Client name shown in the CRM inbox                                          | Creator; CRM                                |
| `primaryRmStaffId`      | string or null                  | Primary Relationship Manager                                                | CRM or trusted backend                      |
| `assignedStaffIds`      | string[]                        | All assigned staff                                                          | CRM or trusted backend                      |
| `team`                  | array                           | Team members: `staffId`, `role` (`rm` or `member`), `name`, `initials`      | CRM or trusted backend                      |
| `lastMessageText`       | string                          | Last message preview, maximum 160 characters                                | Sender and Cloud Functions                  |
| `lastMessageAt`         | Timestamp or null               | Time used to sort the CRM inbox                                             | Sender and Cloud Functions                  |
| `lastMessageSenderKind` | `client`, `godwit`, or null     | Who sent the last message                                                   | Sender and Cloud Functions                  |
| `lastMessageSenderName` | string or null                  | Display name of the last sender                                             | Sender and Cloud Functions                  |
| `lastMessageKind`       | MessageType or null             | Type of the last message                                                    | Sender                                      |
| `awaitingStaffReply`    | boolean                         | True when the client is waiting for a staff reply                           | Sender and Cloud Functions                  |
| `status`                | `pending`, `active`, `archived` | `pending`: no team members yet; `active`: team assigned; `archived`: closed | CRM or trusted backend                      |
| `unreadByClientCount`   | number                          | Unread staff messages for the client                                        | CRM or `onStaffMessage`; client resets to 0 |
| `unreadByStaff`         | map of staffId to number        | Unread client messages per staff member                                     | CRM and Cloud Functions                     |
| `unreadInternalByStaff` | map of staffId to number        | Unread internal notes per staff member                                      | CRM and Cloud Functions                     |
| `staffLastReadBy`       | map of staffId to Timestamp     | Last read time per staff member                                             | CRM                                         |
| `clientLastReadAt`      | Timestamp or null               | Last time the client read the conversation                                  | Mobile app                                  |
| `createdAt`             | Timestamp                       | Conversation creation time                                                  | Creator, once                               |
| `updatedAt`             | Timestamp                       | Last conversation update                                                    | Sender, CRM, Cloud Functions                |

Additional fields used by the CRM:

| Field                    | Type                                            | Description                      | Written by                                |
| ------------------------ | ----------------------------------------------- | -------------------------------- | ----------------------------------------- |
| `lastMessageId`          | string or null                                  | ID of the latest message         | Sender                                    |
| `lastMessageContextType` | `enquiry`, `sale`, `invoice`, `ledger`, or null | Domain of the linked context     | Sender                                    |
| `unreadByStaffCount`     | number                                          | Additional CRM unread counter    | CRM; mobile initializes only              |
| `lastInternalNoteAt`     | Timestamp or null                               | Time of the latest internal note | `onStaffMessage`; never display to client |

### 3.4 Message document

**Path:** `admins/{adminId}/conversations/{clientId}/messages/{messageId}`

Messages are immutable. Neither the app nor the CRM should edit or delete them.

| Field               | Type                                                    | Required | Description                                                              |
| ------------------- | ------------------------------------------------------- | -------- | ------------------------------------------------------------------------ |
| `messageId`         | string                                                  | Yes      | Same as the Firestore document ID                                        |
| `conversationId`    | string                                                  | Yes      | Same as `clientId`                                                       |
| `adminId`           | string                                                  | Yes      | Organization ID                                                          |
| `clientId`          | string                                                  | Yes      | CRM client ID                                                            |
| `clientGeneratedId` | string                                                  | Yes      | Idempotency key generated before the first write                         |
| `sender`            | object                                                  | Yes      | Sender information; see below                                            |
| `visibility`        | `client` or `internal`                                  | Yes      | Mobile always writes `client`                                            |
| `channel`           | `crm`, `app`, `whatsapp_log`, `email_log`, `phone_note` | Yes      | Mobile always writes `app`                                               |
| `type`              | MessageType                                             | Yes      | Determines rendering                                                     |
| `text`              | string                                                  | Yes      | Plain text or caption; maximum 8,000 characters, matching CRM validation |
| `attachments`       | array                                                   | Yes      | Empty array when there are no files                                      |
| `linkedContext`     | object or null                                          | No       | Reference to an enquiry, sale, invoice, or ledger entry                  |
| `invoiceDetailCard` | object or null                                          | No       | Invoice, receipt, or balance card                                        |
| `tripDetailCard`    | object or null                                          | No       | Trip card                                                                |
| `priceRateCard`     | object or null                                          | No       | Quote card                                                               |
| `createdAt`         | Timestamp                                               | Yes      | Sender's time at creation, using `Timestamp.now()`                       |

**Sender**

| Field                 | Type                 | Client message value                                    |
| --------------------- | -------------------- | ------------------------------------------------------- |
| `sender.kind`         | `client` or `godwit` | `client`                                                |
| `sender.clientUserId` | string, optional     | Firebase Auth UID                                       |
| `sender.staffId`      | string, optional     | Omitted for client messages; present for staff messages |
| `sender.name`         | string               | Active client name                                      |
| `sender.title`        | string, optional     | Omitted for client messages; staff job title for staff  |
| `sender.initials`     | string               | One or two characters derived from the name             |

**Attachment**

| Field            | Type                                              | Description                                                                                        |
| ---------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `id`             | string                                            | Attachment identifier                                                                              |
| `name`           | string                                            | Original file name                                                                                 |
| `mimeType`       | string                                            | File MIME type                                                                                     |
| `sizeBytes`      | number                                            | File size                                                                                          |
| `url`            | string                                            | Firebase Storage download URL                                                                      |
| `storagePath`    | string                                            | Firebase Storage path                                                                              |
| `thumbnailUrl`   | string or null, optional                          | Thumbnail URL                                                                                      |
| `domain`         | `enquiry`, `sale`, `invoice`, `ledger`, `general` | CRM field; use `general` for normal client uploads                                                 |
| `linkedEntityId` | string or null, optional                          | Related business record                                                                            |
| `docKind`        | string                                            | CRM field: `invoice_pdf`, `voucher_pdf`, `receipt_proof`, `brochure_pdf`, `trip_photo`, or `other` |

**Linked context**

| Field           | Type                                   | Description              |
| --------------- | -------------------------------------- | ------------------------ |
| `domain`        | `enquiry`, `sale`, `invoice`, `ledger` | Type of related record   |
| `entityId`      | string                                 | ID of the related record |
| `referenceCode` | string or null                         | Human-readable reference |
| `title`         | string                                 | Display title            |
| `serviceType`   | string or null, optional               | Related service          |
| `subtitle`      | string or null, optional               | Additional description   |
| `statusBadge`   | string or null, optional               | Status label             |
| `amountLabel`   | string or null, optional               | Formatted amount         |

**Structured cards**

| Card                          | Fields                                                                                                                                                                                                                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invoiceDetailCard`           | `invoiceNo`, `title`, `billedToLabel`, `currency`, `totalAmount`, `documentUrl`. Additional CRM fields: `billingKind`, `invoiceId`, `saleId`, `ledgerEntryId`, `eyebrow`, `statusBadge`, `serviceDateLabel`, `issuedDateLabel`, `clientBalanceUsdSnapshot`, `billingNotes`, `documentName`, `documentSizeBytes` |
| `tripDetailCard`              | `saleId`, `linkedEnquiryId`, `serviceType`, `eyebrow`, `title`, `datesLabel`, `status`, `highlights` (`label`, `value`), `confirmationNo`, `voucherUrl`                                                                                                                                                         |
| `priceRateCard`               | `linkedEnquiryId`, `quoteRefId`, `serviceType`, `eyebrow`, `title`, `datesLabel`, `currency`, `rateOptions`, `validUntil`, `clientActionState`, `selectedOptionId`                                                                                                                                              |
| `priceRateCard.rateOptions[]` | `optionId`, `name`, `rateLabel`, `totalAmount`, `inclusions`, `imageUrl`                                                                                                                                                                                                                                        |

Firestore does not accept `undefined`. Omit optional fields or use `null`.

### 3.5 Message types and rendering

| Type             | Sender                         | Mobile rendering                                          |
| ---------------- | ------------------------------ | --------------------------------------------------------- |
| `text`           | Client and staff               | Plain text bubble                                         |
| `invoice_detail` | Staff                          | Invoice card with title, amount, and PDF action           |
| `media`          | Staff; client in a later phase | Image previews and file download rows                     |
| `enquiry_query`  | Client                         | Plain text bubble with linked enquiry, if present         |
| `invoice_query`  | Client                         | Plain text bubble with linked invoice, if present         |
| `sale_query`     | Client                         | Plain text bubble with linked booking or sale, if present |
| `trip_detail`    | Staff; planned in CRM          | Trip card when data exists; otherwise text                |
| `price_rate`     | Staff; planned in CRM          | Quote card when data exists; otherwise text               |
| Unknown type     | Any                            | Plain text fallback                                       |

The guide describes query types as automatically detected by the backend. The mobile app sends normal questions as `text`, and can attach `linkedContext` when the client starts a question from a specific record.

## 4. Features

| Feature                     | Behavior                                                       | Release |
| --------------------------- | -------------------------------------------------------------- | ------- |
| Concierge conversation      | One conversation with the client's Godwit team                 | Phase 1 |
| Team header                 | Show RM and team from `conversation.team`                      | Phase 1 |
| Send text                   | Real-time text messages                                        | Phase 1 |
| Receive replies             | Live updates without refreshing                                | Phase 1 |
| Message history             | Load older messages when scrolling up                          | Phase 1 |
| Delivery state              | Local Sending, Sent, and Failed states with retry              | Phase 1 |
| Unread badge                | Badge on the Messages tab                                      | Phase 1 |
| Read status                 | Mark messages read when the conversation is visible            | Phase 1 |
| View shared files and cards | Open invoices, images, documents, trips, and quotes            | Phase 1 |
| Push notifications          | Notify the client and open the conversation                    | Phase 2 |
| Send attachments            | Upload photos and documents                                    | Phase 2 |
| Ask about a record          | Open chat from a request, invoice, or trip with linked context | Phase 3 |

The current schema has no typing indicator, online presence, message editing, or per-message delivery receipt. Do not show these as live features unless the schema is extended. A message is **Sent** when Firestore confirms the write. A read indication can be derived from `staffLastReadBy`, but only as an optional conversation-level indicator.

## 5. User Workflows

### 5.1 Login and session initialization

```mermaid
sequenceDiagram
    participant U as Client
    participant A as Mobile App
    participant F as Firestore
    U->>A: Sign in using existing app login
    A->>F: Read app_users/{uid}
    F-->>A: adminId, clientId, role, status
    A->>F: Listen to admins/{adminId}/conversations/{clientId}
    F-->>A: Conversation and unread count
    A-->>U: Show Messages tab and unread badge
```

1. The client signs in with the existing authentication flow, such as the email magic link.
2. `validateClientAccess(uid)` reads `app_users/{uid}` and verifies that the user is an active client.
3. The app stores `adminId`, `clientId`, and name in the active client profile.
4. `ChatProvider` combines this profile with `getFirebaseAuth().currentUser.uid`.
5. Before starting chat, verify that the cached profile matches the authenticated user's `app_users` record. Do not use the development email fallback as a production identity.
6. Start one conversation listener for the session. This listener provides the unread badge on every tab.
7. If notifications are permitted, register the device's FCM token.

The integration guide describes email/password login, a hardcoded `adminId`, and a lookup by `clients.clientUserId`. The existing app already resolves both IDs through `app_users/{uid}`, so chat should reuse that flow.

### 5.2 Open the Messages tab

1. The client taps **Messages**. `MainTabScreen` mounts `MessagesScreen`.
2. The screen starts listening to the newest 50 messages where `visibility == 'client'`.
3. Show a loading state until the first result arrives.
4. If no conversation or messages exist, show a welcome state inviting the client to message their Godwit team. **Opening the screen does not create a conversation.**
5. If messages exist, display them in chronological order with date separators.
6. When the screen is focused and the app is active, mark the conversation as read.
7. When the client leaves the tab, stop the message listener. Keep the session-wide conversation listener for the badge.

### 5.3 Client sends the first message

If the CRM has already assigned a team or sent a message, the conversation usually exists. If it does not exist:

1. The client writes and sends the first message.
2. The app runs a transaction that reads the conversation and the new message document.
3. If the conversation is still missing, the transaction creates it with:
   - Identity fields from the authenticated session.
   - `status: 'pending'`.
   - `primaryRmStaffId: null`, `assignedStaffIds: []`, and `team: []`.
   - All unread counters set to 0.
   - `createdAt` and `updatedAt` set to the current time.
4. The same transaction creates the message and writes the preview.
5. **Required backend extension:** `onClientMessage` detects a newly initialized conversation and copies `primaryRmStaffId`, `assignedStaffIds`, and `assignedTeam` from `admins/{adminId}/clients/{clientId}`. It sets `status` to `active` if the team has members, otherwise `pending`, and then notifies the assigned staff.

The backend extension is necessary because the documented `onClientMessage` only reads assignments from the conversation. Until the backend supports it, a conversation created by the client may not notify any staff. As an alternative, the CRM or backend can pre-create conversations for all clients.

The client must never choose its own assigned staff. If the conversation already exists, the app must preserve its team and status.

### 5.4 Client sends a message to the CRM

```mermaid
sequenceDiagram
    participant A as Mobile App
    participant F as Firestore
    participant CF as onClientMessage
    participant C as CRM
    A->>A: Validate text and create stable IDs
    A->>A: Show local message as Sending
    A->>F: Check duplicate clientGeneratedId
    A->>F: Atomic write: message + conversation preview
    F-->>A: Write confirmed
    F-->>C: Real-time message listener
    F->>CF: onCreate message
    CF->>F: Update awaitingStaffReply and staff unread counts
    CF-->>C: Push notification to staff
```

1. Trim the text. Reject empty messages and messages longer than 8,000 characters.
2. Generate `messageId` and `clientGeneratedId` once.
   - Guide format: `app_{clientUserId}_{Date.now()}`.
   - The CRM helper adds a random suffix to avoid collisions when two messages are sent in the same millisecond. Mobile may use the same extension: `app_{clientUserId}_{Date.now()}_{random}`.
3. Clear the composer and show the message immediately with a local **Sending** state.
4. Check whether a client-visible message with the same `clientGeneratedId` already exists.
5. Write the message and update the conversation in one atomic operation.
6. On confirmation, change the local state to **Sent**.
7. The CRM receives the message through its Firestore listener.
8. `onClientMessage` runs automatically and notifies staff.

Send queued messages in order, one at a time, to preserve conversation order.

### 5.5 Staff replies from the CRM

1. Staff opens the client's conversation in the CRM and sends a reply.
2. The CRM writes a message with `sender.kind = 'godwit'`, `channel = 'crm'`, and `visibility = 'client'`.
3. The CRM updates the conversation preview in the same batch.
4. The mobile message listener receives the new message and displays it on the left with the staff member's name.
5. `onStaffMessage` sets `awaitingStaffReply = false`, updates staff counters, and sends a push notification to the client.
6. If the client is viewing the conversation, mark it as read. Otherwise, show the unread badge.

### 5.6 Staff writes an internal note

1. Staff creates a message with `visibility = 'internal'`.
2. The mobile query excludes it, and security rules deny client access.
3. `onStaffMessage` updates `lastInternalNoteAt` and `unreadInternalByStaff`.
4. No push notification is sent to the client.

### 5.7 Load older messages

1. The client scrolls to the top of the loaded history.
2. The app loads the previous 30 client-visible messages using the oldest loaded document as a cursor.
3. Merge the results by document ID and preserve the scroll position.
4. When fewer than 30 messages are returned, stop requesting older pages.

### 5.8 Send an attachment

1. The client taps the attachment button and selects an image or document.
2. The app validates file type and size and shows a local preview.
3. Generate the message IDs.
4. Upload the file to `chat-attachments/{adminId}/{clientId}/{messageId}/{attachmentId}_{safeFileName}`. This stays within the CRM's existing Storage directory. Prefixing the attachment ID prevents files with the same name from overwriting each other.
5. Show upload progress.
6. After all uploads succeed, write one `media` message with the attachment metadata and optional caption, together with the conversation preview.
7. If the upload fails, keep the local message and allow retry. Reuse files that already uploaded successfully.
8. Clean up abandoned uploads with a backend cleanup process.

Suggested client limits: up to 5 files per message, 10 MB per image, and 20 MB per document; allow JPEG, PNG, HEIC, WebP, and PDF. These are proposed limits and should be agreed with the CRM team.

### 5.9 Ask about a request, invoice, or trip

1. The client taps **Ask Godwit** on a request, invoice, or trip.
2. The app opens the same Messages conversation and shows a removable context chip above the composer.
3. The client writes a message and sends it.
4. The message includes `linkedContext` with the record's `domain`, `entityId`, `referenceCode`, and `title`.
5. The CRM displays the message in the same conversation with its related record.

Verify that the referenced record belongs to the client before opening it from chat.

### 5.10 Team reassignment

1. CRM staff changes the client's team.
2. The CRM updates `clients/{clientId}` and `conversations/{clientId}` and writes an assignment audit record.
3. The mobile conversation listener updates the team header.
4. `onConversationAssigned` notifies added and removed team members.
5. The client keeps the same conversation and message history.

### 5.11 Archived conversation

If `status == 'archived'`, show the existing history. The proposed default is to disable sending and explain that the conversation is closed, until the CRM reopens it. The CRM currently hides archived conversations from some inbox views, so allowing new messages without reopening the conversation could leave the client unanswered. Confirm this product rule before release.

### 5.12 Logout and account switching

1. Before signing out, remove this device's FCM token from the current client document if it still matches this device.
2. Stop all chat listeners.
3. Clear in-memory messages, drafts, and local queued messages for that session. Warn the client first if unsent messages exist.
4. Complete the existing logout flow.
5. On the next login, create a new chat session. Ignore any late callback from the previous session.

## 6. Firebase Implementation

The examples below use the modular Firebase JS SDK already used by the app.

### 6.1 Paths

```ts
import { collection, doc } from 'firebase/firestore';
import { db } from '@/lib/firebase/firestore';

export type ChatSession = {
  uid: string;
  adminId: string;
  clientId: string;
  clientName: string;
};

export const conversationRef = (s: ChatSession) =>
  doc(db, 'admins', s.adminId, 'conversations', s.clientId);

export const messagesRef = (s: ChatSession) =>
  collection(db, 'admins', s.adminId, 'conversations', s.clientId, 'messages');
```

### 6.2 Listen to the conversation

```ts
import { onSnapshot } from 'firebase/firestore';

export function listenConversation(
  s: ChatSession,
  onChange: (data: Record<string, unknown> | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    conversationRef(s),
    (snap) => onChange(snap.exists() ? snap.data() : null),
    onError,
  );
}
```

The unread badge uses `Math.max(0, Number(data?.unreadByClientCount ?? 0))`.

### 6.3 Listen to the latest messages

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

export function listenLatestMessages(
  s: ChatSession,
  onChange: (docs: QueryDocumentSnapshot[]) => void,
  onError: (error: Error) => void,
) {
  const q = query(
    messagesRef(s),
    where('visibility', '==', 'client'),
    orderBy('createdAt', 'desc'),
    limit(50),
  );

  return onSnapshot(q, { includeMetadataChanges: true }, (snap) => onChange(snap.docs), onError);
}

export async function loadOlderMessages(s: ChatSession, oldest: QueryDocumentSnapshot) {
  const q = query(
    messagesRef(s),
    where('visibility', '==', 'client'),
    orderBy('createdAt', 'desc'),
    startAfter(oldest),
    limit(30),
  );
  return getDocs(q);
}
```

The integration guide uses `orderBy('createdAt', 'asc').limit(50)`. That query returns the **oldest** 50 messages and stops showing new messages after the conversation grows beyond 50. Use descending order for the live query and reverse the results for display.

Pagination rules:

- Store messages in a map keyed by Firestore document ID.
- When new messages push older messages out of the live 50-message window, retain those older messages in the history map.
- If the app reconnects and the new live window does not overlap the previously loaded messages, reload the intervening pages or reset to the latest window so no gap remains.
- Use document snapshots as cursors so messages with identical timestamps are not skipped.
- Discard any message whose `visibility` is not `client` in the mapper as a second check.

### 6.4 Send a text message

```ts
import { Timestamp, doc, getDocs, limit, query, runTransaction, where } from 'firebase/firestore';
import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';

type OutgoingText = {
  messageId: string;
  clientGeneratedId: string;
  text: string;
  createdAt: Timestamp;
};

function assertSession(s: ChatSession) {
  if (getFirebaseAuth().currentUser?.uid !== s.uid) {
    throw new Error('Your session has changed. Please sign in again.');
  }
}

export async function sendTextMessage(s: ChatSession, outgoing: OutgoingText, initials: string) {
  assertSession(s);

  const text = outgoing.text.trim();
  if (!text || text.length > 8000) {
    throw new Error('Enter a message between 1 and 8,000 characters.');
  }

  const conv = conversationRef(s);
  const msg = doc(messagesRef(s), outgoing.messageId);

  const duplicate = await getDocs(
    query(
      messagesRef(s),
      where('visibility', '==', 'client'),
      where('clientGeneratedId', '==', outgoing.clientGeneratedId),
      limit(1),
    ),
  );
  if (!duplicate.empty) return duplicate.docs[0].id;

  await runTransaction(db, async (tx) => {
    assertSession(s);

    // All transaction reads must happen before writes.
    const existingMessage = await tx.get(msg);
    const conversation = await tx.get(conv);

    if (existingMessage.exists()) return;

    if (conversation.exists() && conversation.data().status === 'archived') {
      throw new Error('This conversation is closed.');
    }

    const now = outgoing.createdAt;

    tx.set(msg, {
      messageId: outgoing.messageId,
      conversationId: s.clientId,
      adminId: s.adminId,
      clientId: s.clientId,
      clientGeneratedId: outgoing.clientGeneratedId,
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
      tripDetailCard: null,
      priceRateCard: null,
      invoiceDetailCard: null,
      createdAt: now,
    });

    const preview = {
      lastMessageId: outgoing.messageId,
      lastMessageText: text.slice(0, 160),
      lastMessageAt: now,
      lastMessageSenderKind: 'client',
      lastMessageSenderName: s.clientName,
      lastMessageKind: 'text',
      lastMessageContextType: null,
      awaitingStaffReply: true,
      updatedAt: Timestamp.now(),
    };

    if (conversation.exists()) {
      const previousAt = conversation.data().lastMessageAt as Timestamp | null;
      // A delayed retry must not replace the preview of a newer message.
      if (previousAt && previousAt.toMillis() > now.toMillis()) return;
      tx.update(conv, preview);
    } else {
      tx.set(conv, {
        conversationId: s.clientId,
        adminId: s.adminId,
        clientId: s.clientId,
        clientName: s.clientName,
        primaryRmStaffId: null,
        assignedStaffIds: [],
        team: [],
        ...preview,
        status: 'pending',
        unreadByClientCount: 0,
        unreadByStaffCount: 0,
        unreadByStaff: {},
        unreadInternalByStaff: {},
        staffLastReadBy: {},
        clientLastReadAt: null,
        createdAt: Timestamp.now(),
      });
    }
  });

  return outgoing.messageId;
}
```

Notes:

- The guide uses a write batch. A transaction provides the same atomicity and also prevents a retry from overwriting an existing message. Either approach is compatible with the CRM.
- The duplicate query includes `visibility == 'client'`. Firestore security rules reject list queries that could return internal messages, so the unfiltered duplicate query in the guide would fail under secure rules.
- Reading a nonexistent message inside the transaction requires a security rule that allows the client to check a missing document in their own conversation. See section 8.
- The send operation does not reset `unreadByClientCount`. Marking as read is a separate operation, which avoids clearing a staff message that arrived at the same time.
- The mobile app never increments staff unread counters. That is the responsibility of `onClientMessage`.
- If the backend rules cannot allow first-time conversation creation, pre-create conversations from the CRM or backend.

### 6.5 Mark as read

```ts
export async function markConversationRead(s: ChatSession) {
  assertSession(s);
  const ref = conversationRef(s);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    if ((snap.data().unreadByClientCount ?? 0) <= 0) return;

    tx.update(ref, {
      unreadByClientCount: 0,
      clientLastReadAt: Timestamp.now(),
    });
  });
}
```

- Mark as read only when the Messages tab is active, the app is in the foreground, and the latest messages are visible.
- Do not create a conversation just to mark it as read.
- Debounce repeated read updates.
- A transaction retries if the conversation changes concurrently, but the backend must still ensure that a newly arrived message is not incorrectly cleared. The backend should increment unread counts idempotently and account for messages that the client has already seen.

### 6.6 Upload attachments

Use `firebase/storage` with the existing Firebase app:

```ts
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import { getFirebaseApp } from '@/lib/firebase/app';

export async function uploadChatFile(
  s: ChatSession,
  messageId: string,
  attachmentId: string,
  file: { name: string; mimeType: string; data: Blob | Uint8Array },
) {
  assertSession(s);

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath =
    `chat-attachments/${s.adminId}/${s.clientId}/${messageId}/` + `${attachmentId}_${safeName}`;

  const storageRef = ref(getStorage(getFirebaseApp()), storagePath);
  await uploadBytes(storageRef, file.data, { contentType: file.mimeType });
  const url = await getDownloadURL(storageRef);

  return { id: attachmentId, storagePath, url };
}
```

Use `uploadBytesResumable` when upload progress or cancellation is needed. After uploading, send a message with `type: 'media'` and the completed attachments. Set the conversation preview to a short label such as `Photo` or `Document`, and set `lastMessageKind` to `media`.

Open only HTTPS links. Use `expo-image` for images and the existing document viewer or `expo-web-browser` for documents.

### 6.7 Required indexes

Add these composite indexes to the active Firebase project's Firestore index configuration:

```json
{
  "indexes": [
    {
      "collectionGroup": "messages",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "visibility", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "messages",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "visibility", "order": "ASCENDING" },
        { "fieldPath": "clientGeneratedId", "order": "ASCENDING" }
      ]
    }
  ]
}
```

Merge these into the existing index file; do not replace other indexes. The second query contains only equality filters, but adding the index is harmless. If Firestore returns `failed-precondition`, check the error for the required index.

## 7. Cloud Functions and Push Notifications

All chat functions are documented as deployed to **asia-south2**.

| Function                 | Trigger             | Condition                                                  | Actions                                                                                                                                                                                     |
| ------------------------ | ------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onClientMessage`        | Create message      | `sender.kind == 'client'` and visibility is not `internal` | Sets `awaitingStaffReply = true`; updates last-message preview; increments `unreadByStaff` for assigned staff; sends push to team members, or to all assigned staff if there are no members |
| `onStaffMessage`         | Create message      | `sender.kind == 'godwit'`, internal                        | Updates `lastInternalNoteAt` and `unreadInternalByStaff`; sends no push                                                                                                                     |
| `onStaffMessage`         | Create message      | `sender.kind == 'godwit'`, client-visible                  | Sets `awaitingStaffReply = false`; updates preview for text; resets sender's staff unread count; increments other staff counts; sends push to client                                        |
| `onConversationAssigned` | Update conversation | `assignedStaffIds` changes                                 | Notifies added and removed members                                                                                                                                                          |

### 7.1 Register the client device

1. After login, request notification permission.
2. Obtain the device's **FCM registration token**.
3. Save it to the client document.
4. Listen for token changes and check again when the app returns to the foreground.

```ts
import { deleteField, doc, runTransaction, updateDoc } from 'firebase/firestore';

export async function saveChatPushToken(s: ChatSession, fcmToken: string) {
  assertSession(s);
  await updateDoc(doc(db, 'admins', s.adminId, 'clients', s.clientId), {
    fcmToken,
  });
}

export async function removeChatPushToken(s: ChatSession, fcmToken: string) {
  assertSession(s);
  const ref = doc(db, 'admins', s.adminId, 'clients', s.clientId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists() && snap.data().fcmToken === fcmToken) {
      tx.update(ref, { fcmToken: deleteField() });
    }
  });
}
```

The backend sends directly through FCM, so an Expo push token will not work.

- On Android, `Notifications.getDevicePushTokenAsync()` returns an FCM token.
- On iOS, Expo's device token is an APNs token. Use a native Firebase Messaging integration, such as `@react-native-firebase/messaging`, to obtain an FCM token on iOS, or update the backend to support the token type the app registers.
- Remote push requires a development or production build and the appropriate Android and Apple notification configuration.
- The current schema stores one token per client, so the latest registered device replaces the previous one. Supporting multiple devices requires a backend change.

### 7.2 Handle a notification

Client payload:

```json
{
  "adminId": "ADMIN_ID",
  "clientId": "CLIENT_ID",
  "type": "client_message"
}
```

1. Handle notification taps when the app is in the foreground, background, or launched from a closed state.
2. If the user is not signed in or the session is still loading, keep the navigation request until login completes.
3. Ignore the notification unless `type == 'client_message'` and both IDs match the active session.
4. Navigate to the main screen and call `requestMainTab('messages')`.
5. If the client is already viewing the chat, suppress the banner and rely on the live message.

## 8. Security Rules

### 8.1 Permission matrix

| Operation                          | Client permission                                                     |
| ---------------------------------- | --------------------------------------------------------------------- |
| Read own conversation              | Allowed                                                               |
| Create own conversation            | Allowed only for the first message, with no staff assignment          |
| Update conversation preview        | Allowed only for approved preview fields, together with a new message |
| Mark conversation as read          | Allowed only for `unreadByClientCount` and `clientLastReadAt`         |
| Change team or conversation status | Denied                                                                |
| Read client-visible messages       | Allowed for own conversation                                          |
| Read internal messages             | Denied                                                                |
| Create message                     | Allowed only as the authenticated client, with `channel = 'app'`      |
| Edit or delete message             | Denied                                                                |
| Access another client's chat       | Denied                                                                |
| Read staff documents               | Denied                                                                |
| Update own client `fcmToken`       | Allowed                                                               |

### 8.2 Proposed client rules

The following fragment shows the client-side conditions. Merge it into the **active** CRM rules while preserving existing staff permissions. Firestore grants access if any matching rule allows it, so a broad existing rule would override these restrictions.

```javascript
function isChatClient(adminId, clientId) {
  let userPath = /databases/$(database)/documents/app_users/$(request.auth.uid);
  return request.auth != null
    && exists(userPath)
    && get(userPath).data.role == 'client'
    && get(userPath).data.status == 'active'
    && get(userPath).data.adminId == adminId
    && get(userPath).data.clientId == clientId;
}

function validClientMessage(adminId, clientId, messageId) {
  let m = request.resource.data;
  return m.messageId == messageId
    && m.adminId == adminId
    && m.clientId == clientId
    && m.conversationId == clientId
    && m.sender.kind == 'client'
    && m.sender.clientUserId == request.auth.uid
    && !('staffId' in m.sender)
    && m.visibility == 'client'
    && m.channel == 'app'
    && m.type in ['text', 'media']
    && m.clientGeneratedId is string
    && m.text is string
    && m.text.size() <= 8000
    && m.attachments is list
    && m.attachments.size() <= 5
    && m.createdAt is timestamp
    && (
      (m.type == 'text' && m.text.size() > 0 && m.attachments.size() == 0)
      || (m.type == 'media' && m.attachments.size() > 0)
    );
}

function previewFields() {
  return [
    'lastMessageId', 'lastMessageText', 'lastMessageAt',
    'lastMessageSenderKind', 'lastMessageSenderName',
    'lastMessageKind', 'lastMessageContextType',
    'awaitingStaffReply', 'updatedAt'
  ];
}

function writesOwnNewMessage(adminId, clientId) {
  let messagePath = /databases/$(database)/documents/admins/$(adminId)
    /conversations/$(clientId)/messages/$(request.resource.data.lastMessageId);
  return request.resource.data.lastMessageSenderKind == 'client'
    && request.resource.data.lastMessageText is string
    && request.resource.data.lastMessageText.size() <= 160
    && !exists(messagePath)
    && existsAfter(messagePath)
    && getAfter(messagePath).data.sender.clientUserId == request.auth.uid;
}
```

Conversation and message access:

```javascript
match /admins/{adminId}/conversations/{clientId} {
  allow get: if isChatClient(adminId, clientId);

  allow create: if isChatClient(adminId, clientId)
    && request.resource.data.conversationId == clientId
    && request.resource.data.clientId == clientId
    && request.resource.data.adminId == adminId
    && request.resource.data.status == 'pending'
    && request.resource.data.primaryRmStaffId == null
    && request.resource.data.assignedStaffIds == []
    && request.resource.data.team == []
    && request.resource.data.unreadByClientCount == 0
    && request.resource.data.unreadByStaffCount == 0
    && request.resource.data.unreadByStaff == {}
    && request.resource.data.unreadInternalByStaff == {}
    && request.resource.data.staffLastReadBy == {}
    && request.resource.data.keys().hasOnly(
      previewFields().concat([
        'conversationId', 'adminId', 'clientId', 'clientName',
        'primaryRmStaffId', 'assignedStaffIds', 'team', 'status',
        'unreadByClientCount', 'unreadByStaffCount', 'unreadByStaff',
        'unreadInternalByStaff', 'staffLastReadBy', 'clientLastReadAt',
        'createdAt'
      ])
    )
    && writesOwnNewMessage(adminId, clientId);

  allow update: if isChatClient(adminId, clientId) && (
    (
      request.resource.data.diff(resource.data).affectedKeys()
        .hasOnly(['unreadByClientCount', 'clientLastReadAt'])
      && request.resource.data.unreadByClientCount == 0
    )
    ||
    (
      resource.data.get('status', 'pending') != 'archived'
      && request.resource.data.diff(resource.data).affectedKeys()
        .hasOnly(previewFields())
      && writesOwnNewMessage(adminId, clientId)
    )
  );

  match /messages/{messageId} {
    allow get: if isChatClient(adminId, clientId)
      && (resource == null || resource.data.visibility == 'client');

    allow list: if isChatClient(adminId, clientId)
      && resource.data.visibility == 'client';

    allow create: if isChatClient(adminId, clientId)
      && validClientMessage(adminId, clientId, messageId);

    allow update, delete: if false;
  }
}
```

Also add a separate rule allowing the client to update only `fcmToken` on their own client document. In the delayed-retry case where the conversation preview is intentionally left unchanged, the message is still created independently, which the message rule allows.

Storage rules should allow the same client to read and create files only under `chat-attachments/{adminId}/{clientId}/`, enforce size and content-type limits, and deny overwriting or deleting existing files. Firebase download URLs grant access to anyone who has the URL, so do not log or share them unnecessarily.

Test the merged rules in the Firebase Emulator with client, staff, and unrelated-user accounts.

## 9. Reliability, Performance, and UI States

### 9.1 Listener lifecycle

| Listener              | Lifetime                                                        | Count                 |
| --------------------- | --------------------------------------------------------------- | --------------------- |
| Conversation document | From authenticated session start until logout or account switch | 1                     |
| Latest 50 messages    | Only while Messages is active                                   | 1                     |
| Older messages        | One-time reads                                                  | 30 documents per page |

Pause message listening when the app is in the background and resume when it returns to the foreground. On logout, unsubscribe immediately.

### 9.2 Offline and retry behavior

- Show an offline banner using NetInfo.
- Keep unsent messages in a session-scoped local outbox. Delivery states are local UI state and are not stored on immutable message documents.
- Firestore transactions require a network connection. If offline, keep the message queued and send it when the connection returns.
- Retry with the same `messageId`, `clientGeneratedId`, and original content.
- Retry only transient network errors. Do not automatically retry permission or validation errors.
- If the app restarts, restore queued messages only for the same authenticated user, or discard them according to the chosen privacy policy.
- Merge local outgoing messages with Firestore messages by `messageId` to avoid displaying duplicates.

### 9.3 UI states

| State             | UI                                                                    |
| ----------------- | --------------------------------------------------------------------- |
| Loading           | Skeleton matching the message layout                                  |
| Empty             | Welcome message and suggested prompts such as asking about a trip     |
| Sending           | Message bubble with Sending                                           |
| Sent              | Message bubble with timestamp                                         |
| Failed            | Failed label with Retry and Remove actions                            |
| Offline           | Inline banner; queued messages remain visible                         |
| Permission denied | Godwit error card asking the user to sign in again or contact support |
| Listener error    | Godwit error card with Retry                                          |

### 9.4 UI and accessibility

- Use the existing forest, ivory, and sand colors, with Cormorant Garamond headings and Manrope body text.
- Client messages appear on the right; Godwit messages appear on the left.
- Keep the composer above the keyboard and clear of the floating tab bar.
- Replace the current `ScrollView` message rendering with a virtualized list while retaining the existing visual design.
- Auto-scroll to new messages only when the client is already near the bottom. Otherwise, show a **New Messages** button.
- Support dynamic text sizes and screen-reader labels for sender, time, and delivery state.
- Do not send message content, attachment URLs, or push tokens to analytics or Sentry.

## 10. Issues to Resolve Before Implementation

| Issue                    | Finding                                                                                                                              | Required action                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Identity mismatch        | The guide maps users through `clients.clientUserId`; the app uses `app_users/{uid}`                                                  | Use the existing app identity and enforce it in rules                                                            |
| CRM local rules          | CRM `firestore.rules` checks `clientId == request.auth.uid` and does not block clients from reading internal notes                   | Verify deployed rules and add correct client restrictions                                                        |
| Development rules        | Backend repo contains permissive development Firestore rules                                                                         | Never deploy those rules to production                                                                           |
| Conversation permissions | The guide's send example updates preview fields, while its permission table allows only read-status updates                          | Allow the limited preview fields defined in section 8                                                            |
| First conversation       | The documented client trigger expects conversation assignment data                                                                   | Extend the trigger or pre-create conversations                                                                   |
| Internal note preview    | CRM `sendStaffText()` writes `[Internal] ...` into the conversation's shared `lastMessageText`                                       | Change CRM so internal notes never modify client-readable preview fields; review existing affected conversations |
| Client unread counter    | CRM increments `unreadByClientCount` when staff send a message. Parts of the guide also attribute this increment to `onStaffMessage` | Verify deployed behavior and ensure exactly one writer increments the counter                                    |
| Delayed function updates | Cloud Functions can overwrite a newer preview with an older message if events run out of order                                       | Make backend updates conditional on message order and idempotent per message                                     |
| Duplicate query          | The guide's duplicate check omits the visibility filter                                                                              | Include `visibility == 'client'`                                                                                 |
| Push token permissions   | CRM local rules allow only staff to write client documents                                                                           | Allow clients to update their own `fcmToken`                                                                     |
| Storage rules            | Local CRM and backend Storage rules differ                                                                                           | Verify active rules and restrict chat files to the conversation participants                                     |
| CRM history              | CRM listeners also use ascending limits                                                                                              | Inform the CRM team; this does not prevent the mobile app from using descending order                            |
| Backend source           | Chat Cloud Function source was not found in the local backend repository                                                             | Confirm deployment and test actual behavior on staging                                                           |

## 11. Implementation Plan

1. **Backend readiness:** Verify staging functions, indexes, and security rules. Resolve the issues in section 10.
2. **Data layer:** Add chat types, paths, repository, mappers, and unit tests.
3. **Live text chat:** Connect `ChatProvider` and replace static Messages data with live conversations.
4. **Rich messages:** Add invoice, media, trip, quote, and linked-context rendering.
5. **Notifications and uploads:** Add FCM registration, notification navigation, and client attachments.
6. **Contextual chat:** Add entry points from requests, invoices, and trips.
7. **Release:** Enable gradually behind a feature flag after staging tests, then release to production.

No migration of existing conversations is required. The app reads existing documents and adds new messages using the same schema.

## 12. Acceptance Tests

- A logged-in client sees only their own conversation.
- A client with no conversation sees the welcome state, and opening the screen writes nothing.
- The first client message creates a complete conversation and reaches the correct CRM team.
- A client message appears in the CRM in real time.
- A CRM reply appears in the app in real time.
- Internal notes and their previews never appear in the app.
- Retrying a failed send does not create a duplicate message.
- A conversation with more than 50 messages opens at the latest message and loads older history without gaps.
- The unread badge updates across tabs and clears only when the client views the chat.
- Invoice cards, attachments, and unknown message types render correctly.
- Tapping a push notification opens the correct conversation, including after a cold start.
- Logout and account switching remove all previous chat data and listeners.
- Another client cannot read or write the conversation, messages, or attachments.
- Existing CRM conversations continue to work without data migration.
