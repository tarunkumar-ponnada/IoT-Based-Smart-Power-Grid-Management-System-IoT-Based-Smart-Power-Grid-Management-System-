# IoT-Based Smart Power Grid Management System

A real-time, high-fidelity **Smart Power Grid Node** and **Cloud Management System** designed around an ESP32 microcontroller, ACS712 current sensors, and voltage monitoring systems. The node monitors active power lines, implements automated safety trip mechanics to isolate grid sub-circuits, and streams live telemetry to cloud visualization portals over the MQTT protocol.

This repository contains two main parts:
1. **Production-Ready Firmware (`/firmware`)**: C++ code to compile and upload directly to an ESP32 microcontroller via the Arduino IDE or PlatformIO.
2. **Interactive Simulation & Dashboard (`/dashboard`)**: A premium web-based simulator and dashboard utilizing real MQTT over WebSockets. This lets you play with grid values (voltage and load current) and visually test the safety logic, MQTT publish/subscribe cycles, and relay switching in real-time right inside your browser.

---

## System Architecture

```mermaid
graph TD
    subgraph Grid Sub-Circuit
        Mains[AC Grid Mains 230V] --> Relay[Relay Contactor]
        Relay --> V_Sensor[ZMPT101B Voltage Sensor]
        V_Sensor --> C_Sensor[ACS712 Current Sensor]
        C_Sensor --> Load[Household/Industrial Load]
    end

    subgraph ESP32 Microcontroller Node
        ADC_V[ADC Pin 35] <--- V_Sensor
        ADC_I[ADC Pin 34] <--- C_Sensor
        Relay_Ctrl[GPIO Pin 25] ---> Relay
        
        Sub_Core[Core Control Loop]
        ADC_V --> Sub_Core
        ADC_I --> Sub_Core
        Sub_Core --> Safety[Safety Trip Logic]
        Safety --> Relay_Ctrl
    end

    subgraph Cloud Infrastructure
        MQTT[HiveMQ Public MQTT Broker]
        Dashboard[Cloud Dashboard Web Interface]
    end

    Sub_Core -- MQTT Publish Telemetry --> MQTT
    MQTT -- MQTT Subscribe Data --> Dashboard
    Dashboard -- MQTT Publish Cmd: RESET/TRIP --> MQTT
    MQTT -- MQTT Subscribe Commands --> Sub_Core
```

---

## Hardware Pin Connections & Schematic

To build this system physically, connect the components to the ESP32 as outlined below:

### 1. ACS712 Current Sensor (Analog Input)
* **VCC** $\rightarrow$ ESP32 **5V** (Note: Ensure your ESP32 board provides a stable 5V output, or power the ACS712 from an external 5V source. If using a 5V sensor output on a 3.3V ESP32 ADC, a resistive voltage divider is recommended to keep the analog input within 0–3.3V).
* **GND** $\rightarrow$ ESP32 **GND**
* **OUT** $\rightarrow$ ESP32 **GPIO 34** (ADC1_CH6)
* **IP+ / IP- Pins** $\rightarrow$ Connected in *series* with the load on the live AC phase line.

### 2. ZMPT101B Voltage Sensor (Analog Input)
* **VCC** $\rightarrow$ ESP32 **5V**
* **GND** $\rightarrow$ ESP32 **GND**
* **OUT** $\rightarrow$ ESP32 **GPIO 35** (ADC1_CH7)
* **Terminal Block Pins** $\rightarrow$ Connected in *parallel* across the live and neutral AC mains lines.

### 3. Relay Contactor Module (Digital Output)
* **VCC** $\rightarrow$ ESP32 **5V** or external power
* **GND** $\rightarrow$ ESP32 **GND**
* **IN** $\rightarrow$ ESP32 **GPIO 25** (Digital Output)
* **COM / NO Pins** $\rightarrow$ Connected in *series* with the AC line before the sensors.

---

## Mathematical Equations & Sensor Calibration

### 1. RMS Current Calculation (ACS712)
The ACS712 outputs a voltage proportional to the current flow. For a zero current, the output sits at exactly $V_{CC} / 2$ (normally $2.5\text{V}$ for a $5\text{V}$ supply).

To measure the Root Mean Square (RMS) current of an AC wave, the ESP32 samples the analog pin at a high frequency over a period of exactly one full grid cycle (20 milliseconds for a $50\text{Hz}$ system).

