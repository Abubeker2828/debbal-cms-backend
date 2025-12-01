const express = require("express");
const { pool } = require("../db");
const { authenticateToken } = require("../middleware/auth");

const router = express.Router();

// Apply authentication to all client routes
router.use(authenticateToken);

// Get clients with role-based filtering
router.get("/", async (req, res) => {
  try {
    const { search } = req.query;
    const userId = req.user.id;
    const userRole = req.user.role;

    let query = `
      SELECT c.*, 
        creator.username as created_by_name,
        assignee.username as assigned_to_name
      FROM clients c
      LEFT JOIN users creator ON c.created_by = creator.id
      LEFT JOIN users assignee ON c.assigned_to = assignee.id
    `;
    let params = [];
    let whereConditions = [];
    let paramCount = 0;

    // Role-based filtering
    if (userRole === 'user') {
      // Users can only see clients they created or are assigned to them
      whereConditions.push(`(c.created_by = $${++paramCount} OR c.assigned_to = $${paramCount})`);
      params.push(userId);
    } else if (userRole === 'manager') {
      // Managers can see their own clients and clients assigned to their team
      // For now, let managers see all clients (you can refine this later)
      whereConditions.push(`(c.created_by = $${++paramCount} OR 1=1)`); // Simplified for now
      params.push(userId);
    }
    // Admin can see everything (no additional filter)

    // Search filter
    if (search) {
      whereConditions.push(`(c.name ILIKE $${++paramCount} OR c.email ILIKE $${paramCount} OR c.phone ILIKE $${paramCount})`);
      params.push(`%${search}%`);
    }

    // Combine where conditions
    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }

    query += " ORDER BY c.created_at DESC";

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (error) {
    console.error("Get clients error:", error);
    res.status(500).json({ error: "Failed to fetch clients" });
  }
});

// Get a single client
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    const result = await pool.query(
      `SELECT c.*, 
        creator.username as created_by_name,
        assignee.username as assigned_to_name
       FROM clients c
       LEFT JOIN users creator ON c.created_by = creator.id
       LEFT JOIN users assignee ON c.assigned_to = assignee.id
       WHERE c.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Client not found" });
    }

    const client = result.rows[0];

    // Check permissions
    if (userRole === 'user' && client.created_by !== userId && client.assigned_to !== userId) {
      return res.status(403).json({ error: "Access denied" });
    }

    res.json(client);
  } catch (error) {
    console.error("Get client error:", error);
    res.status(500).json({ error: "Failed to fetch client" });
  }
});

// Create a new client
router.post("/", async (req, res) => {
  try {
    const { name, email, phone, status, address, notes, assigned_to } = req.body;
    const created_by = req.user.id;

    // Use assigned_to if provided, otherwise assign to self
    const assignedTo = assigned_to || created_by;

    const result = await pool.query(
      `INSERT INTO clients (name, email, phone, status, address, notes, created_by, assigned_to) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [name, email, phone, status, address, notes, created_by, assignedTo]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error("Create client error:", error);
    res.status(500).json({ error: "Failed to create client" });
  }
});

// Update a client
router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, phone, status, address, notes, assigned_to } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    // First check if client exists and user has permission
    const existingClient = await pool.query(
      'SELECT created_by, assigned_to FROM clients WHERE id = $1',
      [id]
    );

    if (existingClient.rows.length === 0) {
      return res.status(404).json({ error: "Client not found" });
    }

    // Check permissions (users can only edit their own clients)
    if (userRole === 'user') {
      const client = existingClient.rows[0];
      if (client.created_by !== userId && client.assigned_to !== userId) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const result = await pool.query(
      `UPDATE clients 
       SET name = $1, email = $2, phone = $3, status = $4, address = $5, notes = $6, assigned_to = $7
       WHERE id = $8 
       RETURNING *`,
      [name, email, phone, status, address, notes, assigned_to, id]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error("Update client error:", error);
    res.status(500).json({ error: "Failed to update client" });
  }
});

// Delete a client
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    // First check if client exists and user has permission
    const existingClient = await pool.query(
      'SELECT created_by FROM clients WHERE id = $1',
      [id]
    );

    if (existingClient.rows.length === 0) {
      return res.status(404).json({ error: "Client not found" });
    }

    // Check permissions (users can only delete their own clients)
    if (userRole === 'user') {
      const client = existingClient.rows[0];
      if (client.created_by !== userId) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const result = await pool.query(
      "DELETE FROM clients WHERE id = $1 RETURNING *",
      [id]
    );

    res.json({ message: "Client deleted successfully" });
  } catch (error) {
    console.error("Delete client error:", error);
    res.status(500).json({ error: "Failed to delete client" });
  }
});

// Dashboard stats
router.get("/stats/dashboard", async (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;

    let totalQuery = "SELECT COUNT(*) FROM clients";
    let activeQuery = "SELECT COUNT(*) FROM clients WHERE status = $1";
    let closedQuery = "SELECT COUNT(*) FROM clients WHERE status IN ($1, $2)";
    
    let totalParams = [];
    let activeParams = ['Active'];
    let closedParams = ['Closed', 'Archived'];

    // Add role-based filtering
       // Add role-based filtering
    if (userRole === 'user') {
      totalQuery += " WHERE created_by = $1 OR assigned_to = $1";
      activeQuery += " AND (created_by = $2 OR assigned_to = $2)";
      closedQuery += " AND (created_by = $3 OR assigned_to = $3)";
      
      totalParams.push(userId);
      activeParams.push(userId);
      closedParams.push(userId);
    } else if (userRole === 'manager') {
      // Managers see ALL clients (consistent with client list)
      // No additional filtering for totalQuery (count all clients)
      activeQuery += " AND 1=1";  // Keep status filter but no user restriction
      closedQuery += " AND 1=1";  // Keep status filter but no user restriction
      // No parameters needed for manager
    }

    const [totalResult, activeResult, closedResult] = await Promise.all([
      pool.query(totalQuery, totalParams),
      pool.query(activeQuery, activeParams),
      pool.query(closedQuery, closedParams)
    ]);

    res.json({
      totalClients: parseInt(totalResult.rows[0].count),
      activeClients: parseInt(activeResult.rows[0].count),
      closedDeals: parseInt(closedResult.rows[0].count),
    });
  } catch (error) {
    console.error("Dashboard stats error:", error);
    res.status(500).json({ error: "Failed to fetch dashboard stats" });
  }
});

module.exports = router;