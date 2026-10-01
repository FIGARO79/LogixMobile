import React from 'react';
import {
    View,
    StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import W2WCount from '../components/W2WCount';
import fluent from '../theme/fluent';

const W2WScreen = ({ navigation }) => {
    return (
        <SafeAreaView style={styles.container} edges={['right', 'bottom', 'left']}>
            <View style={styles.content}>
                <W2WCount navigation={navigation} />
            </View>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: fluent.colors.pageBg,
    },
    content: {
        flex: 1,
    },
});

export default W2WScreen;
