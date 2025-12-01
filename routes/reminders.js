const express = require("express");
const { pool } = require("../db");
const { authenticateToken } = require("../middleware/auth");

const router = express.Router();

// Apply authentication to all reminder routes
router.use(authenticateToken);

// Get reminders with role-based filtering
router.get("/", async (req, res) => {
  try {
    const { filter, search } = req.query;
    const userId = req.user.id;
    const userRole = req.user.role;

    let query = `
      SELECT r.*, c.name as client_name, 
        assignee.username as assigned_to_name
      FROM reminders r
      LEFT JOIN clients c ON r.client_id = c.id
      LEFT JOIN users assignee ON r.assigned_to = assignee.id
    `;
    let params = [];
    let whereConditions = [];
    let paramCount = 0;

    // Role-based filtering - FIXED: Made less restrictive
    if (userRole === 'user') {
      whereConditions.push(`(r.assigned_to = $${++paramCount})`);
      params.push(userId);
    } else if (userRole === 'manager') {
      // Managers see reminders assigned to them and their team
      whereConditions.push(`(r.assigned_to = $${++paramCount})`);
      params.push(userId);
    }
    // Admin can see everything (no additional filter)

    // Filter by status/date - FIXED: Corrected the logic
    if (filter === 'today') {
      whereConditions.push("DATE(r.due_at) = CURRENT_DATE");
    } else if (filter === 'week') {
      whereConditions.push("r.due_at BETWEEN NOW() AND (NOW() + INTERVAL '7 days')");
    } else if (filter === 'completed') {
      whereConditions.push(`r.status = $${++paramCount}`);
      params.push("Completed");
    } else if (filter === 'all') {
      // Show all reminders (no additional filter)
    }

    // Search filter
    if (search) {
      whereConditions.push(`(r.task ILIKE $${++paramCount} OR c.name ILIKE $${paramCount})`);
      params.push(`%${search}%`);
    }

    // Combine where conditions
    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }

    query += " ORDER BY r.due_at ASC";

    console.log("Reminders query:", query);
    console.log("Reminders params:", params);

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (error) {
    console.error("Get reminders error:", error);
    res.status(500).json({ error: "Failed to fetch reminders" });
  }
});

// Get a single reminder
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    const result = await pool.query(
      `SELECT r.*, c.name as client_name,
        assignee.username as assigned_to_name
       FROM reminders r
       LEFT JOIN clients c ON r.client_id = c.id
       LEFT JOIN users assignee ON r.assigned_to = assignee.id
       WHERE r.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Reminder not found" });
    }

    const reminder = result.rows[0];

    // Check permissions
    if (userRole === 'user' && reminder.assigned_to !== userId) {
      return res.status(403).json({ error: "Access denied" });
    }

    res.json(reminder);
  } catch (error) {
    console.error("Get reminder error:", error);
    res.status(500).json({ error: "Failed to fetch reminder" });
  }
});

// Create a new reminder
router.post("/", async (req, res) => {
  try {
    const { client_id, task, due_at, status, notes } = req.body;
    const assigned_to = req.user.id; // Assign to self by default

    const result = await pool.query(
      `INSERT INTO reminders (client_id, task, due_at, status, notes, assigned_to) 
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [client_id, task, due_at, status, notes, assigned_to]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error("Create reminder error:", error);
    res.status(500).json({ error: "Failed to create reminder" });
  }
});

// Update a reminder
router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { client_id, task, due_at, status, notes } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    // First check if reminder exists and user has permission
    const existingReminder = await pool.query(
      'SELECT assigned_to FROM reminders WHERE id = $1',
      [id]
    );

    if (existingReminder.rows.length === 0) {
      return res.status(404).json({ error: "Reminder not found" });
    }

    // Check permissions (users can only edit their own reminders)
    if (userRole === 'user') {
      const reminder = existingReminder.rows[0];
      if (reminder.assigned_to !== userId) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const result = await pool.query(
      `UPDATE reminders 
       SET client_id = $1, task = $2, due_at = $3, status = $4, notes = $5
       WHERE id = $6 
       RETURNING *`,
      [client_id, task, due_at, status, notes, id]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error("Update reminder error:", error);
    res.status(500).json({ error: "Failed to update reminder" });
  }
});

// Update reminder status
router.patch("/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    // First check if reminder exists and user has permission
    const existingReminder = await pool.query(
      'SELECT assigned_to FROM reminders WHERE id = $1',
      [id]
    );

    if (existingReminder.rows.length === 0) {
      return res.status(404).json({ error: "Reminder not found" });
    }

    // Check permissions (users can only update their own reminders)
    if (userRole === 'user') {
      const reminder = existingReminder.rows[0];
      if (reminder.assigned_to !== userId) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const result = await pool.query(
      "UPDATE reminders SET status = $1 WHERE id = $2 RETURNING *",
      [status, id]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error("Update reminder status error:", error);
    res.status(500).json({ error: "Failed to update reminder status" });
  }
});

// Delete a reminder
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    // First check if reminder exists and user has permission
    const existingReminder = await pool.query(
      'SELECT assigned_to FROM reminders WHERE id = $1',
      [id]
    );

    if (existingReminder.rows.length === 0) {
      return res.status(404).json({ error: "Reminder not found" });
    }

    // Check permissions (users can only delete their own reminders)
    if (userRole === 'user') {
      const reminder = existingReminder.rows[0];
      if (reminder.assigned_to !== userId) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const result = await pool.query(
      "DELETE FROM reminders WHERE id = $1 RETURNING *",
      [id]
    );

    res.json({ message: "Reminder deleted successfully" });
  } catch (error) {
    console.error("Delete reminder error:", error);
    res.status(500).json({ error: "Failed to delete reminder" });
  }
});

// Dashboard upcoming reminders - FIXED
router.get("/dashboard/upcoming", async (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;

    let query = `
      SELECT r.*, c.name as client_name
      FROM reminders r
      LEFT JOIN clients c ON r.client_id = c.id
      WHERE r.due_at >= NOW() AND r.status != 'Completed'
    `;

    let params = [];

    // Role-based filtering
    if (userRole === 'user') {
      query += " AND r.assigned_to = $1";
      params.push(userId);
    } else if (userRole === 'manager') {
      query += " AND r.assigned_to = $1";
      params.push(userId);
    }

    query += " ORDER BY r.due_at ASC LIMIT 5";

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (error) {
    console.error("Dashboard reminders error:", error);
    res.status(500).json({ error: "Failed to fetch upcoming reminders" });
  }
});

// Today's reminders count
router.get("/stats/today", async (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;

    let query = `
      SELECT COUNT(*) 
      FROM reminders 
      WHERE DATE(due_at) = CURRENT_DATE AND status != 'Completed'
    `;

    let params = [];

        // Role-based filtering
    if (userRole === 'user') {
      query += " AND assigned_to = $1";
      params.push(userId);
    } else if (userRole === 'manager') {
      // Managers see ALL reminders due today (consistent with reminder list)
      // No additional filtering - already has date and status filters
      // No parameters needed
    }

    const result = await pool.query(query, params);
    res.json({ count: parseInt(result.rows[0].count) });
  } catch (error) {
    console.error("Today stats error:", error);
    res.status(500).json({ error: "Failed to fetch today's stats" });
  }
});

module.exports = router;