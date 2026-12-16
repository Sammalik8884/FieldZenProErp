import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tailwindcss from '@tailwindcss/vite';
import path from "path";
// https://vite.dev/config/
export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        {
            name: 'html-rewrite',
            configureServer: function (server) {
                server.middlewares.use(function (req, res, next) {
                    if (req.url === '/landing' || req.url === '/landing/') {
                        req.url = '/landing.html';
                    }
                    if (req.url === '/privacy' || req.url === '/privacy/') {
                        req.url = '/privacy.html';
                    }
                    if (req.url === '/terms' || req.url === '/terms/') {
                        req.url = '/terms.html';
                    }
                    next();
                });
            }
        }
    ],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        }
    },
    server: {
        port: 5173,
        proxy: {
            '/api': {
                target: 'http://127.0.0.1:5269', // Fixed proxy to correct .NET port
                changeOrigin: true,
                secure: false,
            }
        }
    },
    build: {
        chunkSizeWarningLimit: 600,
        rollupOptions: {
            output: {
                manualChunks: function (id) {
                    var norm = id.replace(/\\/g, '/');
                    if (!norm.includes('/node_modules/'))
                        return undefined;
                    if (norm.includes('/node_modules/react/') ||
                        norm.includes('/node_modules/react-dom/') ||
                        norm.includes('/node_modules/react-router/') ||
                        norm.includes('/node_modules/react-router-dom/') ||
                        norm.includes('/node_modules/scheduler/')) {
                        return 'vendor-react';
                    }
                    if (norm.includes('/node_modules/recharts/') ||
                        norm.includes('/node_modules/d3-') ||
                        norm.includes('/node_modules/victory-vendor/')) {
                        return 'vendor-charts';
                    }
                    if (norm.includes('/node_modules/react-big-calendar/')) {
                        return 'vendor-calendar';
                    }
                    if (norm.includes('/node_modules/jspdf/') ||
                        norm.includes('/node_modules/jspdf-autotable/') ||
                        norm.includes('/node_modules/html2canvas/')) {
                        return 'vendor-pdf';
                    }
                    if (norm.includes('/node_modules/xlsx/')) {
                        return 'vendor-xlsx';
                    }
                    if (norm.includes('/node_modules/framer-motion/') ||
                        norm.includes('/node_modules/motion-')) {
                        return 'vendor-motion';
                    }
                    if (norm.includes('/node_modules/@microsoft/signalr/')) {
                        return 'vendor-signalr';
                    }
                    return undefined;
                },
            },
        },
    }
});
