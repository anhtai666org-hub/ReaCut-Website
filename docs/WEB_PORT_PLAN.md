# ReaCut Web Port

## Goal

Port the existing ReaCut editor to a browser-first application while preserving its editing model, visual language, timeline behavior, project format, and as many original workflows as the browser platform allows. This is a port of the real editor, not a mock editor or a marketing-only site.

The desktop application remains intact. Web work is isolated on the `web-port` branch until the browser build passes its acceptance checks.

## Deployment and data services

- Frontend hosting: Vercel project `recut-website`, connected to `anhtai666org-hub/ReaCut-Website`.
- Database/Auth/Storage: dedicated Supabase project `ReaCut-Web` in Singapore (`ap-southeast-1`).
- Browser configuration: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable key only).
- Never put a Supabase service-role/secret key in browser code or Vercel client-exposed variables.
- Use private Storage buckets and user-scoped RLS policies for project media and project documents.
- Use resumable uploads for large media. Keep local browser media in IndexedDB for fast editing/offline recovery; Supabase is the durable cloud source.

## Existing application facts

- The UI is a large React/TypeScript editor in `src/App.tsx`, with reusable panels, timeline components, editor state and project model already in `src/`.
- The renderer calls `window.editorAPI` extensively. Electron exposes this API from `electron/preload.ts` and routes calls to privileged Node/Electron services.
- Native-only services include filesystem dialogs and paths, FFmpeg/FFprobe, media proxy generation, local speech dependencies, Codex/Claude CLI sessions, OS fonts, update checks, plugin host integration, and native window/menu actions.
- The existing `vite.config.ts` includes the Electron main/preload plugin. A browser build must exclude these Electron bundles rather than attempting to ship them to Vercel.

## Porting strategy

### 1. Preserve the editor core

Keep the existing project types, timeline math, edit operations, Zustand store, React panels, player and UI components wherever they are browser-safe. Avoid rewriting these modules without a demonstrated browser incompatibility.

### 2. Introduce a platform boundary

Create a browser implementation of the existing `EditorAPI` contract and select it at startup when Electron is absent. The browser adapter must implement supported operations for:
- File import via the browser File System Access API where available, with standard file input fallback.
- Blob/object URL media preview and thumbnail generation.
- Project create/open/save/autosave and recent-project listing.
- Browser-based export and progress reporting.
- Cloud project/media persistence via Supabase.
- Browser-compatible speech, template, and assistant providers where supported.

Unsupported native operations must return explicit capability errors or hide/disable only the dependent action. Do not silently report success.

### 3. Media and export pipeline

- Use WebCodecs where available for browser-native decode/encode, with feature detection and graceful fallback.
- Evaluate FFmpeg.wasm for codecs/filters not covered by WebCodecs; isolate it in a Web Worker and load it on demand.
- Keep rendering off the main UI thread where possible.
- Preserve original timeline timing, transforms, effects, keyframes, audio mixing, subtitle and transition semantics.
- Treat codec/container support as capability-dependent; never promise exact parity before browser/device testing.
- Use Supabase Storage for uploaded originals and durable generated assets; use IndexedDB for temporary working copies and cache.

### 4. Supabase data model

Proposed initial schema:
- `projects`: owner, name, schema_version, project_json, timestamps.
- `project_assets`: project, owner, storage path, original filename, MIME type, byte size, checksum, metadata.
- `project_snapshots`: optional versioned autosave/recovery snapshots.
- `assistant_threads` and `assistant_messages`: only if browser assistant history is enabled.

Enable RLS on all public tables. Scope every row to `auth.uid()`. Storage paths must begin with the authenticated user's UUID and policies must enforce ownership. Prefer private buckets and short-lived signed URLs for media access. Large uploads should use resumable TUS uploads.

### 5. Authentication and account UX

Use Supabase Auth. Support sign-up, sign-in, sign-out, session restore and account-scoped project listing. Anonymous/local editing should remain possible only if it can be implemented safely; cloud sync requires authentication.

### 6. Vercel build

Add a distinct browser build mode that:
- Omits `vite-plugin-electron` and all Node/Electron entrypoints.
- Uses browser-compatible CSP and asset paths.
- Runs TypeScript checks and a production Vite build.
- Provides SPA fallback routing.
- Uses only public Supabase URL/publishable key in `VITE_*` variables.

## Feature parity ledger

| Area | Port target | Browser caveat |
| --- | --- | --- |
| Main editor UI, panels, player | Preserve original UI and interactions | Validate touch, keyboard and narrow screens |
| Multitrack timeline and edit operations | Preserve | Browser performance varies by device |
| Media import and preview | Port | Browser permission and codec support vary |
| Projects and autosave | Supabase + IndexedDB | Cloud sync requires sign-in |
| Templates and creative library | Preserve where browser-safe | File import/export needs browser download APIs |
| Subtitles and text overlays | Preserve | Font availability differs by device |
| Audio mixing and analysis | Port | Web Audio capabilities and memory limits |
| Speech-to-text and TTS | Replace native dependencies with browser/cloud providers | Model size, API availability and cost |
| Reverse/freeze/proxy derivatives | Web Worker/WebCodecs/FFmpeg.wasm | Performance and codec parity must be tested |
| Video export | Browser encoder pipeline | Exact desktop FFmpeg parity is not guaranteed |
| AI editing agent | Browser-compatible API provider | Codex/Claude CLI and desktop OAuth flows are not portable |
| Online music | Port only with source/provider terms respected | Network/CORS/provider availability |
| OS updates, native menus, plugin host, filesystem reveal | Replace or omit on web | Fundamentally desktop-specific |

## Acceptance gates

1. The web build contains no Electron or Node imports in its browser bundle.
2. A user can register/sign in, create a project, import media, edit on a multitrack timeline, save, reload and continue editing.
3. Project data and media are private to the owning account and verified by RLS tests.
4. Uploads can resume after interruption; project autosave survives refresh.
5. Export produces a playable file on supported browsers and clearly reports unsupported codecs/features.
6. Original desktop build and tests continue to work unchanged.
7. Verify on Android Chrome/Brave as well as desktop Chromium before declaring mobile support.

## Current status

- [x] Dedicated Supabase project created and healthy.
- [x] Vercel project created and linked to the GitHub repository.
- [x] Supabase URL and publishable key configured as Vercel environment variables.
- [x] Isolated `web-port` branch created from `main`.
- [ ] Browser platform adapter.
- [ ] Electron-free Vite build mode.
- [ ] Supabase schema, RLS and private Storage policies.
- [ ] Browser media pipeline and export.
- [ ] Auth, cloud project persistence and recovery.
- [ ] Full browser and Android acceptance testing.
