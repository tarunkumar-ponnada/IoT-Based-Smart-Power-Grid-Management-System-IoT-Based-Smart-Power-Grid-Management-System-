// ============================================================================
// Smart Power Grid Simulator & Dashboard Controller
// ============================================================================

// Configuration Parameters (Aligns with config.h)
const VOLTAGE_MIN = 190;
const VOLTAGE_MAX = 250;
const CURRENT_LIMIT = 5.0;

// Application State
let systemState = {
    voltage: 220.0,
    current: 2.10,
    power: 462.0,
    energy: 0.0000,
    relayClosed: true,
    status: "NORMAL",
    mqttConnected: false,
    localMode: false
};

// HTML Elements
const elMqttDot = document.getElementById("mqtt-dot");
const elMqttStatusText = document.getElementById("mqtt-status-text");
const elBrokerUrl = document.getElementById("broker-url");

// Simulator Elements
const elInputVoltage = document.getElementById("input-voltage");
const elInputCurrent = document.getElementById("input-current");
const elValVoltage = document.getElementById("val-voltage");
const elValCurrent = document.getElementById("val-current");
const elOledState = document.getElementById("oled-state");
const elOledV = document.getElementById("oled-v");
const elOledI = document.getElementById("oled-i");
const elOledP = document.getElementById("oled-p");
const elOledE = document.getElementById("oled-e");
const elOledProgressFill = document.getElementById("oled-progress-fill");
const elRelayCoilState = document.getElementById("relay-coil-state");
const elRelayLever = document.getElementById("relay-lever");
const elRelayHealthTxt = document.getElementById("relay-health-txt");
const elBtnHardwareReset = document.getElementById("btn-hardware-reset");
const elBtnClearLogs = document.getElementById("btn-clear-logs");

// LED Indicators
const elLedPwr = document.getElementById("led-pwr");
const elLedWifi = document.getElementById("led-wifi");
const elLedFlt = document.getElementById("led-flt");

// Dashboard Elements
const elDashVoltage = document.getElementById("dash-voltage");
const elDashVoltageStatus = document.getElementById("dash-voltage-status");
const elDashCurrent = document.getElementById("dash-current");
const elDashCurrentStatus = document.getElementById("dash-current-status");
const elDashPower = document.getElementById("dash-power");
const elDashPowerStatus = document.getElementById("dash-power-status");
const elDashEnergy = document.getElementById("dash-energy");
const elTerminalBody = document.getElementById("terminal-body");

// Chart Variables
let metricsChart;
const maxChartPoints = 20;
let chartLabels = [];
let chartVoltageData = [];
let chartCurrentData = [];

// ============================================================================
// Initialize Chart
// ============================================================================
function initChart() {
    const ctx = document.getElementById('metricsChart').getContext('2d');
    
    // Fill initial mock data
    for (let i = 0; i < maxChartPoints; i++) {
        chartLabels.push("");
        chartVoltageData.push(220);
        chartCurrentData.push(21); // Plotted as A * 10
    }

    metricsChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: chartLabels,
            datasets: [
                {
                    label: 'Voltage (V)',
                    data: chartVoltageData,
                    borderColor: '#00F2FE',
                    backgroundColor: 'rgba(0, 242, 254, 0.05)',
                    borderWidth: 2,
                    pointRadius: 0,
                    tension: 0.3,
                    yAxisID: 'y-voltage'
                },
                {
                    label: 'Current (A x 10)',
                    data: chartCurrentData,
                    borderColor: '#FFB300',
                    backgroundColor: 'rgba(255, 179, 0, 0.05)',
                    borderWidth: 2,
                    pointRadius: 0,
                    tension: 0.3,
                    yAxisID: 'y-current'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { display: false }
                },
                'y-voltage': {
                    type: 'linear',
                    position: 'left',
                    min: 100,
                    max: 300,
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: { color: '#9CA3AF', font: { family: 'Outfit', size: 10 } }
                },
                'y-current': {
                    type: 'linear',
                    position: 'right',
                    min: 0,
                    max: 100, // representing 0.0A to 10.0A (scaled by 10)
                    grid: { drawOnChartArea: false },
                    ticks: {
                        color: '#9CA3AF',
                        font: { family: 'Outfit', size: 10 },
                        callback: function(value) { return (value / 10).toFixed(1) + 'A'; }
                    }
                }
            }
        }
    });
}

