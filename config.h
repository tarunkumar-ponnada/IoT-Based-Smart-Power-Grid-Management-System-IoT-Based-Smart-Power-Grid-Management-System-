#ifndef CONFIG_H
#define CONFIG_H

// ==========================================
// Network Configuration
// ==========================================
#define WIFI_SSID       "YOUR_WIFI_SSID"
#define WIFI_PASSWORD   "YOUR_WIFI_PASSWORD"

// ==========================================
// MQTT & ThingSpeak Broker Settings
// ==========================================
// Standard MQTT settings (e.g., HiveMQ public broker)
#define MQTT_BROKER     "broker.hivemq.com"
#define MQTT_PORT       1883
#define MQTT_CLIENT_ID  "ESP32_SmartGridNode_01"

// MQTT Pub/Sub Topics
#define TOPIC_METRICS   "smartgrid/node01/metrics"
#define TOPIC_STATUS    "smartgrid/node01/status"
#define TOPIC_COMMANDS  "smartgrid/node01/cmd"

// ThingSpeak Channel settings (if publishing directly to ThingSpeak via MQTT)
// ThingSpeak MQTT broker is mqtt3.thingspeak.com (port 1883)
#define TS_MQTT_BROKER  "mqtt3.thingspeak.com"
#define TS_CHANNEL_ID   "YOUR_CHANNEL_ID"
#define TS_API_KEY      "YOUR_WRITE_API_KEY"

// ==========================================
// Hardware Pin Definitions
// ==========================================
#define PIN_ACS712      34   // Analog Input pin for ACS712 Current Sensor
#define PIN_VOLTAGE     35   // Analog Input pin for Voltage Divider/Sensor
#define PIN_RELAY       25   // Digital Output pin to control the Safety Relay
#define PIN_STATUS_LED  2    // Built-in status indicator LED (GPIO 2 on ESP32 DevKit)

// ==========================================
// Calibration & Safety Thresholds
// ==========================================
// ACS712 Sensor Sensitivity (66 mV/A for 30A model, 100 mV/A for 20A, 185 mV/A for 5A)
#define CURRENT_SENSITIVITY    0.066  // Sensitivity in V/A (e.g., 66mV/A for ACS712-30A)
#define ADC_RESOLUTION         4095.0 // ESP32 12-bit ADC
#define ADC_VREF               3.3    // ESP32 ADC Reference Voltage (V)
#define CALIBRATION_SAMPLES    1000   // Number of samples for zero-current offset calibration

// Grid Limits
#define VOLTAGE_MIN_LIMIT      190.0  // Lower safe voltage bound (Volts)
#define VOLTAGE_MAX_LIMIT      250.0  // Upper safe voltage bound (Volts)
#define OVERCURRENT_LIMIT      5.0    // Over-current fault trigger threshold (Amps)

// Control Timing
#define REPORT_INTERVAL        5000   // Reporting interval to Cloud/Serial in ms

#endif // CONFIG_H
