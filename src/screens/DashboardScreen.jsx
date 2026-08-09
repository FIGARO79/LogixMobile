import React, { useContext, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Alert } from 'react-native';
import { AuthContext } from '../context/AuthContext';
import { SafeAreaView } from 'react-native-safe-area-context';

const allModules = [
    { id: 'inbound', title: 'Inbound', desc: 'Gestión de Entradas', screen: 'Inbound', permission: 'inbound' },
    { id: 'counts', title: 'Conteos', desc: 'Cíclico y Manual', screen: 'Counts', params: { initialTab: 'cyclic' }, permission: 'counts' },
    { id: 'picking', title: 'Picking', desc: 'Auditoría de Picking', screen: 'Picking', permission: 'picking' },
    { id: 'stock', title: 'Stock', desc: 'Consulta de Inventario', screen: 'Stock', permission: 'stock' },
    { id: 'w2w', title: 'W2W', desc: 'Toma Físico Wall-to-Wall', screen: 'W2W', permission: ['w2w', 'stock', 'inventory', 'counts'] },
];

const DashboardScreen = ({ navigation }) => {
    const { userInfo } = useContext(AuthContext);

    const availableModules = useMemo(() => {
        if (!userInfo) return allModules;
        
        if (userInfo.username === 'admin' || userInfo.role === 'admin' || userInfo.is_admin || !userInfo.permissions) {
            return allModules;
        }

        let userPerms = [];
        if (Array.isArray(userInfo.permissions)) {
            userPerms = userInfo.permissions.map(p => String(p).trim().toLowerCase());
        } else if (typeof userInfo.permissions === 'string') {
            userPerms = userInfo.permissions.split(',').map(p => p.trim().toLowerCase());
        }

        if (userPerms.length === 0 || userPerms.includes('*') || userPerms.includes('all') || userPerms.includes('admin')) {
            return allModules;
        }

        const filtered = allModules.filter(module => {
            if (!module.permission) return true;
            const perms = Array.isArray(module.permission)
                ? module.permission.map(p => String(p).toLowerCase())
                : [String(module.permission).toLowerCase()];
            return perms.some(p => userPerms.includes(p));
        });

        return filtered.length > 0 ? filtered : allModules;
    }, [userInfo]);

    const handleModulePress = (module) => {
        if (module && module.screen) {
            navigation.navigate(module.screen, module.params);
        } else {
            Alert.alert('En Desarrollo', `El módulo "${module?.title || 'seleccionado'}" estará disponible pronto.`);
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={['right', 'bottom', 'left']}>
            <ScrollView contentContainerStyle={styles.grid}>
                {availableModules.map((module) => (
                    <TouchableOpacity
                        key={module.id}
                        style={styles.card}
                        activeOpacity={0.7}
                        onPress={() => handleModulePress(module)}
                    >
                        <Text style={styles.cardTitle}>{module.title}</Text>
                        <Text style={styles.cardDesc}>{module.desc}</Text>
                    </TouchableOpacity>
                ))}
            </ScrollView>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f8f9fa',
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        padding: 12,
    },
    card: {
        backgroundColor: '#fff',
        width: '45%',
        margin: '2.5%',
        padding: 20,
        borderRadius: 16,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 2,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 150,
        borderWidth: 1,
        borderColor: '#f0f0f0',
    },
    cardTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        marginBottom: 8,
        color: '#0070d2',
    },
    cardDesc: {
        fontSize: 14,
        color: '#7f8c8d',
        textAlign: 'center',
    },
    noAccessContainer: {
        width: '100%',
        padding: 40,
        alignItems: 'center',
    },
    noAccessText: {
        textAlign: 'center',
        fontSize: 16,
        color: '#e11d48',
        lineHeight: 24,
    }
});

export default DashboardScreen;