function updateChart(voltage, current) {
    if (!metricsChart) return;
    
    chartVoltageData.shift();
    chartVoltageData.push(voltage);
    
    chartCurrentData.shift();
    chartCurrentData.push(current * 10); // scale current for visual alignment
    
    metricsChart.update('none'); // silent update
}

// ============================================================================
// Terminal Logger
// ============================================================================
function logTerminal(message, type = "serial-msg") {
    const timeStr = new Date().toLocaleTimeString();
    const logLine = document.createElement("div");
    logLine.className = `log-line ${type}`;
    logLine.innerHTML = `[${timeStr}] ${message}`;
    
    elTerminalBody.appendChild(logLine);
    elTerminalBody.scrollTop = elTerminalBody.scrollHeight;
    
    // Cap log lines
    while (elTerminalBody.children.length > 50) {
        elTerminalBody.removeChild(elTerminalBody.firstChild);
    }
}

// ============================================================================
// MQTT Connection Logic
// ============================================================================
const MQTT_BROKER = "broker.hivemq.com";
const MQTT_PORT = 8000; // WebSocket port
const CLIENT_ID = "web_smartgrid_" + Math.random().toString(16).substr(2, 6);

const TOPIC_METRICS = "smartgrid/node01/metrics";
const TOPIC_STATUS = "smartgrid/node01/status";
const TOPIC_COMMANDS = "smartgrid/node01/cmd";

let mqttClient = null;

function connectMQTT() {
    logTerminal("[MQTT]: Establishing WebSocket broker link...", "system-msg");
    elMqttDot.className = "dot idle";
    elMqttStatusText.innerText = "CONNECTING...";
    
    mqttClient = new Paho.MQTT.Client(MQTT_BROKER, Number(MQTT_PORT), "/mqtt", CLIENT_ID);
    
    mqttClient.onConnectionLost = (responseObject) => {
        systemState.mqttConnected = false;
        elMqttDot.className = "dot error";
        elMqttStatusText.innerText = "DISCONNECTED";
        elLedWifi.classList.remove("active");
        logTerminal(`[MQTT]: Connection lost: ${responseObject.errorMessage}`, "alert-msg");
        
        // Enter local simulation fallback
        if (!systemState.localMode) {
            systemState.localMode = true;
            logTerminal("[SYSTEM]: Falling back to Local Offline Simulation Mode.", "system-msg");
        }
        
        // Try reconnecting after 10s
        setTimeout(connectMQTT, 10000);
    };
    
    mqttClient.onMessageArrived = (message) => {
        const topic = message.destinationName;
        const payload = message.payloadString;
        
        logTerminal(`[MQTT RX] Topic: <b>${topic}</b> | Payload: ${payload}`, "mqtt-rx");
        
        if (topic === TOPIC_COMMANDS) {
            // Process commands just like ESP32 would
            if (payload.toUpperCase() === "RESET" || payload === "1") {
                triggerEsp32Reset();
            } else if (payload.toUpperCase() === "TRIP" || payload === "0") {
                triggerEsp32Trip("REMOTE MANUAL TRIP");
            }
        } else if (topic === TOPIC_METRICS) {
            // Cloud Dashboard receives telemetry and updates cards
            try {
                const data = JSON.parse(payload);
                updateCloudDashboard(data);
            } catch (e) {
                console.error("Failed to parse metrics payload", e);
            }
        }
    };

    const options = {
        timeout: 5,
        keepAliveInterval: 60,
        cleanSession: true,
        useSSL: false,
        onSuccess: () => {
            systemState.mqttConnected = true;
            systemState.localMode = false;
            elMqttDot.className = "dot connected";
            elMqttStatusText.innerText = "CONNECTED";
            elLedWifi.classList.add("active");
            logTerminal("[MQTT]: Connected successfully to HiveMQ broker over WebSockets!", "system-msg");
            
            // Subscribe to channels
            mqttClient.subscribe(TOPIC_COMMANDS);
            mqttClient.subscribe(TOPIC_METRICS); // Dashboard listens to the feed
            logTerminal(`[MQTT]: Subscribed to ${TOPIC_COMMANDS} & ${TOPIC_METRICS}`, "system-msg");
        },
        onFailure: (err) => {
            systemState.mqttConnected = false;
            systemState.localMode = true;
            elMqttDot.className = "dot error";
            elMqttStatusText.innerText = "OFFLINE MODE";
            elLedWifi.classList.remove("active");
            logTerminal(`[MQTT]: Connection failed: ${err.errorMessage}. Entering offline simulator.`, "alert-msg");
        }
    };

    mqttClient.connect(options);
}

