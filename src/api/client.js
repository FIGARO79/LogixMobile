import axios from 'axios';
import axiosRetry from 'axios-retry';
import { queueRequest } from '../utils/syncManager';
import eventEmitter, { EVENTS } from '../utils/events';

// Backend VPS Address
const API_URL = 'https://logixapp.dev';

const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);
let csrfToken = null;
let csrfPromise = null;

function extractCsrfTokenFromHeaders(headers) {
    if (!headers) {
        return null;
    }
    const rawSetCookie =
        typeof headers.get === 'function'
            ? headers.get('set-cookie')
            : headers['set-cookie'];

    if (!rawSetCookie) {
        return null;
    }

    const cookies = Array.isArray(rawSetCookie) ? rawSetCookie : [rawSetCookie];
    for (const cookieStr of cookies) {
        if (typeof cookieStr !== 'string') {
            continue;
        }
        const match = cookieStr.match(/(?:^|,\s*|;\s*)csrf_token=([^;]+)/);
        if (match && match[1]) {
            return match[1];
        }
    }
    return null;
}

function updateCsrfTokenFromResponse(response) {
    if (!response) {
        return null;
    }
    const tokenFromBody = response.data && response.data.csrf_token;
    const tokenFromHeader = extractCsrfTokenFromHeaders(response.headers);
    const nextToken = tokenFromBody || tokenFromHeader;
    if (nextToken) {
        csrfToken = nextToken;
    }
    return nextToken;
}

async function ensureCsrfToken(forceRefresh = false) {
    if (csrfToken && !forceRefresh) {
        return csrfToken;
    }
    if (csrfPromise && !forceRefresh) {
        return csrfPromise;
    }

    csrfPromise = axios
        .get(`${API_URL}/api/csrf`, {
            withCredentials: true,
            timeout: 10000,
            headers: {
                Accept: 'application/json',
            },
        })
        .then((res) => updateCsrfTokenFromResponse(res) || csrfToken)
        .catch((err) => {
            console.warn('[CSRF] No se pudo obtener el token CSRF:', err?.message || err);
            return csrfToken;
        })
        .finally(() => {
            csrfPromise = null;
        });

    return csrfPromise;
}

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
    async (config) => {
        const method = (config.method || 'get').toLowerCase();
        console.log(`[API Request] ${method.toUpperCase()} ${config.url}`);

        if (MUTATING_METHODS.has(method)) {
            const token = csrfToken || (await ensureCsrfToken());
            if (token) {
                config.headers = config.headers || {};
                if (typeof config.headers.set === 'function') {
                    config.headers.set('X-CSRF-Token', token);
                } else {
                    config.headers['X-CSRF-Token'] = token;
                }
            }
        }

        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Response Interceptor
client.interceptors.response.use(
    (response) => {
        updateCsrfTokenFromResponse(response);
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
            updateCsrfTokenFromResponse(error.response);

            const method = (config?.method || 'get').toLowerCase();
            const isCsrfError =
                error.response.status === 403 &&
                MUTATING_METHODS.has(method) &&
                config &&
                !config._csrfRetried &&
                JSON.stringify(error.response.data || '')
                    .toLowerCase()
                    .includes('csrf');

            if (isCsrfError) {
                config._csrfRetried = true;
                csrfToken = null;
                const freshToken = await ensureCsrfToken(true);
                if (freshToken) {
                    config.headers = config.headers || {};
                    if (typeof config.headers.set === 'function') {
                        config.headers.set('X-CSRF-Token', freshToken);
                    } else {
                        config.headers['X-CSRF-Token'] = freshToken;
                    }
                    return client(config);
                }
            }

            console.error(`[API Error] ${error.response.status}: ${JSON.stringify(error.response.data)}`);
        }
        return Promise.reject(error);
    }
);

export default client;
