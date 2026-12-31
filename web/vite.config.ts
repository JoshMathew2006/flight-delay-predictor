import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative paths, so the built site works at a domain root or in a subfolder (GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
})