function publishMQTT(topic, payload) {
    if (!systemState.mqttConnected || !mqttClient) return;
    
    try {
        const message = new Paho.MQTT.Message(payload);
        message.destinationName = topic;
        mqttClient.send(message);
        
        // Blink WiFi LED briefly on transmit
        elLedWifi.classList.remove("active");
        setTimeout(() => elLedWifi.classList.add("active"), 80);
        
        logTerminal(`[MQTT TX] Topic: <b>${topic}</b> | Payload: ${payload}`, "mqtt-tx");
    } catch (e) {
        console.error("MQTT Publish failed", e);
    }
}

// ============================================================================
// ESP32 Node Simulator Core Engine
// ============================================================================
let lastTickTime = Date.now();

function runEsp32SimulationTick() {
    const now = Date.now();
    const dt = (now - lastTickTime) / 1000; // seconds
    lastTickTime = now;

    // Read Slider Inputs representing hardware conditions
    const inputVoltage = parseFloat(elInputVoltage.value);
    const inputCurrent = parseFloat(elInputCurrent.value);
    
    // Local display updates
    elValVoltage.innerText = inputVoltage;
    elValCurrent.innerText = inputCurrent.toFixed(2);

    // Run ESP32 internal measurements
    let measuredVoltage = inputVoltage;
    let measuredCurrent = systemState.relayClosed ? inputCurrent : 0.0;
    
    // Add minor sensor noise/fluctuation for realistic readings
    if (measuredCurrent > 0.05) {
        measuredCurrent += (Math.random() - 0.5) * 0.02; // current jitter
    } else {
        measuredCurrent = 0.0;
    }
    measuredVoltage += (Math.random() - 0.5) * 0.4; // voltage jitter

    // Calculate Active Power
    let measuredPower = measuredVoltage * measuredCurrent;

    // Accumulate Energy (Wh = Power * hours)
    if (measuredPower > 0) {
        const dtHours = dt / 3600;
        systemState.energy += measuredPower * dtHours;
    }

    // Save states
    systemState.voltage = measuredVoltage;
    systemState.current = measuredCurrent;
    systemState.power = measuredPower;

    // --- AUTOMATED SAFETY CIRCUIT BREAKER LOGIC ---
    if (systemState.relayClosed) {
        // 1. Over-current fault
        if (measuredCurrent > CURRENT_LIMIT) {
            triggerEsp32Trip("OVER-CURRENT FAULT");
        }
        // 2. Voltage fluctuation (surge or brownout)
        else if (measuredVoltage < VOLTAGE_MIN || measuredVoltage > VOLTAGE_MAX) {
            triggerEsp32Trip("VOLTAGE FLUCTUATION FAULT");
        }
    }

    // Update Simulated ESP32 hardware display panel in real time
    updateEsp32HardwareUI();

    // In local simulation mode (no MQTT), bypass broker and update Cloud Dashboard directly
    if (systemState.localMode) {
        const simulatedPayload = {
            voltage: systemState.voltage,
            current: systemState.current,
            power: systemState.power,
            energy: systemState.energy,
            relay: systemState.relayClosed ? 1 : 0,
            status: systemState.status
        };
        updateCloudDashboard(simulatedPayload);
    }
}

