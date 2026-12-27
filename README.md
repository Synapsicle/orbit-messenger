# Orbit Messenger 1.0

A Discord-inspired real-time messaging app built with vanilla HTML/CSS/ES modules and **Firebase** (Authentication, Cloud Firestore, Hosting, and WebRTC signaling).

## Features

- **4-Column Discord Layout**: Server rail, channels/DM sidebar, flat grouped message stream, and toggleable member list.
- **Servers & Channels**:
  - Create servers with custom icon URL, color, and auto-generated `#general`, `#announcements`, `#random`, and `Lobby` voice channels.
  - Join servers using invite codes (`invites/{code}` lookup) with copy feedback, regenerate invites, manage server settings, and create/edit/delete channels.
  - Owner/Admin roles and owner-managed custom roles with explicit permissions; assign roles and remove members.
  - Per-server member nicknames that do not change account names in DMs or profiles.
  - Server managers can configure a welcome message shown in the default text channel; server/channel deletion and leaving require confirmation.
  - Member counts and channel-topic hover previews are available in the server sidebar.
  - Live voice channel presence with mute/deafen/disconnect controls.
- **Rich Messaging**:
  - Grouped Discord-style messages with day dividers and safe Markdown (`**bold**`, `*italic*`, `__underline__`, `~~strike~~`, `` `code` ``, fenced code blocks, `||spoilers||`, `> quotes`, auto-links, `@mentions`, `#channels`).
  - Inline replies, emoji reactions & picker, pinned and privately saved messages, message editing with last-edited timestamps and confirmed deletion, image URL embeds, typing indicators, in-channel search, message copying and shareable message permalinks, exact timestamp tooltips, and character count.
  - Private per-account drafts, unread markers/dividers, jump-to-latest, failed-send retry with stable IDs, and message context menus.
- **Direct Messages, Groups & Calls**:
  - Deterministic 1-to-1 DMs, group DMs (add/remove members, rename, leave), unread badges, and online/idle/DND/invisible presence.
  - Friend requests, quick switching among recent chats/channels, mention badges, and per-conversation notification mutes.
  - Real-time 1-to-1 WebRTC audio/video calling with an incoming call card (Accept/Decline), mute, and camera toggle. Calls use public STUN servers; restrictive networks may require TURN, which is intentionally not bundled.
- **Appearance**:
  - Choose Dark, Light, or Midnight themes, or build a custom palette; theme preferences are saved with your profile.
  - Per-device text size, compact/comfortable density, favorite channels/people, channel sorting, resizable sidebar, and remembered member-list state.
  - Optional, user-initiated ambient synth audio with a volume control; playback is generated locally and off by default.
- **Notifications & Profiles**:
  - Optional browser notifications and local notification tones, mentions-only mode, channel-specific controls, DND handling, online/offline connectivity indicator, and last-seen details.
  - Profile hover previews, status emoji, profile accent color, mutual server/profile badges, account age, and copy-username action.
  - Server creation seeds a welcome post in `#general`; member counts and additional server icon color presets are available.
- **Navigation & Accessibility**:
  - Loading skeletons, clearable message search, a What's New panel, and keyboard shortcuts: `Ctrl/Cmd+K` quick switch, `Ctrl/Cmd+Shift+M` focus composer, and `/` focus search.
- **Security & Firebase Setup**:
  - `firestore.rules` enforce custom-role permissions for server settings/invites, channels, member removal, and message moderation; only owners create/assign roles, members can edit only their own server nickname, and welcome messages are limited to 500 characters and server managers.
  - Rules limit friend-request reads to their participants, keep private drafts/bookmark references/account-scoped preferences in the owner-only `privateUserData/{uid}/entries` path, and validate profile/theme fields. `localStorage` stores only non-content display/device settings; private conversation text is never written there. Bookmarks retain message references and fetch message content from its original authorized DM/channel path.
  - Firestore rules cover users, usernames, servers, invites, channels, messages, typing, DMs, calls, and friend requests.
  - Complete `firestore.indexes.json`, `.firebaserc`, `firebase.json` (Firestore, Auth, Hosting, Emulators).
  - Opt-in local Emulator Suite mode via `?emulator=true`.

## Spark-Compatible Release Setup

Orbit 1.0 uses Firebase Authentication, Cloud Firestore, and Firebase Hosting. No Cloud Functions, Firebase Storage, backend hosting, paid APIs/services, or required subscriptions are included. The default Firebase project is `orbit-messaging-909eb`; the existing `.firebaserc` and client config remain the source of project selection.

Required Firebase Console setup:

- Create/enable a Firestore database for the selected project.
- Enable Email/Password sign-in. Google sign-in is optional; if enabled, add the Hosting domain and `localhost` to Authentication's authorized domains.
- Firebase Hosting, Authentication, and Firestore are available on the Spark plan. TURN relay service is not provisioned; calls use STUN only, so connectivity through restrictive NAT/firewalls is not guaranteed.

Deploy the Firestore rules, the friend-request composite index, and the static app:

```bash
npx -y firebase-tools@latest login
npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes,hosting
```

Run local emulators (requires Java for the Firestore emulator):

```bash
npx -y firebase-tools@latest emulators:start
```

Then open `http://localhost:5000/login.html?emulator=true` to use Auth (`:9099`) and Firestore (`:8080`) emulators. The focused pure-module tests use Node's built-in runner:

```bash
node --test js/call-candidates.test.mjs js/themes.test.mjs js/server-roles.test.mjs js/ambient-audio.test.mjs js/preferences.test.mjs js/private-data.test.mjs js/friend-requests.test.mjs js/message-links.test.mjs js/messages-query.test.mjs js/firestore-rules.test.mjs
```

### Validation Matrix (current worktree)

| Check | Result |
| --- | --- |
| `git diff --check` | Passed |
| Firebase config/index JSON parse | Passed |
| Node built-in tests | Passed: 30 tests |
| JavaScript syntax checks | Passed: 29 `.js`/`.mjs` files |
| Browser checks | Login page loaded; preference migration removed legacy account/content keys; bookmark payload contained references only |
| Firestore rules compilation/emulator and live Firebase Auth/CRUD | Not run: Firebase CLI, Java, and test project credentials are unavailable |
| Authenticated end-to-end browser, Google sign-in, Firestore CRUD/rules, responsive/mobile, and WebRTC calls | Not run: no authenticated test account or Firebase emulator/project was available |

Run the Firebase emulator and authenticated browser flows before treating the release as production-verified. The focused module tests and static checks below have run, but this worktree has not been end-to-end tested against a live Firebase project.

## Firebase Setup & Deploy

This project is pre-configured for Firebase project `orbit-messaging-909eb` (see `.firebaserc` and `js/firebase.js`).

### 1. Install Firebase CLI (if needed) and sign in

```bash
npx -y firebase-tools@latest login
```

### 2. Enable Sign-In Providers in Firebase Console

Go to **Firebase Console → Authentication → Sign-in method** and enable:
- **Email/Password**
- **Google** (optional — also add your Hosting domain / `localhost` under **Authentication → Settings → Authorized domains**)

### 3. Deploy Firestore Rules, Indexes, and Hosting

```bash
npx -y firebase-tools@latest deploy --only firestore,hosting
```

### 4. Local Development with Firebase Emulators

```bash
npx -y firebase-tools@latest emulators:start
```

Then open `http://localhost:5000/login.html?emulator=true` to connect to the local Auth (`:9099`) and Firestore (`:8080`) emulators.

Run the focused call-signaling and theme tests with Node.js:

```bash
node --test js/call-candidates.test.mjs js/themes.test.mjs js/server-roles.test.mjs js/ambient-audio.test.mjs js/preferences.test.mjs js/private-data.test.mjs js/friend-requests.test.mjs js/message-links.test.mjs js/messages-query.test.mjs
```

## Default Server (`orbit-hq`) Seed Setup

Orbit supports an implicit default server (`servers/orbit-hq`) that every signed-in user belongs to and cannot leave or delete.

Create these documents once in **Firebase Console → Firestore Database**:

1. **`servers/orbit-hq`**:
   - `name`: `"Orbit HQ"`
   - `description`: `"Official community server for all Orbit users."`
   - `welcomeMessage`: `"Welcome to Orbit HQ! Check #announcements for updates and chat in #general."`
   - `iconURL`: `""`
   - `iconColor`: `"#5865f2"`
   - `ownerId`: `"SAJivfDuvTcdKjIRNBub4zD3GMF3"`
   - `memberIds`: `["SAJivfDuvTcdKjIRNBub4zD3GMF3"]`
   - `roles`: `{ "SAJivfDuvTcdKjIRNBub4zD3GMF3": "owner" }`
   - `nicknames`: `{}`
   - `inviteCode`: `"ORBITHQ1"`
   - `defaultChannelId`: `"general"`
   - `isDefault`: `true`
   - `createdAt` / `updatedAt`: current timestamp

2. **`servers/orbit-hq/channels/announcements`**:
   - `name`: `"announcements"`, `type`: `"text"`, `category`: `"INFO"`, `topic`: `"Official updates & release notes"`, `position`: `0`, `readOnly`: `true`, `lastMessage`: `""`, `lastSenderId`: `""`, `activeVoiceUsers`: `{}`, `createdBy`: `"SAJivfDuvTcdKjIRNBub4zD3GMF3"`, `createdAt` / `updatedAt`: current timestamp

3. **`servers/orbit-hq/channels/general`**:
   - `name`: `"general"`, `type`: `"text"`, `category`: `"CHAT"`, `topic`: `"General discussion for everyone"`, `position`: `1`, `readOnly`: `false`, `lastMessage`: `""`, `lastSenderId`: `""`, `activeVoiceUsers`: `{}`, `createdBy`: `"SAJivfDuvTcdKjIRNBub4zD3GMF3"`, `createdAt` / `updatedAt`: current timestamp
