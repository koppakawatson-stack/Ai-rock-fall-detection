const express = require("express");
const router = express.Router();
const axios = require("axios");

const SensorData = require("../models/sensorData");

let isSensorActive = true;

// GET sensor active status (renamed to avoid proxy conflict with /api/status → geospatial)
router.get("/sensor/status", (req, res) => {
  res.json({ active: isSensorActive });
});

// POST sensor active status
router.post("/sensor/status", (req, res) => {
  const { active } = req.body;
  if (typeof active === "boolean") {
    isSensorActive = active;
    res.json({ message: "Sensor status updated", active: isSensorActive });
  } else {
    res.status(400).json({ error: "Invalid status value" });
  }
});

// POST sensor data
router.post("/sensor", async (req, res) => {

  try {

    const { location, vibration, slopeAngle, rainfall, temperature } = req.body;

    // call AI prediction API
    const aiResponse = await axios.post("http://127.0.0.1:8001/predict", {
      vibration,
      slopeAngle,
      rainfall,
      temperature
    });

    const riskLevel = aiResponse.data.riskLevel;
    const riskScore = aiResponse.data.riskScore || 0;

    // Calculate trend from last 3 documents for this location
    const recentData = await SensorData.find({ location })
      .sort({ createdAt: -1 })
      .limit(3);

    let trendAlert = false;
    if (recentData.length === 3) {
      // If vibration or slope has strictly increased 3 times in a row
      const isVibrationIncreasing = 
        vibration > recentData[0].vibration && 
        recentData[0].vibration > recentData[1].vibration &&
        recentData[1].vibration > recentData[2].vibration;
        
      const isSlopeIncreasing = 
        slopeAngle > recentData[0].slopeAngle && 
        recentData[0].slopeAngle > recentData[1].slopeAngle &&
        recentData[1].slopeAngle > recentData[2].slopeAngle;

      if (isVibrationIncreasing || isSlopeIncreasing) {
        trendAlert = true;
      }
    }

    // save to database
    const newData = new SensorData({
      location,
      vibration,
      slopeAngle,
      rainfall,
      temperature,
      riskLevel,
      riskScore,
      trendAlert
    });

    await newData.save();

    res.json({
      message: "Sensor data saved with AI prediction",
      data: newData
    });

  } catch (error) {

    console.log(error.message);

    res.status(500).json({
      error: "AI prediction failed"
    });

  }

});

// GET sensor data
router.get("/sensor", async (req, res) => {

  const data = await SensorData.find().sort({ createdAt: -1 }).limit(50);

  res.json(data);

});

module.exports = router;