// ESP32 Automatic Breaker Trip Action
function triggerEsp32Trip(reason) {
    if (!systemState.relayClosed) return;

    systemState.relayClosed = false;
    systemState.status = reason;
    
    // Hardware LEDs reactions
    elLedFlt.classList.add("active");
    logTerminal(`[ESP32]: SAFETY INTERRUPT! Breaker tripped. Reason: ${reason}`, "alert-msg");
    
    // Publish alert state immediately to MQTT
    publishMQTT(TOPIC_STATUS, reason);
    sendTelemetryPacket();
}

// ESP32 Reset Attempt Action
function triggerEsp32Reset() {
    logTerminal("[ESP32]: Attempting safety relay reset...", "serial-msg");

    // Pre-safety check
    const inputVoltage = parseFloat(elInputVoltage.value);
    const inputCurrent = parseFloat(elInputCurrent.value);

    if (inputVoltage < VOLTAGE_MIN || inputVoltage > VOLTAGE_MAX) {
        logTerminal("[ESP32]: Reset rejected. Mains voltage is outside safe range!", "alert-msg");
        publishMQTT(TOPIC_STATUS, "RESET FAILED - VOLTAGE UNSTABLE");
        return;
    }
    
    if (inputCurrent > CURRENT_LIMIT) {
        logTerminal("[ESP32]: Reset rejected. Load current still exceeds limits!", "alert-msg");
        publishMQTT(TOPIC_STATUS, "RESET FAILED - OVERCURRENT PERSISTS");
        return;
    }

    // Re-engage coil
    systemState.relayClosed = true;
    systemState.status = "NORMAL";
    
    elLedFlt.classList.remove("active");
    logTerminal("[ESP32]: Grid re-engaged. System state RESTORED.", "system-msg");
    
    publishMQTT(TOPIC_STATUS, "NORMAL");
    sendTelemetryPacket();
}

// Compile metrics telemetry packet
function sendTelemetryPacket() {
    const payload = JSON.stringify({
        voltage: parseFloat(systemState.voltage.toFixed(1)),
        current: parseFloat(systemState.current.toFixed(2)),
        power: parseFloat(systemState.power.toFixed(1)),
        energy: parseFloat(systemState.energy.toFixed(4)),
        relay: systemState.relayClosed ? 1 : 0,
        status: systemState.status
    });

    publishMQTT(TOPIC_METRICS, payload);
}

// ============================================================================
// UI Render Functions
// ============================================================================

// Update the simulated ESP32 physical layout
function updateEsp32HardwareUI() {
    elOledState.innerText = systemState.status;
    elOledState.className = systemState.relayClosed ? "text-normal" : "text-danger";
    
    elOledV.innerText = systemState.voltage.toFixed(1);
    elOledI.innerText = systemState.current.toFixed(2);
    elOledP.innerText = systemState.power.toFixed(1);
    elOledE.innerText = systemState.energy.toFixed(4);
    
    // Fill rating indicator
    let loadPercent = (systemState.current / CURRENT_LIMIT) * 100;
    elOledProgressFill.style.width = Math.min(loadPercent, 100) + "%";
    
    if (systemState.relayClosed) {
        elRelayCoilState.innerText = "ENERGIZED";
        elRelayCoilState.className = "coil-state state-energized";
        elRelayLever.className = "lever closed";
        elRelayHealthTxt.innerHTML = "SUB-CIRCUIT ISOLATION: <b style='color: var(--color-normal);'>CLOSED (ACTIVE)</b>";
    } else {
        elRelayCoilState.innerText = "DE-ENERGIZED";
        elRelayCoilState.className = "coil-state state-deenergized";
        elRelayLever.className = "lever open";
        elRelayHealthTxt.innerHTML = "SUB-CIRCUIT ISOLATION: <b style='color: var(--color-danger);'>OPEN (TRIPPED)</b>";
    }
}

