# Orbit

A Discord-inspired real-time messaging app built with vanilla HTML/CSS/ES modules and **Firebase** (Authentication, Cloud Firestore, Hosting, and WebRTC signaling).

## Features

- **4-Column Discord Layout**: Server rail, channels/DM sidebar, flat grouped message stream, and toggleable member list.
- **Servers & Channels**:
  - Create servers with custom icon URL, color, and auto-generated `#general`, `#announcements`, `#random`, and `Lobby` voice channels.
  - Join servers using invite codes (`invites/{code}` lookup), regenerate invites, manage server settings, create/edit/delete channels.
  - Owner/Admin roles, promote/demote admins, kick members, and leave/delete servers.
  - Live voice channel presence with mute/deafen/disconnect controls.
- **Rich Messaging**:
  - Grouped Discord-style messages with day dividers and safe Markdown (`**bold**`, `*italic*`, `__underline__`, `~~strike~~`, `` `code` ``, fenced code blocks, `||spoilers||`, `> quotes`, auto-links, `@mentions`, `#channels`).
  - Inline replies, emoji reactions & picker, pinned messages drawer, message editing & deletion, image URL embeds, typing indicators, and instant in-channel search.
- **Direct Messages, Groups & Calls**:
  - Deterministic 1-to-1 DMs, group DMs (add/remove members, rename, leave), unread badges, and online/idle/DND/invisible presence.
  - Real-time 1-to-1 WebRTC audio/video calling with an incoming call card (Accept/Decline), mute, and camera toggle.
- **Security & Firebase Setup**:
  - Production-grade `firestore.rules` covering users, usernames, servers, invites, channels, messages, typing, DMs, and calls.
  - Complete `firestore.indexes.json`, `.firebaserc`, `firebase.json` (Firestore, Auth, Hosting, Emulators).
  - Opt-in local Emulator Suite mode via `?emulator=true`.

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
