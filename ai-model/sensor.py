import requests
import random
import time

URL = "http://localhost:5000/api/sensor"
STATUS_URL = "http://localhost:5000/api/sensor/status"

locations = ["Zone A - Deep Shaft", "Zone B - Main Tunnel", "Zone C - North Entry", "Zone D - Lower Level"]

# Maintain state for each zone to ensure smooth transitions (avoiding jumping between safe/hazard)
state = {
    loc: {
        "vibration": round(random.uniform(0.1, 0.4), 2),
        "slopeAngle": random.randint(20, 25),
        "rainfall": random.randint(0, 2),
        "temperature": random.randint(20, 25)
    } for loc in locations
}

def get_next_value(current, min_val, max_val, max_step, is_float=False):
    if is_float:
        step = random.uniform(-max_step, max_step)
        next_val = max(min_val, min(max_val, current + step))
        return round(next_val, 2)
    else:
        step = random.randint(-max_step, max_step)
        next_val = max(min_val, min(max_val, current + step))
        return next_val

while True:
    try:
        status_response = requests.get(STATUS_URL, timeout=2)
        if status_response.status_code == 200:
            status_data = status_response.json()
            if not status_data.get("active", True):
                time.sleep(3)
                continue
    except Exception as e:
        pass

    location = random.choice(locations)
    
    # Update state gradually (Random Walk)
    state[location]["vibration"] = get_next_value(state[location]["vibration"], 0.1, 2.0, 0.15, True)
    state[location]["slopeAngle"] = get_next_value(state[location]["slopeAngle"], 15, 60, 2, False)
    state[location]["rainfall"] = get_next_value(state[location]["rainfall"], 0, 20, 1, False)
    state[location]["temperature"] = get_next_value(state[location]["temperature"], 15, 45, 1, False)

    payload = {
        "location": location,
        "vibration": state[location]["vibration"],
        "slopeAngle": state[location]["slopeAngle"],
        "rainfall": state[location]["rainfall"],
        "temperature": state[location]["temperature"]
    }

    try:
        response = requests.post(URL, json=payload)
        print("Sent:", payload)
    except:
        print("Server not running")

    # Send data every 4 seconds to slow down the updates slightly
    time.sleep(4)