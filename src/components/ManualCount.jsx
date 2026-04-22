import React, { useState, useRef, useCallback, useEffect } from 'react';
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

const ManualCount = () => {
    const [binLocation, setBinLocation] = useState('');
    const [itemCode, setItemCode] = useState('');
    const [itemData, setItemData] = useState(null);
    const [physicalQty, setPhysicalQty] = useState('');
    const [loading, setLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [recentAudits, setRecentAudits] = useState([]);
    const [scannerOpen, setScannerOpen] = useState(false);
    const [scanTarget, setScanTarget] = useState(null);

    const binRef = useRef(null);
    const itemRef = useRef(null);
    const qtyRef = useRef(null);

    useDataWedge((code) => handleScan(code));

    useEffect(() => {
        fetchRecentAudits();
    }, []);

    const fetchRecentAudits = async () => {
        try {
            const res = await client.get('/api/counts/recordings');
            if (res.data) {
                setRecentAudits(res.data.slice(0, 10));
            }
        } catch (e) { console.error('Error fetching recent audits:', e); }
    };

    const handleSearchItem = async (codeToSearch) => {
        const code = (codeToSearch || itemCode || '').trim().toUpperCase();
        if (!code) return;

        setLoading(true);
        try {
            const res = await client.get(`/api/express_audit/find/${encodeURIComponent(code)}`);
            if (res.data) {
                setItemData({
                    item_code: res.data.item_code,
                    description: res.data.description,
                    system_qty: res.data.system_qty,
                    system_bin: res.data.system_bin,
                    abc_code: res.data.abc_code
                });
                setItemCode(res.data.item_code);
                Vibration.vibrate(70);
                setTimeout(() => qtyRef.current?.focus(), 150);
            }
        } catch (e) {
            console.error(e);
            Vibration.vibrate([0, 150, 100, 150]);
            Alert.alert('No Encontrado', 'El ítem no existe en el maestro');
            setItemData(null);
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        if (!binLocation || !itemCode || !physicalQty || !itemData) {
            Alert.alert('Error', 'Complete todos los campos antes de guardar');
            return;
        }

        setIsSaving(true);
        try {
            await client.post('/api/express_audit/save', {
                item_code: itemData.item_code,
                item_description: itemData.description,
                bin_location: binLocation.toUpperCase(),
                system_qty: itemData.system_qty,
                physical_qty: parseInt(physicalQty, 10),
                abc_code: itemData.abc_code,
                executed_date: new Date().toISOString()
            });

            Alert.alert('Éxito', 'Registro de auditoría guardado correctamente');
            resetForm();
            fetchRecentAudits();
        } catch (e) {
            console.error(e);
            Alert.alert('Error', 'No se pudo guardar la auditoría');
        } finally {
            setIsSaving(false);
        }
    };

    const resetForm = () => {
        setItemCode('');
        setItemData(null);
        setPhysicalQty('');
        setTimeout(() => itemRef.current?.focus(), 150);
    };

    const resetAll = () => {
        setBinLocation('');
        resetForm();
        setTimeout(() => binRef.current?.focus(), 150);
    };

    const handleScan = (code) => {
        setScannerOpen(false);
        const text = code.trim().toUpperCase();
        
        if (scanTarget === 'bin' || (!scanTarget && !binLocation)) {
            setBinLocation(text);
            Vibration.vibrate(70);
            setTimeout(() => itemRef.current?.focus(), 150);
        } else {
            setItemCode(text);
            handleSearchItem(text);
        }
    };

    const difference = itemData ? (parseInt(physicalQty || 0, 10) - itemData.system_qty) : 0;
    const isBinMatch = itemData && binLocation && binLocation.toUpperCase() === itemData.system_bin?.toUpperCase();

    return (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
            <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
                <View style={styles.header}>
                    <Text style={styles.headerTitle}>Auditoría Libre</Text>
                    <TouchableOpacity onPress={resetAll} style={styles.resetButton}>
                        <Text style={styles.resetText}>REINICIAR</Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.card}>
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>Ubicación (BIN)</Text>
                        <View style={styles.inputRow}>
                            <TextInput
                                ref={binRef}
                                style={styles.input}
                                value={binLocation}
                                onChangeText={(val) => setBinLocation(val.toUpperCase())}
                                placeholder="Escanea o escribe BIN"
                                autoCapitalize="characters"
                                onSubmitEditing={() => itemRef.current?.focus()}
                            />
                            <TouchableOpacity 
                                style={styles.scanIconButton}
                                onPress={() => { setScanTarget('bin'); setScannerOpen(true); }}
                            >
                                <Icon name="barcode-scan" size={24} color="#354a5f" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>Ítem / SKU</Text>
                        <View style={styles.inputRow}>
                            <TextInput
                                ref={itemRef}
                                style={styles.input}
                                value={itemCode}
                                onChangeText={(val) => setItemCode(val.toUpperCase())}
                                placeholder="Escanea o escribe SKU"
                                autoCapitalize="characters"
                                onSubmitEditing={() => handleSearchItem()}
                            />
                            <TouchableOpacity 
                                style={styles.scanIconButton}
                                onPress={() => { setScanTarget('item'); setScannerOpen(true); }}
                            >
                                <Icon name="barcode-scan" size={24} color="#354a5f" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    <View style={styles.descriptionBox}>
                        <Text style={styles.descriptionLabel}>Descripción</Text>
                        <Text style={styles.descriptionText} numberOfLines={2}>
                            {loading ? 'Buscando...' : (itemData?.description || '— ESPERANDO ENTRADA —')}
                        </Text>
                    </View>

                    <View style={styles.row}>
                        <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                            <Text style={styles.label}>Cant. Física</Text>
                            <TextInput
                                ref={qtyRef}
                                style={[styles.input, styles.qtyInput]}
                                value={physicalQty}
                                onChangeText={setPhysicalQty}
                                placeholder="0"
                                keyboardType="numeric"
                                onSubmitEditing={handleSave}
                            />
                        </View>
                        <TouchableOpacity 
                            style={[styles.saveButton, (isSaving || !itemData) && styles.saveButtonDisabled]}
                            onPress={handleSave}
                            disabled={isSaving || !itemData}
                        >
                            {isSaving ? (
                                <ActivityIndicator color="#fff" />
                            ) : (
                                <Text style={styles.saveButtonText}>CONFIRMAR</Text>
                            )}
                        </TouchableOpacity>
                    </View>

                    <View style={styles.divider} />

                    <Text style={styles.analysisLabel}>ANÁLISIS DE INVENTARIO</Text>
                    <View style={styles.analysisGrid}>
                        <View style={styles.analysisItem}>
                            <Text style={styles.analysisField}>Sistema</Text>
                            <Text style={styles.analysisValue}>{itemData?.system_qty || 0}</Text>
                        </View>
                        <View style={styles.analysisItem}>
                            <Text style={styles.analysisField}>Auditoría</Text>
                            <Text style={styles.analysisValue}>{physicalQty || 0}</Text>
                        </View>
                        <View style={styles.analysisItem}>
                            <Text style={styles.analysisField}>Diferencia</Text>
                            <Text style={[styles.analysisValue, { color: difference > 0 ? '#2563eb' : difference < 0 ? '#dc2626' : '#16a34a' }]}>
                                {difference > 0 ? `+${difference}` : difference}
                            </Text>
                        </View>
                    </View>

                    {itemData && binLocation && (
                        <View style={[styles.binStatus, isBinMatch ? styles.binMatch : styles.binMismatch]}>
                            <Icon 
                                name={isBinMatch ? "check-circle" : "alert-circle"} 
                                size={20} 
                                color={isBinMatch ? "#16a34a" : "#dc2626"} 
                            />
                            <View style={styles.binStatusTextContainer}>
                                <Text style={[styles.binStatusTitle, { color: isBinMatch ? "#15803d" : "#991b1b" }]}>
                                    {isBinMatch ? 'UBICACIÓN CORRECTA' : 'DISCREPANCIA DE UBICACIÓN'}
                                </Text>
                                {!isBinMatch && (
                                    <Text style={styles.binStatusSub}>SISTEMA INDICA: {itemData.system_bin || 'NO DEFINIDA'}</Text>
                                )}
                            </View>
                        </View>
                    )}
                </View>

                <View style={styles.infoCard}>
                    <Text style={styles.infoTitle}>Protocolo</Text>
                    <Text style={styles.infoText}>1. Escanea el BIN de la ubicación física.</Text>
                    <Text style={styles.infoText}>2. Escanea el SKU del producto.</Text>
                    <Text style={styles.infoText}>3. Cuenta las unidades e ingresa el total.</Text>
                </View>

                {recentAudits.length > 0 && (
                    <View style={styles.recentSection}>
                        <Text style={styles.recentTitle}>ÚLTIMOS REGISTROS</Text>
                        {recentAudits.map((audit) => (
                            <View key={audit.id} style={styles.auditItem}>
                                <View style={styles.auditMain}>
                                    <Text style={styles.auditCode}>{audit.item_code}</Text>
                                    <Text style={styles.auditBin}>{audit.bin_location}</Text>
                                </View>
                                <View style={styles.auditSecondary}>
                                    <Text style={styles.auditQty}>{audit.physical_qty}</Text>
                                    <Text style={styles.auditTime}>{new Date(audit.executed_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
                                </View>
                            </View>
                        ))}
                    </View>
                )}
            </ScrollView>

            <ScannerModal visible={scannerOpen} onScan={handleScan} onClose={() => setScannerOpen(false)} />
        </KeyboardAvoidingView>
    );
};

const styles = StyleSheet.create({
    flex: { flex: 1 },
    scrollContent: { padding: 16, paddingBottom: 40 },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#333' },
    resetButton: { padding: 6 },
    resetText: { fontSize: 12, fontWeight: 'bold', color: '#dc2626', letterSpacing: 1 },
    card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, elevation: 3, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4 },
    inputGroup: { marginBottom: 16 },
    label: { fontSize: 12, fontWeight: 'bold', color: '#666', marginBottom: 6, textTransform: 'uppercase' },
    inputRow: { flexDirection: 'row', alignItems: 'center' },
    input: { flex: 1, backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 12, fontSize: 16, color: '#000', fontWeight: '500' },
    scanIconButton: { padding: 10, marginLeft: 8, backgroundColor: '#f3f4f6', borderRadius: 8, borderWidth: 1, borderColor: '#d1d5db' },
    descriptionBox: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 16 },
    descriptionLabel: { fontSize: 10, fontWeight: 'bold', color: '#94a3b8', marginBottom: 4, textTransform: 'uppercase' },
    descriptionText: { fontSize: 14, fontWeight: 'bold', color: '#1e293b' },
    row: { flexDirection: 'row', alignItems: 'flex-end' },
    qtyInput: { textAlign: 'center', fontSize: 20, fontWeight: 'bold' },
    saveButton: { backgroundColor: '#0854a0', borderRadius: 8, height: 50, paddingHorizontal: 20, justifyContent: 'center', alignItems: 'center', flex: 1 },
    saveButtonDisabled: { backgroundColor: '#94a3b8' },
    saveButtonText: { color: '#fff', fontSize: 14, fontWeight: 'bold' },
    divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 20 },
    analysisLabel: { fontSize: 11, fontWeight: 'bold', color: '#64748b', marginBottom: 12, textAlign: 'center', letterSpacing: 1 },
    analysisGrid: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#f1f5f9', borderRadius: 8, padding: 12 },
    analysisItem: { alignItems: 'center', flex: 1 },
    analysisField: { fontSize: 10, color: '#64748b', marginBottom: 4 },
    analysisValue: { fontSize: 18, fontWeight: '900', color: '#1e293b' },
    binStatus: { marginTop: 16, padding: 12, borderRadius: 8, flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
    binMatch: { backgroundColor: '#f0fdf4', borderColor: '#bcf0da' },
    binMismatch: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
    binStatusTextContainer: { marginLeft: 10 },
    binStatusTitle: { fontSize: 12, fontWeight: 'bold' },
    binStatusSub: { fontSize: 10, color: '#991b1b', marginTop: 2, fontWeight: '500' },
    infoCard: { marginTop: 20, backgroundColor: '#fff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#e2e8f0' },
    infoTitle: { fontSize: 14, fontWeight: 'bold', color: '#333', marginBottom: 8 },
    infoText: { fontSize: 12, color: '#666', marginBottom: 4 },
    recentSection: { marginTop: 24 },
    recentTitle: { fontSize: 11, fontWeight: 'bold', color: '#64748b', marginBottom: 12, letterSpacing: 1 },
    auditItem: { flexDirection: 'row', backgroundColor: '#fff', padding: 12, borderRadius: 8, marginBottom: 8, borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'space-between' },
    auditMain: { flex: 1 },
    auditCode: { fontSize: 14, fontWeight: 'bold', color: '#0854a0' },
    auditBin: { fontSize: 12, color: '#64748b', marginTop: 2 },
    auditSecondary: { alignItems: 'flex-end' },
    auditQty: { fontSize: 16, fontWeight: 'bold', color: '#1e293b' },
    auditTime: { fontSize: 10, color: '#94a3b8', marginTop: 2 },
});

export default ManualCount;
