const express = require('express');
const path = require('path');
const { Pool } = require('pg');
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware para entender JSON
app.use(express.json({ limit: '50mb' }));

// Servir todos los archivos estáticos (html, css, js, img) de la carpeta actual
app.use(express.static(__dirname));

// --- CONFIGURACIÓN DE BASE DE DATOS (PostgreSQL) ---
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

// Inicializar Tablas y Admin
async function initDB() {
    try {
        const client = await pool.connect();
        
        // 1. Tabla de Usuarios (Guardamos todo el objeto usuario en JSONB para flexibilidad)
        await client.query(`CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, data JSONB)`);
        
        // 2. Tabla de Datos Globales (Solicitudes y Kg globales)
        await client.query(`CREATE TABLE IF NOT EXISTS global_data (key TEXT PRIMARY KEY, value JSONB)`);

        // 3. Crear ADMIN por defecto si no existe (TU REQUISITO)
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
                isAdmin: true, // Único admin definido aquí
                referidos: [],
                metrics: { usuarios:0, co2Ganado:0, arbolesReferidos:0 },
                balanceKg: 0,
                fecha: new Date().toLocaleDateString()
            };
            await client.query('INSERT INTO users (email, data) VALUES ($1, $2)', [adminEmail, JSON.stringify(adminUser)]);
            console.log('✅ Usuario Admin creado por defecto en la base de datos.');
        }

        // Inicializar datos globales vacíos si no existen
        await client.query(`INSERT INTO global_data (key, value) VALUES ('requests', '[]') ON CONFLICT DO NOTHING`);
        await client.query(`INSERT INTO global_data (key, value) VALUES ('kg', '0') ON CONFLICT DO NOTHING`);

        client.release();
    } catch (err) {
        console.error('Error iniciando DB:', err);
    }
}
initDB();

// API: Obtener todos los datos (para cargar el juego)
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

// API: Sincronizar datos (Guardar usuario o solicitudes)
app.post('/api/sync', async (req, res) => {
    const { user, requests, kg } = req.body;
    try {
        const client = await pool.connect();

        // 1. Guardar/Actualizar Usuario
        if (user && user.email) {
            // Usamos UPSERT (Insertar o Actualizar si existe)
            await client.query(`
                INSERT INTO users (email, data) VALUES ($1, $2)
                ON CONFLICT (email) DO UPDATE SET data = $2
            `, [user.email, JSON.stringify(user)]);
        }

        // 2. Guardar Solicitudes Globales
        if (requests) {
            // LÓGICA DE FUSIÓN (MERGE):
            // 1. Obtener solicitudes actuales de la DB
            const currentRes = await client.query("SELECT value FROM global_data WHERE key = 'requests'");
            let currentRequests = [];
            if (currentRes.rows.length > 0) {
                currentRequests = currentRes.rows[0].value || [];
            }
            // 2. Crear un mapa combinando existentes y nuevas (las nuevas sobrescriben si tienen el mismo ID)
            const requestMap = new Map();
            currentRequests.forEach(r => requestMap.set(r.id, r));
            requests.forEach(r => requestMap.set(r.id, r));
            const mergedRequests = Array.from(requestMap.values());

            await client.query(`
                INSERT INTO global_data (key, value) VALUES ('requests', $1)
                ON CONFLICT (key) DO UPDATE SET value = $1
            `, [JSON.stringify(mergedRequests)]);
        }

        // 3. Guardar Kg Globales
        if (kg !== undefined) {
            await client.query(`
                INSERT INTO global_data (key, value) VALUES ('kg', $1)
                ON CONFLICT (key) DO UPDATE SET value = $1
            `, [JSON.stringify(kg)]);
        }

        client.release();
        res.json({ success: true });
    } catch (err) {
        console.error('Error guardando datos:', err);
        res.status(500).json({ error: 'Error guardando en DB' });
    }
});

// Cualquier ruta que no coincida con un archivo, envía al index.html
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`Servidor GreenHome corriendo en el puerto ${PORT}`);
});