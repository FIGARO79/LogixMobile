import React, { useState, useRef, useEffect } from 'react';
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
import { SafeAreaView } from 'react-native-safe-area-context';
import client from '../api/client';
import ScannerModal from '../components/ScannerModal';
import useDataWedge from '../hooks/useDataWedge';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

const SpotCheckScreen = ({ navigation }) => {
    const [binLocation, setBinLocation] = useState('');
    const [itemCode, setItemCode] = useState('');
    const [itemData, setItemData] = useState(null);
    const [quantity, setQuantity] = useState('');
    const [loading, setLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [recentChecks, setRecentChecks] = useState([]);
    const [scannerOpen, setScannerOpen] = useState(false);
    const [scanTarget, setScanTarget] = useState(null);

    const binRef = useRef(null);
    const itemRef = useRef(null);
    const qtyRef = useRef(null);

    useDataWedge((code) => handleScan(code));

    useEffect(() => {
        fetchRecentChecks();
    }, []);

    const fetchRecentChecks = async () => {
        try {
            const res = await client.get('/api/spot_check/list');
            if (res.data) {
                setRecentChecks(res.data.slice(0, 10));
            }
        } catch (e) { console.error('Error fetching recent spot checks:', e); }
    };

    const handleSearchItem = async (codeToSearch) => {
        const code = (codeToSearch || itemCode || '').trim().toUpperCase();
        if (!code) return;

        setLoading(true);
        try {
            const res = await client.get(`/api/spot_check/find/${encodeURIComponent(code)}`);
            if (res.data) {
                setItemData({
                    item_code: res.data.item_code,
                    description: res.data.description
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
        if (!binLocation || !itemCode || !quantity || !itemData) {
            Alert.alert('Error', 'Complete todos los campos antes de registrar');
            return;
        }

        setIsSaving(true);
        try {
            await client.post('/api/spot_check/save', {
                bin_location: binLocation.toUpperCase(),
                item_code: itemData.item_code,
                item_description: itemData.description,
                quantity: parseInt(quantity, 10)
            });

            Alert.alert('Éxito', 'Hallazgo registrado correctamente');
            setItemCode('');
            setItemData(null);
            setQuantity('');
            fetchRecentChecks();
            setTimeout(() => itemRef.current?.focus(), 150);
        } catch (e) {
            console.error(e);
            Alert.alert('Error', 'No se pudo registrar el hallazgo');
        } finally {
            setIsSaving(false);
        }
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

    return (
        <SafeAreaView style={styles.container} edges={['right', 'bottom', 'left']}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
                <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
                    
                    <View style={styles.header}>
                        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                            <Icon name="arrow-left" size={24} color="#0854a0" />
                            <Text style={styles.backText}>Volver</Text>
                        </TouchableOpacity>
                        <Text style={styles.headerTitle}>Verificación de Saldo</Text>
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
                                    placeholder="BIN"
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
                            <Text style={styles.label}>Artículo (SKU)</Text>
                            <View style={styles.inputRow}>
                                <TextInput
                                    ref={itemRef}
                                    style={styles.input}
                                    value={itemCode}
                                    onChangeText={(val) => setItemCode(val.toUpperCase())}
                                    placeholder="SKU"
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
                            <Text style={styles.descriptionLabel}>Descripción del Artículo</Text>
                            <Text style={styles.descriptionText} numberOfLines={2}>
                                {loading ? 'Buscando...' : (itemData?.description || '— ESPERANDO ARTÍCULO —')}
                            </Text>
                        </View>

                        <View style={styles.row}>
                            <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                                <Text style={styles.label}>Cantidad Hallada</Text>
                                <TextInput
                                    ref={qtyRef}
                                    style={[styles.input, styles.qtyInput]}
                                    value={quantity}
                                    onChangeText={setQuantity}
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
                                    <Text style={styles.saveButtonText}>REGISTRAR</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>

                    <View style={styles.infoCard}>
                        <View style={styles.infoRow}>
                            <Icon name="information-outline" size={20} color="#0854a0" />
                            <Text style={styles.infoTitle}>¿Qué es el Spot Check?</Text>
                        </View>
                        <Text style={styles.infoText}>
                            Utiliza esta función para registrar rápidamente hallazgos de stock en cualquier ubicación, sin necesidad de un plan de conteo previo.
                        </Text>
                    </View>

                    {recentChecks.length > 0 && (
                        <View style={styles.recentSection}>
                            <Text style={styles.recentTitle}>HALLAZGOS RECIENTES</Text>
                            {recentChecks.map((check) => (
                                <View key={check.id} style={styles.checkItem}>
                                    <View style={styles.checkMain}>
                                        <Text style={styles.checkCode}>{check.item_code}</Text>
                                        <Text style={styles.checkBin}>{check.bin_location}</Text>
                                        <Text style={styles.checkUser} numberOfLines={1}>Por: {check.username}</Text>
                                    </View>
                                    <View style={styles.checkSecondary}>
                                        <Text style={styles.checkQty}>{check.quantity}</Text>
                                        <Text style={styles.checkTime}>{new Date(check.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
                                    </View>
                                </View>
                            ))}
                        </View>
                    )}

                </ScrollView>
            </KeyboardAvoidingView>

            <ScannerModal visible={scannerOpen} onScan={handleScan} onClose={() => setScannerOpen(false)} />
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f8f9fa' },
    flex: { flex: 1 },
    scrollContent: { padding: 16, paddingBottom: 40 },
    header: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
    backButton: { flexDirection: 'row', alignItems: 'center', marginRight: 15 },
    backText: { fontSize: 14, color: '#0854a0', fontWeight: 'bold', marginLeft: 4 },
    headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#333' },
    card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, elevation: 3, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4 },
    inputGroup: { marginBottom: 16 },
    label: { fontSize: 12, fontWeight: 'bold', color: '#666', marginBottom: 6, textTransform: 'uppercase' },
    inputRow: { flexDirection: 'row', alignItems: 'center' },
    input: { flex: 1, backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 12, fontSize: 16, color: '#000', fontWeight: '500' },
    scanIconButton: { padding: 10, marginLeft: 8, backgroundColor: '#f3f4f6', borderRadius: 8, borderWidth: 1, borderColor: '#d1d5db' },
    descriptionBox: { backgroundColor: '#f0f4f8', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#d1d5db', marginBottom: 16 },
    descriptionLabel: { fontSize: 10, fontWeight: 'bold', color: '#64748b', marginBottom: 4, textTransform: 'uppercase' },
    descriptionText: { fontSize: 14, fontWeight: 'bold', color: '#0f172a' },
    row: { flexDirection: 'row', alignItems: 'flex-end' },
    qtyInput: { textAlign: 'center', fontSize: 20, fontWeight: 'bold' },
    saveButton: { backgroundColor: '#10b981', borderRadius: 8, height: 50, paddingHorizontal: 20, justifyContent: 'center', alignItems: 'center', flex: 1.2 },
    saveButtonDisabled: { backgroundColor: '#94a3b8' },
    saveButtonText: { color: '#fff', fontSize: 14, fontWeight: 'bold', letterSpacing: 0.5 },
    infoCard: { marginTop: 24, backgroundColor: '#e0f2fe', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#bae6fd' },
    infoRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
    infoTitle: { fontSize: 14, fontWeight: 'bold', color: '#0369a1', marginLeft: 8 },
    infoText: { fontSize: 13, color: '#075985', lineHeight: 18 },
    recentSection: { marginTop: 24 },
    recentTitle: { fontSize: 11, fontWeight: 'bold', color: '#64748b', marginBottom: 12, letterSpacing: 1 },
    checkItem: { flexDirection: 'row', backgroundColor: '#fff', padding: 12, borderRadius: 8, marginBottom: 8, borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'space-between' },
    checkMain: { flex: 1 },
    checkCode: { fontSize: 14, fontWeight: 'bold', color: '#0854a0' },
    checkBin: { fontSize: 12, color: '#64748b', marginTop: 2 },
    checkUser: { fontSize: 9, color: '#94a3b8', marginTop: 2, textTransform: 'uppercase' },
    checkSecondary: { alignItems: 'flex-end' },
    checkQty: { fontSize: 18, fontWeight: 'bold', color: '#1e293b' },
    checkTime: { fontSize: 10, color: '#94a3b8', marginTop: 2 },
});

export default SpotCheckScreen;
