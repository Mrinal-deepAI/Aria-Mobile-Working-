import React, { useEffect, useState } from 'react';
import {
  AppState,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import FirstLaunchScreen from './src/screens/FirstLaunchScreen';
import HomeScreen from './src/screens/HomeScreen';
import MemoryScreen from './src/screens/MemoryScreen';
import FileScreen from './src/screens/FileScreen';
import LockScreen from './src/screens/LockScreen';
import PermissionScreen from './src/screens/PermissionScreen';
import SettingsScreen from './src/screens/SettingsScreen';

import {
  FileIcon,
  HomeIcon,
  LockIcon,
  MemoryIcon,
  PermissionIcon,
  SettingsIcon,
} from './src/components/AriaIcons';
import GeminiService from './src/services/GeminiService';
import { NativeBackground } from './src/native/AriaNative';

// Global JS crash guard so unhandled errors are logged rather than silently killing the UI
if (global.ErrorUtils) {
  const defaultHandler = global.ErrorUtils.getGlobalHandler();
  global.ErrorUtils.setGlobalHandler((error, isFatal) => {
    console.warn('[ARIA GlobalError]', isFatal ? 'FATAL' : 'NON_FATAL', error?.message);
    AsyncStorage.setItem(
      'aria_last_crash_v1',
      JSON.stringify({
        time: new Date().toISOString(),
        isFatal: Boolean(isFatal),
        message: error?.message || String(error),
      }),
    ).catch(() => {});
    if (!isFatal && defaultHandler) {
      defaultHandler(error, isFatal);
    }
  });
}

const Tab = createBottomTabNavigator();
const ONBOARDING_KEY = 'aria_first_launch_done_v1';

const TAB_ICONS = {
  Home: HomeIcon,
  Memory: MemoryIcon,
  File: FileIcon,
  Lock: LockIcon,
  Permission: PermissionIcon,
  Settings: SettingsIcon,
};

function AriaTabBar({ state, descriptors, navigation }) {
  return (
    <View style={styles.tabBarWrap}>
      <View style={styles.tabBar}>
        {state.routes.map((route, index) => {
          const isFocused = state.index === index;
          const IconComponent = TAB_ICONS[route.name] || HomeIcon;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          return (
            <TouchableOpacity
              key={route.key}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              onPress={onPress}
              style={[styles.tabItem, isFocused && styles.tabItemActive]}>
              <IconComponent
                size={20}
                color={isFocused ? '#FFFFFF' : '#CBD5E1'}
                active={isFocused}
              />
              <Text
                style={[styles.tabLabel, isFocused && styles.tabLabelActive]}
                numberOfLines={1}>
                {route.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(true);
  const [isBackgroundMode, setIsBackgroundMode] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(ONBOARDING_KEY).then((val) => {
      setNeedsSetup(val !== 'true');
      setReady(true);
    });

    const sub = AppState.addEventListener('change', async (nextState) => {
      try {
        const settings = await GeminiService.getSettings();
        if (nextState === 'background' || nextState === 'inactive') {
          setIsBackgroundMode(true);
          if (settings.backgroundModeEnabled) {
            const bgStatus = await NativeBackground.getStatus();
            if (!bgStatus.isRunning) {
              await NativeBackground.startBackgroundMode(
                settings.edgeLightingEnabled !== false,
                settings.edgeLightingIntensity ?? 1.0,
              );
            }
          }
        } else if (nextState === 'active') {
          setIsBackgroundMode(false);
        }
      } catch (err) {
        console.warn('[ARIA AppState]', err?.message);
      }
    });

    return () => sub.remove();
  }, []);

  if (!ready) {
    return <View style={styles.bootScreen} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar
        translucent
        backgroundColor="transparent"
        barStyle="light-content"
      />
      {needsSetup ? (
        <FirstLaunchScreen
          onComplete={async () => {
            await AsyncStorage.setItem(ONBOARDING_KEY, 'true');
            setNeedsSetup(false);
          }}
        />
      ) : (
        <NavigationContainer>
          <Tab.Navigator
            tabBar={(props) => <AriaTabBar {...props} />}
            screenOptions={{ headerShown: false }}>
            <Tab.Screen name="Home">
              {() => <HomeScreen isBackgroundMode={isBackgroundMode} />}
            </Tab.Screen>
            <Tab.Screen name="Memory" component={MemoryScreen} />
            <Tab.Screen name="File" component={FileScreen} />
            <Tab.Screen name="Lock" component={LockScreen} />
            <Tab.Screen name="Permission" component={PermissionScreen} />
            <Tab.Screen name="Settings" component={SettingsScreen} />
          </Tab.Navigator>
        </NavigationContainer>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bootScreen: { flex: 1, backgroundColor: '#050914' },
  tabBarWrap: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 10,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(13, 22, 48, 0.88)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.32)',
    paddingVertical: 6,
    paddingHorizontal: 4,
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    borderRadius: 14,
  },
  tabItemActive: {
    backgroundColor: 'rgba(37, 99, 235, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.7)',
  },
  tabLabel: {
    color: '#94A3B8',
    fontSize: 9.5,
    marginTop: 2,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
