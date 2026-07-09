/**
 * IoT-Based Smart Power Grid Management System - ESP32 Firmware
 * 
 * This firmware monitors current and voltage in real-time, calculates
 * RMS current, RMS voltage, active power, and energy consumption. It automatically
 * trips a safety relay if voltage fluctuations or over-current conditions occur.
 * Telemetry is published to an MQTT broker for cloud visualization.
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include "config.h"

// Network clients
WiFiClient espClient;
PubSubClient mqttClient(espClient);

// Global variables
float zeroCurrentOffset = 1.65; // Expected mid-point voltage (VCC / 2) for ACS712
bool relayTripped = false;
String faultStatus = "NORMAL";
unsigned long lastReportTime = 0;
unsigned long lastEnergyCalcTime = 0;
double energyConsumedWh = 0.0;

// Function declarations
void setupWiFi();
void setupMQTT();
void reconnectMQTT();
void mqttCallback(char* topic, byte* payload, unsigned int length);
float getRMSCurrent();
float getRMSVoltage();
void tripRelay(String reason);
void resetRelay();
void publishTelemetry();

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n=============================================");
  Serial.println("Smart Power Grid Node Initializing...");
  Serial.println("=============================================");

  // Pin Configurations
  pinMode(PIN_RELAY, OUTPUT);
  pinMode(PIN_STATUS_LED, OUTPUT);
  
  // Initialize grid contactor to ON (closed sub-circuit)
  digitalWrite(PIN_RELAY, HIGH); 
  digitalWrite(PIN_STATUS_LED, HIGH); // Solid LED means normal operation

  // Network Setup
  setupWiFi();
  setupMQTT();

  // ACS712 Zero-Current Calibration
  Serial.println("Calibrating ACS712 current sensor. Please ensure NO load is connected...");
  float accumulatedVoltage = 0;
  for (int i = 0; i < CALIBRATION_SAMPLES; i++) {
    int adcVal = analogRead(PIN_ACS712);
    float voltage = (adcVal * ADC_VREF) / ADC_RESOLUTION;
    accumulatedVoltage += voltage;
    delay(1);
  }
  zeroCurrentOffset = accumulatedVoltage / CALIBRATION_SAMPLES;
  Serial.print("Calibration complete. Zero-current offset voltage: ");
  Serial.print(zeroCurrentOffset, 4);
  Serial.println(" V");

  lastReportTime = millis();
  lastEnergyCalcTime = millis();
  Serial.println("Monitoring active. Safe range: 190V - 250V, Max Current: 5A.\n");
}

void loop() {
  // Ensure network and MQTT connections are alive
  if (WiFi.status() != WL_CONNECTED) {
    setupWiFi();
  }
  if (!mqttClient.connected()) {
    reconnectMQTT();
  }
  mqttClient.loop();

  // Read sensors
  float currentRMS = getRMSCurrent();
  float voltageRMS = getRMSVoltage();
  
  // If relay is tripped, force measured current to 0 (since circuit is isolated)
  if (relayTripped) {
    currentRMS = 0.0;
  }

  float activePower = voltageRMS * currentRMS; // Active power in Watts (assumes PF = 1.0)

  // Energy consumption accumulator (Wh)
  unsigned long currentTime = millis();
  double timeIntervalHours = (double)(currentTime - lastEnergyCalcTime) / 3600000.0;
  energyConsumedWh += activePower * timeIntervalHours;
  lastEnergyCalcTime = currentTime;

  // --- AUTOMATED SAFETY TRIP MECHANISM ---
  if (!relayTripped) {
    // 1. Over-current fault detection
    if (currentRMS > OVERCURRENT_LIMIT) {
      tripRelay("OVER-CURRENT FAULT");
    }
    // 2. Voltage fluctuation fault detection
    else if (voltageRMS < VOLTAGE_MIN_LIMIT || voltageRMS > VOLTAGE_MAX_LIMIT) {
      tripRelay("VOLTAGE FLUCTUATION FAULT");
    }
  }

  // --- PERIODIC TELEMETRY REPORTING ---
  if (millis() - lastReportTime >= REPORT_INTERVAL) {
    lastReportTime = millis();
    
    // Serial debugging console printouts
    Serial.printf("[GRID METRICS] V: %.1f V | I: %.2f A | P: %.1f W | E: %.4f Wh | Relay: %s | State: %s\n",
                  voltageRMS, currentRMS, activePower, energyConsumedWh,
                  relayTripped ? "OPEN (TRIPPED)" : "CLOSED (ON)", 
                  faultStatus.c_str());

    // Publish telemetry JSON to MQTT Cloud Dashboard
    publishTelemetry();
  }

  delay(50); // Small delay to avoid CPU starving
}

/**
 * Connect to WiFi network in non-blocking fashion
 */
