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

## Current status
This is the initial UI foundation. Dashboard figures and member records are illustrative demo data. The add-member form currently stores data in React memory only; SQLite persistence, authentication, financial workflows, migration, backups and remaining modules are not yet implemented.
