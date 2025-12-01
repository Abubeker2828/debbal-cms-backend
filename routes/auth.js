const express = require("express");
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require("../db");
const { authenticateToken } = require("../middleware/auth");

const router = express.Router();

// Login endpoint
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password required" });
    }

    // Find active user
    const userResult = await pool.query(
      `SELECT id, username, email, password_hash, full_name, role, is_active 
       FROM users WHERE username = $1 AND is_active = true`,
      [username]
    );

    if (userResult.rows.length === 0) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const user = userResult.rows[0];
    
    // Verify password
    const isValid = await bcrypt.compare(password, user.password_hash);
    
    if (!isValid) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    // Update last login
    await pool.query(
      'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
      [user.id]
    );

    // Generate JWT token
    const token = jwt.sign(
      { 
        userId: user.id,
        username: user.username,
        role: user.role 
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    // Return user info (without password)
    res.json({ 
      success: true, 
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role
      }
    });

  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Login failed" });
  }
});

// Verify token and get user profile
router.get("/profile", authenticateToken, async (req, res) => {
  try {
    res.json({ 
      success: true, 
      user: req.user 
    });
  } catch (error) {
    console.error("Profile error:", error);
    res.status(500).json({ error: "Failed to get profile" });
  }
});

// Verify token endpoint (for frontend to check if still valid)
router.post("/verify", authenticateToken, async (req, res) => {
  try {
    res.json({ 
      valid: true, 
      user: req.user 
    });
  } catch (error) {
    console.error("Verify error:", error);
    res.status(500).json({ error: "Token verification failed" });
  }
});

// Logout (frontend just removes token, but we can track if needed)
router.post("/logout", authenticateToken, async (req, res) => {
  try {
    // In a real app, you might add token to a blacklist
    // For now, just acknowledge logout
    res.json({ success: true, message: "Logged out successfully" });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(500).json({ error: "Logout failed" });
  }
});

// Get all users (admin and manager only)
router.get("/users", authenticateToken, async (req, res) => {
  try {
    // Only admin and manager can view all users
    if (req.user.role !== 'admin' && req.user.role !== 'manager') {
      return res.status(403).json({ error: "Admin or Manager access required" });
    }

    let query = `
      SELECT id, username, email, full_name, role, is_active, last_login, created_at 
      FROM users 
    `;
    
    // Managers can only see non-admin users
    if (req.user.role === 'manager') {
      query += ` WHERE role != 'admin' `;
    }
    
    query += ` ORDER BY created_at DESC`;

    const usersResult = await pool.query(query);

    res.json({ 
      success: true,
      users: usersResult.rows 
    });
  } catch (error) {
    console.error("Get users error:", error);
    res.status(500).json({ error: "Failed to get users" });
  }
});

// Create new user (admin and manager)
router.post("/users", authenticateToken, async (req, res) => {
  try {
    // Allow admin and manager to create users
    if (req.user.role !== 'admin' && req.user.role !== 'manager') {
      return res.status(403).json({ error: "Admin or Manager access required" });
    }

    const { username, email, password, full_name, role } = req.body;
    
    if (!username || !email || !password || !full_name || !role) {
      return res.status(400).json({ error: "All fields are required" });
    }

    // Managers cannot create admin users
    if (req.user.role === 'manager' && role === 'admin') {
      return res.status(403).json({ error: "Managers cannot create admin users" });
    }

    // Check if user already exists
    const existingUser = await pool.query(
      'SELECT id FROM users WHERE username = $1 OR email = $2',
      [username, email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: "Username or email already exists" });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, full_name, role) 
       VALUES ($1, $2, $3, $4, $5) 
       RETURNING id, username, email, full_name, role, is_active, created_at`,
      [username, email, hashedPassword, full_name, role]
    );

    res.status(201).json({ 
      success: true,
      user: result.rows[0],
      message: "User created successfully"
    });
  } catch (error) {
    console.error("Create user error:", error);
    res.status(500).json({ error: "Failed to create user" });
  }
});

// Update user (admin and manager with restrictions)
router.put("/users/:id", authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { username, email, full_name, role, is_active } = req.body;

    // Only admin and manager can update users
    if (req.user.role !== 'admin' && req.user.role !== 'manager') {
      return res.status(403).json({ error: "Admin or Manager access required" });
    }

    // Validate required fields
    if (!username || !email || !full_name || !role) {
      return res.status(400).json({ error: "All fields are required" });
    }

    // Check if user exists
    const existingUser = await pool.query(
      'SELECT id, role FROM users WHERE id = $1',
      [id]
    );

    if (existingUser.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const targetUser = existingUser.rows[0];

    // Permission checks
    if (req.user.role === 'manager') {
      // Managers cannot modify admin users
      if (targetUser.role === 'admin') {
        return res.status(403).json({ error: "Managers cannot modify admin users" });
      }
      // Managers cannot set role to admin
      if (role === 'admin') {
        return res.status(403).json({ error: "Managers cannot set role to admin" });
      }
    }

    // Prevent users from modifying themselves in certain ways
    if (parseInt(id) === req.user.id) {
      if (role !== req.user.role) {
        return res.status(400).json({ error: "Cannot change your own role" });
      }
      if (is_active === false) {
        return res.status(400).json({ error: "Cannot deactivate your own account" });
      }
    }

    // Update user
    const result = await pool.query(
      `UPDATE users 
       SET username = $1, email = $2, full_name = $3, role = $4, is_active = $5, updated_at = CURRENT_TIMESTAMP
       WHERE id = $6 
       RETURNING id, username, email, full_name, role, is_active, last_login, created_at`,
      [username, email, full_name, role, is_active, id]
    );

    res.json({ 
      success: true,
      user: result.rows[0],
      message: "User updated successfully"
    });
  } catch (error) {
    console.error("Update user error:", error);
    res.status(500).json({ error: "Failed to update user" });
  }
});

// Delete user (admin only)
router.delete("/users/:id", authenticateToken, async (req, res) => {
  try {
    // Only admin can delete users
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: "Admin access required" });
    }

    const { id } = req.params;

    // Prevent deleting yourself
    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ error: "Cannot delete your own account" });
    }

    // Check if user exists
    const existingUser = await pool.query(
      'SELECT id FROM users WHERE id = $1',
      [id]
    );

    if (existingUser.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    // Delete user
    await pool.query('DELETE FROM users WHERE id = $1', [id]);

    res.json({ 
      success: true,
      message: "User deleted successfully"
    });
  } catch (error) {
    console.error("Delete user error:", error);
    res.status(500).json({ error: "Failed to delete user" });
  }
});

module.exports = router;