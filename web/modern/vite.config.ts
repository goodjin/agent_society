import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // Output directory
    outDir: 'dist',
    // Generate source maps for production (set to false for smaller bundle size)
    sourcemap: false,
    // Minify output with terser for better compression
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
        pure_funcs: ['console.log', 'console.info', 'console.debug'],
      },
    },
    // Chunk size warning limit (KB)
    chunkSizeWarningLimit: 1000,
    // Code splitting configuration
    rollupOptions: {
      output: {
        // Manual chunks for better caching and lazy loading
        manualChunks(id) {
          // React and React DOM
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/react-dom')
          ) {
            return 'react-vendor';
          }
          // React Router
          if (id.includes('node_modules/react-router')) {
            return 'router-vendor';
          }
          // UI components and icons
          if (
            id.includes('node_modules/lucide-react') ||
            id.includes('node_modules/@heroicons')
          ) {
            return 'ui-vendor';
          }
          // Charts and visualization
          if (
            id.includes('node_modules/recharts') ||
            id.includes('node_modules/victory')
          ) {
            return 'charts-vendor';
          }
          // Gesture and animation libraries
          if (id.includes('node_modules/@use-gesture')) {
            return 'gesture-vendor';
          }
          // Virtual scroll
          if (id.includes('node_modules/@tanstack/react-virtual')) {
            return 'virtual-vendor';
          }
        },
        // Asset file naming with content hash for cache busting
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: 'assets/[ext]/[name]-[hash].[ext]',
      },
    },
    // Target browsers with broader support
    target: 'es2020',
    // CSS code splitting
    cssCodeSplit: true,
    // Enable CSS minification
    cssMinify: true,
  },
  // Development server configuration
  server: {
    port: 5173,
    host: true,
    open: true,
    // Proxy API requests to backend
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:8080',
        ws: true,
      },
    },
  },
  // Preview server configuration
  preview: {
    port: 4173,
    host: true,
    open: true,
  },
  // Optimization
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'lucide-react',
      '@heroicons/react',
      'recharts',
    ],
  },
  // Define global constants
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0'),
  },
});
