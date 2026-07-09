# IoT-Based Smart Power Grid Management System: Comprehensive Engineering Guide

This document provides a complete, A-to-Z engineering explanation of the **IoT-Based Smart Power Grid Management System**. Whether you are a student, hobbyist, or embedded systems developer, this guide will walk you through the core concepts, hardware physics, mathematical formulas, firmware architecture, and communication layers of this project from the ground up.

---

## 1. Project Overview & Motivation

In traditional power distribution networks, monitoring grid health and executing safety isolation is done manually or using slow, localized hardware breakers. As grids transition toward decentralized renewable energy sources, **smart grids** are needed to monitor grid parameters in real-time, detect faults instantly, isolate problematic sub-circuits, and transmit diagnostic data to central control dashboards.

This project implements a single **Smart Power Grid Node** that monitors active AC lines. 

### Key Capabilities:
1. **Real-time Monitoring**: Tracks Line Voltage ($V$), Load Current ($I$), Active Power ($P$), and Cumulative Energy Consumed ($E$).
2. **Automated Safety Breaker (Trip)**: Constantly audits grid health. If a severe voltage surge, brownout (voltage drop), or over-current load (short circuit/overload) occurs, it trips a digital relay within milliseconds to isolate downstream appliances.
3. **Cloud Synchronization**: Uses the lightweight **MQTT** protocol to stream JSON telemetry packets to a central cloud dashboard (e.g., ThingSpeak or HiveMQ) for remote logging and alerts.
4. **Remote Management**: Listens to command topics, allowing grid operators to manually trip or reset the breaker remotely.

---

## 2. Hardware Components & Operating Principles

The system is built on a modular hardware topology centered around the **ESP32** microcontroller.

```
       +--------------------------------------------------------+
       |                     AC LINE (230V)                     |
       +--------------------------------------------------------+
            |                                         |
            v                                         v
   +------------------+                      +------------------+
   |   Relay Switch   |                      |    ZMPT101B      |
   |   (Isolator)     |                      |  Voltage Sensor  |
   +------------------+                      +------------------+
            |                                         |
            +------------> [ACS712 Current]           |
                           [    Sensor    ]           |
                                   |                  |
                                   v                  v
                            +----------------------------+
                            |       ESP32 Micro          |
                            |  [GPIO 25]  [GPIO 34] [35] |
                            +----------------------------+
```

### A. ESP32 Microcontroller
The ESP32 is the brain of the node.
* **Why it's chosen**: It features a high-performance $240\text{ MHz}$ dual-core CPU, integrated Wi-Fi and Bluetooth, and multiple high-resolution **Analog-to-Digital Converter (ADC)** channels.
* **Function**: It samples voltage and current analog wave signals, runs math equations to compute RMS values, controls the relay output, runs the safety checking algorithm, and manages MQTT network connections.

### B. ACS712 Current Sensor
The ACS712 is an analog current sensor based on the **Hall Effect**.
* **Operating Principle**: The AC current flows through an internal copper conduction path near an integrated Hall IC. As current passes through this copper path, it generates a magnetic field proportional to the current. The Hall IC detects this magnetic field and converts it into a proportional voltage signal.
* **microcontroller interfacing**: The sensor is powered with $5\text{V}$. For zero current, the sensor output is exactly $V_{CC} / 2$ ($2.5\text{V}$). As AC current swings positive and negative, the output voltage swings above and below $2.5\text{V}$.
* **Hardware Limit Warning**: ESP32 input pins can only handle up to $3.3\text{V}$. Since the ACS712 outputs up to $5\text{V}$, a resistive voltage divider (e.g., $10\text{k}\Omega$ and $20\text{k}\Omega$) must be used on the signal line to scale the $0-5\text{V}$ output down to a safe $0-3.3\text{V}$ range for the ESP32.

### C. ZMPT101B Voltage Transformer Module
AC mains voltage ($230\text{V}$ RMS) is too high to measure directly. The ZMPT101B module uses a high-precision micro-transformer to step down the high voltage.
* **Operating Principle**: High AC voltage passes through a series resistor into the primary coil of the transformer. The secondary coil outputs a proportional micro-current. An onboard operational amplifier (Op-Amp) circuit converts this current into a voltage waveform and adds a DC bias offset (normally $1.65\text{V}$) so the entire waveform sits in positive voltage space ($0\text{V} - 3.3\text{V}$), matching the ESP32's ADC inputs.

