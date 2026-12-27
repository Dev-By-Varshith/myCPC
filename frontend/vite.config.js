import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const path = id.replace(/\\/g, '/')
          if (!path.includes('node_modules')) return undefined
          if (path.includes('/three/') || path.includes('three-forcegraph') || path.includes('three-render-objects') || path.includes('@tweenjs')) return 'three-core'
          if (path.includes('react-force-graph') || path.includes('3d-force-graph') || path.includes('react-kapsule') || path.includes('/kapsule/')) return 'graph-viz'
          if (path.includes('recharts') || path.includes('/d3-') || path.includes('victory-vendor')) return 'charts'
          if (path.includes('lucide-react')) return 'icons'
          if (path.includes('/react/') || path.includes('/react-dom/') || path.includes('/scheduler/')) return 'react-vendor'
          return 'vendor'
        },
      },
    },
  },
})
