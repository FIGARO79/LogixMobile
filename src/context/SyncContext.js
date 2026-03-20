import React, { createContext, useState, useEffect, useCallback } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { getQueueSize, processQueue } from '../utils/syncManager';
import eventEmitter, { EVENTS } from '../utils/events';

export const SyncContext = createContext();

export const SyncProvider = ({ children }) => {
    const [pendingCount, setPendingCount] = useState(0);
    const [isSyncing, setIsSyncing] = useState(false);
    const [isConnected, setIsConnected] = useState(true);

    const refreshPendingCount = useCallback(async () => {
        const size = await getQueueSize();
        setPendingCount(size);
    }, []);

    useEffect(() => {
        // 1. Cargar conteo inicial
        refreshPendingCount();

        // 2. Escuchar el evento interno para refrescar el conteo (ej. tras encolar algo)
        eventEmitter.on(EVENTS.SYNC_NEEDED, refreshPendingCount);

        // 3. Escuchar cambios de red
        const unsubscribe = NetInfo.addEventListener(state => {
            setIsConnected(state.isConnected);
            if (state.isConnected) {
                processQueue();
                refreshPendingCount();
            }
        });

        const interval = setInterval(() => {
            refreshPendingCount();
        }, 60000);

        return () => {
            eventEmitter.off(EVENTS.SYNC_NEEDED, refreshPendingCount);
            if (unsubscribe) unsubscribe();
            if (interval) clearInterval(interval);
        };
    }, [refreshPendingCount]);

    return (
        <SyncContext.Provider value={{
            pendingCount,
            isSyncing,
            isConnected,
            refreshPendingCount
        }}>
            {children}
        </SyncContext.Provider>
    );
};