### D. Solid State / Electromagnetic Relay
The relay behaves as a smart circuit breaker.
* **Operating Principle**: A low-power DC control signal from the ESP32 (GPIO 25) energizes an electromagnetic coil inside the relay. This pulls a mechanical contact arm down, closing the high-voltage AC circuit. De-energizing the coil releases the contact arm, physically breaking the AC line and isolating the sub-grid load.

---

## 3. Mathematical Physics & Signal Processing

Because alternating current (AC) voltage and current change direction 50 or 60 times a second, reading a single point in time is not enough. We must calculate **Root Mean Square (RMS)** values.

### Why RMS?
If you average an AC sine wave over time, the positive and negative halves cancel out, resulting in a net average of $0\text{V}$ and $0\text{A}$. However, work is still being done. Root Mean Square (RMS) calculates the effective voltage and current of an AC wave. It represents the equivalent DC voltage or current that would deliver the same amount of power to a resistive load.

```
  AC Voltage Waveform
      ^
 325V |      .---.
      |     /     \  <-- Peak Voltage V_peak (~325V)
 230V |----+-------+-------+--> RMS Voltage V_RMS (~230V)
      |   /         \
   0V +--+-----------+-----------+---> Time (ms)
      |               \         /
-325V |                '-------'
      v  |<-- 20ms (One Cycle) ->|
```

### The RMS Formula:
For a continuous wave $f(t)$, the RMS value over a period $T$ is:
$$X_{\text{RMS}} = \sqrt{\frac{1}{T} \int_{0}^{T} [f(t)]^2 dt}$$

In firmware, we sample the waveform discretely at a high frequency. The formula becomes:
$$X_{\text{RMS}} = \sqrt{\frac{1}{N} \sum_{i=1}^{N} x_i^2}$$
where:
* $N$ is the total number of samples collected.
* $x_i$ is the individual instantaneous value of sample $i$.

### Step-by-Step Discrete Sampling Algorithm:
To capture an accurate RMS reading, the sampling loop must span exactly one or more full AC cycles. For a $50\text{Hz}$ grid, one cycle takes:
$$T = \frac{1}{50\text{ Hz}} = 20\text{ milliseconds}$$

Here is how the ESP32 processes this in code:
1. **Define a Sample Window**: Set a timer to sample for exactly $20\text{ms}$.
2. **Collect Samples**: Read the ADC pin as fast as possible.
3. **Convert ADC to Voltage**: 
   $$V_{\text{sensor}_i} = \frac{\text{ADC}_i \times 3.3\text{V}}{4095}$$
4. **Remove the Offset**: The AC wave is shifted by a DC bias (e.g., $1.65\text{V}$). Subtract the calibrated zero-current offset to center the wave at $0.0\text{V}$:
   $$V_{\text{instantaneous}_i} = V_{\text{sensor}_i} - V_{\text{offset}}$$
5. **Convert to Electrical Units**:
   * For Current: $I_i = V_{\text{instantaneous}_i} / \text{Sensitivity}$ (where Sensitivity is in V/A).
   * For Voltage: $V_i = V_{\text{instantaneous}_i} \times \text{Voltage Calibration Factor}$.
6. **Square the Values**: Multiply each reading by itself ($x_i^2$) and add it to a running sum.
7. **Calculate the Mean Square**: Divide the sum by the sample count $N$.
8. **Take the Square Root**: Compute the square root of the mean to get the RMS value.

### Power & Energy Calculations:
* **Active Power ($P$)**: Calculated in Watts:
  $$P = V_{\text{RMS}} \times I_{\text{RMS}} \times \text{PF}$$
  *(For simplicity, this system assumes a resistive load with a Power Factor $\text{PF} = 1.0$)*.
* **Cumulative Energy ($E$)**: Energy is power consumed over time. The firmware tracks the time difference ($\Delta t$ in hours) between calculations and increments the energy total:
  $$E_{\text{accumulated}} = E_{\text{previous}} + \left( P \times \Delta t \right) \text{ Watt-hours}$$

---

## 4. Firmware Logic Design

The firmware runs a non-blocking state machine in the main `loop()`, ensuring the safety checks are checked frequently while MQTT network communication is handled in the background.

