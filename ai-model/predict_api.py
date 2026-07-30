from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import joblib
import numpy as np
import pandas as pd
import uvicorn

# Load trained model
model = joblib.load("rockfall_model.pkl")

app = FastAPI()

# Add CORS Middleware to allow requests from any origin
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Define request body schema
class SensorData(BaseModel):
    vibration: float
    slopeAngle: float
    rainfall: float
    temperature: float

@app.get("/")
def home():
    return {"message": "Rockfall AI Model Running"}

@app.post("/predict")
def predict(data: SensorData):
    # Construct a DataFrame with feature names to match how the model was trained
    input_data = pd.DataFrame([{
        "vibration": data.vibration,
        "slopeAngle": data.slopeAngle,
        "rainfall": data.rainfall,
        "temperature": data.temperature
    }])
    
    prediction = model.predict(input_data)
    probabilities = model.predict_proba(input_data)[0]
    
    # Extract classes from the trained model
    classes = model.classes_
    prob_map = dict(zip(classes, probabilities))
    
    # Calculate a 0-100 score based on probabilities: High = 100, Medium = 50, Low = 0
    score = prob_map.get("High", 0) * 100 + prob_map.get("Medium", 0) * 50
    risk_score = round(score, 2)

    return {
        "riskLevel": str(prediction[0]),
        "riskScore": risk_score
    }

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8001)