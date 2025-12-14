import { Buffer } from "buffer";
import { Audio } from "expo-av";
import React, { useEffect, useRef, useState } from "react";
import {
  PermissionsAndroid,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
} from "react-native";
import { BleManager, State } from "react-native-ble-plx";

// ================= TYPES =================
type SensorData = {
  temperature: number;
  humidity: number;
  timestamp: string;
};

// ================= CONSTANTS =================
const DEVICE_NAME = "ESP32-VitalTrack";
const SERVICE_UUID = "12345678-1234-1234-1234-123456789abc";
const CHARACTERISTIC_UUID = "abcd1234-5678-90ab-cdef-1234567890ab";

const DANGEROUS_TEMP = 38;
const DANGEROUS_HUMIDITY = 90;

// ================= COMPONENT =================
export default function Index() {
  const manager = useRef(new BleManager()).current;

  const [data, setData] = useState<SensorData | null>(null);
  const [history, setHistory] = useState<SensorData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  // ================= PERMISSIONS =================
  const requestPermissions = async () => {
    if (Platform.OS === "android") {
      if ((Platform.Version as number) >= 31) {
        const res = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        ]);

        return (
          res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] === PermissionsAndroid.RESULTS.GRANTED &&
          res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] === PermissionsAndroid.RESULTS.GRANTED
        );
      } else {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      }
    }
    return true;
  };

  // ================= AUDIO =================
  const playAlert = async () => {
    try {
      const sound = new Audio.Sound();
      await sound.loadAsync(require("../assets/heh.mp3"));
      await sound.playAsync();
      sound.setOnPlaybackStatusUpdate((s) => {
        if (s.isLoaded && s.didJustFinish) sound.unloadAsync();
      });
    } catch {}
  };

  // ================= BLE =================
  const startScan = () => {
    setLoading(true);
    setError(null);

    manager.startDeviceScan(null, null, async (err, device) => {
      if (err) {
        setError(err.message);
        setLoading(false);
        return;
      }

      if (
        device &&
        (device.name === DEVICE_NAME || device.localName === DEVICE_NAME)
      ) {
        manager.stopDeviceScan();

        try {
          const connected = await device.connect();
          await connected.discoverAllServicesAndCharacteristics();

          connected.monitorCharacteristicForService(
            SERVICE_UUID,
            CHARACTERISTIC_UUID,
            (err, char) => {
              if (err || !char?.value) return;

              const decoded = Buffer.from(char.value, "base64")
                .toString("utf8")
                .trim();

              const match = decoded.match(/([\d.]+),([\d.]+)/);
              if (!match) return;

              const temperature = parseFloat(match[1]);
              const humidity = parseFloat(match[2]);

              if (isNaN(temperature) || isNaN(humidity)) return;

              const newData: SensorData = {
                temperature,
                humidity,
                timestamp: new Date().toISOString(),
              };

              setData(newData);
              setHistory((h) => [newData, ...h].slice(0, 500));

              if (
                temperature >= DANGEROUS_TEMP ||
                humidity >= DANGEROUS_HUMIDITY
              ) {
                playAlert();
              }

              setLoading(false);
            }
          );
        } catch (e: any) {
          setError(e.message || "Connection failed");
          setLoading(false);
        }
      }
    });
  };

  // ================= LIFECYCLE =================
  useEffect(() => {
    let mounted = true;

    const init = async () => {
      const ok = await requestPermissions();
      if (!ok || !mounted) {
        setError("Bluetooth permissions denied");
        setLoading(false);
        return;
      }

      await Audio.requestPermissionsAsync();
      await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });

      const sub = manager.onStateChange((state) => {
        if (state === State.PoweredOn && mounted) {
          startScan();
          sub.remove();
        }
      }, true);
    };

    init();

    return () => {
      mounted = false;
      manager.destroy();
    };
  }, []);

  // ================= UI =================
  if (loading && !data) {
    return (
      <SafeAreaView style={styles.center}>
        <Text>🔎 Scanning for {DEVICE_NAME}…</Text>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.error}>❌ {error}</Text>
        <TouchableOpacity onPress={startScan}>
          <Text style={styles.retry}>Retry</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (!data) {
    return (
      <SafeAreaView style={styles.center}>
        <Text>📡 Connected, waiting for data…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <Text style={styles.header}>VitalTrack</Text>

      {(data.temperature >= DANGEROUS_TEMP ||
        data.humidity >= DANGEROUS_HUMIDITY) && (
        <SafeAreaView style={styles.dangerBox}>
          <Text style={styles.dangerText}>⚠️ Danger Level</Text>
        </SafeAreaView>
      )}

      <SafeAreaView style={styles.card}>
        <Text style={styles.value}>🌡 {data.temperature.toFixed(2)} °C</Text>
        <Text style={styles.value}>💧 {data.humidity.toFixed(2)} %</Text>

        <TouchableOpacity onPress={() => setShowHistory(!showHistory)}>
          <Text style={styles.toggle}>
            {showHistory ? "Hide History ▲" : "Show History ▼"}
          </Text>
        </TouchableOpacity>

        {showHistory && (
          <ScrollView style={{ maxHeight: 200 }}>
            {history.map((h, i) => (
              <Text key={i} style={styles.history}>
                {new Date(h.timestamp).toLocaleTimeString()} — 🌡{" "}
                {h.temperature.toFixed(2)} | 💧 {h.humidity.toFixed(2)}
              </Text>
            ))}
          </ScrollView>
        )}
      </SafeAreaView>
    </SafeAreaView>
  );
}

// ================= STYLES =================
const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", backgroundColor: "#f5f5f5" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: { fontSize: 26, fontWeight: "bold", marginVertical: 20 },
  card: {
    backgroundColor: "#fff",
    padding: 25,
    borderRadius: 12,
    width: "85%",
    alignItems: "center",
  },
  value: { fontSize: 36, fontWeight: "800", marginVertical: 5 },
  toggle: { color: "#007bff", fontWeight: "700", marginTop: 10 },
  history: { fontSize: 12, color: "#555", marginVertical: 2 },
  dangerBox: {
    backgroundColor: "#ff4d4d",
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
  },
  dangerText: { color: "#fff", fontWeight: "700" },
  error: { color: "red", fontSize: 18, textAlign: "center", padding: 20 },
  retry: { color: "#007bff", marginTop: 10, fontWeight: "700" },
});