```
       +------------------------------------+
       |              STARTUP               |
       |  Init Pins, WiFi & Serial Console   |
       +------------------------------------+
                         |
                         v
       +------------------------------------+
       |        SENSOR CALIBRATION          |
       | Sample ACS712 to establish Offset  |
       +------------------------------------+
                         |
                         v
 +---> +------------------------------------+
 |     |          READ SENSORS              |
 |     | Sample V & I over a 20ms AC Cycle  |
 |     +------------------------------------+
 |                       |
 |                       v
 |     +------------------------------------+
 |     |        CALCULATE METRICS           |
 |     | Compute V_RMS, I_RMS, Power, Wh   |
 |     +------------------------------------+
 |                       |
 |                       v
 |     +------------------------------------+
 |  No |      ARE WE IN A FAULT STATE?      |
 |  +--|  V < 190V, V > 250V, or I > 5.0A   |
 |  |  +------------------------------------+
 |  |                    | Yes
 |  |                    v
 |  |  +------------------------------------+
 |  |  |           TRIP RELAY               |
 |  |  | De-energize coil, publish alarm    |
 |  |  +------------------------------------+
 |  |                    |
 |  +<-------------------+
 |  |
 |  v
 |  [Every 5 Seconds] -> Publish Telemetry JSON & Check MQTT Queue
 +--+
```

### Critical Design Decision: Non-Blocking Reconnections
Standard network routines often use `delay()` statements when retrying connections, which halts code execution. In a smart grid node, **blocking delays are unacceptable** because the microcontroller would stop auditing sensor data while trying to reconnect to Wi-Fi. If a short-circuit occurred during a reconnection delay, the safety relay would fail to trip.

To prevent this, the firmware uses timer comparisons (`millis()`) to handle reconnect attempts in a non-blocking manner. Sensor reading and safety logic run on every cycle of the main loop, independent of network status.

---

## 5. Network & Communication Architecture (MQTT)

This project uses the **Message Queuing Telemetry Transport (MQTT)** protocol.

### Why MQTT?
MQTT is a lightweight publish-subscribe messaging protocol. It is ideal for resource-constrained microcontrollers like the ESP32 because it has a tiny footprint, uses minimal network bandwidth, and maintains an open connection with a broker to push updates instantly.

```
  +-------------+                     +------------------+
  |  ESP32 Grid | -- Publish Metrics -> |                  |
  |  Node 01    | <-- Sub Commands ---- |                  |
  +-------------+                       |   MQTT Broker    |
                                        | (broker.hivemq)  |
  +-------------+                       |                  |
  |  Web UI     | -- Publish Commands -> |                  |
  |  Dashboard  | <-- Sub Metrics ----- |                  |
  +-------------+                     +------------------+
```

### Topic Registry Structure:
1. **`smartgrid/node01/metrics` (Publish)**:
   * The ESP32 publishes sensor readings to this topic every 5 seconds.
   * **Payload Format (JSON)**:
     ```json
     {
       "voltage": 220.4,
       "current": 1.45,
       "power": 319.6,
       "energy": 0.0412,
       "relay": 1,
       "status": "NORMAL"
     }
     ```
2. **`smartgrid/node01/status` (Publish - Retained)**:
   * The ESP32 publishes status updates here (e.g., `NORMAL`, `OVER-CURRENT FAULT`, `VOLTAGE FLUCTUATION FAULT`). These messages are set as "retained" so any new client connecting to the network immediately knows the current state of the node.
3. **`smartgrid/node01/cmd` (Subscribe)**:
   * The ESP32 listens to this topic for manual override instructions.
   * **Supported Commands**:
     * `RESET` or `1`: Instructs the ESP32 to clear fault states and close the relay to re-energize the circuit.
     * `TRIP` or `0`: Instructs the ESP32 to immediately open the relay, isolating the sub-circuit.

---

## 6. How the Simulation Works

Because running physical embedded microcontrollers directly in a local workspace is not possible, this project includes a complete **Hardware Simulator** that runs in the browser alongside the cloud dashboard.

### Simulator Mechanics (`app.js` & `index.html`):
1. **Microcontroller Simulation**: A JavaScript loop runs every 250ms, mimicking the ESP32's processing loop.
2. **Simulated Hardware Inputs**: Sliders let you manually adjust the input grid voltage and current, simulating changes in the physical electrical grid.
3. **Firmware Emulation**: The JavaScript code runs the exact safety trip and reset logic defined in the C++ firmware. If you drag the sliders out of bounds, it de-energizes the simulated relay coil, breaks the circuit, and sets the current draw to zero.
4. **WebSocket MQTT Connection**: The browser uses the Paho MQTT client to connect to `broker.hivemq.com` over WebSockets (port 8000).
   * **Bidirectional Sync**: The simulator publishes telemetry data to the broker, and the dashboard subscribes to that same feed to update its charts and gauges.
   * **Offline Fallback**: If network or port restrictions block WebSockets, the script automatically falls back to **Local Simulation Mode**, updating the UI controls directly so you can still test all the safety features.
5. **Console Log Monitor**: Displays live terminal logs, showing ESP32 boot processes, calibration reports, relay trips, and MQTT transmission packets.
