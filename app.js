const express = require("express");
const cors = require("cors");
require("dotenv").config();

// Import routes
const clientRoutes = require("./routes/clients");
const reminderRoutes = require("./routes/reminders");
const authRoutes = require("./routes/auth");

const app = express();
const PORT = process.env.PORT || 3002;

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use("/api/clients", clientRoutes);
app.use("/api/reminders", reminderRoutes);
app.use("/api/auth", authRoutes);

// Health check endpoint
app.get("/api/health", (req, res) => {
  res.status(200).json({ 
    message: "Multi-user CRM server is running",
    timestamp: new Date().toISOString()
  });
});

// Root endpoint
app.get("/", (req, res) => {
  res.json({ 
    message: "Welcome to Debbal Multi-User CRM API",
    version: "1.0.0",
    endpoints: {
      auth: "/api/auth",
      clients: "/api/clients", 
      reminders: "/api/reminders"
    }
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Multi-user CRM server running on port ${PORT}`);
  console.log(`📊 Database: ${process.env.DB_NAME}`);
  console.log(`🔐 Auth: JWT with role-based access`);
});