void setupWiFi() {
  Serial.print("Connecting to WiFi: ");
  Serial.println(WIFI_SSID);
  
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 15) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected successfully!");
    Serial.print("IP Address: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\nWiFi connection failed! Continuing in offline mode...");
  }
}

/**
 * Configure MQTT Client and subscribe to commands
 */
void setupMQTT() {
  mqttClient.setServer(MQTT_BROKER, MQTT_PORT);
  mqttClient.setCallback(mqttCallback);
}

/**
 * Reconnect to MQTT broker and subscribe to commands
 */
void reconnectMQTT() {
  int attempts = 0;
  while (!mqttClient.connected() && attempts < 3) {
    Serial.print("Attempting MQTT connection... ");
    if (mqttClient.connect(MQTT_CLIENT_ID)) {
      Serial.println("connected!");
      // Subscribe to command topic to listen for remote relay control
      mqttClient.subscribe(TOPIC_COMMANDS);
    } else {
      Serial.print("failed, rc=");
      Serial.print(mqttClient.state());
      Serial.println(" trying again in 5 seconds");
      delay(5000);
    }
    attempts++;
  }
}

/**
 * Handle incoming MQTT payloads (e.g. Remote Reset Command)
 */
void mqttCallback(char* topic, byte* payload, unsigned int length) {
  Serial.print("Message arrived on topic: [");
  Serial.print(topic);
  Serial.print("] Payload: ");
  
  String msg = "";
  for (int i = 0; i < length; i++) {
    msg += (char)payload[i];
  }
  Serial.println(msg);

  // Command processing
  if (String(topic) == TOPIC_COMMANDS) {
    if (msg.equalsIgnoreCase("RESET") || msg.equalsIgnoreCase("1")) {
      resetRelay();
    } else if (msg.equalsIgnoreCase("TRIP") || msg.equalsIgnoreCase("0")) {
      tripRelay("REMOTE MANUAL TRIP");
    }
  }
}

/**
 * Reads the current sensor analog pin and calculates the RMS Current.
 * Samples are collected over a grid cycle (20ms for 50Hz) to get accurate AC RMS values.
 */
float getRMSCurrent() {
  float sumOfSquaredCurrents = 0;
  int sampleCount = 0;
  unsigned long startSampleTime = millis();
  
  // Sample window of 20ms (covers exactly 1 full AC cycle at 50Hz)
  while (millis() - startSampleTime < 20) {
    int rawValue = analogRead(PIN_ACS712);
    // Convert raw ADC reading to voltage
    float sensorVoltage = (rawValue * ADC_VREF) / ADC_RESOLUTION;
    // Calculate current based on VCC/2 zero offset and sensor sensitivity (V/A)
    float currentInstantaneous = (sensorVoltage - zeroCurrentOffset) / CURRENT_SENSITIVITY;
    
    sumOfSquaredCurrents += (currentInstantaneous * currentInstantaneous);
    sampleCount++;
  }
  
  float meanSquareCurrent = sumOfSquaredCurrents / sampleCount;
  float rmsCurrent = sqrt(meanSquareCurrent);
  
  // Noise filtering threshold (reject readings below 0.05A)
  if (rmsCurrent < 0.05) {
    rmsCurrent = 0.0;
  }
  
  return rmsCurrent;
}

/**
 * Reads the voltage sensor analog pin and calculates the RMS Voltage.
 * On real hardware, a ZMPT101B voltage transformer module is calibrated to output a shifted sine wave.
 * This simulates or reads the AC grid mains voltage.
 */
