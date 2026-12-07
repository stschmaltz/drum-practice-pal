/// <reference types="vite-plugin-pwa/client" />

// Typed Vite env for the browser. Only VITE_-prefixed names reach the bundle.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

// A Guitar Pro file inlined into its importer's chunk as a base64 data URL
// (the Free practice click score: src/features/freePractice/clickScoreFile.ts).
declare module '*.gp?url&inline' {
  const dataUrl: string;
  export default dataUrl;
}