// Update the Cloud Dashboard Cards (triggered when MQTT packet received)
function updateCloudDashboard(data) {
    elDashVoltage.innerText = data.voltage.toFixed(1);
    elDashCurrent.innerText = data.current.toFixed(2);
    elDashPower.innerText = data.power.toFixed(1);
    elDashEnergy.innerText = data.energy.toFixed(4);
    
    // Voltage status styles
    const elCardVoltage = document.getElementById("card-voltage");
    if (data.voltage < VOLTAGE_MIN) {
        elDashVoltageStatus.innerText = "GRID BROWNOUT DETECTED";
        elDashVoltageStatus.className = "tile-status text-danger";
        elCardVoltage.style.borderColor = "var(--color-danger)";
    } else if (data.voltage > VOLTAGE_MAX) {
        elDashVoltageStatus.innerText = "OVER-VOLTAGE SURGE";
        elDashVoltageStatus.className = "tile-status text-danger";
        elCardVoltage.style.borderColor = "var(--color-danger)";
    } else {
        elDashVoltageStatus.innerText = "Stable Grid Voltages";
        elDashVoltageStatus.className = "tile-status text-normal";
        elCardVoltage.style.borderColor = "var(--border-color)";
    }

    // Current status styles
    const elCardCurrent = document.getElementById("card-current");
    if (data.current > CURRENT_LIMIT) {
        elDashCurrentStatus.innerText = "GRID TRIP: OVERCURRENT";
        elDashCurrentStatus.className = "tile-status text-danger";
        elCardCurrent.style.borderColor = "var(--color-danger)";
    } else if (data.current > CURRENT_LIMIT * 0.8) {
        elDashCurrentStatus.innerText = "WARNING: HIGH LOAD DEMAND";
        elDashCurrentStatus.className = "tile-status text-warning";
        elCardCurrent.style.borderColor = "var(--color-warning)";
    } else {
        elDashCurrentStatus.innerText = "Safe Draw (Max 5.0A)";
        elDashCurrentStatus.className = "tile-status text-normal";
        elCardCurrent.style.borderColor = "var(--border-color)";
    }

    // Power status styles
    const elCardPower = document.getElementById("card-power");
    const elCardEnergy = document.getElementById("card-energy");
    if (data.relay === 0) {
        elDashPowerStatus.innerText = "CIRCUIT CLOSED - NO POWER";
        elCardPower.style.borderColor = "var(--color-danger)";
        elCardEnergy.style.borderColor = "var(--color-danger)";
    } else {
        elDashPowerStatus.innerText = "Active Load Draw";
        elCardPower.style.borderColor = "var(--border-color)";
        elCardEnergy.style.borderColor = "var(--border-color)";
    }

    // Plot metrics on chart
    updateChart(data.voltage, data.current);
}

// ============================================================================
// Event Listeners
// ============================================================================

// Slider event log outputs
elInputVoltage.addEventListener("input", (e) => {
    elValVoltage.innerText = e.target.value;
});
elInputCurrent.addEventListener("input", (e) => {
    elValCurrent.innerText = parseFloat(e.target.value).toFixed(2);
});

// Manual reset button sends reset command to commands topic
elBtnHardwareReset.addEventListener("click", () => {
    logTerminal("[SYSTEM]: Clicked Manual Reset button. Broadcasting MQTT Command...", "system-msg");
    
    if (systemState.localMode) {
        // Direct execution in local mode
        triggerEsp32Reset();
    } else {
        // Send reset command over MQTT
        publishMQTT(TOPIC_COMMANDS, "RESET");
    }
});

// Clear console log
elBtnClearLogs.addEventListener("click", () => {
    elTerminalBody.innerHTML = "";
    logTerminal("[SYSTEM]: Terminal console log cleared.", "system-msg");
});

// ============================================================================
// Main Execution Start
// ============================================================================
window.addEventListener("DOMContentLoaded", () => {
    initChart();
    
    // Connect to HiveMQ Public Broker
    connectMQTT();

    // Start simulated ESP32 internal thread (loop runs every 250ms for smooth updates)
    setInterval(runEsp32SimulationTick, 250);

    // Start simulated ESP32 cloud reporting loop (reports telemetry every 5s just like firmware)
    setInterval(() => {
        if (systemState.relayClosed || systemState.status !== "NORMAL") {
            sendTelemetryPacket();
        }
    }, 5000);
});