float getRMSVoltage() {
  float sumOfSquaredVoltages = 0;
  int sampleCount = 0;
  unsigned long startSampleTime = millis();

  // Calibration parameters mapping sensor analog output range to grid voltage (e.g. 230V RMS)
  const float VOLTAGE_CALIBRATION_FACTOR = 600.0; // Multiplier to map sensor AC voltage to mains AC scale
  const float voltageZeroOffset = 1.65;           // Mid-point offset

  // Sample window of 20ms (covers 1 full AC cycle)
  while (millis() - startSampleTime < 20) {
    int rawValue = analogRead(PIN_VOLTAGE);
    float sensorVoltage = (rawValue * ADC_VREF) / ADC_RESOLUTION;
    float voltageInstantaneous = (sensorVoltage - voltageZeroOffset) * VOLTAGE_CALIBRATION_FACTOR;

    sumOfSquaredVoltages += (voltageInstantaneous * voltageInstantaneous);
    sampleCount++;
  }

  float meanSquareVoltage = sumOfSquaredVoltages / sampleCount;
  float rmsVoltage = sqrt(meanSquareVoltage);
  
  // For safety/calibration in idle offline scenarios, fallback to standard reference
  // If sensor is disconnected, return 0. If it reads a steady normal voltage, return RMS.
  if (rmsVoltage < 20.0) {
    rmsVoltage = 0.0;
  }
  
  return rmsVoltage;
}

/**
 * Trips the safety relay, isolating the sub-circuit
 */
void tripRelay(String reason) {
  relayTripped = true;
  faultStatus = reason;
  
  digitalWrite(PIN_RELAY, LOW);       // Trip the relay (GPIO LOW opens circuit on active-high relays)
  digitalWrite(PIN_STATUS_LED, LOW); // Turn off Status LED or flash to indicate fault
  
  Serial.print("!!! CIRCUIT BREAKER TRIPPED !!! Reason: ");
  Serial.println(reason);

  // Send immediate status update to MQTT
  mqttClient.publish(TOPIC_STATUS, reason.c_str(), true);
  publishTelemetry();
}

/**
 * Resets the relay, closing the sub-circuit and clearing faults
 */
void resetRelay() {
  Serial.println("System reset command received. Checking grid safety limits...");
  
  // Before resetting, verify that voltage and current are currently in safe bounds
  float currentRMS = getRMSCurrent();
  float voltageRMS = getRMSVoltage();

  if (voltageRMS < VOLTAGE_MIN_LIMIT || voltageRMS > VOLTAGE_MAX_LIMIT) {
    Serial.println("Cannot reset: Grid voltage is still unstable!");
    mqttClient.publish(TOPIC_STATUS, "RESET FAILED - VOLTAGE UNSTABLE", true);
    return;
  }
  
  if (currentRMS > OVERCURRENT_LIMIT) {
    Serial.println("Cannot reset: Sub-circuit load still exceeds limits!");
    mqttClient.publish(TOPIC_STATUS, "RESET FAILED - OVERCURRENT PERSISTS", true);
    return;
  }

  // Clear faults and re-engage sub-circuit
  relayTripped = false;
  faultStatus = "NORMAL";
  digitalWrite(PIN_RELAY, HIGH);
  digitalWrite(PIN_STATUS_LED, HIGH);
  
  Serial.println("Sub-circuit successfully re-engaged. Grid status restored to NORMAL.");
  mqttClient.publish(TOPIC_STATUS, "NORMAL", true);
  publishTelemetry();
}

/**
 * Formulate metrics JSON payload and publish to MQTT topic
 */
void publishTelemetry() {
  if (!mqttClient.connected()) return;

  float currentRMS = getRMSCurrent();
  if (relayTripped) currentRMS = 0.0;
  float voltageRMS = getRMSVoltage();
  float activePower = voltageRMS * currentRMS;

  // JSON payload structure
  String payload = "{";
  payload += "\"voltage\":" + String(voltageRMS, 1) + ",";
  payload += "\"current\":" + String(currentRMS, 2) + ",";
  payload += "\"power\":" + String(activePower, 1) + ",";
  payload += "\"energy\":" + String(energyConsumedWh, 4) + ",";
  payload += "\"relay\":" + String(relayTripped ? 0 : 1) + ",";
  payload += "\"status\":\"" + faultStatus + "\"";
  payload += "}";

  mqttClient.publish(TOPIC_METRICS, payload.c_str());
}
