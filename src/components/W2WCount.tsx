import React, {
    useState,
    useRef,
    useEffect,
    useCallback,
    useContext,
} from 'react';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    FlatList,
    Vibration,
    Modal,
} from 'react-native';
import { isAxiosError } from 'axios';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import client from '../api/client';
import ScannerModal from './ScannerModal';
import useDataWedge from '../hooks/useDataWedge';
import { parseBarcode, ParsedBarcode } from '../utils/barcodeParser';
import {
    getW2WItemFromCache,
    saveW2WItemToCache,
    saveW2WItemsToCache,
    syncW2WMasterCatalog,
} from '../utils/w2wItemCache';
import { SyncContext } from '../context/SyncContext';
import fluent from '../theme/fluent';
import type { RootStackParamList } from '../navigation/AppNavigator';

interface W2WSession {
    id?: number;
    session_id?: number;
    user_username?: string;
}

interface W2WItemData {
    item_code: string;
    description?: string;
    bin_location?: string;
    system_qty?: number;
    in_master?: boolean;
    is_recounted?: boolean;
    counted_qty_in_stage?: number;
}

interface RecentW2WCount {
    id: number;
    item_code: string;
    counted_location: string;
    counted_qty: number;
    description: string;
    time: string;
}

export interface W2WCountProps {
    navigation?: NativeStackNavigationProp<RootStackParamList, 'W2W'>;
}

