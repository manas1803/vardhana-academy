# Vardhana Academy Management System

Cross-platform offline-first desktop application for Windows and Linux.

## Stack
- Tauri 2 + Rust
- React + TypeScript + Vite
- SQLite planned for local persistence

## Prerequisites
Install Node.js LTS, Rust, and the platform-specific Tauri prerequisites: https://v2.tauri.app/start/prerequisites/

## Run
```bash
npm install
npm run tauri dev
```

## Build
```bash
npm run tauri build
```

On Windows, this creates a 64-bit NSIS setup installer at
`src-tauri/target/release/bundle/nsis/`. The installer includes the WebView2
offline runtime installer, so the target PC does not need Node.js, Rust, or an
internet connection to install WebView2. This installer targets Windows 10 or
11 on a 64-bit processor. Test it on the destination PC before distributing it
broadly.

To build the Windows installer, the development PC needs Node.js, Rust with the
MSVC toolchain, and Microsoft C++ Build Tools with **Desktop development with
C++** installed. Then run `npm install` and `npm run tauri build`.

## Current status
This is the initial UI foundation. Dashboard figures and member records are illustrative demo data. The add-member form currently stores data in React memory only; SQLite persistence, authentication, financial workflows, migration, backups and remaining modules are not yet implemented.
