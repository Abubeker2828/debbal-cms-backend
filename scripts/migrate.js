const { pool } = require('../db');
const bcrypt = require('bcryptjs');
require('dotenv').config();

async function createDefaultUsers() {
  try {
    console.log('👤 Creating default users...');

    // Check if users already exist to avoid duplicates
    const existingUsers = await pool.query('SELECT COUNT(*) FROM users');
    
    if (parseInt(existingUsers.rows[0].count) > 0) {
      console.log('⚠️  Users already exist, skipping creation');
      return;
    }

    // Create admin user
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!';
    const hashedAdminPassword = await bcrypt.hash(adminPassword, 10);
    
    await pool.query(
      `INSERT INTO users (username, email, password_hash, full_name, role) 
       VALUES ($1, $2, $3, $4, $5)`,
      [
        process.env.ADMIN_USERNAME || 'admin',
        process.env.ADMIN_EMAIL || 'admin@debbal.com',
        hashedAdminPassword,
        'System Administrator',
        'admin'
      ]
    );

    // Create sample manager
    const managerPassword = await bcrypt.hash('Manager123!', 10);
    await pool.query(
      `INSERT INTO users (username, email, password_hash, full_name, role) 
       VALUES ($1, $2, $3, $4, $5)`,
      ['manager', 'manager@debbal.com', managerPassword, 'Sales Manager', 'manager']
    );

    // Create sample user
    const userPassword = await bcrypt.hash('User123!', 10);
    await pool.query(
      `INSERT INTO users (username, email, password_hash, full_name, role) 
       VALUES ($1, $2, $3, $4, $5)`,
      ['user', 'user@debbal.com', userPassword, 'Sales Representative', 'user']
    );

    console.log('✅ Default users created successfully');
    console.log('📋 Default login credentials:');
    console.log('   Admin:    admin / Admin123!');
    console.log('   Manager:  manager / Manager123!');
    console.log('   User:     user / User123!');
    
  } catch (error) {
    console.error('❌ Error creating default users:', error);
    throw error;
  }
}

async function runMigrations() {
  try {
    console.log('🚀 Starting database migrations...');

    // Create default users
    await createDefaultUsers();

    console.log('✅ All migrations completed successfully');
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigrations();