const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const { agentResponse } = require("./agent");
const path = require("path");

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Simple in-memory rate limiter
const messageCount = {};
const DAILY_LIMIT = 2;
const RESET_INTERVAL = 24 * 60 * 60 * 1000; // 24 hours

// Reset counts every 24 hours
setInterval(() => {
  for (let ip in messageCount) {
    messageCount[ip] = 0;
  }
}, RESET_INTERVAL);

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.get("/", (req, res) => {
  res.render("index", { query: "", result: null, error: null });
});

app.post("/ask", async (req, res) => {
  try {
    const { query } = req.body;
    const userIP = req.ip || req.connection.remoteAddress;

    // Init count
    if (!messageCount[userIP]) messageCount[userIP] = 0;

    // Check limit
    if (messageCount[userIP] >= DAILY_LIMIT) {
      return res
        .status(429)
        .json({ error: "You've reached your daily message limit." });
    }

    if (!query) return res.status(400).json({ error: "Query is required" });

    messageCount[userIP]++;

    const result = await agentResponse(query);
    res.json({ answer: result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`API running on port ${PORT}`));
