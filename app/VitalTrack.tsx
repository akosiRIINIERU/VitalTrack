import { Buffer } from "buffer";
import { Audio } from "expo-av";
import React, { useEffect, useState } from "react";
import {
  PermissionsAndroid,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity
} from "react-native";
import { BleManager, Characteristic } from "react-native-ble-plx";

type SensorData = {
  temperature: number;
  humidity: number;
  timestamp: string;
  source: string;
};

const SERVICE_UUID = "12345678-1234-1234-1234-123456789abc";
const CHARACTERISTIC_UUID = "abcd1234-5678-90ab-cdef-1234567890ab";
const DEVICE_NAME = "ESP32-VitalTrack";

const dangerousTemp = 38;
const dangerousHumidity = 90;

export default function SensorDataDisplay() {
  const [data, setData] = useState<SensorData | null>(null);
  const [history, setHistory] = useState<SensorData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showFullHistory, setShowFullHistory] = useState(false);
  // Ensure manager is only created once
  const [manager] = useState(() => new BleManager());

  // --- NEW: Permission Request Logic ---
  const requestBluetoothPermissions = async () => {
    if (Platform.OS === 'android') {
      if ((Platform.Version as number) >= 31) {
        const result = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        ]);

        return (
          result['android.permission.BLUETOOTH_SCAN'] === PermissionsAndroid.RESULTS.GRANTED &&
          result['android.permission.BLUETOOTH_CONNECT'] === PermissionsAndroid.RESULTS.GRANTED
        );
      } else {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      }
    }
    return true; // iOS handles this via Info.plist
  };

  const playAlertSound = async () => {
    try {
      const sound = new Audio.Sound();
      await sound.loadAsync(require("../assets/heh.mp3"));
      await sound.playAsync();
      sound.setOnPlaybackStatusUpdate(status => {
        if (status.isLoaded && status.didJustFinish) {
          sound.unloadAsync();
        }
      });
    } catch (err) {
      console.log("Error playing sound:", err);
    }
  };

  const connectToESP32 = async () => {
    setLoading(true);
    setError(null);
    
    // Check if device is already connected (optional optimization)
    // For now, we strictly follow scanning logic
    
    manager.startDeviceScan(null, null, async (error, device) => {
      if (error) {
        setError(error.message);
        setLoading(false); // Stop loading on error
        return;
      }

      // Check for specific device name
      if (device?.name === DEVICE_NAME) {
        manager.stopDeviceScan();
        
        try {
          const connectedDevice = await device.connect();
          await connectedDevice.discoverAllServicesAndCharacteristics();

          // Monitor characteristic
          connectedDevice.monitorCharacteristicForService(
            SERVICE_UUID,
            CHARACTERISTIC_UUID,
            (error: any, char: Characteristic | null) => {
              if (error) {
                setError(error.message);
                return;
              }
              
              if (char?.value) {
                try {
                  const decoded = Buffer.from(char.value, "base64").toString("ascii");
                  // Expecting format: "25.50,60.00"
                  const parts = decoded.split(",");
                  
                  if (parts.length === 2) {
                    const temperature = parseFloat(parts[0]);
                    const humidity = parseFloat(parts[1]);

                    // Validate numbers to avoid NaN
                    if (!isNaN(temperature) && !isNaN(humidity)) {
                        const newData: SensorData = {
                            temperature,
                            humidity,
                            timestamp: new Date().toISOString(),
                            source: DEVICE_NAME,
                          };
      
                          // Simple debounce: avoid updating state for identical data
                          setData(prevData => {
                            if (
                              prevData &&
                              Math.abs(newData.temperature - prevData.temperature) < 0.05 &&
                              Math.abs(newData.humidity - prevData.humidity) < 0.05
                            ) {
                              return prevData;
                            }
                            
                            // Only update history if data actually changed
                            setHistory(prev => [newData, ...prev].slice(0, 2000));
                            
                            if (newData.temperature >= dangerousTemp || newData.humidity >= dangerousHumidity) {
                                playAlertSound();
                            }
                            return newData;
                          });
                    }
                  }
                } catch (parseError) {
                   console.log("Parsing error:", parseError);
                }
              }
              setLoading(false);
            }
          );
        } catch (connError: any) {
            setError(connError.message || "Connection failed");
            setLoading(false);
        }
      }
    });
  };

  useEffect(() => {
    const setup = async () => {
      const hasPermissions = await requestBluetoothPermissions();
      if (!hasPermissions) {
        setError("Bluetooth permissions denied. Please enable them in settings.");
        setLoading(false);
        return;
      }

      try {
        await Audio.requestPermissionsAsync();
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        connectToESP32();
      } catch (e) {
        console.log("Audio setup error", e);
      }
    };

    setup();

    return () => {
      manager.destroy();
    };
  }, []);

  if (loading && !data) {
    return (
      <SafeAreaView style={styles.center}>
        <Text>🔎 Scanning for {DEVICE_NAME}...</Text>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.error}>❌ {error}</Text>
        <TouchableOpacity onPress={connectToESP32}>
          <Text style={styles.retry}>Retry Scan</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <Text style={styles.header}>🏠 VitalTrack Data</Text>

      {(data!.temperature >= dangerousTemp || data!.humidity >= dangerousHumidity) && (
        <SafeAreaView style={styles.dangerBox}>
          <Text style={styles.dangerText}>⚠️ Danger Level Reached</Text>
        </SafeAreaView>
      )}

      <SafeAreaView style={styles.card}>
        <Text style={styles.value}>🌡 {data!.temperature.toFixed(2)} °C</Text>
        <Text style={styles.value}>💧 {data!.humidity.toFixed(2)} %</Text>
        <Text style={styles.meta}>
          Last update: {new Date(data!.timestamp).toLocaleTimeString()}
        </Text>

        <TouchableOpacity onPress={() => setShowFullHistory(!showFullHistory)}>
          <Text style={styles.toggle}>{showFullHistory ? "Hide History ▲" : "Show History ▼"}</Text>
        </TouchableOpacity>

        {showFullHistory && (
          <ScrollView style={{ maxHeight: 200, width: '100%' }}>
            {history.map((h, i) => (
              <Text key={i} style={styles.history}>
                {new Date(h.timestamp).toLocaleTimeString()} — 🌡 {h.temperature.toFixed(2)} | 💧 {h.humidity.toFixed(2)}
              </Text>
            ))}
          </ScrollView>
        )}
      </SafeAreaView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", backgroundColor: "#f5f5f5" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: { fontSize: 26, fontWeight: "bold", marginVertical: 20 },
  card: { backgroundColor: "#fff", padding: 25, borderRadius: 12, width: "85%", alignItems: "center" },
  value: { fontSize: 36, fontWeight: "800", marginVertical: 5 },
  meta: { color: "#666", marginVertical: 10 },
  toggle: { color: "#007bff", fontWeight: "700", marginTop: 10 },
  history: { fontSize: 12, color: "#555", marginVertical: 2 },
  dangerBox: { backgroundColor: "#ff4d4d", padding: 10, borderRadius: 8, marginBottom: 10 },
  dangerText: { color: "#fff", fontWeight: "700" },
  error: { color: "red", fontSize: 18, textAlign: 'center', padding: 20 },
  retry: { color: "#007bff", marginTop: 10, fontWeight: "700", fontSize: 18 },
});