const W2WCount: React.FC<W2WCountProps> = ({ navigation }) => {
    const { isConnected = true } = useContext(SyncContext);

    // Stage & Session Info
    const [stage, setStage] = useState(1); // 1: Conteo Gral, 2: Reconteo, 3: Conciliación
    const [activeSession, setActiveSession] = useState<W2WSession | null>(null);
    const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
    const [loadingSummary, setLoadingSummary] = useState(false);
    const [loadingSession, setLoadingSession] = useState(false);

    // Form Capture State
    const [countedLocation, setCountedLocation] = useState('');
    const [itemCode, setItemCode] = useState('');
    const [description, setDescription] = useState('');
    const [binSys, setBinSys] = useState('');
    const [countedQty, setCountedQty] = useState('');
    const [itemData, setItemData] = useState<W2WItemData | null>(null);
    const [loadingItem, setLoadingItem] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [recentCounts, setRecentCounts] = useState<RecentW2WCount[]>([]);

    // Stage >= 2 Recounts List
    const [recountItems, setRecountItems] = useState<W2WItemData[]>([]);
    const [loadingRecounts, setLoadingRecounts] = useState(false);
    const [recountFilterTab, setRecountFilterTab] = useState<'pending' | 'all'>(
        'pending'
    );
    const [recountSearch, setRecountSearch] = useState('');
    const [recountModalItem, setRecountModalItem] =
        useState<W2WItemData | null>(null);
    const [recountModalLoc, setRecountModalLoc] = useState('');
    const [recountModalQty, setRecountModalQty] = useState('');

    // Hardware & Camera Scanner
    const [scannerOpen, setScannerOpen] = useState(false);
    const [scanTarget, setScanTarget] = useState<'location' | 'item' | null>(
        null
    );

    // Refs
    const locationInputRef = useRef<TextInput | null>(null);
    const itemInputRef = useRef<TextInput | null>(null);
    const qtyInputRef = useRef<TextInput | null>(null);
    const lastSearchedCodeRef = useRef<string>('');
    const isSearchingItemRef = useRef<boolean>(false);
    const loadedStageRef = useRef<number | null>(null);
    const activeSessionIdRef = useRef<number | null>(null);
    const isHandlingStageChangeRef = useRef<boolean>(false);

    useEffect(() => {
        activeSessionIdRef.current =
            activeSessionId ||
            activeSession?.id ||
            activeSession?.session_id ||
            null;
    }, [activeSessionId, activeSession]);

    // Fetch Active Session for User
    const fetchActiveSession =
        useCallback(async (): Promise<W2WSession | null> => {
            setLoadingSession(true);
            try {
                const res = await client.get<W2WSession>('/api/sessions/active');
                if (res.data && (res.data.id || res.data.session_id)) {
                    const sId = res.data.id || res.data.session_id || null;
                    setActiveSession(res.data);
                    setActiveSessionId(sId);
                    return res.data;
                } else {
                    setActiveSession(null);
                    setActiveSessionId(null);
                    return null;
                }
            } catch (e) {
                console.error('Error al obtener sesión activa:', e);
                setActiveSession(null);
                setActiveSessionId(null);
                return null;
            } finally {
                setLoadingSession(false);
            }
        }, []);

    // Close open session and return to Dashboard when server changes stage
    const handleServerStageChange = useCallback(async () => {
        if (isHandlingStageChangeRef.current) return;
        isHandlingStageChangeRef.current = true;

        const openSessionId = activeSessionIdRef.current;
        if (openSessionId) {
            try {
                await client.post(`/api/sessions/${openSessionId}/close`);
            } catch (e) {
                console.warn(
                    'No se pudo cerrar la sesión W2W al cambiar de fase:',
                    e
                );
            }
            activeSessionIdRef.current = null;
            setActiveSession(null);
            setActiveSessionId(null);
        }

        setRecountModalItem(null);
        setScannerOpen(false);
        setItemCode('');
        lastSearchedCodeRef.current = '';
        setDescription('');
        setBinSys('');
        setItemData(null);
        setCountedQty('');

        navigation?.navigate('Dashboard');
        Alert.alert(
            'Cambio de Fase',
            openSessionId
                ? `La fase de inventario cambió en el servidor. Se cerró la sesión #${openSessionId} y volverás al menú principal.`
                : 'La fase de inventario cambió en el servidor. Volverás al menú principal.'
        );
    }, [navigation]);

    // Fetch Stage Info
    const fetchSummary = useCallback(
        async (silent = false) => {
            if (!silent) {
                setLoadingSummary(true);
            }
            try {
                const res = await client.get<{ stage?: number | null }>(
                    '/api/admin/inventory/summary'
                );
                if (res.data) {
                    const nextStage =
                        res.data.stage !== undefined && res.data.stage !== null
                            ? Number(res.data.stage)
                            : 0;
                    const prevStage = loadedStageRef.current;
                    loadedStageRef.current = nextStage;
                    setStage(nextStage);

                    if (prevStage !== null && prevStage !== nextStage) {
                        await handleServerStageChange();
                    }
                }
            } catch (e) {
                if (!silent) {
                    console.error(
                        'Error al obtener estado de inventario W2W:',
                        e
                    );
                }
            } finally {
                if (!silent) {
                    setLoadingSummary(false);
                }
            }
        },
        [handleServerStageChange]
    );

    // Fetch Stage >= 2 Recount List (filtered by assigned aisles on backend, sorted by bin location)
    const fetchRecounts = useCallback(async () => {
        setLoadingRecounts(true);
        try {
            const res = await client.get<{ items?: W2WItemData[] }>(
                '/api/recount_list/active'
            );
            if (res.data && res.data.items) {
                const sorted = [...res.data.items].sort((a, b) => {
                    const recA = Boolean(a.is_recounted);
                    const recB = Boolean(b.is_recounted);
                    if (recA !== recB) return recA ? 1 : -1;
                    const locA = (a.bin_location || '').trim().toUpperCase();
                    const locB = (b.bin_location || '').trim().toUpperCase();
                    const emptyA = !locA || locA === 'N/A';
                    const emptyB = !locB || locB === 'N/A';
                    if (emptyA !== emptyB) return emptyA ? 1 : -1;
                    const cmp = locA.localeCompare(locB, undefined, {
                        numeric: true,
                        sensitivity: 'base',
                    });
                    if (cmp !== 0) return cmp;
                    return (a.item_code || '').localeCompare(
                        b.item_code || ''
                    );
                });
                setRecountItems(sorted);
                saveW2WItemsToCache(res.data.items);
            } else {
                setRecountItems([]);
            }
        } catch (e) {
            console.error('Error al cargar lista de reconteos:', e);
        } finally {
            setLoadingRecounts(false);
        }
    }, []);

    // Start New Count Session
    const handleStartSession = async (): Promise<W2WSession | null> => {
        setLoadingSession(true);
        try {
            const res = await client.post<W2WSession>('/api/sessions/start');
            if (res.data && (res.data.id || res.data.session_id)) {
                const sId = res.data.id || res.data.session_id || null;
                setActiveSession(res.data);
                setActiveSessionId(sId);
                Vibration.vibrate(70);
                Alert.alert(
                    'Éxito',
                    `Sesión #${sId} de inventario iniciada correctamente.`
                );
                fetchSummary();
                return res.data;
            }
            return null;
        } catch (e) {
            console.error('Error al iniciar sesión:', e);
            const msg = isAxiosError(e)
                ? (e.response?.data as { detail?: string } | undefined)
                      ?.detail || 'No se pudo iniciar la sesión de inventario.'
                : 'No se pudo iniciar la sesión de inventario.';
            Alert.alert('Error', msg);
            return null;
        } finally {
            setLoadingSession(false);
        }
    };

    // Close Count Session
    const handleCloseSession = () => {
        const sId =
            activeSessionId || activeSession?.id || activeSession?.session_id;
        if (!sId) return;

        Alert.alert(
            'Cerrar Sesión',
            `¿Estás seguro de que deseas cerrar la sesión #${sId}?`,
            [
                { text: 'Cancelar', style: 'cancel' },
                {
                    text: 'Cerrar Sesión',
                    style: 'destructive',
                    onPress: async () => {
                        setLoadingSession(true);
                        try {
                            const res = await client.post<{ message?: string }>(
                                `/api/sessions/${sId}/close`
                            );
                            setActiveSession(null);
                            setActiveSessionId(null);
                            Vibration.vibrate(70);
                            Alert.alert(
                                'Éxito',
                                res.data?.message ||
                                    `Sesión #${sId} cerrada correctamente.`
                            );
                            fetchSummary();
                        } catch (e) {
                            console.error('Error al cerrar sesión:', e);
                            const msg = isAxiosError(e)
                                ? (
                                      e.response?.data as
                                          | { detail?: string }
                                          | undefined
                                  )?.detail ||
                                  'No se pudo cerrar la sesión de inventario.'
                                : 'No se pudo cerrar la sesión de inventario.';
                            Alert.alert('Error', msg);
                        } finally {
                            setLoadingSession(false);
                        }
                    },
                },
            ]
        );
    };

    useEffect(() => {
        fetchSummary();
        fetchActiveSession();
        if (isConnected) {
            syncW2WMasterCatalog();
        }
    }, [fetchSummary, fetchActiveSession, isConnected]);

    useEffect(() => {
        const intervalId = setInterval(() => {
            fetchSummary(true);
        }, 12000);

        const unsubscribeFocus = navigation?.addListener('focus', () => {
            fetchSummary(true);
        });

        return () => {
            clearInterval(intervalId);
            unsubscribeFocus?.();
        };
    }, [fetchSummary, navigation]);

    useEffect(() => {
        if (stage >= 2) {
            fetchRecounts();
        }
    }, [stage, fetchRecounts]);

    // Apply found item to form state
    const applyFoundItem = (data: W2WItemData) => {
        setItemCode(data.item_code);
        lastSearchedCodeRef.current = data.item_code.trim().toUpperCase();
        setDescription(data.description || 'N/A');
        setBinSys(data.bin_location || 'N/A');
        setItemData(data);
        Vibration.vibrate(70);
    };

    // Apply uncatalogued finding state when item is missing or offline without cache
    const applyFindingItem = (
        code: string,
        title: string,
        message: string
    ) => {
        Vibration.vibrate([0, 150, 100, 150]);
        Alert.alert(title, message);
        setItemData({
            item_code: code,
            description: 'HALLAZGO (SIN REGISTRO EN MAESTRO)',
            bin_location: 'N/A',
            system_qty: 0,
            in_master: false,
        });
        setDescription('HALLAZGO (SIN REGISTRO EN MAESTRO)');
        setBinSys('N/A');
    };

    // Handle Item Search (with local AsyncStorage cache fallback when offline)
    const handleSearchItem = async (codeToSearch?: string) => {
        const code = (codeToSearch || itemCode || '').trim().toUpperCase();
        if (!code || isSearchingItemRef.current) return;

        isSearchingItemRef.current = true;
        lastSearchedCodeRef.current = code;
        setLoadingItem(true);
        let shouldFocusQty = false;

        try {
            if (!isConnected) {
                const cached = await getW2WItemFromCache(code);
                if (cached) {
                    applyFoundItem(cached);
                } else {
                    applyFindingItem(
                        code,
                        'Sin Conexión',
                        'Ítem no encontrado en caché local. Admitido como hallazgo W2W.'
                    );
                }
                shouldFocusQty = true;
                return;
            }

            const res = await client.get<W2WItemData>(
                `/api/get_item_for_counting/${encodeURIComponent(code)}`
            );
            if (res.data) {
                applyFoundItem(res.data);
                saveW2WItemToCache(res.data, code);
                shouldFocusQty = true;
            }
        } catch (e) {
            const isNetworkError = isAxiosError(e) && !e.response;
            if (isNetworkError) {
                const cached = await getW2WItemFromCache(code);
                if (cached) {
                    applyFoundItem(cached);
                    shouldFocusQty = true;
                    return;
                }
            }

            console.error('Error buscando artículo:', e);
            applyFindingItem(
                code,
                isNetworkError ? 'Sin Conexión' : 'Aviso',
                isNetworkError
                    ? 'Sin conexión con el servidor y el ítem no está en caché local. Admitido como hallazgo W2W.'
                    : 'Ítem no hallado en catálogo local. Admitido como hallazgo W2W.'
            );
            shouldFocusQty = true;
        } finally {
            isSearchingItemRef.current = false;
            setLoadingItem(false);
            if (shouldFocusQty) {
                setTimeout(() => {
                    qtyInputRef.current?.focus();
                }, 100);
            }
        }
    };

    // Handle Recount Search / Scan (Stage >= 2): auto-open modal on SKU or single-item BIN match
    const handleRecountSearchSubmit = (rawInput?: string) => {
        const raw = (rawInput ?? recountSearch).trim();
        if (!raw) return;
        const parsed = parseBarcode(raw);
        const parsedSku = (parsed.itemCode || raw).trim().toUpperCase();
        const parsedSkuNoZeros = parsedSku.replace(/^0+/, '');
        const rawClean = raw.toUpperCase();

        const matchesSku = (itemCodeVal?: string) => {
            const code = (itemCodeVal || '').trim().toUpperCase();
            if (!code) return false;
            return (
                code === parsedSku ||
                (parsedSkuNoZeros.length > 0 &&
                    code.replace(/^0+/, '') === parsedSkuNoZeros)
            );
        };

        const skuMatch =
            recountItems.find(
                (it) => !it.is_recounted && matchesSku(it.item_code)
            ) || recountItems.find((it) => matchesSku(it.item_code));

        if (skuMatch) {
            Vibration.vibrate(70);
            setRecountSearch('');
            openRecountModal(skuMatch);
            return;
        }

        const binPendingMatches = recountItems.filter(
            (it) =>
                !it.is_recounted &&
                (it.bin_location || '').trim().toUpperCase() === rawClean
        );
        if (binPendingMatches.length === 1) {
            Vibration.vibrate(70);
            setRecountSearch('');
            openRecountModal(binPendingMatches[0]);
            return;
        }

        const binAnyMatches =
            binPendingMatches.length > 0
                ? binPendingMatches
                : recountItems.filter(
                      (it) =>
                          (it.bin_location || '').trim().toUpperCase() ===
                          rawClean
                  );
        if (binAnyMatches.length > 0) {
            Vibration.vibrate(70);
            setRecountSearch(rawClean);
            return;
        }

        // Si hay un único ítem pendiente que coincide parcialmente, abrir su modal
        const partialPending = recountItems.filter(
            (it) =>
                !it.is_recounted &&
                ((it.item_code || '').toUpperCase().includes(parsedSku) ||
                    (it.bin_location || '').toUpperCase().includes(rawClean))
        );
        if (partialPending.length === 1) {
            Vibration.vibrate(70);
            setRecountSearch('');
            openRecountModal(partialPending[0]);
            return;
        }

        setRecountSearch(parsedSku);
    };

    // Handle Hardware & Camera Scan Result
    const handleScanResult = (
        scannedCode: string,
        parsedData?: ParsedBarcode
    ) => {
        setScannerOpen(false);
        if (!scannedCode) return;

        if (stage >= 2) {
            if (recountModalItem) {
                setRecountModalLoc(scannedCode.trim().toUpperCase());
                Vibration.vibrate(70);
            } else {
                handleRecountSearchSubmit(scannedCode);
            }
            setScanTarget(null);
            return;
        }

        const clean = scannedCode.trim().toUpperCase();

        if (scanTarget === 'location' || (!countedLocation && !scanTarget)) {
            setCountedLocation(clean);
            Vibration.vibrate(70);
            setTimeout(() => itemInputRef.current?.focus(), 150);
        } else {
            setItemCode(clean);
            handleSearchItem(clean);
            if (parsedData?.quantity) {
                setCountedQty(String(parsedData.quantity));
            }
        }
        setScanTarget(null);
    };

    // Zebra DataWedge Hardware Scanner Listener
    useDataWedge((code, parsed) => handleScanResult(code, parsed));

    // Save W2W Physical Count
    const handleSaveCount = async () => {
        const locClean = countedLocation.trim().toUpperCase();
        const codeClean = itemCode.trim().toUpperCase();
        const qtyNum = parseInt(countedQty, 10);

        if (!locClean) {
            Alert.alert(
                'Validación',
                'Por favor ingrese la ubicación física contada.'
            );
            locationInputRef.current?.focus();
            return;
        }

        if (!codeClean) {
            Alert.alert(
                'Validación',
                'Por favor escanee o ingrese el SKU del producto.'
            );
            itemInputRef.current?.focus();
            return;
        }

        if (isNaN(qtyNum) || qtyNum < 0) {
            Alert.alert(
                'Validación',
                'Ingrese una cantidad entera válida (>= 0).'
            );
            qtyInputRef.current?.focus();
            return;
        }

        // Verificar sesión activa antes de guardar
        let currentSessionId = activeSessionId;
        if (!currentSessionId) {
            const active = await fetchActiveSession();
            if (active && (active.id || active.session_id)) {
                currentSessionId = active.id || active.session_id || null;
            }
        }

        if (!currentSessionId) {
            Alert.alert(
                'Sin Sesión Activa',
                'No tienes una sesión de inventario activa en el servidor. ¿Deseas iniciar una nueva sesión ahora?',
                [
                    { text: 'Cancelar', style: 'cancel' },
                    {
                        text: 'Iniciar Sesión',
                        onPress: () => handleStartSession(),
                    },
                ]
            );
            return;
        }

        setIsSaving(true);
        const payload = {
            session_id: currentSessionId,
            item_code: codeClean,
            counted_qty: qtyNum,
            counted_location: locClean,
            description: description || 'N/A',
            bin_location_system: binSys || 'N/A',
            timestamp: new Date().toISOString(),
        };

        try {
            const res = await client.post('/api/w2w/save_count', payload);
            if (res.status === 200 || res.status === 201) {
                Vibration.vibrate([0, 100, 50, 100]);

                // Add to recent list
                setRecentCounts((prev) => [
                    {
                        id: Date.now(),
                        item_code: codeClean,
                        counted_location: locClean,
                        counted_qty: qtyNum,
                        description: description || 'N/A',
                        time: new Date().toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                        }),
                    },
                    ...prev.slice(0, 9),
                ]);

                // Reset product & quantity while keeping BIN for fast consecutive scanning
                setItemCode('');
                lastSearchedCodeRef.current = '';
                setDescription('');
                setBinSys('');
                setItemData(null);
                setCountedQty('');
                setTimeout(() => itemInputRef.current?.focus(), 150);

                fetchSummary();
                if (stage >= 2) fetchRecounts();
            }
        } catch (e) {
            if (isAxiosError(e) && !e.response) {
                // El interceptor de client.ts ya encoló el POST offline
                Vibration.vibrate([0, 80, 40, 80]);
                setRecentCounts((prev) => [
                    {
                        id: Date.now(),
                        item_code: codeClean,
                        counted_location: locClean,
                        counted_qty: qtyNum,
                        description: description || 'N/A',
                        time: new Date().toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                        }),
                    },
                    ...prev.slice(0, 9),
                ]);
                setItemCode('');
                lastSearchedCodeRef.current = '';
                setDescription('');
                setBinSys('');
                setItemData(null);
                setCountedQty('');
                setTimeout(() => itemInputRef.current?.focus(), 150);
                return;
            }
            console.error('Error guardando conteo W2W:', e);
            Vibration.vibrate([0, 200, 100, 200]);
            const msg = isAxiosError(e)
                ? (e.response?.data as { detail?: string } | undefined)
                      ?.detail || 'No se pudo registrar el conteo.'
                : 'No se pudo registrar el conteo.';
            if (
                msg.includes('sesión') ||
                msg.includes('cerrada') ||
                msg.includes('existe')
            ) {
                fetchActiveSession();
            }
            fetchSummary(true);
            Alert.alert('Error al Guardar', msg);
        } finally {
            setIsSaving(false);
        }
    };

    // Open Recount Capture Modal (Stage >= 2)
    const openRecountModal = (item: W2WItemData) => {
        setRecountModalItem(item);
        setRecountModalLoc(
            item.bin_location && item.bin_location !== 'N/A'
                ? item.bin_location
                : ''
        );
        setRecountModalQty('');
    };

    // Save Recount from Modal (Stage >= 2, supports offline queueing)
    const handleSaveRecountModal = async () => {
        if (!recountModalItem) return;
        const locClean = recountModalLoc.trim().toUpperCase();
        const qtyNum = parseInt(recountModalQty, 10);

        if (!locClean) {
            Alert.alert('Validación', 'Ingrese la ubicación física.');
            return;
        }
        if (isNaN(qtyNum) || qtyNum < 0) {
            Alert.alert(
                'Validación',
                'Ingrese una cantidad entera válida (>= 0).'
            );
            return;
        }

        // Verificar sesión activa antes de guardar
        let currentSessionId = activeSessionId;
        if (!currentSessionId) {
            const active = await fetchActiveSession();
            if (active && (active.id || active.session_id)) {
                currentSessionId = active.id || active.session_id || null;
            }
        }

        if (!currentSessionId) {
            Alert.alert(
                'Sin Sesión Activa',
                'No tienes una sesión de inventario activa en el servidor. ¿Deseas iniciar una nueva sesión ahora?',
                [
                    { text: 'Cancelar', style: 'cancel' },
                    {
                        text: 'Iniciar Sesión',
                        onPress: () => handleStartSession(),
                    },
                ]
            );
            return;
        }

        setIsSaving(true);
        const codeClean = recountModalItem.item_code.trim().toUpperCase();
        const payload = {
            session_id: currentSessionId,
            item_code: codeClean,
            counted_qty: qtyNum,
            counted_location: locClean,
            description: recountModalItem.description || 'N/A',
            bin_location_system: recountModalItem.bin_location || 'N/A',
            timestamp: new Date().toISOString(),
        };

        try {
            const res = await client.post('/api/w2w/save_count', payload);
            if (res.status === 200 || res.status === 201) {
                Vibration.vibrate([0, 100, 50, 100]);
                setRecountItems((prev) =>
                    prev.map((it) =>
                        it.item_code === codeClean
                            ? {
                                  ...it,
                                  is_recounted: true,
                                  counted_qty_in_stage: qtyNum,
                              }
                            : it
                    )
                );
                setRecountModalItem(null);
                fetchSummary();
                fetchRecounts();
            }
        } catch (e) {
            if (isAxiosError(e) && !e.response) {
                Vibration.vibrate([0, 80, 40, 80]);
                setRecountItems((prev) =>
                    prev.map((it) =>
                        it.item_code === codeClean
                            ? {
                                  ...it,
                                  is_recounted: true,
                                  counted_qty_in_stage: qtyNum,
                              }
                            : it
                    )
                );
                setRecountModalItem(null);
                return;
            }
            const msg = isAxiosError(e)
                ? (e.response?.data as { detail?: string } | undefined)
                      ?.detail || 'No se pudo guardar el reconteo.'
                : 'No se pudo guardar el reconteo.';
            if (
                msg.includes('sesión') ||
                msg.includes('cerrada') ||
                msg.includes('existe')
            ) {
                fetchActiveSession();
            }
            fetchSummary(true);
            Alert.alert('Error al Guardar', msg);
        } finally {
            setIsSaving(false);
        }
    };

    const getStageBadgeInfo = (stg: number) => {
        if (stg >= 4) {
            return {
                label: `ETAPA ${stg}: RECONTEO`,
                badgeStyle: styles.badgeStage2,
                textStyle: styles.badgeTextStage2,
            };
        }
        switch (stg) {
            case 1:
                return {
                    label: 'ETAPA 1: CONTEO',
                    badgeStyle: styles.badgeStage1,
                    textStyle: styles.badgeTextStage1,
                };
            case 2:
                return {
                    label: 'ETAPA 2: RECONTEO',
                    badgeStyle: styles.badgeStage2,
                    textStyle: styles.badgeTextStage2,
                };
            case 3:
                return {
                    label: 'ETAPA 3: CONCILIACIÓN',
                    badgeStyle: styles.badgeStage3,
                    textStyle: styles.badgeTextStage3,
                };
            case 0:
            default:
                return {
                    label: 'INACTIVO / SIN ETAPA',
                    badgeStyle: styles.badgeStage0,
                    textStyle: styles.badgeTextStage0,
                };
        }
    };

    const stageInfo = getStageBadgeInfo(stage);
    const recountedTotalCount = recountItems.filter(
        (it) => it.is_recounted
    ).length;
    const pendingTotalCount = recountItems.length - recountedTotalCount;
    const recountSearchClean = recountSearch.trim().toUpperCase();
    const filteredRecountItems = recountItems.filter((it) => {
        if (recountFilterTab === 'pending' && it.is_recounted) return false;
        if (!recountSearchClean) return true;
        return (
            (it.item_code || '').toUpperCase().includes(recountSearchClean) ||
            (it.bin_location || '')
                .toUpperCase()
                .includes(recountSearchClean) ||
            (it.description || '').toUpperCase().includes(recountSearchClean)
        );
    });

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.container}
        >
            <View style={styles.headerWrapper}>
                {/* Header Banner Active Stage */}
                <View style={styles.stageHeader}>
                    <View style={styles.stageTitleRow}>
                        <Icon name="warehouse" size={22} color="#0284c7" />
                        <Text style={styles.stageTitleText}>
                            INVENTARIO W2W
                        </Text>
                        <View style={[styles.badge, stageInfo.badgeStyle]}>
                            <Text
                                style={[styles.badgeText, stageInfo.textStyle]}
                            >
                                {stageInfo.label}
                            </Text>
                        </View>
                    </View>

                    {/* Estado de la Sesión de Conteo */}
                    {stage > 0 &&
                        (activeSession ? (
                            <TouchableOpacity
                                style={styles.sessionActiveBadgeRow}
                                onPress={handleCloseSession}
                                disabled={loadingSession}
                                activeOpacity={0.7}
                            >
                                <View style={styles.sessionStatusDot} />
                                <Text style={styles.sessionActiveText}>
                                    Sesión #
                                    {activeSession.id ||
                                        activeSession.session_id}{' '}
                                    activa
                                    {activeSession.user_username
                                        ? ` • ${activeSession.user_username}`
                                        : ''}
                                </Text>
                                {loadingSession ? (
                                    <ActivityIndicator
                                        size="small"
                                        color="#065f46"
                                        style={styles.sessionSpinner}
                                    />
                                ) : (
                                    <View style={styles.sessionClosePill}>
                                        <Icon
                                            name="close"
                                            size={12}
                                            color="#065f46"
                                        />
                                        <Text
                                            style={styles.sessionClosePillText}
                                        >
                                            Cerrar
                                        </Text>
                                    </View>
                                )}
                            </TouchableOpacity>
                        ) : (
                            <View style={styles.sessionWarningRow}>
                                <Icon
                                    name="alert-circle-outline"
                                    size={18}
                                    color="#d97706"
                                />
                                <Text style={styles.sessionWarningText}>
                                    Sin sesión de inventario activa
                                </Text>
                                <TouchableOpacity
                                    style={styles.startSessionSmallBtn}
                                    onPress={handleStartSession}
                                    disabled={loadingSession}
                                >
                                    {loadingSession ? (
                                        <ActivityIndicator
                                            size="small"
                                            color="#fff"
                                        />
                                    ) : (
                                        <Text
                                            style={
                                                styles.startSessionSmallBtnText
                                            }
                                        >
                                            INICIAR SESIÓN
                                        </Text>
                                    )}
                                </TouchableOpacity>
                            </View>
                        ))}
                </View>
            </View>

            {stage > 0 && !activeSession ? (
                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                >
                    <View style={styles.inactiveCard}>
                        <View style={styles.inactiveIconCircle}>
                            <Icon
                                name="play-circle-outline"
                                size={48}
                                color={fluent.colors.primary}
                            />
                        </View>
                        <Text style={styles.inactiveTitle}>
                            Iniciar Sesión de Conteo
                        </Text>
                        <Text style={styles.inactiveDesc}>
                            Para comenzar a registrar conteos en la{' '}
                            {stageInfo.label}, debes iniciar una sesión de
                            inventario.
                        </Text>
                        <View style={styles.inactiveActions}>
                            <TouchableOpacity
                                style={[
                                    styles.saveButton,
                                    loadingSession && styles.saveButtonDisabled,
                                ]}
                                onPress={handleStartSession}
                                disabled={loadingSession}
                            >
                                {loadingSession ? (
                                    <ActivityIndicator
                                        size="small"
                                        color="#fff"
                                    />
                                ) : (
                                    <>
                                        <Icon
                                            name="play"
                                            size={20}
                                            color="#fff"
                                        />
                                        <Text style={styles.saveButtonText}>
                                            INICIAR SESIÓN
                                        </Text>
                                    </>
                                )}
                            </TouchableOpacity>
                            {navigation && (
                                <TouchableOpacity
                                    style={styles.backBtn}
                                    onPress={() => navigation.goBack()}
                                >
                                    <Icon
                                        name="arrow-left"
                                        size={18}
                                        color="#64748b"
                                    />
                                    <Text style={styles.backBtnText}>
                                        VOLVER AL DASHBOARD
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                </ScrollView>
            ) : stage >= 2 ? (
                <View style={styles.recountScreenCard}>
                    <View style={styles.recountScreenHeader}>
                        <View style={styles.flexOne}>
                            <Text style={styles.recountScreenTitle}>
                                Lista de Ítems a Recontar — Fase 0{stage}
                            </Text>
                            <Text style={styles.recountScreenSub}>
                                {recountedTotalCount} de {recountItems.length}{' '}
                                recontados ({pendingTotalCount} pendientes)
                            </Text>
                        </View>
                        <TouchableOpacity
                            onPress={fetchRecounts}
                            disabled={loadingRecounts}
                            style={styles.recountRefreshBtn}
                        >
                            {loadingRecounts ? (
                                <ActivityIndicator
                                    size="small"
                                    color={fluent.colors.primary}
                                />
                            ) : (
                                <Icon
                                    name="refresh"
                                    size={18}
                                    color={fluent.colors.primary}
                                />
                            )}
                        </TouchableOpacity>
                    </View>

                    {/* Buscador SKU o Ubicación */}
                    <View style={styles.recountSearchRow}>
                        <View style={styles.recountSearchBox}>
                            <Icon
                                name="magnify"
                                size={17}
                                color={fluent.colors.neutralSecondary}
                            />
                            <TextInput
                                style={styles.recountSearchInput}
                                value={recountSearch}
                                onChangeText={setRecountSearch}
                                onSubmitEditing={(e) =>
                                    handleRecountSearchSubmit(
                                        e.nativeEvent.text
                                    )
                                }
                                returnKeyType="search"
                                placeholder="Escanear o buscar SKU / Ubicación..."
                                placeholderTextColor={
                                    fluent.colors.neutralTertiary
                                }
                                autoCapitalize="characters"
                                autoCorrect={false}
                            />
                            {recountSearch.length > 0 && (
                                <TouchableOpacity
                                    onPress={() => setRecountSearch('')}
                                >
                                    <Icon
                                        name="close-circle"
                                        size={17}
                                        color={fluent.colors.neutralTertiary}
                                    />
                                </TouchableOpacity>
                            )}
                        </View>
                        <TouchableOpacity
                            style={styles.recountScanBtn}
                            onPress={() => {
                                setScanTarget('item');
                                setScannerOpen(true);
                            }}
                            activeOpacity={0.7}
                        >
                            <Icon
                                name="barcode-scan"
                                size={26}
                                color={fluent.colors.primary}
                            />
                        </TouchableOpacity>
                    </View>

                    {/* Tabs Pendientes / Todos */}
                    <View style={styles.recountTabsRow}>
                        <TouchableOpacity
                            style={[
                                styles.recountTabBtn,
                                recountFilterTab === 'pending' &&
                                    styles.recountTabBtnActive,
                            ]}
                            onPress={() => setRecountFilterTab('pending')}
                        >
                            <Text
                                style={[
                                    styles.recountTabText,
                                    recountFilterTab === 'pending' &&
                                        styles.recountTabTextActive,
                                ]}
                            >
                                Pendientes ({pendingTotalCount})
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[
                                styles.recountTabBtn,
                                recountFilterTab === 'all' &&
                                    styles.recountTabBtnActive,
                            ]}
                            onPress={() => setRecountFilterTab('all')}
                        >
                            <Text
                                style={[
                                    styles.recountTabText,
                                    recountFilterTab === 'all' &&
                                        styles.recountTabTextActive,
                                ]}
                            >
                                Todos ({recountItems.length})
                            </Text>
                        </TouchableOpacity>
                    </View>

                    <FlatList
                        data={filteredRecountItems}
                        keyExtractor={(item, idx) =>
                            `${item.item_code}_${idx}`
                        }
                        style={styles.recountFlatList}
                        keyboardShouldPersistTaps="handled"
                        initialNumToRender={20}
                        maxToRenderPerBatch={20}
                        windowSize={5}
                        ListEmptyComponent={
                            loadingRecounts ? (
                                <ActivityIndicator
                                    size="small"
                                    color={fluent.colors.primary}
                                    style={styles.recountLoader}
                                />
                            ) : (
                                <Text style={styles.emptyRecountText}>
                                    No hay ítems para mostrar en sus pasillos
                                    asignados.
                                </Text>
                            )
                        }
                        renderItem={({ item }) => (
                            <View style={styles.recountTableRow}>
                                <View style={styles.flexOne}>
                                    <View style={styles.recountTopLine}>
                                        <Text
                                            selectable
                                            style={styles.recountSku}
                                        >
                                            {item.item_code}
                                        </Text>
                                        <View style={styles.recountBinBadge}>
                                            <Text
                                                selectable
                                                style={styles.recountBinText}
                                            >
                                                {item.bin_location || 'N/A'}
                                            </Text>
                                        </View>
                                        <View
                                            style={[
                                                styles.recountStatusBadge,
                                                item.is_recounted
                                                    ? styles.recountStatusDone
                                                    : styles.recountStatusPending,
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.recountStatusText,
                                                    item.is_recounted
                                                        ? styles.recountStatusTextDone
                                                        : styles.recountStatusTextPending,
                                                ]}
                                            >
                                                {item.is_recounted
                                                    ? 'RECONTADO'
                                                    : 'PENDIENTE'}
                                            </Text>
                                        </View>
                                    </View>
                                    <Text
                                        style={styles.recountDesc}
                                        numberOfLines={1}
                                    >
                                        {item.description || 'N/A'}
                                    </Text>
                                </View>
                                <TouchableOpacity
                                    style={styles.recountActionBtn}
                                    onPress={() => openRecountModal(item)}
                                >
                                    <Text style={styles.recountActionBtnText}>
                                        RECONTAR
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        )}
                    />
                </View>
            ) : (
                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                >
                    {/* Si no hay etapa activa (stage === 0), mostramos la pantalla de bloqueo */}
                {stage === 0 ? (
                    <View style={styles.inactiveCard}>
                        <View style={styles.inactiveIconCircle}>
                            <Icon
                                name="warehouse-off"
                                size={48}
                                color="#64748b"
                            />
                        </View>
                        <Text style={styles.inactiveTitle}>
                            Sin Inventario W2W Activo
                        </Text>
                        <Text style={styles.inactiveDesc}>
                            Actualmente no hay ninguna etapa de inventario
                            Wall-to-Wall iniciada desde el servidor. El
                            administrador debe activar la Etapa 1 en la
                            plataforma web para habilitar el conteo físico.
                        </Text>
                        <View style={styles.inactiveActions}>
                            <TouchableOpacity
                                style={styles.verifyBtn}
                                onPress={() => fetchSummary(false)}
                                disabled={loadingSummary}
                            >
                                {loadingSummary ? (
                                    <ActivityIndicator
                                        size="small"
                                        color="#0284c7"
                                    />
                                ) : (
                                    <>
                                        <Icon
                                            name="refresh"
                                            size={18}
                                            color="#0284c7"
                                        />
                                        <Text style={styles.verifyBtnText}>
                                            VERIFICAR SERVIDOR
                                        </Text>
                                    </>
                                )}
                            </TouchableOpacity>
                            {navigation && (
                                <TouchableOpacity
                                    style={styles.backBtn}
                                    onPress={() => navigation.goBack()}
                                >
                                    <Icon
                                        name="arrow-left"
                                        size={18}
                                        color="#64748b"
                                    />
                                    <Text style={styles.backBtnText}>
                                        VOLVER AL DASHBOARD
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                ) : (
                    <>
                        {/* Formulario de Captura Físico W2W */}
                        <View style={styles.card}>
                            {/* 1. Ubicación Física (BIN) */}
                            <View style={styles.inputGroup}>
                                <Text style={styles.label}>
                                    1. UBICACIÓN FÍSICA (BIN) *
                                </Text>
                                <View style={styles.inputRow}>
                                    <TextInput
                                        ref={locationInputRef}
                                        style={styles.inputBin}
                                        value={countedLocation}
                                        onChangeText={(val) =>
                                            setCountedLocation(
                                                val.toUpperCase()
                                            )
                                        }
                                        placeholder=""
                                        autoCapitalize="characters"
                                        onSubmitEditing={() =>
                                            itemInputRef.current?.focus()
                                        }
                                    />
                                    <TouchableOpacity
                                        style={styles.scanIconButton}
                                        onPress={() => {
                                            setScanTarget('location');
                                            setScannerOpen(true);
                                        }}
                                    >
                                        <Icon
                                            name="barcode-scan"
                                            size={24}
                                            color={fluent.colors.neutralPrimary}
                                        />
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {/* 2. Código de Producto (SKU / EAN) */}
                            <View style={styles.inputGroup}>
                                <Text style={styles.label}>
                                    2. CÓDIGO PRODUCTO (SKU / EAN) *
                                </Text>
                                <View style={styles.inputRow}>
                                    <TextInput
                                        ref={itemInputRef}
                                        style={styles.inputSku}
                                        value={itemCode}
                                        onChangeText={(val) => {
                                            const upper = val.toUpperCase();
                                            setItemCode(upper);
                                            if (!upper.trim()) {
                                                lastSearchedCodeRef.current = '';
                                            }
                                        }}
                                        placeholder="Escanee o ingrese SKU"
                                        autoCapitalize="characters"
                                        onSubmitEditing={() =>
                                            handleSearchItem()
                                        }
                                    />
                                    <TouchableOpacity
                                        style={styles.searchBtn}
                                        onPress={() => handleSearchItem()}
                                        disabled={loadingItem}
                                    >
                                        {loadingItem ? (
                                            <ActivityIndicator
                                                size="small"
                                                color="#fff"
                                            />
                                        ) : (
                                            <Icon
                                                name="magnify"
                                                size={22}
                                                color="#fff"
                                            />
                                        )}
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={styles.scanIconButton}
                                        onPress={() => {
                                            setScanTarget('item');
                                            setScannerOpen(true);
                                        }}
                                    >
                                        <Icon
                                            name="barcode-scan"
                                            size={24}
                                            color={fluent.colors.neutralPrimary}
                                        />
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {/* Ficha de Información del Ítem */}
                            {itemData && (
                                <View style={styles.itemInfoCard}>
                                    <View style={styles.itemInfoRow}>
                                        <Text selectable style={styles.itemInfoCode}>
                                            {itemData.item_code}
                                        </Text>
                                        <View
                                            style={[
                                                styles.itemTag,
                                                itemData.in_master !== false
                                                    ? styles.tagMaster
                                                    : styles.tagFound,
                                            ]}
                                        >
                                            <Text style={styles.tagText}>
                                                {itemData.in_master !== false
                                                    ? 'CATALOGADO'
                                                    : 'HALLAZGO'}
                                            </Text>
                                        </View>
                                    </View>
                                    <Text
                                        style={styles.itemInfoDesc}
                                        numberOfLines={2}
                                    >
                                        {description}
                                    </Text>
                                    <View style={styles.itemMetaRow}>
                                        <Text style={styles.itemMetaText}>
                                            BIN Sistema:{' '}
                                            <Text style={styles.metaBold}>
                                                {binSys}
                                            </Text>
                                        </Text>
                                    </View>
                                </View>
                            )}

                            {/* 3. Cantidad Contada */}
                            <View style={styles.inputGroup}>
                                <Text style={styles.label}>
                                    3. CANTIDAD FÍSICA CONTADA *
                                </Text>
                                <View style={styles.qtyContainer}>
                                    <TextInput
                                        ref={qtyInputRef}
                                        style={styles.inputQty}
                                        value={countedQty}
                                        onChangeText={setCountedQty}
                                        placeholder="0"
                                        keyboardType="number-pad"
                                        selectTextOnFocus={true}
                                        returnKeyType="done"
                                        onFocus={() => {
                                            const code = itemCode
                                                .trim()
                                                .toUpperCase();
                                            if (
                                                code &&
                                                !isSearchingItemRef.current &&
                                                code !==
                                                    lastSearchedCodeRef.current
                                            ) {
                                                handleSearchItem(code);
                                            }
                                        }}
                                        onSubmitEditing={handleSaveCount}
                                    />
                                </View>
                            </View>

                            {/* Botón de Enviar Conteo W2W */}
                            <TouchableOpacity
                                style={[
                                    styles.saveButton,
                                    isSaving && styles.saveButtonDisabled,
                                ]}
                                onPress={handleSaveCount}
                                disabled={isSaving}
                            >
                                {isSaving ? (
                                    <ActivityIndicator
                                        size="small"
                                        color="#fff"
                                    />
                                ) : (
                                    <>
                                        <Icon
                                            name="check-circle-outline"
                                            size={22}
                                            color="#fff"
                                        />
                                        <Text style={styles.saveButtonText}>
                                            REGISTRAR CONTEO W2W
                                        </Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>

                        {/* Historial Reciente de la Sesión Móvil */}
                        {recentCounts.length > 0 && (
                            <View style={styles.historyCard}>
                                <Text style={styles.historyTitle}>
                                    Últimos Registros Guardados (
                                    {recentCounts.length})
                                </Text>
                                {recentCounts.map((c) => (
                                    <View key={c.id} style={styles.historyRow}>
                                        <View style={styles.flexOne}>
                                            <View
                                                style={styles.historySkuRow}
                                            >
                                                <Text selectable style={styles.historySku}>
                                                    {c.item_code}
                                                </Text>
                                                <View
                                                    style={
                                                        styles.historyLocationBadge
                                                    }
                                                >
                                                    <Text
                                                        selectable
                                                        style={
                                                            styles.historyLocationText
                                                        }
                                                    >
                                                        {c.counted_location}
                                                    </Text>
                                                </View>
                                            </View>
                                            <Text
                                                style={styles.historyDesc}
                                                numberOfLines={1}
                                            >
                                                {c.description}
                                            </Text>
                                        </View>
                                        <View style={styles.alignEnd}>
                                            <Text style={styles.historyQty}>
                                                {c.counted_qty} uds
                                            </Text>
                                            <Text style={styles.historyTime}>
                                                {c.time}
                                            </Text>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        )}
                    </>
                )}
                </ScrollView>
            )}

            {/* Modal de Captura de Reconteo (Etapa >= 2) */}
            <Modal
                visible={recountModalItem !== null}
                transparent
                animationType="fade"
                onRequestClose={() => setRecountModalItem(null)}
            >
                <View style={styles.modalBackdrop}>
                    <View style={styles.modalCard}>
                        <View style={styles.modalHeader}>
                            <Text selectable style={styles.modalTitle}>
                                Recontar — {recountModalItem?.item_code}
                            </Text>
                            <TouchableOpacity
                                onPress={() => setRecountModalItem(null)}
                            >
                                <Icon
                                    name="close"
                                    size={20}
                                    color={fluent.colors.neutralSecondary}
                                />
                            </TouchableOpacity>
                        </View>
                        <Text style={styles.recountModalDesc} numberOfLines={2}>
                            {recountModalItem?.description || 'N/A'}
                        </Text>
                        <Text style={styles.label}>UBICACIÓN FÍSICA (BIN) *</Text>
                        <TextInput
                            style={styles.recountModalInput}
                            value={recountModalLoc}
                            onChangeText={(v) =>
                                setRecountModalLoc(v.toUpperCase())
                            }
                            autoCapitalize="characters"
                            placeholder="Ej. A01-01"
                        />
                        <Text style={styles.label}>CANTIDAD CONTADA *</Text>
                        <TextInput
                            style={styles.recountModalInput}
                            value={recountModalQty}
                            onChangeText={setRecountModalQty}
                            keyboardType="numeric"
                            placeholder="0"
                            autoFocus
                            onSubmitEditing={handleSaveRecountModal}
                        />
                        <TouchableOpacity
                            style={[
                                styles.saveButton,
                                isSaving && styles.saveButtonDisabled,
                            ]}
                            onPress={handleSaveRecountModal}
                            disabled={isSaving}
                        >
                            {isSaving ? (
                                <ActivityIndicator
                                    size="small"
                                    color="#fff"
                                />
                            ) : (
                                <Text style={styles.saveButtonText}>
                                    GUARDAR RECONTEO
                                </Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            {/* Scanner Camera Modal */}
            <ScannerModal
                visible={scannerOpen}
                onScan={handleScanResult}
                onClose={() => setScannerOpen(false)}
            />
        </KeyboardAvoidingView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: fluent.colors.pageBg,
    },
    flexOne: { flex: 1 },
    alignEnd: { alignItems: 'flex-end' },
    sessionSpinner: { marginLeft: 6 },
    recountBannerBody: { flex: 1, marginLeft: 8 },
    recountLoader: { padding: 12 },
    historySkuRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    scrollContent: {
        padding: 12,
        paddingBottom: 30,
    },
    inactiveCard: {
        backgroundColor: fluent.colors.cardBg,
        borderRadius: fluent.radius.sm,
        padding: 24,
        marginTop: 10,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
        ...fluent.shadows.card,
    },
    inactiveIconCircle: {
        width: 72,
        height: 72,
        borderRadius: 36,
        backgroundColor: fluent.colors.neutralLighter,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 16,
    },
    inactiveTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
        marginBottom: 8,
        textAlign: 'center',
    },
    inactiveDesc: {
        fontSize: 13,
        color: fluent.colors.neutralSecondary,
        textAlign: 'center',
        lineHeight: 18,
        marginBottom: 20,
    },
    inactiveActions: {
        width: '100%',
        gap: 10,
    },
    verifyBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: fluent.colors.primaryLighterAlt,
        paddingVertical: 12,
        borderRadius: fluent.radius.xs,
        borderWidth: 1,
        borderColor: fluent.colors.primaryLight,
    },
    verifyBtnText: {
        fontSize: 13,
        fontWeight: '600',
        color: fluent.colors.primary,
    },
    backBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: fluent.colors.neutralLighter,
        paddingVertical: 12,
        borderRadius: fluent.radius.xs,
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
    },
    backBtnText: {
        fontSize: 13,
        fontWeight: '600',
        color: fluent.colors.neutralSecondary,
    },
    stageHeader: {
        backgroundColor: fluent.colors.cardBg,
        borderRadius: fluent.radius.sm,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
        ...fluent.shadows.card,
    },
    stageTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    stageTitleText: {
        fontSize: 14,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
        letterSpacing: 0.3,
        flex: 1,
        marginLeft: 8,
    },
    badge: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: fluent.radius.xs,
    },
    badgeStage0: {
        backgroundColor: fluent.colors.neutralLighter,
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
    },
    badgeStage1: {
        backgroundColor: fluent.colors.primaryLighterAlt,
        borderWidth: 1,
        borderColor: fluent.colors.primaryLight,
    },
    badgeStage2: {
        backgroundColor: fluent.colors.warningLight,
        borderWidth: 1,
        borderColor: fluent.colors.warningBorder,
    },
    badgeStage3: {
        backgroundColor: fluent.colors.successLight,
        borderWidth: 1,
        borderColor: fluent.colors.successBorder,
    },
    badgeText: { fontSize: 10, fontWeight: '600' },
    badgeTextStage0: { color: fluent.colors.neutralSecondary },
    badgeTextStage1: { color: fluent.colors.primaryDarker },
    badgeTextStage2: { color: fluent.colors.warningText },
    badgeTextStage3: { color: fluent.colors.success },
    recountBanner: {
        backgroundColor: fluent.colors.warningLight,
        borderWidth: 1,
        borderColor: fluent.colors.warningBorder,
        borderRadius: fluent.radius.sm,
        padding: 12,
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
    },
    recountBannerTitle: {
        fontSize: 13,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
    },
    recountBannerSub: {
        fontSize: 11,
        color: fluent.colors.warningText,
    },
    recountListContainer: {
        backgroundColor: fluent.colors.cardBg,
        borderRadius: fluent.radius.sm,
        borderWidth: 1,
        borderColor: fluent.colors.warningBorder,
        padding: 8,
        marginBottom: 12,
    },
    emptyRecountText: {
        fontSize: 12,
        color: fluent.colors.warningText,
        textAlign: 'center',
        padding: 10,
    },
    recountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderBottomWidth: 1,
        borderBottomColor: fluent.colors.neutralLight,
    },
    recountSku: {
        fontSize: 13,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
    },
    recountDesc: {
        fontSize: 11,
        color: fluent.colors.neutralSecondary,
    },
    recountBinBadge: {
        backgroundColor: fluent.colors.warningLight,
        borderWidth: 1,
        borderColor: fluent.colors.warningBorder,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: fluent.radius.xs,
    },
    recountBinText: {
        fontSize: 11,
        fontWeight: '600',
        color: fluent.colors.warningText,
    },
    card: {
        backgroundColor: fluent.colors.cardBg,
        borderRadius: fluent.radius.sm,
        padding: 16,
        borderWidth: 1,
        borderColor: fluent.colors.neutralLight,
        ...fluent.shadows.card,
    },
    inputGroup: {
        marginBottom: 14,
    },
    label: {
        fontSize: 12,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
        marginBottom: 6,
        letterSpacing: 0.2,
    },
    inputRow: {
        flexDirection: 'row',
        gap: 8,
    },
    inputBin: {
        flex: 1,
        backgroundColor: fluent.colors.white,
        borderWidth: 1,
        borderColor: fluent.borders.color,
        borderRadius: fluent.radius.xs,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: 15,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
    },
    inputSku: {
        flex: 1,
        backgroundColor: fluent.colors.white,
        borderWidth: 1,
        borderColor: fluent.borders.color,
        borderRadius: fluent.radius.xs,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: 15,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
    },
    scanIconButton: {
        padding: 9,
        backgroundColor: fluent.colors.neutralLighter,
        borderRadius: fluent.radius.xs,
        borderWidth: 1,
        borderColor: fluent.borders.color,
        alignItems: 'center',
        justifyContent: 'center',
    },
    searchBtn: {
        backgroundColor: fluent.colors.primary,
        paddingHorizontal: 14,
        justifyContent: 'center',
        alignItems: 'center',
        borderRadius: fluent.radius.xs,
    },
    itemInfoCard: {
        backgroundColor: fluent.colors.infoLight,
        borderWidth: 1,
        borderColor: fluent.colors.infoBorder,
        borderRadius: fluent.radius.sm,
        padding: 12,
        marginBottom: 14,
    },
    itemInfoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 4,
    },
    itemInfoCode: {
        fontSize: 14,
        fontWeight: '700',
        color: fluent.colors.primaryDarker,
    },
    itemTag: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: fluent.radius.xs,
    },
    tagMaster: { backgroundColor: fluent.colors.successLight },
    tagFound: { backgroundColor: fluent.colors.warningLight },
    tagText: {
        fontSize: 9,
        fontWeight: 'bold',
        color: fluent.colors.success,
    },
    itemInfoDesc: {
        fontSize: 12,
        color: fluent.colors.neutralPrimary,
        fontWeight: '500',
        marginBottom: 6,
    },
    itemMetaRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        borderTopWidth: 1,
        borderTopColor: fluent.colors.primaryLight,
        paddingTop: 6,
    },
    itemMetaText: {
        fontSize: 11,
        color: fluent.colors.primaryDark,
    },
    metaBold: {
        fontWeight: 'bold',
    },
    qtyContainer: {
        gap: 10,
    },
    inputQty: {
        backgroundColor: fluent.colors.white,
        borderWidth: 2,
        borderColor: fluent.colors.primary,
        borderRadius: fluent.radius.xs,
        paddingHorizontal: 16,
        paddingVertical: 10,
        fontSize: 22,
        fontWeight: 'bold',
        color: fluent.colors.neutralPrimary,
        textAlign: 'center',
    },
    saveButton: {
        backgroundColor: fluent.colors.primary,
        paddingVertical: 13,
        borderRadius: fluent.radius.xs,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 8,
        marginTop: 6,
        ...fluent.shadows.card,
    },
    saveButtonDisabled: {
        backgroundColor: fluent.colors.neutralTertiaryAlt,
    },
    saveButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: fluent.colors.white,
        letterSpacing: 0.3,
    },
    historyCard: {
        backgroundColor: fluent.colors.cardBg,
        borderRadius: fluent.radius.sm,
        padding: 14,
        marginTop: 14,
        borderWidth: 1,
        borderColor: fluent.colors.neutralLight,
        ...fluent.shadows.card,
    },
    historyTitle: {
        fontSize: 12,
        fontWeight: '600',
        color: fluent.colors.neutralSecondary,
        marginBottom: 10,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    historyRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: fluent.colors.neutralLight,
    },
    historySku: {
        fontSize: 13,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
    },
    historyLocationBadge: {
        backgroundColor: fluent.colors.primaryLighter,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: fluent.radius.xs,
    },
    historyLocationText: {
        fontSize: 10,
        fontWeight: '600',
        color: fluent.colors.primaryDark,
    },
    historyDesc: {
        fontSize: 11,
        color: fluent.colors.neutralSecondary,
        marginTop: 2,
    },
    historyQty: {
        fontSize: 14,
        fontWeight: '700',
        color: fluent.colors.primary,
    },
    historyTime: {
        fontSize: 10,
        color: fluent.colors.neutralTertiary,
    },
    sessionActiveBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: fluent.colors.successLight,
        borderWidth: 1,
        borderColor: fluent.colors.successLight,
        borderRadius: fluent.radius.xs,
        paddingHorizontal: 10,
        paddingVertical: 5,
        marginTop: 8,
        alignSelf: 'flex-start',
    },
    sessionStatusDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: fluent.colors.success,
        marginRight: 6,
    },
    sessionActiveText: {
        fontSize: 12,
        fontWeight: '600',
        color: fluent.colors.success,
    },
    sessionClosePill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#d1fae5',
        borderWidth: 1,
        borderColor: '#a7f3d0',
        borderRadius: 4,
        paddingHorizontal: 5,
        paddingVertical: 2,
        marginLeft: 8,
    },
    sessionClosePillText: {
        fontSize: 10,
        fontWeight: '700',
        color: '#065f46',
        marginLeft: 2,
    },
    sessionWarningRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: fluent.colors.warningLight,
        borderWidth: 1,
        borderColor: fluent.colors.warningBorder,
        borderRadius: fluent.radius.xs,
        paddingHorizontal: 10,
        paddingVertical: 5,
        marginTop: 8,
        justifyContent: 'space-between',
    },
    sessionWarningText: {
        fontSize: 12,
        fontWeight: '600',
        color: fluent.colors.warningText,
        marginLeft: 4,
        flex: 1,
    },
    startSessionSmallBtn: {
        backgroundColor: fluent.colors.primary,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: fluent.radius.xs,
        marginLeft: 8,
    },
    startSessionSmallBtnText: {
        fontSize: 11,
        fontWeight: '600',
        color: fluent.colors.white,
    },
    headerWrapper: {
        paddingHorizontal: 12,
        paddingTop: 12,
    },
    recountScreenCard: {
        flex: 1,
        marginHorizontal: 12,
        marginBottom: 12,
        backgroundColor: fluent.colors.cardBg,
        borderRadius: fluent.radius.sm,
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
        padding: 12,
        ...fluent.shadows.card,
    },
    recountScreenHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 10,
    },
    recountScreenTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: fluent.colors.neutralPrimary,
    },
    recountScreenSub: {
        fontSize: 11,
        color: fluent.colors.neutralSecondary,
        marginTop: 2,
    },
    recountRefreshBtn: {
        padding: 6,
    },
    recountSearchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
    },
    recountSearchBox: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: fluent.colors.white,
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
        borderRadius: fluent.radius.xs,
        paddingHorizontal: 10,
        height: 42,
        gap: 6,
    },
    recountScanBtn: {
        width: 48,
        height: 42,
        borderRadius: fluent.radius.xs,
        borderWidth: 1,
        borderColor: fluent.colors.primaryLight,
        backgroundColor: fluent.colors.primaryLighterAlt,
        alignItems: 'center',
        justifyContent: 'center',
    },
    recountSearchInput: {
        flex: 1,
        fontSize: 13,
        color: fluent.colors.neutralPrimary,
        paddingVertical: 0,
    },
    recountTabsRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 10,
    },
    recountTabBtn: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: fluent.radius.xs,
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
        backgroundColor: fluent.colors.white,
    },
    recountTabBtnActive: {
        backgroundColor: fluent.colors.primary,
        borderColor: fluent.colors.primary,
    },
    recountTabText: {
        fontSize: 12,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
    },
    recountTabTextActive: {
        color: fluent.colors.white,
    },
    recountFlatList: {
        flex: 1,
    },
    recountTableRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 9,
        paddingHorizontal: 4,
        borderBottomWidth: 1,
        borderBottomColor: fluent.colors.neutralLighter,
        gap: 8,
    },
    recountTopLine: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        marginBottom: 2,
    },
    recountStatusBadge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
    },
    recountStatusPending: {
        backgroundColor: '#fef3c7',
    },
    recountStatusDone: {
        backgroundColor: '#dcfce7',
    },
    recountStatusText: {
        fontSize: 9,
        fontWeight: '700',
    },
    recountStatusTextPending: {
        color: '#92400e',
    },
    recountStatusTextDone: {
        color: '#166534',
    },
    recountActionBtn: {
        backgroundColor: fluent.colors.primary,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: fluent.radius.xs,
    },
    recountActionBtnText: {
        fontSize: 11,
        fontWeight: '700',
        color: fluent.colors.white,
    },
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalCard: {
        width: '100%',
        maxWidth: 380,
        maxHeight: '70%',
        backgroundColor: fluent.colors.cardBg,
        borderRadius: fluent.radius.sm,
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
        padding: 16,
        ...fluent.shadows.card,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 12,
        borderBottomWidth: 1,
        borderBottomColor: fluent.colors.neutralQuaternary,
        marginBottom: 8,
    },
    modalTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: fluent.colors.neutralPrimary,
    },
    recountModalDesc: {
        fontSize: 12,
        color: fluent.colors.neutralSecondary,
        marginBottom: 12,
    },
    recountModalInput: {
        borderWidth: 1,
        borderColor: fluent.colors.neutralQuaternary,
        borderRadius: fluent.radius.xs,
        paddingHorizontal: 10,
        height: 42,
        fontSize: 14,
        color: fluent.colors.neutralPrimary,
        backgroundColor: fluent.colors.white,
        marginBottom: 12,
    },
});

export default W2WCount;
