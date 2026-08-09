import React, { useState } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import CyclicCount from '../components/CyclicCount';
import ManualCount from '../components/ManualCount';

const CountsScreen = ({ route }) => {
    const [activeTab, setActiveTab] = useState(route?.params?.initialTab || 'cyclic');

    return (
        <SafeAreaView style={styles.container} edges={['right', 'bottom', 'left']}>
            <View style={styles.tabContainer}>
                <TouchableOpacity 
                    style={[styles.tab, activeTab === 'cyclic' && styles.activeTab]}
                    onPress={() => setActiveTab('cyclic')}
                >
                    <Text style={[styles.tabText, activeTab === 'cyclic' && styles.activeTabText]}>
                        CÍCLICO
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity 
                    style={[styles.tab, activeTab === 'manual' && styles.activeTab]}
                    onPress={() => setActiveTab('manual')}
                >
                    <Text style={[styles.tabText, activeTab === 'manual' && styles.activeTabText]}>
                        MANUAL
                    </Text>
                </TouchableOpacity>
            </View>

            <View style={styles.content}>
                {activeTab === 'cyclic' && <CyclicCount />}
                {activeTab === 'manual' && <ManualCount />}
            </View>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f8f9fa',
    },
    tabContainer: {
        flexDirection: 'row',
        backgroundColor: '#fff',
        borderBottomWidth: 1,
        borderBottomColor: '#e0e0e0',
    },
    tab: {
        flex: 1,
        paddingVertical: 14,
        alignItems: 'center',
        borderBottomWidth: 3,
        borderBottomColor: 'transparent',
    },
    activeTab: {
        borderBottomColor: '#0854a0',
    },
    tabText: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#666',
        letterSpacing: 0.5,
    },
    activeTabText: {
        color: '#0854a0',
    },
    content: {
        flex: 1,
    },
});

export default CountsScreen;
