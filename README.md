# CircleSpace — Private Spaces & Memories App

> *"Create memories with us and your friends"*

A full-stack mobile application built with **React Native (Expo)** and **Node.js + Express + Socket.io + SQLite** where friends connect privately and create isolated group spaces (School, College, Trips, Projects) without mixing social circles.

## Tech Stack
- **Mobile App (`mobile/`):** React Native, Expo (SDK 58), React Navigation, `expo-image-picker`, `expo-audio`, `socket.io-client`, `AsyncStorage`
- **Backend (`backend/`):** Node.js, Express.js, Socket.io (WebSockets), SQLite (`node:sqlite`), Multer, JWT (`jsonwebtoken`), `bcryptjs`

## Key Features
- **Authentication:** Email/Username login & signup + Continue with Google flow + Password change
- **Friends & Notifications:** Search friends by name/username, send/accept/reject requests, shareable Invite Code, live request notification banner & tab badge
- **Isolated Groups:** Only accepted friends can be added; edit group name & photo; leave/remove members
- **Real-time Group & Direct Chat:** Instant messaging, Pro voice notes, photo/file sharing, live locations, and customizable chat wallpapers
- **Unlimited Photo Wall + Retro Filters + Streaks:** Camera/gallery upload, 6 retro filters, emoji reactions, and daily group photo streaks
- **Plans & RSVP:** Create group hangout plans with Going / Maybe / Can't responses
- **Themes & Profiles:** 5 saved Light/Dark/Retro themes, custom DP, bio, birthday, and status
- **Subscription Model:** Free plan (Unlimited Photo Wall, up to 3 groups) vs CircleSpace Pro

## How to Run Locally
1. **Start Backend:**
   ```powershell
   cd backend
   npm install
   npm start
   ```
2. **Start Mobile App (in a second terminal):**
   ```powershell
   cd mobile
   npm install
   npx expo start -c
   ```
3. Open **Expo Go** on your phone (connected to the same Wi-Fi / phone hotspot) and scan the QR code.
