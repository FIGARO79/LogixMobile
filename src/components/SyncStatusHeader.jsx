import React, { useContext, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { SyncContext } from '../context/SyncContext';

const SyncStatusHeader = () => {
    const { pendingCount, isSyncing, isConnected } = useContext(SyncContext);
    const spinValue = useRef(new Animated.Value(0)).current;

    // Animación de rotación para cuando está sincronizando
    useEffect(() => {
        if (isSyncing) {
            Animated.loop(
                Animated.timing(spinValue, {
                    toValue: 1,
                    duration: 1500,
                    easing: Easing.linear,
                    useNativeDriver: true,
                })
            ).start();
        } else {
            spinValue.setValue(0);
        }
    }, [isSyncing, spinValue]);

    const spin = spinValue.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '360deg'],
    });

    if (!isConnected) {
        return (
            <View style={styles.container}>
                <Icon name="wifi-off" size={22} color="#f87171" />
                <Text style={[styles.text, { color: '#f87171' }]}>Sin red</Text>
            </View>
        );
    }

    if (isSyncing) {
        return (
            <View style={styles.container}>
                <Animated.View style={{ transform: [{ rotate: spin }] }}>
                    <Icon name="sync" size={22} color="#0ea5e9" />
                </Animated.View>
                <Text style={[styles.text, { color: '#0ea5e9' }]}>Enviando...</Text>
            </View>
        );
    }

    if (pendingCount > 0) {
        return (
            <View style={styles.container}>
                <View style={styles.badgeContainer}>
                    <Icon name="cloud-upload-outline" size={24} color="#f59e0b" />
                    <View style={styles.badge}>
                        <Text style={styles.badgeText}>{pendingCount}</Text>
                    </View>
                </View>
                <Text style={[styles.text, { color: '#f59e0b' }]}>Pendiente</Text>
            </View>
        );
    }

    // Estado ideal: Todo al día
    return (
        <View style={styles.container}>
            <Icon name="cloud-check" size={24} color="#10b981" />
            <Text style={[styles.text, { color: '#10b981' }]}>Al día</Text>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        gap: 6,
    },
    text: {
        fontSize: 12,
        fontWeight: '600',
    },
    badgeContainer: {
        position: 'relative',
    },
    badge: {
        position: 'absolute',
        top: -4,
        right: -6,
        backgroundColor: '#ef4444',
        borderRadius: 10,
        minWidth: 16,
        height: 16,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 2,
    },
    badgeText: {
        color: 'white',
        fontSize: 10,
        fontWeight: 'bold',
    },
});

export default SyncStatusHeader;
