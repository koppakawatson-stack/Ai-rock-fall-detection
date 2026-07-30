const mongoose = require("mongoose");

const SensorSchema = new mongoose.Schema({
  location: String,
  vibration: Number,
  slopeAngle: Number,
  rainfall: Number,
  temperature: Number,
  riskLevel: String,
  riskScore: Number,
  trendAlert: Boolean,
  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model("SensorData", SensorSchema);