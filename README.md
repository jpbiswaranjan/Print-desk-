# PrintDesk — Cyber Café Print Management System

PrintDesk is a Windows desktop utility and mobile customer upload system built for cyber cafés, print shops, and Xerox counters. Each counter PC maintains its own **permanent PC identity**, **permanent QR code** (no expiration or countdown timers), and **strictly separated print queue**, opening directly to the operator dashboard with zero login friction.

## Key Capabilities

- **Creator Introduction on Every Fresh Launch**:
  - Starts with the Creator Introduction Page (creator portrait, official PrintDesk logo, `Jpbiswaranjan`, Light/Dark modes) and transitions smoothly into the dashboard on **Let's Go**.
- **Permanent Device-Based Counter PC Identity & QR Codes**:
  - Each counter PC has a fixed upload URL (`/upload/:pcId/:uploadCode`) stored permanently in PostgreSQL (`pc_stations`).
  - Survives app restarts, reboots, completed jobs, and full temporary document clears.
  - Customers can scan the same printed counter QR sticker repeatedly, anytime.
- **Verified Online / `PRINTING SERVICE OFFLINE` Detection**:
  - Real 3-layer connectivity checks: Counter PC network status, Cloud SQL database health (`/api/health`), and live WebSocket station heartbeat (`/ws`).
  - Never reports **ONLINE** unless verified live.
  - Automatically displays prominent red **PRINTING SERVICE OFFLINE** banners on both the operator dashboard and customer upload page, blocks uploads with HTTP `503`, and recovers automatically to **ONLINE** once available again.
- **Full Printing & Preview Pipeline**:
  - QR cloud uploads + local file imports (Document, Photo, and ID/Card Front & Back with CR80 crop/rotate).
  - Exact millimeter physical sheet preview (`A4`, `A5`, `4×6`, `5×7`, Custom) with Xerox page placement (`Upper Half`, `Center`, `Lower Half`, `Custom Offset`) and non-destructive rendering enhancements (`Original`, `Crisp B&W`, `Magic Color`).
  - Independent Black & White and Color Windows printer routing via Electron (`electron/main.cjs`), with honest OS print dialog fallback in web browser mode.

## Architecture

- **Desktop Shell**: Electron (`electron/main.cjs`, `electron/preload.cjs`, `electron-builder.yml` NSIS Windows installer)
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + `qrcode` + `pdfjs-dist`
- **Backend**: Express + `ws` WebSocket server (`server.ts`) + Drizzle ORM (`src/db/schema.ts`) + PostgreSQL (Google Cloud SQL)

## Running Locally

```bash
npm install
npm run dev
```

For Windows desktop packaging:
```bash
npm install
npm run electron:build:win
```