For each sample $i$:
$$V_{\text{sensor}_i} = \frac{\text{ADC}_i \times V_{\text{ref}}}{\text{Resolution}}$$
$$I_i = \frac{V_{\text{sensor}_i} - V_{\text{offset}}}{\text{Sensitivity}}$$

Where:
* $V_{\text{ref}} = 3.3\text{V}$ (ESP32 Internal Reference)
* $\text{Resolution} = 4095$ (12-bit ADC)
* $V_{\text{offset}} = \text{Voltage at zero current}$ (calibrated dynamically during boot)
* $\text{Sensitivity} = 0.066\text{ V/A}$ (for 30A model), $0.100\text{ V/A}$ (20A model), or $0.185\text{ V/A}$ (5A model).

After collecting $N$ samples, the RMS Current is computed as:
$$I_{\text{RMS}} = \sqrt{\frac{1}{N} \sum_{i=1}^{N} I_i^2}$$

### 2. RMS Voltage Calculation (ZMPT101B)
The ZMPT101B is an active voltage transformer that maps AC mains voltages down to a safe low-voltage sine wave centered around an offset. Similar to the current calculation, we sample the voltage waveform over a full cycle:

$$V_{\text{inst}_i} = (V_{\text{sensor}_i} - V_{\text{offset}}) \times \text{Calibration Factor}$$
$$V_{\text{RMS}} = \sqrt{\frac{1}{N} \sum_{i=1}^{N} V_{\text{inst}_i}^2}$$

### 3. Active Power & Energy Accumulation
Assuming a resistive load (Power Factor $\approx 1.0$), Active Power $P$ in Watts is:
$$P = V_{\text{RMS}} \times I_{\text{RMS}}$$

Energy consumption in Watt-hours ($E$) is integrated continuously:
$$E_{n} = E_{n-1} + \left( P \times \Delta t \right)$$
where $\Delta t$ is the elapsed time in hours.

---

## Safety Threshold Limits

* **Voltage Safe Zone**: $190\text{V} - 250\text{V}$ AC.
  * If $V < 190\text{V}$ (Brownout) or $V > 250\text{V}$ (Overvoltage surge), the relay trips instantly.
* **Current Trip Point**: $5.0\text{A}$.
  * If $I > 5.0\text{A}$ (Overcurrent / Short Circuit), the relay trips instantly.
* **Manual Override**: The relay can be manually tripped (`TRIP` command) or reset (`RESET` command) via MQTT, provided sensor readings have returned to safe bounds.

---

## How to Run the Simulator

You can test the entire system's functionality (including safety trips and real MQTT publish/subscribe behavior) without hardware:

1. Locate the file [dashboard/index.html](file:///c:/Users/ponna/OneDrive/Desktop/tarun%20p1/dashboard/index.html) in this directory.
2. Double-click to open it in any web browser.
3. Observe the connection status. It will automatically connect to a public MQTT broker (`broker.hivemq.com:8000`).
4. **Interact**:
   * Drag the **AC Line Voltage** slider to $<190\text{V}$ or $>250\text{V}$ to trigger a voltage trip.
   * Drag the **Current** slider to $>5.0\text{A}$ to trigger an over-current trip.
   * Watch the simulated ESP32 OLED update, the status LEDs turn red, and the relay lever snap open.
   * Look at the **Cloud Dashboard Cards** on the right. They update dynamically as MQTT messages are received.
   * Watch the **Console Monitor** at the bottom to see real-time MQTT packets (`smartgrid/node01/metrics`) and device serial outputs.
   * Reset the system by clicking the **MANUAL RELAY RESET** button on the ESP32 simulator.

---

## Compiling & Flashing Firmware

1. Install the **Arduino IDE** (or use VS Code with PlatformIO).
2. Install the **PubSubClient** library via the Library Manager.
3. Open [firmware/smart_grid_node/smart_grid_node.ino](file:///c:/Users/ponna/OneDrive/Desktop/tarun%20p1/firmware/smart_grid_node/smart_grid_node.ino).
4. Edit [firmware/smart_grid_node/config.h](file:///c:/Users/ponna/OneDrive/Desktop/tarun%20p1/firmware/smart_grid_node/config.h) to configure:
   * Your Wi-Fi SSID and Password.
   * Your custom MQTT server details (or ThingSpeak configuration if preferred).
5. Select your target **ESP32 Dev Module** from the Tools $\rightarrow$ Board menu.
6. Connect your ESP32 board to your computer via USB.
7. Click the **Upload** arrow to compile and flash. Open the Serial Monitor at `115200` baud rate to observe startup telemetry and calibration logs.
