// server.js
const express = require('express');
const path = require('path');
const { Pool } = require('pg');
require('dotenv').config(); // ✅ debe ir antes de usar process.env

const app = express();
const PORT = process.env.PORT || 8080;

// Middleware para JSON
app.use(express.json({ limit: '50mb' }));

// Servir archivos estáticos
app.use(express.static(__dirname));

// --- CONFIGURACIÓN DE BASE DE DATOS PARA RAILWAY ---
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false } // obligatorio para Railway
});

// --- Inicializar base de datos ---
async function initDB() {
  try {
    const client = await pool.connect();

    // 1. Tabla de Usuarios
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        email TEXT PRIMARY KEY,
        data JSONB
      )
    `);

    // 2. Tabla de Datos Globales
    await client.query(`
      CREATE TABLE IF NOT EXISTS global_data (
        key TEXT PRIMARY KEY,
        value JSONB
      )
    `);

    // 3. Crear ADMIN por defecto si no existe
    const adminEmail = 'ADMIN@gmail.com';
    const res = await client.query('SELECT * FROM users WHERE email = $1', [adminEmail]);

    if (res.rows.length === 0) {
      const adminUser = {
        id: Date.now(),
        nombre: 'Admin',
        apellido: 'Principal',
        email: adminEmail,
        password: 'ADMIN123',
        code: 'ADMIN-MASTER',
        isAdmin: true,
        referidos: [],
        metrics: { usuarios: 0, co2Ganado: 0, arbolesReferidos: 0 },
        balanceKg: 0,
        fecha: new Date().toLocaleDateString()
      };

      await client.query(
        'INSERT INTO users (email, data) VALUES ($1, $2)',
        [adminEmail, JSON.stringify(adminUser)]
      );

      console.log('✅ Usuario Admin creado por defecto.');
    }

    // Inicializar datos globales
    await client.query(
      `INSERT INTO global_data (key, value) VALUES ('requests', '[]') 
       ON CONFLICT DO NOTHING`
    );
    await client.query(
      `INSERT INTO global_data (key, value) VALUES ('kg', '0') 
       ON CONFLICT DO NOTHING`
    );

    client.release();
    console.log('✅ Base de datos inicializada correctamente.');
  } catch (err) {
    console.error('❌ Error iniciando DB:', err);
  }
}

// Probar conexión y luego inicializar DB
async function testConnection() {
  try {
    const client = await pool.connect();
    console.log('✅ Conectado a PostgreSQL en Railway');
    client.release();
    await initDB();
  } catch (err) {
    console.error('❌ Error conectando a DB:', err);
  }
}

testConnection();

// --- API: Obtener datos ---
app.get('/api/data', async (req, res) => {
  try {
    const client = await pool.connect();

    const usersRes = await client.query('SELECT data FROM users');
    const reqRes = await client.query("SELECT value FROM global_data WHERE key = 'requests'");
    const kgRes = await client.query("SELECT value FROM global_data WHERE key = 'kg'");

    client.release();

    const users = usersRes.rows.map(row => row.data);
    const requests = reqRes.rows.length > 0 ? reqRes.rows[0].value : [];
    const kg = kgRes.rows.length > 0 ? kgRes.rows[0].value : 0;

    res.json({ users, requests, kg });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de base de datos' });
  }
});

// --- API: Guardar datos ---
app.post('/api/sync', async (req, res) => {
  const { user, requests, kg } = req.body;

  try {
    const client = await pool.connect();

    if (user && user.email) {
      await client.query(
        `INSERT INTO users (email, data) VALUES ($1, $2)
         ON CONFLICT (email) DO UPDATE SET data = $2`,
        [user.email, JSON.stringify(user)]
      );
    }

    if (requests) {
      const currentRes = await client.query(
        "SELECT value FROM global_data WHERE key = 'requests'"
      );
      let currentRequests = [];

      if (currentRes.rows.length > 0) {
        currentRequests = currentRes.rows[0].value || [];
      }

      const requestMap = new Map();
      currentRequests.forEach(r => requestMap.set(r.id, r));
      requests.forEach(r => requestMap.set(r.id, r));
      const mergedRequests = Array.from(requestMap.values());

      await client.query(
        `INSERT INTO global_data (key, value) VALUES ('requests', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [JSON.stringify(mergedRequests)]
      );
    }

    if (kg !== undefined) {
      await client.query(
        `INSERT INTO global_data (key, value) VALUES ('kg', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [JSON.stringify(kg)]
      );
    }

    client.release();
    res.json({ success: true });
  } catch (err) {
    console.error('❌ Error guardando datos:', err);
    res.status(500).json({ error: 'Error guardando en DB' });
  }
});

// --- Rutas Frontend ---
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// --- Servidor ---
app.listen(PORT, () => {
  console.log(`Servidor GreenHome corriendo en el puerto ${PORT}`);
});