import { Buffer } from "buffer";
import { Audio } from "expo-av";
import React, { useEffect, useState } from "react";
import { SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity } from "react-native";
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
  const [manager] = useState(new BleManager());

  const playAlertSound = async () => {
    const sound = new Audio.Sound();
    await sound.loadAsync(require("../assets/heh.mp3"));
    await sound.playAsync();
    sound.setOnPlaybackStatusUpdate(status => {
      if (status.isLoaded && status.didJustFinish) {
        sound.unloadAsync();
      }
    });
  };

  const connectToESP32 = async () => {
    setLoading(true);
    setError(null);
    try {
      // Scan for ESP32
      manager.startDeviceScan(null, null, async (error, device) => {
        if (error) {
          setError(error.message);
          return;
        }

        if (device?.name === DEVICE_NAME) {
          manager.stopDeviceScan();
          await device.connect();
          await device.discoverAllServicesAndCharacteristics();

          // Monitor characteristic
          device.monitorCharacteristicForService(
            SERVICE_UUID,
            CHARACTERISTIC_UUID,
            (error: any, char: Characteristic | null) => {
              if (error) {
                setError(error.message);
                return;
              }
              if (char?.value) {
                const decoded = Buffer.from(char.value, "base64").toString("ascii");
                const [temperature, humidity] = decoded.split(",").map(Number);
                const newData: SensorData = {
                  temperature,
                  humidity,
                  timestamp: new Date().toISOString(),
                  source: DEVICE_NAME,
                };

                // Avoid tiny fluctuations
                if (
                  data &&
                  Math.abs(newData.temperature - data.temperature) < 0.05 &&
                  Math.abs(newData.humidity - data.humidity) < 0.05
                ) return;

                setData(newData);
                setHistory(prev => [newData, ...prev].slice(0, 2000));

                if (temperature >= dangerousTemp || humidity >= dangerousHumidity) {
                  playAlertSound();
                }
              }
              setLoading(false);
            }
          );
        }
      });
    } catch (e: any) {
      setError(e.message ?? "BLE connection failed");
      setLoading(false);
    }
  };

  useEffect(() => {
    const setup = async () => {
      await Audio.requestPermissionsAsync();
      await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
      connectToESP32(); // call safely inside async function
    };

    setup();

    return () => {
      manager.destroy();
    };
  }, []);

  if (loading && !data) {
    return (
      <SafeAreaView style={styles.center}>
        <Text>🔎 Scanning for ESP32 BLE...</Text>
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
      <Text style={styles.header}>🏠 Sensor Data (BLE)</Text>

      {(data!.temperature >= dangerousTemp || data!.humidity >= dangerousHumidity) && (
        <SafeAreaView style={styles.dangerBox}>
          <Text style={styles.dangerText}>⚠️ Danger Level Reached</Text>
        </SafeAreaView>
      )}

      <SafeAreaView style={styles.card}>
        <Text style={styles.value}>🌡 {data!.temperature.toFixed(2)} °C</Text>
        <Text style={styles.value}>💧 {data!.humidity.toFixed(2)} %</Text>
        <Text style={styles.meta}>
          Last update: {new Date(data!.timestamp).toLocaleTimeString()} from {data!.source}
        </Text>

        <TouchableOpacity onPress={() => setShowFullHistory(!showFullHistory)}>
          <Text style={styles.toggle}>{showFullHistory ? "Hide History ▲" : "Show History ▼"}</Text>
        </TouchableOpacity>

        {showFullHistory && (
          <ScrollView style={{ maxHeight: 200 }}>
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
  history: { fontSize: 12, color: "#555" },
  dangerBox: { backgroundColor: "#ff4d4d", padding: 10, borderRadius: 8, marginBottom: 10 },
  dangerText: { color: "#fff", fontWeight: "700" },
  error: { color: "red", fontSize: 18 },
  retry: { color: "#007bff", marginTop: 10, fontWeight: "700" },
});
