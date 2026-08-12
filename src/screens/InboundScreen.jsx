import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    FlatList,
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    Vibration
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import client from '../api/client';
import ScannerModal from '../components/ScannerModal';
import useDataWedge from '../hooks/useDataWedge';
import { parseBarcode } from '../utils/barcodeParser';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

// Custom QR Icon component
const QrIcon = ({ size = 20, color = '#fff' }) => (
    <View style={{ width: size, height: size }}>
        <View style={{ position: 'absolute', top: 0, left: 0, width: size * 0.35, height: size * 0.35, borderWidth: 2, borderColor: color }} />
        <View style={{ position: 'absolute', top: 0, right: 0, width: size * 0.35, height: size * 0.35, borderWidth: 2, borderColor: color }} />
        <View style={{ position: 'absolute', bottom: 0, left: 0, width: size * 0.35, height: size * 0.35, borderWidth: 2, borderColor: color }} />
        <View style={{ position: 'absolute', top: size * 0.4, left: size * 0.4, width: size * 0.2, height: size * 0.2, backgroundColor: color }} />
        <View style={{ position: 'absolute', bottom: 0, right: 0, width: size * 0.25, height: size * 0.25, borderWidth: 1.5, borderColor: color }} />
    </View>
);

const InboundScreen = ({ navigation }) => {
    // Form State
    const [importRef, setImportRef] = useState('');
    const [waybill, setWaybill] = useState('');
    const [itemCode, setItemCode] = useState('');
    const [quantity, setQuantity] = useState('');
    const [relocatedBin, setRelocatedBin] = useState('');

    // Data State
    const [itemData, setItemData] = useState(null);
    const [logs, setLogs] = useState([]);
    const [allLogs, setAllLogs] = useState([]); // Cache de todos los logs para lazy load local
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [editId, setEditId] = useState(null);

    // UI & Pagination State
    const [scannerOpen, setScannerOpen] = useState(false);
    const [logsExpanded, setLogsExpanded] = useState(false);
    const [logsLoading, setLogsLoading] = useState(false);
    const [offset, setOffset] = useState(0);
    const [hasMore, setHasMore] = useState(true);

    const LIMIT = 20;

    // Integración de escaneo por hardware (Zebra)
    useDataWedge(handleScan);

    const importRefInputRef = useRef(null);
    const waybillRef = useRef(null);
    const quantityRef = useRef(null);
    const itemCodeRef = useRef(null);

    useEffect(() => {
        loadLogs(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // Solo al montar

    const loadLogs = useCallback(async (reset = false) => {
        if (logsLoading || (!hasMore && !reset)) return;

        setLogsLoading(true);
        try {
            let dataToUse = allLogs;
            let currentOffset = reset ? 0 : offset;

            // Si es reset o no tenemos datos, consultamos al servidor
            if (reset || allLogs.length === 0) {
                const res = await client.get('/api/get_logs');
                dataToUse = Array.isArray(res.data) ? res.data : [];
                setAllLogs(dataToUse);
                currentOffset = 0;
            }

            // Lazy load local: tomamos solo el siguiente bloque
            const nextBatch = dataToUse.slice(currentOffset, currentOffset + LIMIT);
            
            if (reset) {
                setLogs(nextBatch);
                setOffset(LIMIT);
                setHasMore(dataToUse.length > LIMIT);
            } else {
                setLogs(prev => [...prev, ...nextBatch]);
                setOffset(prev => prev + LIMIT);
                setHasMore(dataToUse.length > (currentOffset + LIMIT));
            }
        } catch (e) {
            console.error('Error loading logs', e);
        } finally {
            setLogsLoading(false);
        }
    }, [allLogs, hasMore, logsLoading, offset]);

    const handleLookupReference = async (type, value) => {
        if (!value || editId) return;
        try {
            const params = type === 'waybill' ? `waybill=${encodeURIComponent(value)}` : `import_ref=${encodeURIComponent(value)}`;
            const res = await client.get(`/api/inbound/lookup_reference?${params}`);
            const data = res.data;
            if (type === 'waybill') {
                if (data.import_ref) setImportRef(data.import_ref);
                if (data.waybill && !waybill) setWaybill(data.waybill);
            } else {
                if (data.waybill) setWaybill(data.waybill);
                if (data.import_ref && !importRef) setImportRef(data.import_ref);
            }
        } catch (e) {
            console.error('Error lookup', e);
        }
    };

    const toggleLogs = () => {
        const nextState = !logsExpanded;
        setLogsExpanded(nextState);
        if (nextState && logs.length === 0) {
            loadLogs(true);
        }
    };

    const findItem = useCallback(async (code = itemCode) => {
        if (!code || !importRef) {
            Vibration.vibrate([0, 100, 50, 100]);
            Alert.alert('Faltan Datos', 'Ingrese Import Reference e Item Code');
            return;
        }

        setLoading(true);
        try {
            const res = await client.get(`/api/find_item/${encodeURIComponent(code)}/${encodeURIComponent(importRef)}`);
            const data = res.data;

            if (data.error) {
                Vibration.vibrate([0, 200, 100, 200]);
                Alert.alert('Error', data.error);
                setItemData(null);
            } else {
                Vibration.vibrate(100);
                setItemData(data);
                if (!editId) setQuantity('');
                setTimeout(() => quantityRef.current?.focus(), 300);
            }
        } catch (e) {
            Vibration.vibrate([0, 200, 100, 200]);
            Alert.alert('✗ Error', 'Ítem no encontrado en esta referencia.');
            setItemData(null);
        } finally {
            setLoading(false);
        }
    }, [itemCode, importRef, editId]);

    const handleScan = useCallback((code) => {
        setScannerOpen(false);
        const parsed = parseBarcode(code);
        const upperCode = (parsed?.itemCode || code).trim().toUpperCase();
        setItemCode(upperCode);
        if (importRef) {
            findItem(upperCode);
        }
    }, [importRef, findItem]);

    const handleSaveLog = async () => {
        if (!itemData) return;
        if (!quantity || parseInt(quantity) < 1) {
            Alert.alert('Error', 'Ingrese una cantidad válida');
            return;
        }

        setSaving(true);
        try {
            if (editId) {
                await client.put(`/api/update_log/${editId}`, {
                    waybill: waybill.toUpperCase(),
                    qtyReceived: parseInt(quantity),
                    relocatedBin: relocatedBin.toUpperCase()
                });
            } else {
                await client.post('/api/add_log', {
                    importReference: importRef.toUpperCase(),
                    waybill: waybill.toUpperCase(),
                    itemCode: itemData.itemCode,
                    quantity: parseInt(quantity),
                    relocatedBin: relocatedBin.toUpperCase()
                });
            }
            Vibration.vibrate(100);
            loadLogs(true);
            resetForm();
            Alert.alert('Éxito', editId ? 'Registro actualizado' : 'Registro añadido');
        } catch (e) {
            Vibration.vibrate([0, 200, 100, 200]);
            Alert.alert('Error', 'No se pudo guardar el registro');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = (id) => {
        Alert.alert('Confirmar', '¿Eliminar registro?', [
            { text: 'Cancelar', style: 'cancel' },
            {
                text: 'Eliminar',
                style: 'destructive',
                onPress: async () => {
                    try {
                        await client.delete(`/api/delete_log/${id}`);
                        Vibration.vibrate(50);
                        loadLogs(true);
                    } catch (e) {
                        Alert.alert('Error', 'No se pudo eliminar');
                    }
                }
            }
        ]);
    };

    const startEdit = async (log) => {
        setEditId(log.id);
        setImportRef(log.importReference);
        setWaybill(log.waybill);
        setItemCode(log.itemCode);
        setQuantity(String(log.qtyReceived));
        setRelocatedBin(log.relocatedBin || '');
        
        try {
            const res = await client.get(`/api/find_item/${encodeURIComponent(log.itemCode)}/${encodeURIComponent(log.importReference)}`);
            setItemData(res.data);
            Vibration.vibrate(50);
        } catch (e) {}
    };

    const resetForm = () => {
        setEditId(null);
        setItemCode('');
        setQuantity('');
        setRelocatedBin('');
        setItemData(null);
    };

    const diff = itemData ? (parseInt(quantity || 0) - (itemData.defaultQtyGrn || 0)) : 0;

    const renderLog = ({ item }) => {
        const logDiff = item.difference || 0;
        return (
            <View style={styles.logCard}>
                <View style={styles.logHeader}>
                    <View style={styles.logInfo}>
                        <Text style={styles.logItemCode}>{item.itemCode}</Text>
                        <Text style={styles.logDescription} numberOfLines={1}>{item.itemDescription}</Text>
                    </View>
                    <View style={styles.logActions}>
                        <TouchableOpacity onPress={() => startEdit(item)} style={styles.actionButton}>
                            <Icon name="pencil" size={20} color="#0854a0" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => handleDelete(item.id)} style={styles.actionButton}>
                            <Icon name="delete" size={20} color="#b91c1c" />
                        </TouchableOpacity>
                    </View>
                </View>
                <View style={styles.logDetails}>
                    <View style={[styles.logDetail, { flex: 1.2 }]}>
                        <Text style={styles.logLabel}>REF</Text>
                        <Text style={styles.logValue} numberOfLines={1} ellipsizeMode="tail">{item.importReference || '-'}</Text>
                    </View>
                    <View style={[styles.logDetail, { flex: 1.2 }]}>
                        <Text style={styles.logLabel}>WB</Text>
                        <Text style={styles.logValue} numberOfLines={1} ellipsizeMode="tail">{item.waybill || '-'}</Text>
                    </View>
                    <View style={[styles.logDetail, { flex: 1.2 }]}>
                        <Text style={styles.logLabel}>BIN</Text>
                        <Text style={styles.logValue} numberOfLines={1} ellipsizeMode="tail">{item.relocatedBin || item.binLocation || '-'}</Text>
                    </View>
                    <View style={[styles.logDetail, { flex: 0.8, alignItems: 'center' }]}>
                        <Text style={styles.logLabel}>QTY</Text>
                        <Text style={styles.logValueBold}>{item.qtyReceived}</Text>
                    </View>
                    <View style={[styles.logDetail, { flex: 0.8, alignItems: 'flex-end' }]}>
                        <Text style={styles.logLabel}>DIF</Text>
                        <Text style={[styles.logValueBold, logDiff < 0 && styles.diffNegative, logDiff > 0 && styles.diffPositive]}>
                            {logDiff > 0 ? `+${logDiff}` : logDiff}
                        </Text>
                    </View>
                </View>
            </View>
        );
    };

    return (
        <SafeAreaView style={styles.container} edges={['right', 'bottom', 'left']}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>

                {/* Formulario Fijo */}
                <View style={styles.formCard}>
                    <View style={styles.row}>
                        <View style={[styles.inputGroup, { flex: 1 }]}>
                            <Text style={styles.inputLabel}>Import Reference</Text>
                            <TextInput
                                ref={importRefInputRef}
                                style={[styles.input, editId && styles.inputDisabled, styles.monoText]}
                                value={importRef}
                                onChangeText={t => setImportRef(t.toUpperCase())}
                                onBlur={() => handleLookupReference('import_ref', importRef)}
                                onSubmitEditing={() => {
                                    handleLookupReference('import_ref', importRef);
                                    waybillRef.current?.focus();
                                }}
                                returnKeyType="next"
                                placeholder=""
                                editable={!editId}
                                keyboardType="numeric"
                                blurOnSubmit={false}
                            />
                        </View>
                        <View style={[styles.inputGroup, { flex: 1 }]}>
                            <Text style={styles.inputLabel}>Waybill</Text>
                            <TextInput
                                ref={waybillRef}
                                style={[styles.input, styles.monoText]}
                                value={waybill}
                                onChangeText={t => setWaybill(t.toUpperCase())}
                                onBlur={() => handleLookupReference('waybill', waybill)}
                                onSubmitEditing={() => {
                                    handleLookupReference('waybill', waybill);
                                    itemCodeRef.current?.focus();
                                }}
                                returnKeyType="next"
                                placeholder=""
                                blurOnSubmit={false}
                                keyboardType="default"
                                autoCapitalize="characters"
                            />
                        </View>
                    </View>

                    <View style={styles.inputGroup}>
                        <Text style={styles.inputLabel}>Item Code</Text>
                        <View style={styles.row}>
                            <TextInput
                                ref={itemCodeRef}
                                style={[styles.input, { flex: 1 }, editId && styles.inputDisabled, styles.monoText]}
                                value={itemCode}
                                onChangeText={t => setItemCode(t.toUpperCase())}
                                placeholder=""
                                editable={!editId}
                                onSubmitEditing={() => findItem()}
                                blurOnSubmit={false}
                                keyboardType="default"
                                autoCapitalize="characters"
                            />
                            {!editId && (
                                <>
                                    <TouchableOpacity style={styles.iconButton} onPress={() => setScannerOpen(true)}>
                                        <QrIcon size={28} color="#fff" />
                                    </TouchableOpacity>
                                    <TouchableOpacity style={[styles.iconButton, styles.searchButton]} onPress={() => findItem()} disabled={loading}>
                                        {loading ? <ActivityIndicator color="#fff" size="small" /> : <Icon name="magnify" size={28} color="#fff" />}
                                    </TouchableOpacity>
                                </>
                            )}
                        </View>
                    </View>

                    {itemData && (
                        <View style={styles.itemDetailsCompact}>
                            <Text style={styles.itemDescriptionSmall} numberOfLines={1}>{itemData.description}</Text>
                            
                            {/* Fila 1: Información Técnica */}
                            <View style={styles.rowTight}>
                                <View style={styles.detailBoxSmall}><Text style={styles.detailLabelTiny}>ABC</Text><Text style={styles.detailValueSmall}>{itemData.itemType || '-'}</Text></View>
                                <View style={styles.detailBoxSmall}><Text style={styles.detailLabelTiny}>UBICACIÓN</Text><Text style={[styles.detailValueSmall, styles.monoText]}>{itemData.binLocation || '-'}</Text></View>
                            </View>

                            {/* Fila 2: Alertas y Sugerencias (Solo si existen) */}
                            {(itemData.xdockTotal > 0 || itemData.suggestedBin) && (
                                <View style={[styles.rowTight, { marginTop: 6 }]}>
                                    {itemData.xdockTotal > 0 && (
                                        <View style={[styles.xdockBadge, itemData.xdockPending > 0 && styles.xdockBadgePending]}>
                                            <Icon 
                                                name={itemData.xdockPending > 0 ? "truck-fast" : "truck-check"} 
                                                size={16} 
                                                color={itemData.xdockPending > 0 ? "#b91c1c" : "#15803d"} 
                                            />
                                            <Text style={[styles.xdockTextTiny, itemData.xdockPending > 0 && styles.xdockTextPendingTiny]}>
                                                XDOCK: {itemData.xdockPending}/{itemData.xdockTotal}
                                            </Text>
                                        </View>
                                    )}

                                    {itemData.suggestedBin && (
                                        <TouchableOpacity 
                                            style={[
                                                styles.suggestionBadge,
                                                itemData.is_ai_prediction && styles.suggestionBadgeAI
                                            ]}
                                            onPress={() => {
                                                setRelocatedBin(itemData.suggestedBin);
                                                Vibration.vibrate(50);
                                            }}
                                        >
                                            <Icon 
                                                name={itemData.is_ai_prediction ? "robot" : "auto-fix"} 
                                                size={16} 
                                                color={itemData.is_ai_prediction ? "#1d4ed8" : "#15803d"} 
                                            />
                                            <Text style={[
                                                styles.suggestionBadgeText,
                                                itemData.is_ai_prediction && styles.suggestionBadgeTextAI
                                            ]}>
                                                {itemData.is_ai_prediction ? 'IA' : 'SLOT'}: {itemData.suggestedBin}
                                            </Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            )}
                        </View>
                    )}

                    <View style={styles.row}>
                        <View style={[styles.inputGroup, { flex: 1 }]}>
                            <Text style={styles.inputLabel}>Qty Received</Text>
                            <TextInput ref={quantityRef} style={styles.input} value={quantity} onChangeText={setQuantity} keyboardType="numeric" placeholder="0" blurOnSubmit={false} />
                        </View>
                        <View style={[styles.inputGroup, { flex: 1 }]}>
                            <Text style={styles.inputLabel}>Relocate Bin (Opc.)</Text>
                            <TextInput style={[styles.input, styles.monoText]} value={relocatedBin} onChangeText={t => setRelocatedBin(t.toUpperCase())} placeholder="" blurOnSubmit={false} />
                        </View>
                    </View>

                    <View style={styles.row}>
                        <TouchableOpacity style={[styles.saveButton, !itemData && styles.buttonDisabled]} onPress={handleSaveLog} disabled={saving || !itemData}>
                            {saving ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.saveButtonText}>{editId ? 'Guardar Cambios' : 'Añadir Registro'}</Text>}
                        </TouchableOpacity>
                        {editId && <TouchableOpacity style={styles.cancelButton} onPress={resetForm}><Text style={styles.cancelButtonText}>Cancelar</Text></TouchableOpacity>}
                    </View>

                    <View style={styles.divider} />
                    
                    <TouchableOpacity style={styles.logsToggle} onPress={toggleLogs}>
                        <View style={styles.rowCentered}>
                            <Icon name={logsExpanded ? "chevron-down" : "chevron-right"} size={24} color="#333" />
                            <Text style={styles.logsSectionTitle}>Últimos Registros {logs.length > 0 ? `(${logs.length})` : ''}</Text>
                        </View>
                        {logsExpanded && (
                            <TouchableOpacity onPress={() => loadLogs(true)}>
                                <Icon name="refresh" size={20} color="#0854a0" />
                            </TouchableOpacity>
                        )}
                    </TouchableOpacity>
                </View>

                {/* Lista de Registros con scroll independiente */}
                <FlatList
                    data={logsExpanded ? logs : []}
                    renderItem={renderLog}
                    keyExtractor={(item, index) => item?.id?.toString() || index.toString()}
                    onEndReached={() => logsExpanded && hasMore && loadLogs()}
                    onEndReachedThreshold={0.5}
                    ListFooterComponent={logsLoading && logsExpanded ? <ActivityIndicator style={{ margin: 20 }} color="#0854a0" /> : null}
                    contentContainerStyle={styles.listContent}
                    keyboardShouldPersistTaps="handled"
                    style={styles.flex} // Asegura que la lista ocupe el espacio restante y permita scroll
                />
            </KeyboardAvoidingView>
            <ScannerModal visible={scannerOpen} onScan={handleScan} onClose={() => setScannerOpen(false)} />
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f8f9fa' },
    flex: { flex: 1 },
    header: { 
        paddingHorizontal: 16, 
        paddingVertical: 4, 
        backgroundColor: '#fff', 
        borderBottomWidth: 1, 
        borderBottomColor: '#eee',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between'
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    backButton: { 
        paddingVertical: 8, 
        paddingRight: 12,
    },
    backText: { color: '#0854a0', fontSize: 14, fontWeight: '600' },
    title: { fontSize: 18, fontWeight: 'bold', color: '#2c3e50' },
    listContent: { paddingBottom: 40 },
    formCard: { backgroundColor: '#fff', margin: 8, padding: 12, borderRadius: 12, elevation: 3 },
    row: { flexDirection: 'row', gap: 10, marginBottom: 8 },
    rowCentered: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    inputGroup: { marginBottom: 8 },
    inputLabel: { fontSize: 11, fontWeight: '600', color: '#666', marginBottom: 4 },
    input: { height: 45, backgroundColor: '#f5f5f5', borderWidth: 1, borderColor: '#ddd', borderRadius: 8, paddingHorizontal: 10, fontSize: 18, color: '#000' },
    inputDisabled: { backgroundColor: '#e9ecef', color: '#6c757d' },
    monoText: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
    iconButton: { backgroundColor: '#354a5f', width: 45, height: 45, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
    searchButton: { backgroundColor: '#0854a0' },
    itemDetailsCompact: {
        backgroundColor: '#f1f5f9',
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 10,
        marginBottom: 12,
        borderWidth: 1.5,
        borderColor: '#cbd5e1',
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    rowItemInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    rowTight: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
        marginTop: 8,
    },
    rowCenteredTight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    itemDescriptionSmall: {
        fontSize: 16,
        fontWeight: '800',
        color: '#0f172a',
        flexShrink: 1,
        lineHeight: 20,
    },
    detailBoxSmall: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#fff',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: '#e2e8f0',
    },
    detailLabelTiny: {
        fontSize: 9,
        fontWeight: 'bold',
        color: '#64748b',
        textTransform: 'uppercase',
        letterSpacing: 0.3,
    },
    detailValueSmall: {
        fontSize: 13,
        fontWeight: '700',
        color: '#1e293b',
    },
    xdockBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#fef2f2',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        gap: 6,
        borderWidth: 1,
        borderColor: '#fecaca',
    },
    xdockBadgePending: {
        backgroundColor: '#fff1f2',
        borderColor: '#fda4af',
    },
    xdockTextTiny: {
        fontSize: 11,
        fontWeight: 'bold',
        color: '#b91c1c',
    },
    xdockTextPendingTiny: {
        color: '#9f1239',
    },
    suggestionBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#f0fdf4',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        gap: 6,
        borderWidth: 1,
        borderColor: '#bbf7d0',
    },
    suggestionBadgeAI: {
        backgroundColor: '#eff6ff',
        borderColor: '#bfdbfe',
    },
    suggestionBadgeText: {
        fontSize: 11,
        fontWeight: 'bold',
        color: '#15803d',
    },
    suggestionBadgeTextAI: {
        color: '#1d4ed8',
    },
    suggestionBox: {
        backgroundColor: '#f0fdf4',
        padding: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: '#bbf7d0',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 90,
    },
    suggestionBoxAI: {
        backgroundColor: '#eff6ff',
        borderColor: '#bfdbfe',
    },
    suggestionLabel: { fontSize: 9, fontWeight: 'bold', color: '#16a34a', textTransform: 'uppercase', marginBottom: 2 },
    suggestionLabelAI: { color: '#1d4ed8' },
    suggestionValue: { fontSize: 15, fontWeight: 'bold', color: '#111' },
    suggestionHint: { fontSize: 7, color: '#666', marginTop: 2, fontStyle: 'italic' },
    detailBox: { flex: 1 },
    detailLabel: { fontSize: 10, color: '#666', textTransform: 'uppercase' },
    detailValue: { fontSize: 14, fontWeight: '600', color: '#333' },
    summaryBox: { flexDirection: 'row', backgroundColor: '#f8f9fa', padding: 12, borderRadius: 8, marginBottom: 16, borderWidth: 1, borderColor: '#e0e0e0' },
    summaryItem: { flex: 1, alignItems: 'center' },
    summaryLabel: { fontSize: 10, color: '#666', textTransform: 'uppercase', marginBottom: 4 },
    summaryValue: { fontSize: 20, fontWeight: 'bold', color: '#333' },
    summaryValueBold: { fontWeight: 'bold' },
    diffNegative: { color: '#dc2626' },
    diffPositive: { color: '#2563eb' },
    saveButton: { flex: 1, backgroundColor: '#16a34a', padding: 18, borderRadius: 8, alignItems: 'center' },
    buttonDisabled: { backgroundColor: '#9ca3af' },
    saveButtonText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
    cancelButton: { backgroundColor: '#f0f0f0', padding: 18, borderRadius: 8, alignItems: 'center', paddingHorizontal: 24, marginLeft: 8 },
    cancelButtonText: { color: '#666', fontSize: 16, fontWeight: '600' },
    divider: { height: 1, backgroundColor: '#eee', marginVertical: 16 },
    logsToggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
    logsSectionTitle: { fontSize: 16, fontWeight: 'bold', color: '#333' },
    logCard: { backgroundColor: '#fff', borderRadius: 10, padding: 14, marginHorizontal: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e0e0e0', elevation: 1 },
    logHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 },
    logItemCode: { fontSize: 14, fontWeight: 'bold', color: '#0854a0', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
    logDescription: { fontSize: 11, color: '#666' },
    logActions: { flexDirection: 'row', gap: 12 },
    actionButton: { padding: 8, backgroundColor: '#f8fafc', borderRadius: 6, borderWidth: 1, borderColor: '#e2e8f0' },
    logDetails: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, gap: 4 },
    logDetail: { minWidth: 35 },
    logLabel: { fontSize: 9, color: '#888' },
    logValue: { fontSize: 12, color: '#333', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
    logValueBold: { fontSize: 12, fontWeight: 'bold', color: '#333' },
});

export default InboundScreen;
