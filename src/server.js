require("dotenv").config();
const express = require("express");
const path = require("path");
const customersRouter = require("./routes/customers");
const stampsRouter = require("./routes/stamps");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

// API routes
app.use("/api/customers", customersRouter);
app.use("/api/customers", stampsRouter);

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "OSP Digital Stamp" });
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`OSP Digital Stamp server running on http://localhost:${PORT}`);
});

module.exports = app;
