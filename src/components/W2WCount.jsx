import React, { useState, useRef, useEffect, useCallback } from 'react';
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
    Vibration
} from 'react-native';
import client from '../api/client';
import ScannerModal from './ScannerModal';
import useDataWedge from '../hooks/useDataWedge';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

const W2WCount = ({ navigation }) => {
    // Stage & Session Info
    const [stage, setStage] = useState(1); // 1: Conteo Gral, 2: Reconteo, 3: Conciliación
    const [activeSession, setActiveSession] = useState(null);
    const [activeSessionId, setActiveSessionId] = useState(null);
    const [loadingSummary, setLoadingSummary] = useState(false);
    const [loadingSession, setLoadingSession] = useState(false);

    // Form Capture State
    const [countedLocation, setCountedLocation] = useState('');
    const [itemCode, setItemCode] = useState('');
    const [description, setDescription] = useState('');
    const [binSys, setBinSys] = useState('');
    const [countedQty, setCountedQty] = useState('');
    const [itemData, setItemData] = useState(null);
    const [loadingItem, setLoadingItem] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [recentCounts, setRecentCounts] = useState([]);

    // Stage 2 Recounts List
    const [recountItems, setRecountItems] = useState([]);
    const [loadingRecounts, setLoadingRecounts] = useState(false);
    const [showRecountList, setShowRecountList] = useState(false);

    // Hardware & Camera Scanner
    const [scannerOpen, setScannerOpen] = useState(false);
    const [scanTarget, setScanTarget] = useState(null); // 'location' | 'item'

    // Refs
    const locationInputRef = useRef(null);
    const itemInputRef = useRef(null);
    const qtyInputRef = useRef(null);

    // Zebra DataWedge Hardware Scanner Listener
    useDataWedge((code, parsed) => handleScanResult(code, parsed));

    // Fetch Active Session for User
    const fetchActiveSession = useCallback(async () => {
        setLoadingSession(true);
        try {
            const res = await client.get('/api/sessions/active');
            if (res.data && (res.data.id || res.data.session_id)) {
                const sId = res.data.id || res.data.session_id;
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

    // Start New Count Session
    const handleStartSession = async () => {
        setLoadingSession(true);
        try {
            const res = await client.post('/api/sessions/start');
            if (res.data && (res.data.id || res.data.session_id)) {
                const sId = res.data.id || res.data.session_id;
                setActiveSession(res.data);
                setActiveSessionId(sId);
                Vibration.vibrate(70);
                Alert.alert('Éxito', `Sesión #${sId} de inventario iniciada correctamente.`);
                fetchSummary();
                return res.data;
            }
        } catch (e) {
            console.error('Error al iniciar sesión:', e);
            const msg = e.response?.data?.detail || 'No se pudo iniciar la sesión de inventario.';
            Alert.alert('Error', msg);
            return null;
        } finally {
            setLoadingSession(false);
        }
    };

    // Fetch Stage Info
    const fetchSummary = useCallback(async () => {
        setLoadingSummary(true);
        try {
            const res = await client.get('/api/admin/inventory/summary');
            if (res.data) {
                setStage(res.data.stage !== undefined && res.data.stage !== null ? Number(res.data.stage) : 0);
            }
        } catch (e) {
            console.error('Error al obtener estado de inventario W2W:', e);
        } finally {
            setLoadingSummary(false);
        }
    }, []);

    // Fetch Stage 2 Recount List
    const fetchRecounts = useCallback(async () => {
        setLoadingRecounts(true);
        try {
            const res = await client.get('/api/recount_list/active');
            if (res.data && res.data.items) {
                setRecountItems(res.data.items);
            }
        } catch (e) {
            console.error('Error al cargar lista de reconteos:', e);
        } finally {
            setLoadingRecounts(false);
        }
    }, []);

    useEffect(() => {
        fetchSummary();
        fetchActiveSession();
    }, [fetchSummary, fetchActiveSession]);

    useEffect(() => {
        if (stage === 2) {
            fetchRecounts();
        }
    }, [stage, fetchRecounts]);

    // Handle Item Search
    const handleSearchItem = async (codeToSearch) => {
        const code = (codeToSearch || itemCode || '').trim().toUpperCase();
        if (!code) return;

        setLoadingItem(true);
        let shouldFocusQty = false;
        try {
            const res = await client.get(`/api/get_item_for_counting/${encodeURIComponent(code)}`);
            if (res.data) {
                setItemCode(res.data.item_code);
                setDescription(res.data.description || 'N/A');
                setBinSys(res.data.bin_location || 'N/A');
                setItemData(res.data);
                Vibration.vibrate(70);
                shouldFocusQty = true;
            }
        } catch (e) {
            console.error('Error buscando artículo:', e);
            Vibration.vibrate([0, 150, 100, 150]);
            Alert.alert('Aviso', 'Ítem no hallado en catálogo local. Admitido como hallazgo W2W.');
            setItemData({
                item_code: code,
                description: 'HALLAZGO (SIN REGISTRO EN MAESTRO)',
                bin_location: 'N/A',
                system_qty: 0,
                in_master: false
            });
            setDescription('HALLAZGO (SIN REGISTRO EN MAESTRO)');
            setBinSys('N/A');
            shouldFocusQty = true;
        } finally {
            setLoadingItem(false);
            if (shouldFocusQty) {
                setTimeout(() => {
                    qtyInputRef.current?.focus();
                }, 100);
            }
        }
    };

    // Handle Hardware & Camera Scan Result
    const handleScanResult = (scannedCode, parsedData) => {
        setScannerOpen(false);
        if (!scannedCode) return;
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

    // Save W2W Physical Count
    const handleSaveCount = async () => {
        const locClean = countedLocation.trim().toUpperCase();
        const codeClean = itemCode.trim().toUpperCase();
        const qtyNum = parseInt(countedQty, 10);

        if (!locClean) {
            Alert.alert('Validación', 'Por favor ingrese la ubicación física contada.');
            locationInputRef.current?.focus();
            return;
        }

        if (!codeClean) {
            Alert.alert('Validación', 'Por favor escanee o ingrese el SKU del producto.');
            itemInputRef.current?.focus();
            return;
        }

        if (isNaN(qtyNum) || qtyNum < 0) {
            Alert.alert('Validación', 'Ingrese una cantidad entera válida (>= 0).');
            qtyInputRef.current?.focus();
            return;
        }

        // Verificar sesión activa antes de guardar
        let currentSessionId = activeSessionId;
        if (!currentSessionId) {
            const active = await fetchActiveSession();
            if (active && (active.id || active.session_id)) {
                currentSessionId = active.id || active.session_id;
            }
        }

        if (!currentSessionId) {
            Alert.alert(
                'Sin Sesión Activa',
                'No tienes una sesión de inventario activa en el servidor. ¿Deseas iniciar una nueva sesión ahora?',
                [
                    { text: 'Cancelar', style: 'cancel' },
                    { text: 'Iniciar Sesión', onPress: () => handleStartSession() }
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
            timestamp: new Date().toISOString()
        };

        try {
            const res = await client.post('/api/w2w/save_count', payload);
            if (res.status === 200 || res.status === 201) {
                Vibration.vibrate([0, 100, 50, 100]);
                
                // Add to recent list
                setRecentCounts(prev => [{
                    id: Date.now(),
                    item_code: codeClean,
                    counted_location: locClean,
                    counted_qty: qtyNum,
                    description: description || 'N/A',
                    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                }, ...prev.slice(0, 9)]);

                // Reset product & quantity while keeping BIN for fast consecutive scanning
                setItemCode('');
                setDescription('');
                setBinSys('');
                setItemData(null);
                setCountedQty('');
                setTimeout(() => itemInputRef.current?.focus(), 150);

                fetchSummary();
                if (stage === 2) fetchRecounts();
            }
        } catch (e) {
            console.error('Error guardando conteo W2W:', e);
            Vibration.vibrate([0, 200, 100, 200]);
            const msg = e.response?.data?.detail || 'No se pudo registrar el conteo W2W.';
            if (msg.includes('sesión') || msg.includes('cerrada') || msg.includes('existe')) {
                fetchActiveSession();
            }
            Alert.alert('Error al Guardar', msg);
        } finally {
            setIsSaving(false);
        }
    };

    // Quick quantity modifier buttons
    const adjustQty = (amount) => {
        const current = parseInt(countedQty || 0, 10);
        const next = Math.max(0, current + amount);
        setCountedQty(String(next));
    };

    // Select Recount Item (Stage 2)
    const selectRecountItem = (item) => {
        if (item.bin_location && item.bin_location !== 'N/A') {
            setCountedLocation(item.bin_location);
        }
        setItemCode(item.item_code);
        handleSearchItem(item.item_code);
        setShowRecountList(false);
    };

    const getStageBadgeInfo = (stg) => {
        switch (stg) {
            case 1:
                return { label: 'ETAPA 1: CONTEO', badgeStyle: styles.badgeStage1, textStyle: styles.badgeTextStage1 };
            case 2:
                return { label: 'ETAPA 2: RECONTEO', badgeStyle: styles.badgeStage2, textStyle: styles.badgeTextStage2 };
            case 3:
                return { label: 'ETAPA 3: CONCILIACIÓN', badgeStyle: styles.badgeStage3, textStyle: styles.badgeTextStage3 };
            case 0:
            default:
                return { label: 'INACTIVO / SIN ETAPA', badgeStyle: styles.badgeStage0, textStyle: styles.badgeTextStage0 };
        }
    };

    const stageInfo = getStageBadgeInfo(stage);

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.container}
        >
            <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
                {/* Header Banner Active Stage */}
                <View style={styles.stageHeader}>
                    <View style={styles.stageTitleRow}>
                        <Icon name="warehouse" size={22} color="#0284c7" />
                        <Text style={styles.stageTitleText}>INVENTARIO W2W</Text>
                        <View style={[styles.badge, stageInfo.badgeStyle]}>
                            <Text style={[styles.badgeText, stageInfo.textStyle]}>
                                {stageInfo.label}
                            </Text>
                        </View>
                    </View>

                    {/* Estado de la Sesión de Conteo */}
                    {stage > 0 && (
                        activeSession ? (
                            <View style={styles.sessionActiveBadgeRow}>
                                <View style={styles.sessionStatusDot} />
                                <Text style={styles.sessionActiveText}>
                                    Sesión #{activeSession.id || activeSession.session_id} activa
                                    {activeSession.user_username ? ` • ${activeSession.user_username}` : ''}
                                </Text>
                            </View>
                        ) : (
                            <View style={styles.sessionWarningRow}>
                                <Icon name="alert-circle-outline" size={18} color="#d97706" />
                                <Text style={styles.sessionWarningText}>Sin sesión de inventario activa</Text>
                                <TouchableOpacity
                                    style={styles.startSessionSmallBtn}
                                    onPress={handleStartSession}
                                    disabled={loadingSession}
                                >
                                    {loadingSession ? (
                                        <ActivityIndicator size="small" color="#fff" />
                                    ) : (
                                        <Text style={styles.startSessionSmallBtnText}>INICIAR SESIÓN</Text>
                                    )}
                                </TouchableOpacity>
                            </View>
                        )
                    )}
                </View>

                {/* Banner de alerta para Reconteos (Etapa 2) */}
                {stage === 2 && (
                    <TouchableOpacity
                        style={styles.recountBanner}
                        onPress={() => setShowRecountList(!showRecountList)}
                    >
                        <Icon name="clipboard-alert-outline" size={22} color="#b45309" />
                        <View style={{ flex: 1, marginLeft: 8 }}>
                            <Text style={styles.recountBannerTitle}>
                                Reconteos Pendientes ({recountItems.length})
                            </Text>
                            <Text style={styles.recountBannerSub}>
                                Toca para ver la lista de SKUs a verificar en Etapa 2
                            </Text>
                        </View>
                        <Icon name={showRecountList ? 'chevron-up' : 'chevron-down'} size={24} color="#b45309" />
                    </TouchableOpacity>
                )}

                {/* Lista Desplegable de Reconteos (Etapa 2) */}
                {stage === 2 && showRecountList && (
                    <View style={styles.recountListContainer}>
                        {loadingRecounts ? (
                            <ActivityIndicator size="small" color="#b45309" style={{ padding: 12 }} />
                        ) : recountItems.length === 0 ? (
                            <Text style={styles.emptyRecountText}>No hay reconteos pendientes en su zona.</Text>
                        ) : (
                            recountItems.slice(0, 15).map((r, idx) => (
                                <TouchableOpacity
                                    key={idx}
                                    style={styles.recountRow}
                                    onPress={() => selectRecountItem(r)}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.recountSku}>{r.item_code}</Text>
                                        <Text style={styles.recountDesc} numberOfLines={1}>{r.description}</Text>
                                    </View>
                                    <View style={styles.recountBinBadge}>
                                        <Text style={styles.recountBinText}>{r.bin_location || 'N/A'}</Text>
                                    </View>
                                </TouchableOpacity>
                            ))
                        )}
                    </View>
                )}

                {/* Si no hay etapa activa (stage === 0), mostramos la pantalla de bloqueo */}
                {stage === 0 ? (
                    <View style={styles.inactiveCard}>
                        <View style={styles.inactiveIconCircle}>
                            <Icon name="warehouse-off" size={48} color="#64748b" />
                        </View>
                        <Text style={styles.inactiveTitle}>Sin Inventario W2W Activo</Text>
                        <Text style={styles.inactiveDesc}>
                            Actualmente no hay ninguna etapa de inventario Wall-to-Wall iniciada desde el servidor. 
                            El administrador debe activar la Etapa 1 en la plataforma web para habilitar el conteo físico.
                        </Text>
                        <View style={styles.inactiveActions}>
                            <TouchableOpacity style={styles.verifyBtn} onPress={fetchSummary} disabled={loadingSummary}>
                                {loadingSummary ? (
                                    <ActivityIndicator size="small" color="#0284c7" />
                                ) : (
                                    <>
                                        <Icon name="refresh" size={18} color="#0284c7" />
                                        <Text style={styles.verifyBtnText}>VERIFICAR SERVIDOR</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                            {navigation && (
                                <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
                                    <Icon name="arrow-left" size={18} color="#64748b" />
                                    <Text style={styles.backBtnText}>VOLVER AL DASHBOARD</Text>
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
                        <Text style={styles.label}>1. UBICACIÓN FÍSICA (BIN) *</Text>
                        <View style={styles.inputRow}>
                            <TextInput
                                ref={locationInputRef}
                                style={styles.inputBin}
                                value={countedLocation}
                                onChangeText={(val) => setCountedLocation(val.toUpperCase())}
                                placeholder=""
                                autoCapitalize="characters"
                                onSubmitEditing={() => itemInputRef.current?.focus()}
                            />
                            <TouchableOpacity
                                style={styles.scanBtn}
                                onPress={() => { setScanTarget('location'); setScannerOpen(true); }}
                            >
                                <Icon name="barcode-scan" size={22} color="#fff" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* 2. Código de Producto (SKU / EAN) */}
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>2. CÓDIGO PRODUCTO (SKU / EAN) *</Text>
                        <View style={styles.inputRow}>
                            <TextInput
                                ref={itemInputRef}
                                style={styles.inputSku}
                                value={itemCode}
                                onChangeText={(val) => setItemCode(val.toUpperCase())}
                                placeholder="Escanee o ingrese SKU"
                                autoCapitalize="characters"
                                onSubmitEditing={() => handleSearchItem()}
                            />
                            <TouchableOpacity
                                style={styles.searchBtn}
                                onPress={() => handleSearchItem()}
                                disabled={loadingItem}
                            >
                                {loadingItem ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Icon name="magnify" size={22} color="#fff" />
                                )}
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.scanBtn}
                                onPress={() => { setScanTarget('item'); setScannerOpen(true); }}
                            >
                                <Icon name="camera" size={22} color="#fff" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* Ficha de Información del Ítem */}
                    {itemData && (
                        <View style={styles.itemInfoCard}>
                            <View style={styles.itemInfoRow}>
                                <Text style={styles.itemInfoCode}>{itemData.item_code}</Text>
                                <View style={[styles.itemTag, itemData.in_master !== false ? styles.tagMaster : styles.tagFound]}>
                                    <Text style={styles.tagText}>
                                        {itemData.in_master !== false ? 'CATALOGADO' : 'HALLAZGO'}
                                    </Text>
                                </View>
                            </View>
                            <Text style={styles.itemInfoDesc} numberOfLines={2}>{description}</Text>
                            <View style={styles.itemMetaRow}>
                                <Text style={styles.itemMetaText}>BIN Sistema: <Text style={styles.metaBold}>{binSys}</Text></Text>
                            </View>
                        </View>
                    )}

                    {/* 3. Cantidad Contada */}
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>3. CANTIDAD FÍSICA CONTADA *</Text>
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
                                onSubmitEditing={handleSaveCount}
                            />
                        </View>
                    </View>

                    {/* Botón de Enviar Conteo W2W */}
                    <TouchableOpacity
                        style={[styles.saveButton, isSaving && styles.saveButtonDisabled]}
                        onPress={handleSaveCount}
                        disabled={isSaving}
                    >
                        {isSaving ? (
                            <ActivityIndicator size="small" color="#fff" />
                        ) : (
                            <>
                                <Icon name="check-circle-outline" size={22} color="#fff" />
                                <Text style={styles.saveButtonText}>REGISTRAR CONTEO W2W</Text>
                            </>
                        )}
                    </TouchableOpacity>
                </View>

                {/* Historial Reciente de la Sesión Móvil */}
                {recentCounts.length > 0 && (
                    <View style={styles.historyCard}>
                        <Text style={styles.historyTitle}>Últimos Registros Guardados ({recentCounts.length})</Text>
                        {recentCounts.map((c) => (
                            <View key={c.id} style={styles.historyRow}>
                                <View style={{ flex: 1 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                        <Text style={styles.historySku}>{c.item_code}</Text>
                                        <View style={styles.historyLocationBadge}>
                                            <Text style={styles.historyLocationText}>{c.counted_location}</Text>
                                        </View>
                                    </View>
                                    <Text style={styles.historyDesc} numberOfLines={1}>{c.description}</Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                    <Text style={styles.historyQty}>{c.counted_qty} uds</Text>
                                    <Text style={styles.historyTime}>{c.time}</Text>
                                </View>
                            </View>
                        ))}
                    </View>
                )}
                    </>
                )}
            </ScrollView>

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
        backgroundColor: '#f8fafc',
    },
    scrollContent: {
        padding: 14,
        paddingBottom: 30,
    },
    inactiveCard: {
        backgroundColor: '#ffffff',
        borderRadius: 16,
        padding: 24,
        marginTop: 10,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#e2e8f0',
        elevation: 2,
    },
    inactiveIconCircle: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: '#f1f5f9',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 16,
    },
    inactiveTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#1e293b',
        marginBottom: 8,
        textAlign: 'center',
    },
    inactiveDesc: {
        fontSize: 13,
        color: '#64748b',
        textAlign: 'center',
        lineHeight: 20,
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
        backgroundColor: '#f0f9ff',
        paddingVertical: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#bae6fd',
    },
    verifyBtnText: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#0284c7',
    },
    backBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: '#f8fafc',
        paddingVertical: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#e2e8f0',
    },
    backBtnText: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#64748b',
    },
    stageHeader: {
        backgroundColor: '#ffffff',
        borderRadius: 12,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        elevation: 2,
    },
    stageTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 10,
    },
    stageTitleText: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#0f172a',
        letterSpacing: 0.3,
        flex: 1,
        marginLeft: 6,
    },
    badge: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    badgeStage0: { backgroundColor: '#f1f5f9' },
    badgeStage1: { backgroundColor: '#e0f2fe' },
    badgeStage2: { backgroundColor: '#fef3c7' },
    badgeStage3: { backgroundColor: '#dcfce7' },
    badgeText: { fontSize: 10, fontWeight: 'bold' },
    badgeTextStage0: { color: '#64748b' },
    badgeTextStage1: { color: '#0369a1' },
    badgeTextStage2: { color: '#b45309' },
    badgeTextStage3: { color: '#15803d' },
    recountBanner: {
        backgroundColor: '#fffbeb',
        borderWidth: 1,
        borderColor: '#fde68a',
        borderRadius: 10,
        padding: 12,
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
    },
    recountBannerTitle: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#92400e',
    },
    recountBannerSub: {
        fontSize: 11,
        color: '#b45309',
    },
    recountListContainer: {
        backgroundColor: '#ffffff',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#fde68a',
        padding: 8,
        marginBottom: 12,
    },
    emptyRecountText: {
        fontSize: 12,
        color: '#78350f',
        textAlign: 'center',
        padding: 10,
    },
    recountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderBottomWidth: 1,
        borderBottomColor: '#fef3c7',
    },
    recountSku: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#0f172a',
    },
    recountDesc: {
        fontSize: 11,
        color: '#64748b',
    },
    recountBinBadge: {
        backgroundColor: '#fef3c7',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
    },
    recountBinText: {
        fontSize: 11,
        fontWeight: 'bold',
        color: '#92400e',
    },
    card: {
        backgroundColor: '#ffffff',
        borderRadius: 12,
        padding: 16,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        elevation: 2,
    },
    inputGroup: {
        marginBottom: 14,
    },
    label: {
        fontSize: 11,
        fontWeight: 'bold',
        color: '#475569',
        marginBottom: 6,
        letterSpacing: 0.3,
    },
    inputRow: {
        flexDirection: 'row',
        gap: 8,
    },
    inputBin: {
        flex: 1,
        backgroundColor: '#f8fafc',
        borderWidth: 1.5,
        borderColor: '#cbd5e1',
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 15,
        fontWeight: 'bold',
        color: '#0f172a',
    },
    inputSku: {
        flex: 1,
        backgroundColor: '#f8fafc',
        borderWidth: 1.5,
        borderColor: '#cbd5e1',
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 15,
        fontWeight: 'bold',
        color: '#0f172a',
    },
    scanBtn: {
        backgroundColor: '#1e293b',
        paddingHorizontal: 14,
        justifyContent: 'center',
        alignItems: 'center',
        borderRadius: 8,
    },
    searchBtn: {
        backgroundColor: '#0284c7',
        paddingHorizontal: 14,
        justifyContent: 'center',
        alignItems: 'center',
        borderRadius: 8,
    },
    itemInfoCard: {
        backgroundColor: '#f0f9ff',
        borderWidth: 1,
        borderColor: '#bae6fd',
        borderRadius: 8,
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
        fontWeight: 'bold',
        color: '#0369a1',
    },
    itemTag: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
    },
    tagMaster: { backgroundColor: '#dcfce7' },
    tagFound: { backgroundColor: '#fef3c7' },
    tagText: {
        fontSize: 9,
        fontWeight: 'bold',
        color: '#15803d',
    },
    itemInfoDesc: {
        fontSize: 12,
        color: '#334155',
        fontWeight: '500',
        marginBottom: 6,
    },
    itemMetaRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        borderTopWidth: 1,
        borderTopColor: '#e0f2fe',
        paddingTop: 6,
    },
    itemMetaText: {
        fontSize: 11,
        color: '#0369a1',
    },
    metaBold: {
        fontWeight: 'bold',
    },
    qtyContainer: {
        gap: 10,
    },
    inputQty: {
        backgroundColor: '#f8fafc',
        borderWidth: 2,
        borderColor: '#0284c7',
        borderRadius: 8,
        paddingHorizontal: 16,
        paddingVertical: 10,
        fontSize: 22,
        fontWeight: 'bold',
        color: '#0f172a',
        textAlign: 'center',
    },
    quickQtyRow: {
        flexDirection: 'row',
        gap: 8,
    },
    quickQtyBtn: {
        flex: 1,
        backgroundColor: '#f1f5f9',
        borderWidth: 1,
        borderColor: '#cbd5e1',
        paddingVertical: 8,
        borderRadius: 6,
        alignItems: 'center',
    },
    quickQtyText: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#334155',
    },
    saveButton: {
        backgroundColor: '#0284c7',
        paddingVertical: 14,
        borderRadius: 10,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 8,
        marginTop: 6,
        elevation: 2,
    },
    saveButtonDisabled: {
        backgroundColor: '#94a3b8',
    },
    saveButtonText: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#ffffff',
        letterSpacing: 0.5,
    },
    historyCard: {
        backgroundColor: '#ffffff',
        borderRadius: 12,
        padding: 14,
        marginTop: 14,
        borderWidth: 1,
        borderColor: '#e2e8f0',
    },
    historyTitle: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#475569',
        marginBottom: 10,
        textTransform: 'uppercase',
    },
    historyRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f5f9',
    },
    historySku: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#0f172a',
    },
    historyLocationBadge: {
        backgroundColor: '#e0f2fe',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
    },
    historyLocationText: {
        fontSize: 10,
        fontWeight: 'bold',
        color: '#0369a1',
    },
    historyDesc: {
        fontSize: 11,
        color: '#64748b',
        marginTop: 2,
    },
    historyQty: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#0284c7',
    },
    historyTime: {
        fontSize: 10,
        color: '#94a3b8',
    },
    sessionActiveBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ecfdf5',
        borderWidth: 1,
        borderColor: '#a7f3d0',
        borderRadius: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        marginTop: 8,
        alignSelf: 'flex-start',
    },
    sessionStatusDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#10b981',
        marginRight: 6,
    },
    sessionActiveText: {
        fontSize: 12,
        fontWeight: '600',
        color: '#065f46',
    },
    sessionWarningRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#fffbeb',
        borderWidth: 1,
        borderColor: '#fde68a',
        borderRadius: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        marginTop: 8,
        justifyContent: 'space-between',
    },
    sessionWarningText: {
        fontSize: 12,
        fontWeight: '600',
        color: '#92400e',
        marginLeft: 4,
        flex: 1,
    },
    startSessionSmallBtn: {
        backgroundColor: '#0284c7',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 5,
        marginLeft: 8,
    },
    startSessionSmallBtnText: {
        fontSize: 11,
        fontWeight: 'bold',
        color: '#ffffff',
    },
});

export default W2WCount;
