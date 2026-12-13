# AGENTS.md — SwipeSweep Development Rules

## Commands
- **Dev server:** `npm run dev`
- **Unit & token tests:** `npm test` (runs Vitest in `jsdom`)
- **Typecheck & production build:** `npm run build` (`tsc -b && vite build`)
- **Lint:** `npm run lint` (`eslint .`)
- **Format:** `npm run format` (`prettier --write .`)

## Allowed Dependencies
Only the following runtime/build dependencies are permitted:
- `react`, `react-dom`, `typescript`, `vite`, `@vitejs/plugin-react`
- `tailwindcss`, `postcss`, `autoprefixer`, `@fontsource/inter`
- `framer-motion`, `idb`, `heic-to`, `zustand`, `vitest`, `vite-plugin-pwa`, `jsdom`
- `eslint`, `prettier` (and ESLint plugins)

## Banned Dependencies & Patterns
- **No backend SDKs, analytics, telemetry, or tracking packages** (`@sentry/*`, `posthog-js`, `firebase`, `supabase`, etc.).
- **No external UI/component/virtualization/animation libraries** (`lucide-react`, `gsap`, `three`, `ogl`, `lottie-web`, `@tanstack/react-virtual`, `@mui/*`, `antd`, `chakra-ui`). Use inline SVGs and local React Bits (`src/components/reactbits/`) adapted to `framer-motion`.
- **No hardcoded OAuth client secrets or tokens.** All OAuth flows use client-side PKCE (`S256`) with `VITE_*_CLIENT_ID` environment variables or runtime user input.
- **No arbitrary pixel spacing classes** (`mt-[13px]`, `p-[20px]`, etc.). Use only Tailwind spacing tokens `0`, `2` (`8px`), `3` (`12px`), `4` (`16px`), `6` (`24px`), `8` (`32px`) (`h-[1px]` allowed strictly for dividers).
- **Do not modify `vite.config.ts`** except for PWA plugin registration.
