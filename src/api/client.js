import axios from 'axios';
import axiosRetry from 'axios-retry';
import { queueRequest } from '../utils/syncManager';
import eventEmitter, { EVENTS } from '../utils/events';

// Backend VPS Address
const API_URL = 'https://logixapp.dev';

const client = axios.create({
    baseURL: API_URL,
    headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
    },
    withCredentials: true,
    timeout: 15000, // 15 segundos de timeout
});

// Configurar Reintentos Automáticos
axiosRetry(client, {
    retries: 3, // Reintentar hasta 3 veces
    retryDelay: (retryCount) => {
        console.log(`[API Retry] Intento ${retryCount}...`);
        return retryCount * 2000; // 2s, 4s, 6s
    },
    retryCondition: (error) => {
        // Reintentar solo si es error de red o error 5xx del servidor
        return axiosRetry.isNetworkOrIdempotentRequestError(error) || 
               (error.response && error.response.status >= 500) ||
               error.code === 'ECONNABORTED'; // Incluir reintento por timeout
    },
});

// Request Interceptor
client.interceptors.request.use(
    (config) => {
        console.log(`[API Request] ${config.method.toUpperCase()} ${config.url}`);
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Response Interceptor
client.interceptors.response.use(
    (response) => {
        return response;
    },
    async (error) => {
        const { config } = error;
        
        if (!error.response) {
            // Error de red (sin respuesta del servidor)
            if (error.code === 'ECONNABORTED') {
                console.error('[Network Error] Tiempo de espera agotado (Timeout).');
            } else {
                console.error(`[Network Error] Sin respuesta del servidor: ${error.message}`);
            }

            // --- Lógica de Sincronización Offline Automática ---
            // Solo encolamos si:
            // 1. Es un error de red puro (no hay respuesta).
            // 2. El método NO es GET (no encolamos consultas de datos).
            // 3. NO es una petición de login o logout (seguridad/sesión).
            const isSafeToQueue = config && 
                                config.method !== 'get' && 
                                !config.url.includes('/api/login') && 
                                !config.url.includes('/api/logout');

            if (isSafeToQueue) {
                console.log(`[Offline Sync] Encolando petición fallida: ${config.method.toUpperCase()} ${config.url}`);
                await queueRequest(config.url, config.method, config.data);
                eventEmitter.emit(EVENTS.SYNC_NEEDED);
            }
            // ---------------------------------------------------
        } else {
            console.error(`[API Error] ${error.response.status}: ${JSON.stringify(error.response.data)}`);
        }
        return Promise.reject(error);
    }
);

export default client;
