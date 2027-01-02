# Orbit Messenger — 2.0 (Milestone 1: Social Foundation)

**Orbit — A universe of communities. Connect. Discover. Create. Belong.**

A community-first social communication platform built with vanilla HTML/CSS/ES modules and **Firebase** (Authentication, Cloud Firestore, Hosting, and WebRTC signaling).

**Live Deployments:**
- **Netlify:** https://orbit-messenger-mldq.netlify.app
- **Vercel:** https://orbit-messenger-team.vercel.app

## Orbit 2.0 Milestone 1 — Social Foundation

- **Expanded Navigation**: Top-level **Home**, **Discover**, **Feed**, and **Profile** views alongside existing **Communities** (servers/channels), **Messages** (DMs/groups), voice calls, and settings.
- **Orbit Discover** (`js/discover.js`): Public community directory (`publicCommunities/{serverId}`) with categories, tags, search, Trending/Featured/Recent sorting, previews, and join/open actions. Private servers stay completely hidden.
- **Orbit Feed** (`js/feed.js`): Global social feed (`posts/{postId}`, `comments`, `reactions`) with text/image/GIF/media link posts, Global & Following modes, pagination, reactions, comments, and post edit/delete.
- **Global Profiles 2.0 & Following** (`js/social.js`, `js/social.mjs`, `js/orbit-social-ui.js`): Optional profile backgrounds, avatar decoration rings, layout selector (`classic`/`compact`/`showcase`), interests, featured projects, public recent posts, and atomic follow/unfollow (`users/{uid}/following` & `followers`) kept separate from friendships.

## Orbit 2.0 Milestone 2 — Community Identity

- **Server Progression & XP** (`js/progression.mjs`, `js/progression.js`): Quarterly seasons, server XP with 60s anti-spam cooldown (`45s` enforced in Firestore rules), level curve, unlockable titles, achievements, and XP leaderboards (`servers/{serverId}/progression/{uid}`).
- **Reputation** (`js/reputation.js`): Separate endorsement system (`servers/{serverId}/endorsements/{fromUid_toUid}`) with deterministic doc IDs to prevent duplicate farming and tags (`helpful`, `creative`, `welcoming`, `leader`).
- **Community Dashboard** (`js/community-dashboard.js`): Accessible from the server dropdown with welcome section, community goal progress, stats, XP leaderboard, helpful member highlights, achievements, and admin widget customization (`servers/{serverId}/config/dashboard`).

## Orbit 2.0 Milestone 3 — Community Engagement

- **Events** (`js/events.js`): Schedule one-time or recurring events with live countdown badges and RSVP toggles (`servers/{serverId}/events/{eventId}`).
- **Challenges** (`js/challenges.js`): Daily, weekly, group, server-wide, and seasonal missions with progress tracking and XP rewards (`servers/{serverId}/challenges/{challengeId}`).
- **Forums & Polls** (`js/engagement-hub.js`, `js/engagement.mjs`): Categorized forum threads with upvotes, pinning, and replies, plus public/anonymous community polls with live vote percentages (`servers/{serverId}/forums/{threadId}`, `servers/{serverId}/polls/{pollId}`).

## Orbit 2.0 Milestones 4–6 — Creation, Economy & Governance

- **Community Showcase, Orbit Moments & Drawing Studio** (`js/showcase.js`, `js/showcase.mjs`, `js/drawing-studio.js`): Global and server-scoped creator showcase with voting (`showcases/{projectId}`), grouped Orbit Moments (`servers/{serverId}/moments/{momentId}`), and a local HTML5 Canvas Drawing Studio with PNG download.
- **Server Economy & Collectibles** (`js/economy.js`, `js/economy.mjs`): Independent per-server currency, daily rewards, collectible shop items, and member inventories (`servers/{serverId}/economy/{uid}`, `servers/{serverId}/shopItems/{itemId}`).
- **Governance & Roles 2.0** (`js/governance.js`, `js/governance.mjs`): Community proposals with for/against/abstain voting, volunteer/role applications with staff review dashboard, and editable community constitutions (`proposals`, `applications`, `config/constitution`).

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
  - Inline replies, emoji reactions & picker, GIPHY GIF picker (configure via the picker UI or `window.ORBIT_GIPHY_API_KEY`), pinned and privately saved messages, message editing with last-edited timestamps and confirmed deletion, image URL embeds, typing indicators, in-channel search, message copying and shareable message permalinks, exact timestamp tooltips, and character count.
  - Private per-account drafts, unread markers/dividers, jump-to-latest, failed-send retry with stable IDs, and message context menus.
- **Direct Messages, Groups & Calls**:
  - Deterministic 1-to-1 DMs, group DMs (add/remove members, rename, leave), unread badges, and online/idle/DND/invisible presence.
  - Friend requests, quick switching among recent chats/channels, mention badges, and per-conversation notification mutes.
  - Real-time 1-to-1 WebRTC audio/video calling with an incoming call card (Accept/Decline), mute, and camera toggle. Calls use public STUN servers; restrictive networks may require TURN, which is intentionally not bundled.
- **Appearance**:
  - Choose from Orbit Dark, Light, Midnight, Aurora, Sunset, Forest, Ocean, and Sakura themes, or build a custom palette in the revamped settings center; theme preferences are saved with your profile.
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
- Firebase Hosting, Authentication, and Firestore are available on the Spark plan. TURN relay service is not provisioned; calls use STUN only, so connectivity through restrictive NAT/firewalls is not guaranteed. You can override ICE servers (for example, to supply TURN) at runtime via `window.ORBIT_ICE_SERVERS`.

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

## Default Server (`L5cWgow0lmowGcZwUsNC`) Setup

Orbit uses server `L5cWgow0lmowGcZwUsNC` (owner `SAJivfDuvTcdKjIRNBub4zD3GMF3`) as the implicit default server that every signed-in user belongs to and cannot leave or delete.

After deploying `firestore.rules` and Hosting:
- Sign in as `SAJivfDuvTcdKjIRNBub4zD3GMF3`, open `#announcements` → **Edit Channel**, and enable **Read-only (only staff can post)**.
- Leave `#general` unlocked for everyone to chat.

## Credits

Orbit Messenger is created and maintained by **Synapsicle Studios**. Support development on [Ko-fi](https://ko-fi.com/synapsicle).
