const axios = require('axios');

async function testToggle() {
    try {
        console.log("Fetching status...");
        let res = await axios.get("http://localhost:5000/api/status");
        console.log("Current Status:", res.data);

        console.log("Setting to false...");
        await axios.post("http://localhost:5000/api/status", { active: false });

        res = await axios.get("http://localhost:5000/api/status");
        console.log("New Status:", res.data);
    } catch(err) {
        console.error("Error:", err.response ? err.response.data : err.message);
    }
}

testToggle();
