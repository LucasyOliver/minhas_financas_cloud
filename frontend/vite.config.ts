import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');
          if (normalizedId.includes('/src/pages/Analytics/')) {
            return 'analytics-page';
          }
          if (normalizedId.includes('/src/pages/Reports/')) {
            return 'reports-page';
          }
          if (normalizedId.includes('/src/pages/Settings/')) {
            return 'settings-page';
          }
          if (normalizedId.includes('/src/pages/Cards/')) {
            return 'cards-page';
          }
          if (normalizedId.includes('/src/pages/Transactions/')) {
            return 'transactions-page';
          }
          if (normalizedId.includes('/src/pages/Goals/')) {
            return 'goals-page';
          }
          if (normalizedId.includes('/src/pages/Market/')) {
            return 'market-page';
          }
          if (normalizedId.includes('/src/pages/Loans/')) {
            return 'loans-page';
          }
          if (normalizedId.includes('/src/pages/Notes/')) {
            return 'notes-page';
          }
          if (!normalizedId.includes('node_modules')) {
            return undefined;
          }
          if (
            normalizedId.includes('/node_modules/react/') ||
            normalizedId.includes('/node_modules/react-dom/') ||
            normalizedId.includes('/node_modules/react-router/') ||
            normalizedId.includes('/node_modules/react-router-dom/') ||
            normalizedId.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (normalizedId.includes('/node_modules/@tanstack/')) {
            return 'query-vendor';
          }
          if (normalizedId.includes('/node_modules/lucide-react/')) {
            return 'icons-vendor';
          }
          if (
            normalizedId.includes('/node_modules/recharts/') ||
            normalizedId.includes('/node_modules/recharts-scale/') ||
            normalizedId.includes('/node_modules/victory-vendor/') ||
            normalizedId.includes('/node_modules/d3-') ||
            normalizedId.includes('/node_modules/internmap/') ||
            normalizedId.includes('/node_modules/decimal.js-light/') ||
            normalizedId.includes('/node_modules/react-smooth/') ||
            normalizedId.includes('/node_modules/react-transition-group/')
          ) {
            return 'charts-vendor';
          }
          return 'vendor';
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
