    // ================= REQUISITOS PARA PLANTAR =================
    const requisitosPlantado = {
        "Ceibo": {
            "Tierra Estándar": 1,
            "Pala": 1,
            "Riego": 1,
            "Fertilizante": 1
        },
        "Palo Santo": {
            "Tierra Estándar": 1,
            "Pala": 2,
            "Riego": 2,
            "Fertilizante": 2
        },
        "Kapok": {
            "Tierra Estándar": 1,
            "Pala": 1,
            "Riego": 1,
            "Fertilizante": 1
        }
    };

    let nivelTierra = "Estándar";

    // ================= VARIABLES DE JUEGO =================
    let equipo = 1;
    let kilogramos = 0;
    // Usuarios y sesión
    let users = [];
    let currentUser = null;
    // Role persistence key (admin / user)
    const PKEY_ROLE = 'gh_user_role_v1';
    // persistence keys
    const PKEY_USERS = 'gh_users_v1';
    const PKEY_CURRENT = 'gh_current_email_v1';
    const PKEY_REQUESTS = 'gh_requests_v1';
    const PKEY_KG = 'gh_kilogramos_v1';

    // solicitudes (declarar aquí para que loadState pueda setearlas)
    let recargaRequests = [];
    // Si se llega con ?code=XYZ guardar temporalmente
    const urlParams = new URLSearchParams(window.location.search);
    const pendingRefCode = urlParams.get('code') || null;
    let inventario = [];           // árboles plantados
    let inventarioTierra = [];
    let inventarioAccesorios = [];
    let arbolesComprados = [];     // árboles comprados sin plantar
    let currentTreeIndex = 0;      // índice del árbol visible

    // Posiciones predefinidas para los árboles (evita superposición)
    const treePositions = [
        { x: 50, y: 48 },   // 1. Centro
        { x: 30, y: 50 },   // 2. Izquierda (más centrado y bajo)
        { x: 70, y: 50 },   // 3. Derecha (más centrado y bajo)
        { x: 40, y: 54 },   // 4. Abajo-izquierda
        { x: 60, y: 54 },   // 5. Abajo-derecha
    ];

    // Simulación de datos de referidos
    let codigoReferencia = 'grn-001';
    let urlReferenciaBase = window.location.origin + window.location.pathname + '?code=';
    let referidos = []; // {nombre, fecha}
    let metricasReferidos = { usuarios: 0, co2Ganado: 0, arbolesReferidos: 0 };

    // Persistencia: guardar y cargar estado (usuarios, solicitudes, kg y sesión)
    async function saveState() {
        // Evitar guardar elementos DOM (imgEl, bubbleEls) para prevenir errores y asegurar que se guarde el tiempo
        const replacer = (key, value) => {
            if (key === 'imgEl' || key === 'bubbleEls') return undefined;
            return value;
        };
        try {
            localStorage.setItem(PKEY_USERS, JSON.stringify(users, replacer));
            localStorage.setItem(PKEY_REQUESTS, JSON.stringify(recargaRequests || [], replacer));
            localStorage.setItem(PKEY_KG, JSON.stringify(kilogramos));
            localStorage.setItem(PKEY_CURRENT, currentUser ? currentUser.email : '');
            // store role if currentUser exists
            if (currentUser) localStorage.setItem(PKEY_ROLE, currentUser.isAdmin ? 'admin' : 'user');
        } catch (e) { 
            console.warn('Error al guardar estado (Posible límite de almacenamiento):', e);
            // INTENTO DE RECUPERACIÓN: Si falla por espacio, intentamos limpiar imágenes pesadas de las solicitudes
            try {
                const cleanRequests = (recargaRequests || []).map(r => {
                    // Si tiene data de imagen pesada, la eliminamos para salvar el resto del historial
                    if (r.fileData && r.fileData.length > 500) {
                        return { ...r, fileData: null, note: (r.note || '') + ' [Img no guardada por espacio]' };
                    }
                    return r;
                });
                localStorage.setItem(PKEY_REQUESTS, JSON.stringify(cleanRequests, replacer));
                // Reintentar guardar usuarios (donde está el historial del fondo)
                localStorage.setItem(PKEY_USERS, JSON.stringify(users, replacer));
            } catch (e2) { console.error('Fallo crítico de persistencia:', e2); }
        }

        // --- SINCRONIZACIÓN CON SERVIDOR (NUEVO) ---
        // Enviamos el usuario actual y las solicitudes al servidor
        if (currentUser || recargaRequests.length > 0) {
            try {
                await fetch('/api/sync', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        user: currentUser,      // Enviamos solo el usuario actual para actualizarlo
                        requests: recargaRequests, // Enviamos solicitudes globales
                        kg: kilogramos
                    }, replacer)
                });
            } catch (err) { console.warn('Error sincronizando con servidor:', err); }
        }
    }

    // Guardar un usuario específico (para acciones de admin sobre otros usuarios)
    async function saveSpecificUser(targetUser) {
        if (!targetUser) return;
        // Mismo replacer que saveState
        const replacer = (key, value) => {
            if (key === 'imgEl' || key === 'bubbleEls') return undefined;
            return value;
        };
        try {
            await fetch('/api/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user: targetUser,
                    requests: recargaRequests // Enviamos también solicitudes por si hubo cambios
                }, replacer)
            });
        } catch (err) { console.warn('Error guardando usuario específico:', err); }
    }

    function openWithdrawPanel(windowEl) {
        if (!currentUser) { alert('Debes iniciar sesión para solicitar una retirada'); return; }
        if (!windowEl) {
            const modal = document.getElementById('centro-modal'); if (!modal) return; windowEl = modal.querySelector('.centro-window');
        }
        windowEl.innerHTML = `
            <div class="centro-header">💸 Solicitud de Retiro <button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body">
                <div class="centro-card">
                    <div style="font-size:13px; color:#d32f2f; margin-bottom:8px; font-weight:bold;">Mínimo de retiro: 20 USDT</div>
                    
                    <div style="font-weight:bold; margin-bottom:6px; font-size:13px;">Red de retiro</div>
                    <div class="recarga-networks" id="withdraw-networks">
                        <div class="recarga-network active" data-net="TRC20-USDT">TRC20-USDT</div>
                        <div class="recarga-network" data-net="TRX">TRX</div>
                        <div class="recarga-network" data-net="BEP20-USDT">BEP20-USDT</div>
                        <div class="recarga-network" data-net="BNB">BNB</div>
                        <div class="recarga-network" data-net="POLYGON-USDT">POLYGON-USDT</div>
                        <div class="recarga-network" data-net="ETH-USDT">ETH-USDT</div>
                    </div>

                    <div style="margin-top:10px; font-weight:bold; font-size:13px;">Monto (USDT)</div>
                    <input id="retiro-amount" class="recarga-input" placeholder="Ingresa el monto a retirar (>= 20)" type="number" min="20" step="0.01" style="margin-top:4px;" />
                    
                    <div style="margin-top:10px; font-weight:bold; font-size:13px;">Dirección / Enlace de tu wallet</div>
                    <input id="retiro-address" class="recarga-input" placeholder="Pega tu dirección o enlace de wallet" style="margin-top:4px;" />

                    <div style="margin-top:10px; font-weight:bold; font-size:13px;">Nota (opcional)</div>
                    <input id="retiro-note" class="recarga-input" placeholder=Correo su correo" style="margin-top:4px;" />
                    
                    <div class="recarga-actions">
                        <button class="recarga-btn primary" id="retiro-send">Enviar solicitud</button>
                        <button class="recarga-btn ghost" id="retiro-cancel">Cancelar</button>
                    </div>
                </div>
            </div>
        `;

        const modal = document.getElementById('centro-modal');
        
        // Network selection logic
        const networks = modal.querySelectorAll('.recarga-network');
        networks.forEach(n => n.onclick = () => {
            networks.forEach(x => x.classList.remove('active'));
            n.classList.add('active');
        });

        const sendBtn = modal.querySelector('#retiro-send');
        const cancelBtn = modal.querySelector('#retiro-cancel');
        if (cancelBtn) cancelBtn.onclick = () => { renderCentroMain(windowEl); };
        if (sendBtn) sendBtn.onclick = () => {
            const amount = parseFloat(modal.querySelector('#retiro-amount').value || '0');
            const address = modal.querySelector('#retiro-address').value || '';
            const note = modal.querySelector('#retiro-note').value || '';
            const selectedNet = modal.querySelector('.recarga-network.active') ? modal.querySelector('.recarga-network.active').dataset.net : 'TRC20-USDT';

            if (!amount || amount < 20) { alert('El monto mínimo de retiro es 20 USDT'); return; }
            if (!address) { alert('Debes ingresar una dirección de wallet'); return; }
            if ((currentUser.balanceUsd || 0) < amount) { alert('No tienes suficiente saldo USDT para solicitar ese retiro'); return; }
            
            const req = { id: Date.now(), type: 'retiro', userEmail: currentUser.email, amount, network: selectedNet, address, note, status: 'pending', date: new Date().toLocaleString() };
            recargaRequests.push(req); saveState(); updateAdminBadge();
            alert(`Solicitud de retiro enviada. ID: ${req.id}`);
            renderCentroMain(windowEl);
        };
    }

    async function loadState() {
        try {
            let loadedFromCloud = false;
            // 1. Intentar cargar desde el servidor primero
            const res = await fetch('/api/data');
            if (res.ok) {
                const data = await res.json();
                if (data.users) users = data.users;
                if (data.requests) recargaRequests = data.requests;
                if (data.kg) kilogramos = data.kg;
                loadedFromCloud = true;
                console.log('✅ Datos cargados desde la nube');
            }

            // 2. Lógica original de localStorage (como respaldo o para sesión activa)
            // SOLO cargar de localStorage si NO se pudo cargar de la nube
            if (!loadedFromCloud) {
                const rawUsers = localStorage.getItem(PKEY_USERS);
                if (rawUsers) {
                    try { users = JSON.parse(rawUsers) || []; } catch(e) { users = []; console.error('Error parsing users', e); }
                }
                const rawReq = localStorage.getItem(PKEY_REQUESTS);
                if (rawReq) { try { recargaRequests = JSON.parse(rawReq) || []; } catch(e) { recargaRequests = []; } }
                const rawKg = localStorage.getItem(PKEY_KG);
                if (rawKg) { try { kilogramos = parseFloat(JSON.parse(rawKg)) || kilogramos; } catch(e) { } }
            }
            
            // Asegurar estructura de usuarios (sea de nube o local)
            users = users.map(u => Object.assign({ balanceKg: 0, balanceUsd: 0, ownedTrees: [], inventarioTierra: [], inventarioAccesorios: [], investments: [], claimedGifts: [], arbolesComprados: [] }, u));

            const cur = localStorage.getItem(PKEY_CURRENT);
            
            // Re-vincular currentUser con el objeto real en el array users (que vino del servidor o local)
            if (cur) {
                const u = users.find(x => x.email === cur);
                if (u) currentUser = u;
            }
            // ensure role key exists (fallback to currentUser or stored value)
            const storedRole = localStorage.getItem(PKEY_ROLE);
            if (!storedRole && currentUser) localStorage.setItem(PKEY_ROLE, currentUser.isAdmin ? 'admin' : 'user');
            // If role indicates admin but currentUser is not set, try to set currentUser to admin account
            const finalRole = localStorage.getItem(PKEY_ROLE) || 'user';
            if (finalRole === 'admin' && !currentUser) {
                const adminUser = users.find(u => u.isAdmin);
                if (adminUser) currentUser = adminUser;
            }
        } catch (e) { console.warn('No se pudo cargar estado:', e); }
    }

    // Cargar estado local al inicio
    loadState();

    // Sincronizar inventario global con el usuario conectado
    function syncInventarioWithCurrentUser() {
        if (currentUser) {
            // asegurar propiedad
            currentUser.ownedTrees = currentUser.ownedTrees || [];
            inventario = currentUser.ownedTrees;
        } else {
            inventario = [];
        }
        currentTreeIndex = 0;
        updateTreeNavigation();
        updateUI();
        renderGarden();
    }

    // Aplicar comisión de referido (15%) al referente cuando un usuario recibe una carga o realiza una compra
    function applyReferralCommission(buyerEmail, amount) {
        try {
            if (!buyerEmail || !amount || amount <= 0) return;
            const buyer = users.find(u => u.email === buyerEmail);
            if (!buyer || !buyer.referredBy) return;
            // buscar referente por email o por código (compatibilidad)
            const ref = users.find(u => (u.email === buyer.referredBy) || (u.code === buyer.referredBy));
            if (!ref) return;
            const commission = Number((amount * 0.15).toFixed(2));
            ref.balanceKg = (ref.balanceKg || 0) + commission;
            ref.metrics = ref.metrics || { usuarios:0, co2Ganado:0, arbolesReferidos:0 };
            ref.metrics.co2Ganado = (ref.metrics.co2Ganado || 0) + commission;
            saveState();
            saveSpecificUser(ref); // Guardar cambios del referente en la nube
            console.log(`Comisión acreditada: ${commission} Kg a ${ref.email} por actividad de ${buyerEmail}`);
        } catch (e) { console.warn('applyReferralCommission error', e); }
    }

    // ================= CONFIG TIEMPOS (REAL 24 HORAS) =================
    const TEST_CYCLE_MS = 24 * 60 * 60 * 1000;  // Ciclo de producción: 24 horas reales
    const TEST_MAINTENANCE_MS = 30 * 24 * 60 * 60 * 1000; // Mantenimiento cada 30 días (REAL)
    const BUBBLE_UPDATE_MS = 1000;    // refresco del contador de burbujas

    // ================= PRODUCCIÓN =================
    function calcularProduccionDiaria(arbol) {
        const msPorDia = 24 * 60 * 60 * 1000;
        const dias = (Date.now() - arbol.fechaPlantado) / msPorDia;

        if (arbol.tipo === 'Palo Santo') {
            if (dias <= 30) return 6.0;   // Primer mes
            if (dias <= 60) return 6.5;   // Segundo mes
            return 7.0;                   // Tercer en adelante
        } else if (arbol.tipo === 'Kapok') {
            if (dias <= 30) return 1.0;
            if (dias <= 60) return 1.3;
            return 1.5;
        } else { // Ceibo u otros
            if (dias <= 30) return 2.0;   // Primer mes
            if (dias <= 60) return 2.5;   // Segundo mes
            return 3.0;                   // Terer en adelante
        }
    }

    // Configuración para el sistema de micro-recompensas
const BUBBLE_DISTRIBUTION = [0.25, 0.25, 0.50]; 
// Posiciones fijas para las 3 burbujas del ciclo (relativas al árbol 0-100)
const BUBBLE_POSITIONS = [
    { x: 15, y: 10 }, // Arriba Izquierda
    { x: 85, y: 10 }, // Arriba Derecha
    { x: 50, y: -15 } // Centro superior (más alto)
];

function actualizarProduccionArbol(arbol) {
    const ahora = Date.now();
    const ochoHorasEnMs = 8 * 60 * 60 * 1000;

    if (!arbol.ultimaCosecha) arbol.ultimaCosecha = arbol.fechaPlantado;
    if (!arbol.bolitasActivas) arbol.bolitasActivas = [];

    let tiempoTranscurrido = ahora - arbol.ultimaCosecha;
    let cambios = false;

    // Si han pasado 8 horas y hay espacio (máximo 9 burbujas acumuladas)
    while (tiempoTranscurrido >= ochoHorasEnMs && arbol.bolitasActivas.length <= 6) {
        const totalDiario = calcularProduccionDiaria(arbol);
        const produccion8h = totalDiario / 3;

        // Generar las 3 burbujas del ciclo simultáneamente
        const distribucion = [
            { pct: 0.25, slot: 0 }, { pct: 0.25, slot: 1 }, { pct: 0.50, slot: 2 }
        ];

        distribucion.forEach(d => {
            arbol.bolitasActivas.push({
                id: `bubble-${arbol.id}-${Date.now()}-${Math.random()}`,
                valor: Number((produccion8h * d.pct).toFixed(2)),
                slot: d.slot,
                x: BUBBLE_POSITIONS[d.slot].x + (Math.random() * 10 - 5),
                y: BUBBLE_POSITIONS[d.slot].y + (Math.random() * 10 - 5)
            });
        });

        arbol.ultimaCosecha += ochoHorasEnMs;
        tiempoTranscurrido -= ochoHorasEnMs;
        cambios = true;
    }
    if (cambios) saveState();
}

function recolectarBolita(arbolId, bolitaId) {
    const arbol = inventario.find(a => a.id === arbolId);
    if (!arbol) return;

    const index = arbol.bolitasActivas.findIndex(b => b.id === bolitaId);
    if (index === -1) return;

    const valorCosechado = arbol.bolitasActivas[index].valor;

    // Sumar al balance (global o del usuario)
    if (currentUser) {
        currentUser.balanceKg = (currentUser.balanceKg || 0) + valorCosechado;
    } else {
        kilogramos += valorCosechado;
    }

    // Eliminar la bolita
    arbol.bolitasActivas.splice(index, 1);

    // Efecto de sonido o feedback visual
    console.log(`Cosechaste ${valorCosechado}kg`);

    saveState();
    updateUI();
    renderGarden(); // Redibujar para que desaparezca la bolita
}
    // ================= UI =================
    function updateUI() {
        const equipoCount = currentUser ? (currentUser.referidos ? currentUser.referidos.length : 0) : referidos.length;
        document.getElementById('equipo-count').innerText = equipoCount;
        const kgDisplay = currentUser ? (currentUser.balanceKg || 0) : kilogramos;
        document.getElementById('kg-count').innerText = Number(kgDisplay).toFixed(2);
    }

    function generateUniqueReferral() {
        let code;
        do { code = 'grn-' + Math.random().toString(36).substr(2,6); } while (users.some(u => u.code === code));
        return code;
    }

    // --- Role helpers (store simple role in localStorage) ---
    function setRole(role) { try { localStorage.setItem(PKEY_ROLE, role); } catch(e){} }
    function getRole() { try { return localStorage.getItem(PKEY_ROLE) || 'user'; } catch(e){ return 'user'; } }
    function isRoleAdmin() { return getRole() === 'admin'; }

    // Crear admin por defecto si no existe
    if (!users.some(u => u.email && u.email.toLowerCase() === 'admin@gmail.com')) {
        users.push({ id: Date.now() + 1, nombre: 'Admin', apellido: '', email: 'ADMIN@gmail.com', password: 'ADMIN123', code: generateUniqueReferral(), isAdmin: true, referidos: [], metrics: { usuarios:0, co2Ganado:0, arbolesReferidos:0 }, balanceKg: 0, fecha: new Date().toLocaleDateString() });
        saveState();
        // ensure role is set to admin if admin user created
        setRole('admin');
    }

    // Solicitudes de recarga pendientes (se gestiona con persistencia)

    function injectStyles() {
        const style = document.createElement('style');
        style.textContent = `
            .nav-item { flex-direction: column; gap: 2px; }
            .nav-item .nav-label { color: #fff; font-size: 10px; opacity: 0.9; line-height: 1; }
            .nav-emoji { font-size: 22px; line-height: 1; }
            .inventory-item .item-img.small { width: 40px; height: 40px; }
            .tree-bubble { position:absolute; width:50px; height:50px; border-radius:50%; background:#e8f5e9; border:3px solid #7cb342; color:#111; display:flex; align-items:center; justify-content:center; text-align:center; font-weight:bold; font-size:10px; z-index:20; box-shadow:0 4px 12px rgba(0,0,0,0.2); }
            .tree-bubble.ready { background: linear-gradient(135deg, #a8d544 0%, #8bc34a 100%); color:#000; }
            .tree-bubble small { display:block; font-size:9px; }
            .micro-bubble { position:absolute; width:50px; height:50px; border-radius:50%; border:2px solid rgba(255,255,255,0.75); z-index:25; display:flex; align-items:center; justify-content:center; flex-direction:column; text-align:center; font-weight:800; font-size:11px; color:#1b5e20; box-shadow:0 5px 14px rgba(0,0,0,0.25); backdrop-filter:blur(4px); cursor:default; transition:transform 0.2s ease, box-shadow 0.2s ease; background: rgba(255,255,255,0.26); }
            .micro-bubble:hover { transform: translateY(-2px) scale(1.04); box-shadow:0 8px 18px rgba(0,0,0,0.35); }
            .micro-bubble.ready { background: linear-gradient(145deg,#c9e6a8,#9ccc65); border-color:#4caf50; color:#174a1c; cursor:pointer; }
            .micro-bubble.ready::before, .micro-bubble.filling::before { content:''; position:absolute; inset:0; border-radius:50%; z-index:0; opacity:0.7; }
            .micro-bubble.filling::before { background: linear-gradient(to top, #4caf50 var(--progress, 0%), rgba(255,255,255,0.1) var(--progress, 0%)); }
            .micro-bubble.ready::before { background: #4caf50; }
            .micro-bubble span, .micro-bubble small { position: relative; z-index:1; }
            .micro-bubble small { font-size:10px; }
            .tree-nav { position: absolute; bottom: 120px; left: 50%; transform: translateX(-50%); display: none; align-items: center; gap: 15px; background: rgba(0,0,0,0.25); padding: 10px 20px; border-radius: 25px; z-index: 100; backdrop-filter: blur(8px); }
            .tree-nav.active { display: flex; }
            .tree-nav-arrow { background: rgba(255,255,255,0.28); border: 1px solid rgba(255,255,255,0.12); width: 35px; height: 35px; border-radius: 50%; cursor: pointer; font-size: 18px; display: flex; align-items: center; justify-content: center; transition: all 0.2s; }
            .tree-nav-arrow:hover { background: rgba(255,255,255,0.36); transform: scale(1.06); }
            .tree-nav-arrow:active { transform: scale(0.95); }
            .tree-nav-indicator { color: #fff; font-weight: bold; font-size: 14px; min-width: 40px; text-align: center; text-shadow: 0 1px 3px rgba(0,0,0,0.5); }
            .qty-modal-overlay { position:fixed; inset:0; display:none; align-items:center; justify-content:center; background:rgba(0,0,0,0.35); backdrop-filter: blur(4px); z-index: 2000; }
            .qty-modal-overlay.active { display:flex; }
            .qty-modal { width: 85%; max-width: 320px; background: rgba(240,249,240,0.92); border-radius: 18px; box-shadow: 0 10px 20px rgba(0,0,0,0.22); overflow:hidden; border: 1px solid rgba(165,214,167,0.6); }
            .qty-header { background: linear-gradient(135deg, #66bb6a, #43a047); color:#fff; padding:12px 16px; font-weight:bold; display:flex; align-items:center; gap:8px; }
            .qty-content { padding:14px 16px; color:#2e7d32; }
            .qty-input { width:100%; padding:10px 12px; font-size:16px; border-radius:10px; border:2px solid #a5d6a7; outline:none; }
            .qty-actions { display:flex; gap:10px; padding:12px 16px; }
            .btn { flex:1; padding:10px 12px; border:none; border-radius:10px; font-weight:bold; cursor:pointer; }
            .btn-cancel { background:#e8f5e9; color:#2e7d32; border:2px solid #a5d6a7; }
            .btn-accept { background:#66bb6a; color:#fff; }
            /* Referidos */
            .ref-overlay { position: fixed; inset: 0; display:none; align-items:center; justify-content:center; background: rgba(0,0,0,0.5); z-index:2001; }
            .ref-overlay.active { display:flex; }
            .ref-window { width: 90%; max-width: 360px; max-height: 85vh; overflow-y: auto; background: #0f2f1d; color:#e8f5e9; border-radius: 18px; border: 1px solid #2e7d32; box-shadow: 0 12px 30px rgba(0,0,0,0.5); }
            .ref-header { position:sticky; top:0; display:flex; justify-content:space-between; align-items:center; padding:14px; background: linear-gradient(135deg,#1b5e20,#2e7d32); font-weight:bold; }
            .ref-close { background:#c62828; color:#fff; border:none; border-radius:12px; padding:6px 10px; font-weight:bold; cursor:pointer; }
            .ref-section { padding:14px; }
            .ref-banner { background: rgba(56,142,60,0.2); border:1px solid #66bb6a; border-radius:12px; padding:10px; margin-bottom:10px; }
            .ref-card { background: rgba(255,255,255,0.05); border:1px solid #355f3d; border-radius:12px; padding:12px; }
            .ref-row { display:flex; gap:8px; align-items:center; }
            .ref-link { font-family: monospace; background:#062816; color:#c8e6c9; padding:10px; border-radius:8px; word-break:break-all; }
            .ref-actions { display:flex; gap:8px; margin-top:8px; }
            .ref-btn { flex:1; background:#29b6f6; border:none; color:#fff; font-weight:bold; padding:8px 10px; border-radius:10px; cursor:pointer; }
            .ref-btn.share { background:#43a047; }
            .ref-steps { background: rgba(56,142,60,0.15); border:1px dashed #66bb6a; border-radius:12px; padding:10px; margin-top:10px; }
            .ref-metrics { display:grid; grid-template-columns: 1fr 1fr 1fr; gap:10px; margin-top:12px; }
            .ref-metric { background:#0d2417; border:1px solid #2e7d32; border-radius:12px; padding:12px; text-align:center; }
            .ref-empty { text-align:center; color:#c8e6c9; opacity:0.8; padding:18px; }
            .resource-alert-overlay { position:fixed; inset:0; display:none; align-items:center; justify-content:center; background:rgba(0,0,0,0.6); backdrop-filter: blur(4px); z-index: 2500; }
            .resource-alert-overlay.active { display:flex; }
            .resource-alert { width: 88%; max-width: 340px; background: linear-gradient(135deg, #e8f5e9 0%, #f1f8e9 100%); border-radius: 20px; box-shadow: 0 12px 35px rgba(0,0,0,0.4); overflow:hidden; border: 3px solid #66bb6a; }
            .resource-alert-header { background: linear-gradient(135deg, #4caf50, #66bb6a); color:#fff; padding: 16px 18px; font-weight:bold; font-size: 16px; display:flex; align-items:center; gap:10px; }
            .resource-alert-content { padding: 18px; color:#2e7d32; }
            .resource-alert-tree { font-size: 20px; font-weight: bold; margin-bottom: 14px; color: #1b5e20; }
            .resource-missing-list { background: rgba(255,255,255,0.7); border: 2px dashed #81c784; border-radius: 12px; padding: 12px; margin-bottom: 14px; }
            .resource-missing-item { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid #c8e6c9; }
            .resource-missing-item:last-child { border-bottom: none; }
            .resource-missing-info { flex: 1; }
            .resource-missing-name { font-weight: bold; color: #2e7d32; font-size: 14px; }
            .resource-missing-qty { font-size: 12px; color: #558b2f; }
            .resource-quick-buy { background: linear-gradient(135deg, #66bb6a, #4caf50); color: #fff; border: none; padding: 6px 12px; border-radius: 8px; font-size: 11px; font-weight: bold; cursor: pointer; transition: all 0.2s; }
            .resource-quick-buy:hover { transform: scale(1.05); box-shadow: 0 2px 8px rgba(0,0,0,0.2); }
            .resource-quick-buy:active { transform: scale(0.95); }
            .resource-alert-actions { display: flex; gap: 10px; padding: 0 18px 18px; }
            .resource-alert-btn { flex: 1; padding: 12px; border: none; border-radius: 12px; font-weight: bold; font-size: 14px; cursor: pointer; transition: all 0.2s; }
            .resource-alert-cancel { background: #fff; color: #2e7d32; border: 2px solid #81c784; }
            .resource-alert-shop { background: linear-gradient(135deg, #66bb6a, #4caf50); color: #fff; }
            .team-overlay { position:fixed; inset:0; display:none; align-items:center; justify-content:center; background:rgba(0,0,0,0.6); backdrop-filter: blur(4px); z-index: 2100; }
            .team-overlay.active { display:flex; }
            .team-modal { width: 90%; max-width: 360px; max-height: 85vh; overflow-y: auto; background: linear-gradient(135deg, #e8f5e9 0%, #f1f8e9 100%); border-radius: 20px; box-shadow: 0 12px 35px rgba(0,0,0,0.5); border: 3px solid #66bb6a; }
            .team-header { background: linear-gradient(135deg, #4caf50, #66bb6a); color:#fff; padding: 18px; font-weight:bold; font-size: 18px; display:flex; align-items:center; justify-content: space-between; border-radius: 17px 17px 0 0; }
            .team-close { background: #ef5350; color:#fff; border:none; border-radius: 50%; width: 32px; height: 32px; cursor: pointer; font-weight: bold; font-size: 18px; }
            .team-content { padding: 18px; }
            .team-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 18px; }
            .team-stat-card { background: rgba(255,255,255,0.7); border: 2px solid #a5d6a7; border-radius: 12px; padding: 14px; text-align: center; }
            .team-stat-value { font-size: 24px; font-weight: bold; color: #2e7d32; margin-bottom: 4px; }
            .team-stat-label { font-size: 12px; color: #558b2f; }
            .team-section-title { font-size: 16px; font-weight: bold; color: #1b5e20; margin-bottom: 12px; display: flex; align-items: center; gap: 8px; }
            .team-member { background: rgba(255,255,255,0.8); border: 2px solid #c8e6c9; border-radius: 12px; padding: 12px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center; }
            .team-member-info { flex: 1; }
            .team-member-name { font-weight: bold; color: #2e7d32; font-size: 14px; margin-bottom: 4px; }
            .team-member-date { font-size: 11px; color: #558b2f; }
            .team-member-stats { text-align: right; }
            .team-member-percentage { font-size: 16px; font-weight: bold; color: #4caf50; }
            .team-member-contribution { font-size: 11px; color: #7cb342; }
            .team-empty { text-align: center; color: #81c784; padding: 30px 20px; font-style: italic; }
            .team-info-box { background: rgba(139,195,74,0.15); border: 2px dashed #8bc34a; border-radius: 12px; padding: 12px; margin-top: 12px; font-size: 13px; color: #558b2f; }
            /* AUTH STYLES */
            .auth-container { position: fixed; inset: 0; display:flex; align-items:center; justify-content:center; background: rgba(2,20,10,0.45); backdrop-filter: blur(6px) saturate(1.05); z-index: 2000; padding: 20px; }
            .auth-card { width: 100%; max-width: 380px; background: linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,250,240,0.98)); border-radius: 16px; box-shadow: 0 18px 40px rgba(4,40,20,0.55); padding: 18px; border: 2px solid rgba(94,154,83,0.12); }
            .auth-brand { text-align: center; font-weight: 800; color: #1b5e20; font-size: 18px; margin-bottom: 8px; }
            .auth-form { display:flex; flex-direction:column; gap:10px; }
            .auth-title { margin:0 0 4px 0; color:#2e7d32; }
            .auth-input { padding: 10px 12px; border-radius: 10px; border: 1px solid #d7efd7; outline: none; font-size: 14px; }
            .auth-input:focus { box-shadow: 0 6px 18px rgba(83,168,83,0.12); }
            /* Ajustes específicos para la fila Nombre / Apellido */
            .auth-form > div { display:flex; gap:8px; }
            .auth-form > div .auth-input { flex:1; min-width:0; }
            .auth-link { color:#2e7d32; text-decoration: none; font-size: 13px; }
            .auth-switch { font-size: 13px; text-align: center; color:#556b2f; }
            .btn-primary { background: linear-gradient(135deg,#66bb6a,#43a047); color: white; border: none; padding: 10px 12px; border-radius: 10px; font-weight: bold; cursor: pointer; }
            .error-text { color: #b00020; font-size: 12px; }
            body.modal-open #game-container { filter: blur(0.6px) brightness(0.98); pointer-events: none; }
            /* CENTRO DE CARBONO / RECARGA */
            .centro-window { background: linear-gradient(180deg,#f6fff6,#eef9ee); width: 90%; max-width:420px; border-radius:18px; box-shadow: 0 18px 40px rgba(4,40,20,0.45); }
            .centro-header { background: linear-gradient(135deg,#66bb6a,#43a047); color:#fff; padding:12px 16px; font-weight:bold; display:flex; align-items:center; justify-content:space-between; border-radius: 18px 18px 0 0; }
            .centro-body { padding:14px; color:#1b5e20; }
            .centro-card { background: #fff; border-radius:12px; padding:12px; box-shadow: 0 6px 18px rgba(0,0,0,0.06); border:1px solid rgba(138,195,74,0.15); }
            .centro-row { display:flex; justify-content:space-between; gap:8px; padding:6px 0; }
            .centro-actions { display:flex; gap:8px; margin-top:10px; }
            .centro-btn { flex:1; padding:8px 10px; border-radius:10px; border:none; cursor:pointer; font-weight:bold; }
            .centro-btn.load { background: linear-gradient(135deg,#8bc34a,#4caf50); color:#063; }
            .centro-btn.withdraw { background: linear-gradient(135deg,#fff176,#ffb74d); }
            .recarga-networks { display:flex; gap:8px; flex-wrap:wrap; margin:10px 0; }
            .recarga-network { padding:8px 10px; border-radius:999px; background: rgba(6,40,24,0.06); border:1px solid rgba(6,120,40,0.06); cursor:pointer; }
            .recarga-network.active { background: linear-gradient(135deg,#c8f5c8,#e6ffe6); border:1px solid #66bb6a; }
            .recarga-input, .recarga-textarea { width:100%; padding:10px 12px; border-radius:10px; border:1px solid rgba(0,0,0,0.08); margin-top:8px; }
            .recarga-actions { display:flex; gap:10px; margin-top:12px; }
            .recarga-btn { flex:1; padding:12px; border-radius:12px; border:none; cursor:pointer; }
            .recarga-btn.primary { background: linear-gradient(135deg,#1976d2,#29b6f6); color:#fff; }
            .recarga-btn.ghost { background: #fff; border:1px solid #ddd; }
            /* ADMIN PANEL */
            .admin-overlay { position: fixed; inset: 0; display:none; align-items:center; justify-content:center; background: rgba(0,0,0,0.5); z-index: 3000; }
            .admin-overlay.active { display:flex; }
            .admin-window { width: 92%; max-width: 880px; max-height: 85vh; overflow-y:auto; background: linear-gradient(180deg,#f7fff7,#eefef0); border-radius:14px; box-shadow: 0 18px 40px rgba(0,0,0,0.35); }
            .admin-header { padding:12px 16px; background: linear-gradient(135deg,#2e7d32,#66bb6a); color:#fff; display:flex; justify-content:space-between; align-items:center; border-radius:14px 14px 0 0; }
            .admin-body { padding:14px; color:#123; }
            .request-row { display:flex; gap:12px; align-items:center; padding:10px; border-bottom:1px solid rgba(0,0,0,0.04); }
            .request-actions { display:flex; gap:8px; margin-left:auto; }
            .btn-accept { background: linear-gradient(135deg,#66bb6a,#4caf50); color:#fff; border:none; padding:8px 10px; border-radius:8px; cursor:pointer; }
            .btn-reject { background:#eee; color:#444; border:1px solid #ddd; padding:8px 10px; border-radius:8px; cursor:pointer; }
            .admin-tools { display:flex; gap:8px; margin-bottom:12px; }
            /* Logout control (posicionado sobre la cabecera, lado derecho alineado con el título) */
            #logout-control {
                position: absolute;
                top: 6px;
                right: 10px;
                background: #c62828;
                color: #fff;
                padding: 4px 8px;
                border-radius: 12px;
                font-weight: 700;
                font-size: 11px;
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 2002;
                box-shadow: 0 6px 16px rgba(0,0,0,0.18);
            }
        `;
        document.head.appendChild(style);
    }

    function checkAndClaimGifts() {
        const planted = currentUser ? (currentUser.ownedTrees || []) : inventario;
        const hasKapok = planted.some(t => t.tipo === 'Kapok');
        const hasCeibo = planted.some(t => t.tipo === 'Ceibo');
        const hasPalo = planted.some(t => t.tipo === 'Palo Santo');

        // Helper para mostrar modal de regalos
        const showGiftModal = (title, content) => {
            let overlay = document.getElementById('gift-modal-overlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'gift-modal-overlay';
                overlay.className = 'qty-modal-overlay';
                document.body.appendChild(overlay);
            }
            overlay.innerHTML = `
                <div class="qty-modal">
                    <div class="qty-header" style="background: linear-gradient(135deg, #66bb6a, #43a047);">
                        ${title}
                    </div>
                    <div class="qty-content">
                        ${content}
                    </div>
                    <div class="qty-actions">
                        <button class="btn btn-accept" onclick="document.getElementById('gift-modal-overlay').classList.remove('active')">Entendido</button>
                    </div>
                </div>
            `;
            overlay.classList.add('active');
        };

        if (hasKapok && hasCeibo && hasPalo) {
            if (!currentUser) { alert('Debes iniciar sesión para reclamar regalos.'); return; }
            
            currentUser.claimedGifts = currentUser.claimedGifts || [];
            if (currentUser.claimedGifts.includes('gift_collection_1')) {
                showGiftModal('🎁 Regalo ya reclamado', '<div style="text-align:center; padding:10px;">Ya has reclamado este regalo anteriormente.<br><br>🌿 ¡Sigue plantando!</div>');
            } else {
                currentUser.claimedGifts.push('gift_collection_1');
                currentUser.arbolesComprados = currentUser.arbolesComprados || [];
                currentUser.arbolesComprados.push({ 
                    tipo: 'Ceibo', precio: 0, id: Date.now(), fechaCompra: new Date().toLocaleDateString(), isGift: true 
                });
                saveState();
                showGiftModal('🎉 ¡Felicidades!', `
                    <div style="text-align:center;">
                        <div style="font-size:40px; margin-bottom:10px;">🎁✨</div>
                        <div style="font-weight:bold; color:#2e7d32; margin-bottom:8px;">¡Colección Completada!</div>
                        <p style="font-size:13px; color:#555;">Has completado la misión (Kapok + Ceibo + Palo Santo).</p>
                        <div style="background:#e8f5e9; padding:10px; border-radius:8px; margin-top:10px; border:1px solid #c8e6c9;">
                            <strong style="color:#2e7d32;">🎁 Has recibido: 1 CEIBO GRATIS</strong>
                        </div>
                        <small style="display:block; margin-top:8px; color:#777;">Revisa tu inventario para plantarlo.</small>
                    </div>
                `);
                updateUI();
            }
        } else {
            showGiftModal('🎁 Misión de Regalos', `
                <div style="text-align:center;">
                    <div style="font-size:42px; margin-bottom:10px;">🌱✨</div>
                    <div style="font-weight:bold; color:#1b5e20; font-size:16px; margin-bottom:6px;">¡Aún no tienes regalos!</div>
                    <p style="font-size:13px; color:#555; margin-bottom:15px;">Planta más árboles para desbloquear tu recompensa.</p>
                    
                    <div style="background:#f1f8e9; border:2px dashed #66bb6a; border-radius:12px; padding:12px; text-align:left; margin-bottom:15px;">
                        <div style="font-weight:bold; color:#2e7d32; margin-bottom:8px; font-size:13px; border-bottom:1px solid #c8e6c9; padding-bottom:4px;">🎯 Tu Misión:</div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; font-size:13px;">
                            <span>🌳 1 Kapok</span> <span>${hasKapok ? '✅' : '❌'}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; font-size:13px;">
                            <span>🌳 1 Ceibo</span> <span>${hasCeibo ? '✅' : '❌'}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px;">
                            <span>🌳 1 Palo Santo</span> <span>${hasPalo ? '✅' : '❌'}</span>
                        </div>
                    </div>

                    <div style="background:linear-gradient(135deg, #fff3e0, #ffe0b2); color:#e65100; padding:10px; border-radius:8px; font-weight:bold; font-size:14px; border:1px solid #ffcc80; box-shadow:0 2px 5px rgba(0,0,0,0.05);">
                        🎁 Recompensa: 1 CEIBO GRATIS
                    </div>
                </div>
            `);
        }
    }

    function setupNavLabelsAndMagnet() {
        const labels = ['Inicio','Imán','Inventario','Regalos','Referidos'];
        const emojis = ['🏠','🧲','🎒','🎁','👥'];
        const buttons = document.querySelectorAll('.bottom-nav .nav-item');
        buttons.forEach((btn, i) => {
            if (!btn) return;
            let emoji = btn.querySelector('.nav-emoji');
            if (!emoji) { emoji = document.createElement('span'); emoji.className = 'nav-emoji'; btn.insertBefore(emoji, btn.firstChild); }
            emoji.textContent = emojis[i] || '';
            const img = btn.querySelector('img'); if (img) img.style.display = 'none';
            let label = btn.querySelector('.nav-label'); if (!label) { label = document.createElement('span'); label.className = 'nav-label'; btn.appendChild(label); }
            label.textContent = labels[i] || '';
        });
        if (buttons[1]) { buttons[1].onclick = collectAllReady; }
        if (buttons[2]) { buttons[2].onclick = toggleInventory; }
        if (buttons[3]) { buttons[3].onclick = checkAndClaimGifts; }
        if (buttons[4]) { buttons[4].onclick = toggleReferidos; }
        
        // Crear navegación de árboles
        createTreeNavigation();
    }

    // ================= NAVEGACIÓN DE ÁRBOLES =================
    function createTreeNavigation() {
        const garden = document.querySelector('.landscape');
        if (!garden) return;

        // Crear flecha izquierda
        const prevBtn = document.createElement('button');
        prevBtn.id = 'tree-nav-prev';
        prevBtn.className = 'side-nav-arrow left';
        prevBtn.innerHTML = '❮';
        prevBtn.onclick = previousTree;
        garden.appendChild(prevBtn);

        // Crear flecha derecha
        const nextBtn = document.createElement('button');
        nextBtn.id = 'tree-nav-next';
        nextBtn.className = 'side-nav-arrow right';
        nextBtn.innerHTML = '❯';
        nextBtn.onclick = nextTree;
        garden.appendChild(nextBtn);
    }

    function updateTreeNavigation() {
        const prevBtn = document.getElementById('tree-nav-prev');
        const nextBtn = document.getElementById('tree-nav-next');
        if (!prevBtn || !nextBtn) return;
        
        const show = inventario.length > 1;
        prevBtn.classList.toggle('active', show);
        nextBtn.classList.toggle('active', show);
    }

    function showTree(index) {
        inventario.forEach((arbol, i) => {
            const visible = i === index;
            if (arbol.imgEl) arbol.imgEl.style.display = visible ? 'block' : 'none';
            if (arbol.bubbleEls) {
                arbol.bubbleEls.forEach(bubble => {
                    bubble.style.display = visible ? 'flex' : 'none';
                });
            }
        });
    }

    function previousTree() {
        if (inventario.length <= 1) return;
        currentTreeIndex = (currentTreeIndex - 1 + inventario.length) % inventario.length;
        showTree(currentTreeIndex);
    }

    function nextTree() {
        if (inventario.length <= 1) return;
        currentTreeIndex = (currentTreeIndex + 1) % inventario.length;
        showTree(currentTreeIndex);
    }

    // ================= TIENDA =================
    function toggleShop() { document.getElementById('shop-modal').classList.toggle('active'); }

    function filterShop(category) {
        const tabs = document.querySelectorAll('.shop-nav span');
        const products = document.querySelectorAll('.product-card');
        // toggle active tab by comparing normalized text content
        tabs.forEach(tab => {
            const txt = (tab.textContent || '').trim().toLowerCase();
            if ((category === 'todo' && txt === 'todo') || txt === category) tab.classList.add('active'); else tab.classList.remove('active');
        });
        products.forEach(product => {
            const productCategory = (product.getAttribute('data-category') || '').toLowerCase();
            if (category === 'todo' || productCategory === category) product.style.display = 'block'; else product.style.display = 'none';
        });
    }

    // Render shop products into .shop-grid (trees, soils, accessories)
    function renderShopProducts() {
        const grid = document.querySelector('.shop-grid');
        if (!grid) return;
        const products = [];
        // Trees
        products.push({ id: 'tree-ceibo', category: 'arbol', title: 'Ceibo', subtitle: 'Árbol pequeño', img: getTreeImage('Ceibo'), price: 100, action: `buyTree('Ceibo', 100)` });
        products.push({ id: 'tree-kapok', category: 'arbol', title: 'Kapok', subtitle: 'Árbol pequeño', img: getTreeImage('Kapok'), price: 56, action: `buyTree('Kapok', 56)` });
        products.push({ id: 'tree-palo', category: 'arbol', title: 'Palo Santo', subtitle: 'Árbol premium', img: getTreeImage('Palo Santo'), price: 220, action: `buyTree('Palo Santo', 220)` });
        // Tierras
        products.push({ id: 'soil-estandar', category: 'tierra', title: 'Tierra Estándar', subtitle: 'Base para plantar', img: 'img/tierra-estandar.png', price: 25, action: `comprarTierra('Estándar', 25)` });
        products.push({ id: 'soil-intermedia', category: 'tierra', title: 'Tierra Intermedia', subtitle: 'Mejor rendimiento', img: 'img/tierra-intermedia.png', price: 50, action: `comprarTierra('Intermedia', 50)` });
        products.push({ id: 'soil-avanzada', category: 'tierra', title: 'Tierra Avanzada', subtitle: 'Máximo rendimiento', img: 'img/tierra-avanzada.png', price: 100, action: `comprarTierra('Avanzada', 100)` });
        // Accesorios
        products.push({ id: 'acc-pala', category: 'accesorios', title: 'Pala', subtitle: 'Herramienta', img: 'img/pala.png', price: 1.5, action: `comprarAccesorio('Pala', 1.5)` });
        products.push({ id: 'acc-riego', category: 'accesorios', title: 'Riego', subtitle: 'Sistema de riego', img: 'img/riego.png', price: 1.5, action: `comprarAccesorio('Riego', 1.5)` });
        products.push({ id: 'acc-fert', category: 'accesorios', title: 'Fertilizante', subtitle: 'Fertilizante', img: 'img/fertilizante.png', price: 1.5, action: `comprarAccesorio('Fertilizante', 1.5)` });

        grid.innerHTML = products.map(p => `
            <div class="product-card" data-category="${p.category}" id="${p.id}">
                <div class="brand">${p.title}</div>
                <div class="subtitle">${p.subtitle}</div>
                <img class="p-img" src="${p.img}" alt="${p.title}">
                <div class="price">${p.price} Kg</div>
                <button class="buy-button buy-orange" onclick="${p.action}">Comprar</button>
            </div>
        `).join('');
    }

    // ================= MODAL CANTIDAD (ECO) =================
    function openQtyModal({titulo, subtitulo, precioUnit, onConfirm}) {
        let overlay = document.getElementById('qty-modal');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'qty-modal';
            overlay.className = 'qty-modal-overlay';
            overlay.innerHTML = `
                <div class="qty-modal">
                    <div class="qty-header">🌿 <span id="qty-title"></span></div>
                    <div class="qty-content">
                        <div id="qty-subtitle" style="margin-bottom:8px;"></div>
                        <input id="qty-input" class="qty-input" type="number" min="1" value="1" />
                        <div id="qty-total" style="margin-top:10px; font-weight:bold;"></div>
                    </div>
                    <div class="qty-actions">
                        <button class="btn btn-cancel" id="qty-cancel">Cancelar</button>
                        <button class="btn btn-accept" id="qty-accept">Comprar</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);
        }
        const titleEl = overlay.querySelector('#qty-title');
        const subtitleEl = overlay.querySelector('#qty-subtitle');
        const inputEl = overlay.querySelector('#qty-input');
        const totalEl = overlay.querySelector('#qty-total');
        const cancelBtn = overlay.querySelector('#qty-cancel');
        const acceptBtn = overlay.querySelector('#qty-accept');
        titleEl.textContent = titulo; subtitleEl.textContent = subtitulo; inputEl.value = '1'; totalEl.textContent = `Total: ${(precioUnit * 1).toFixed(2)} Kg`;
        inputEl.oninput = () => { const q = Math.max(1, parseInt(inputEl.value || '1', 10)); inputEl.value = q; totalEl.textContent = `Total: ${(precioUnit * q).toFixed(2)} Kg`; };
        cancelBtn.onclick = () => overlay.classList.remove('active');
        acceptBtn.onclick = () => { const cantidad = Math.max(1, parseInt(inputEl.value || '1', 10)); overlay.classList.remove('active'); onConfirm(cantidad); };
        overlay.classList.add('active');
    }

    // ================= COMPRAR TIERRA =================
    function comprarTierra(nivel, precio) {
        openQtyModal({ titulo: `Comprar Tierra ${nivel}`, subtitulo: 'Selecciona la cantidad de unidades', precioUnit: precio, onConfirm: (cantidad) => {
            const total = precio * cantidad;
            const disponible = currentUser ? (currentUser.balanceKg || 0) : kilogramos;
            if (disponible < total) { alert(`Te faltan ${(total - disponible).toFixed(2)} Kg`); return; }
            if (currentUser) { currentUser.balanceKg = (currentUser.balanceKg || 0) - total; } else { kilogramos -= total; }
            for (let i = 0; i < cantidad; i++) {
                const key = nivel.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const nivelSlug = key.toLowerCase();
                const imagen = nivelSlug.includes('estandar') ? 'img/tierra-estandar.png' : `img/tierra-${nivelSlug}.png`;
                if (currentUser) {
                    currentUser.inventarioTierra = currentUser.inventarioTierra || [];
                    currentUser.inventarioTierra.push({ nombre: `Tierra ${nivel}`, imagen, precio, fecha: new Date().toLocaleDateString() });
                } else {
                    inventarioTierra.push({ nombre: `Tierra ${nivel}`, imagen, precio, fecha: new Date().toLocaleDateString() });
                }
            }
            updateUI(); renderInventory(); alert(`🌱 Compraste ${cantidad} unidad(es) de Tierra ${nivel}`);
            saveState();
        }});
    }

    // ================= COMPRAR ACCESORIO =================
    function comprarAccesorio(nombre, precio) {
        openQtyModal({ titulo: `Comprar ${nombre}`, subtitulo: 'Selecciona la cantidad de unidades', precioUnit: precio, onConfirm: (cantidad) => {
            const total = precio * cantidad;
            const disponible = currentUser ? (currentUser.balanceKg || 0) : kilogramos;
            if (disponible < total) { alert(`Te faltan ${(total - disponible).toFixed(2)} Kg`); return; }
            if (currentUser) { currentUser.balanceKg = (currentUser.balanceKg || 0) - total; } else { kilogramos -= total; }
            for (let i = 0; i < cantidad; i++) {
                if (currentUser) {
                    currentUser.inventarioAccesorios = currentUser.inventarioAccesorios || [];
                    currentUser.inventarioAccesorios.push({ nombre, imagen: `img/${nombre.toLowerCase()}.png`, precio, fecha: new Date().toLocaleDateString() });
                } else {
                    inventarioAccesorios.push({ nombre, imagen: `img/${nombre.toLowerCase()}.png`, precio, fecha: new Date().toLocaleDateString() });
                }
            }
            updateUI(); renderInventory(); alert(`✅ Compraste ${cantidad} unidad(es) de ${nombre}`);
            saveState();
        }});
    }

    // ================= COMPRAR ÁRBOL =================
    let isBuying = false;
    function buyTree(tipo, precio) {
        if (isBuying) return;
        
        // Confirmación de seguridad para evitar compras accidentales al hacer clic
        if (!confirm(`¿Estás seguro de que deseas comprar el árbol ${tipo} por ${precio} Kg?`)) return;

        isBuying = true; setTimeout(() => { isBuying = false; }, 500);
        const disponible = currentUser ? (currentUser.balanceKg || 0) : kilogramos;
        if (disponible < precio) { alert("¡Ups! Te faltan kilogramos."); return; }
        if (currentUser) { currentUser.balanceKg = (currentUser.balanceKg || 0) - precio; } else { kilogramos -= precio; }
        if (currentUser) {
            currentUser.arbolesComprados = currentUser.arbolesComprados || [];
            currentUser.arbolesComprados.push({ tipo, precio, id: Date.now(), fechaCompra: new Date().toLocaleDateString() });
        } else {
            arbolesComprados.push({ tipo, precio, id: Date.now(), fechaCompra: new Date().toLocaleDateString() });
        }
        updateUI(); saveState();
        if (document.getElementById('shop-modal').classList.contains('active')) { toggleShop(); }
        renderTreeDetails(tipo); toggleTreeDetails();
    }

    // ================= UTILIDADES ÁRBOLES =================
    function getTreeImage(tipo) {
        if (tipo === 'Palo Santo') return 'img/palo-santo-fondo.png';
        if (tipo === 'Ceibo') return 'img/ceibo-fondo.png';
        if (tipo === 'Kapok') return 'img/kapok-fondo.png';
        return 'img/ceibo-fondo.png';
    }

    function formatTime(ms) { 
        const total = Math.max(0, Math.floor(ms / 1000)); 
        const h = String(Math.floor(total / 3600)).padStart(2, '0');
        const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0'); 
        const s = String(total % 60).padStart(2, '0'); 
        return `${h}:${m}:${s}`; 
    }

    function isReady(arbol) { return Date.now() >= (arbol.nextPayoutAt || 0); }

    // ================= BURBUJAS =================
    // Helper para crear burbujas listas (producción offline)
    function addReadyBubble(arbol) {
        // Deprecated: Old system
    }

    function createCountdownBubble(arbol) {
        // Deprecated: Old system
    }

    function markLastAsReadyAndStartNew(arbol) {
        // Deprecated: Old system
    }

    function ensureBubble(arbol) { 
        // Deprecated: Old system replaced by actualizarProduccionArbol
    }

    // ================= LÓGICA DE MANTENIMIENTO =================
    function createMaintenanceBubble(arbol) {
        const garden = document.querySelector('.landscape');
        if (!garden) return;
        const b = document.createElement('div'); 
        b.className = 'tree-bubble maintenance'; 
        b.style.left = arbol.x + '%';
        // Posicionar encima de las burbujas listas si las hay
        const offsetIndex = arbol.bubbleEls.filter(x => x.dataset.state === 'ready').length; 
        b.style.top = (arbol.y - 24 - offsetIndex * 9) + '%'; 
        b.style.transform = 'translate(-50%, -50%)';
        b.style.background = '#fff3e0';
        b.style.borderColor = '#ff9800';
        b.style.color = '#e65100';
        b.innerHTML = `🛠️<small>Mant.</small>`;
        b.dataset.state = 'maintenance';
        b.onclick = () => openMaintenanceModal(arbol, b);
        garden.appendChild(b); 
        arbol.bubbleEls.push(b);
    }

    function getMaintenanceRequirements(tipo) {
        const reqs = requisitosPlantado[tipo] || {};
        const maintenance = {};
        for (const [key, val] of Object.entries(reqs)) {
            // Ignorar Tierra, solo pedir accesorios
            if (!key.includes('Tierra')) {
                maintenance[key] = val;
            }
        }
        return maintenance;
    }

    function openMaintenanceModal(arbol, bubbleEl) {
        const reqs = getMaintenanceRequirements(arbol.tipo);
        let recursosFaltantes = {}; 
        for (const [recurso, cantidad] of Object.entries(reqs)) { 
            const disponible = contarRecurso(recurso); 
            if (disponible < cantidad) {
                recursosFaltantes[recurso] = { necesita: cantidad, tiene: disponible, falta: cantidad - disponible };
            }
        }
        
        if (Object.keys(recursosFaltantes).length > 0) { 
            mostrarAlertaRecursos(arbol.tipo + ' (Mantenimiento)', recursosFaltantes); 
            return; 
        }

        if (confirm(`¿Usar accesorios para mantenimiento del mes ${arbol.monthsPaid + 1}?\n\n${Object.entries(reqs).map(([k,v])=>`- ${k}: ${v}`).join('\n')}`)) {
            consumirRecursos(arbol.tipo); // Reutilizamos la función, aunque consumirá tierra si no la filtramos. Mejor crear una específica abajo o ajustar consumirRecursos.
            // Ajuste rápido: como consumirRecursos usa requisitosPlantado completo, mejor hacemos el consumo manual aquí para solo quitar accesorios:
            const accs = currentUser ? (currentUser.inventarioAccesorios || []) : inventarioAccesorios;
            for (const [recurso, cantidad] of Object.entries(reqs)) {
                for (let i = 0; i < cantidad; i++) {
                    const index = accs.findIndex(a => a.nombre === recurso);
                    if (index !== -1) accs.splice(index, 1);
                }
            }
            if (currentUser) currentUser.inventarioAccesorios = accs; else inventarioAccesorios = accs;

            arbol.nextMaintenanceAt = Date.now() + TEST_MAINTENANCE_MS; // Próximo mantenimiento en 30 días
            bubbleEl.remove();
            arbol.bubbleEls = arbol.bubbleEls.filter(b => b !== bubbleEl);
            saveState(); updateUI(); renderInventory(); ensureBubble(arbol);
            alert('✅ Mantenimiento completado. ¡Tu árbol sigue creciendo!');
        }
    }

    function updateBubbles(arbol) {
        // Deprecated
    }

    function updateAllBubbles() { 
        let changed = false;
        inventario.forEach(arbol => {
            const prevCount = arbol.bolitasActivas ? arbol.bolitasActivas.length : 0;
            actualizarProduccionArbol(arbol);
            if ((arbol.bolitasActivas ? arbol.bolitasActivas.length : 0) !== prevCount) {
                changed = true;
            }
        });
        if (changed) {
            refreshBubblesOnly();
        }
    }

    // Función ligera para redibujar solo burbujas sin parpadeo de árboles
    function refreshBubblesOnly() {
        const garden = document.querySelector('.landscape');
        if (!garden) return;
        // Limpiar solo micro-burbujas
        const existing = garden.querySelectorAll('.micro-bubble');
        existing.forEach(b => b.remove());

        inventario.forEach(arbol => {
            // Mostrar todas las bolitas activas
            const boletasActivas = arbol.bolitasActivas || [];
            boletasActivas.forEach((bolita, idx) => {
                const bEl = document.createElement('div');
                // Distribuir visualmente alrededor de la posición de cada slot
                const slotBase = BUBBLE_POSITIONS[bolita.slot];
                const offsetAngle = (idx / boletasActivas.length) * Math.PI * 2;
                const offsetRadius = 8;
                const offsetX = Math.cos(offsetAngle) * offsetRadius;
                const offsetY = Math.sin(offsetAngle) * offsetRadius;
                
                const x = (arbol.x - 10 + (slotBase.x / 5) + offsetX);
                const y = (arbol.y - 35 + (slotBase.y / 5) + offsetY);

                bEl.style.position = 'absolute';
                bEl.style.left = x + '%';
                bEl.style.top = y + '%';
                bEl.className = 'micro-bubble ready';
                bEl.style.setProperty('--progress', '100%');
                bEl.innerHTML = `<span>${bolita.valor.toFixed(2)}</span><small>kg</small>`;
                bEl.onclick = (e) => { e.stopPropagation(); recolectarBolita(arbol.id, bolita.id); };

                garden.appendChild(bEl);
            });

            // Mostrar slots "en carga" solo si NO hay bolitas activas
            if (boletasActivas.length === 0) {
                const cycleMs = 8 * 60 * 60 * 1000;
                const elapsed = Date.now() - (arbol.ultimaCosecha || Date.now());
                const porcentaje = Math.min(100, Math.floor((elapsed / cycleMs) * 100));

                for (let i = 0; i < 3; i++) {
                    const pos = BUBBLE_POSITIONS[i];
                    const bEl = document.createElement('div');
                    const x = (arbol.x - 10 + (pos.x / 5));
                    const y = (arbol.y - 35 + (pos.y / 5));

                    bEl.style.position = 'absolute';
                    bEl.style.left = x + '%';
                    bEl.style.top = y + '%';
                    bEl.className = 'micro-bubble filling';
                    bEl.style.setProperty('--progress', `${porcentaje}%`);
                    bEl.innerHTML = `<span>${porcentaje}%</span><small>carga</small>`;
                    bEl.onclick = (e) => e.stopPropagation();

                    garden.appendChild(bEl);
                }
            }
        });
    }

    function collectSpecificBubble(arbol, bubbleEl) {
        // Deprecated
    }

    function collectAllReady() {
        let totalCobrado = 0;
        let collected = false;
        inventario.forEach(arbol => {
            if (arbol.bolitasActivas && arbol.bolitasActivas.length > 0) {
                arbol.bolitasActivas.forEach(b => { totalCobrado += b.valor; });
                arbol.bolitasActivas = [];
                collected = true;
            }
        });
        if (collected) {
            if (currentUser) { currentUser.balanceKg = (currentUser.balanceKg || 0) + totalCobrado; } else { kilogramos += totalCobrado; }
            saveState(); updateUI(); renderGarden();
            alert(`Recogiste ${totalCobrado.toFixed(2)} Kg`);
        } else { alert('No hay burbujas listas todavía'); }
    }

    // ================= PLANTAR =================
    function plantTree(arbol) {
        const garden = document.querySelector('.landscape');
        if (!garden) return;
        // avoid duplicating image if already rendered
        if (arbol.imgEl && arbol.imgEl.parentElement) return;
        const img = document.createElement('img');
        img.src = getTreeImage(arbol.tipo);
        img.className = 'user-tree';
        img.dataset.owner = currentUser ? currentUser.email : 'guest';
        img.style.position = 'absolute';
        img.style.left = arbol.x + '%';
        img.style.top = arbol.y + '%';
        img.style.transform = 'translate(-50%, -50%)';
        img.style.width = '260px';
        img.style.zIndex = '10';
        img.style.cursor = 'default';
        arbol.imgEl = img;
        garden.appendChild(img);
        
        // Ocultar árboles excepto el actual
        if (inventario.length > 1) {
            showTree(currentTreeIndex);
        }
        updateTreeNavigation();
        // ensure only current user's trees are visible
        try { renderGarden(); } catch(e) { console.warn('renderGarden error', e); }
    }

    // Render garden clearing trees from other users and drawing only `inventario`
    function renderGarden() {
    const garden = document.querySelector('.landscape');
    if (!garden) return;
    
    // 1. Limpieza (Mantenemos tu lógica original)
    const existingBubbles = Array.from(garden.querySelectorAll('.micro-bubble, .tree-bubble'));
    existingBubbles.forEach(b => b.remove());

    const existing = Array.from(garden.querySelectorAll('.user-tree'));
    existing.forEach(n => n.remove());

    const legacySrcs = [getTreeImage('Ceibo'), getTreeImage('Palo Santo')];
    const imgs = Array.from(garden.querySelectorAll('img'));
    imgs.forEach(img => {
        try {
            const src = img.getAttribute('src') || '';
            if (legacySrcs.some(ls => src.endsWith(ls))) img.remove();
            const pos = window.getComputedStyle(img).position;
            if (pos === 'absolute') img.remove();
        } catch(e) {}
    });

    // 2. Dibujar árboles y las NUEVAS 3 bolitas
    inventario.forEach(arbol => {
        // --- NUEVO: Actualizar lógica de producción de bolitas ---
        actualizarProduccionArbol(arbol);

        // Crear o recuperar la imagen del árbol
        let img;
        if (arbol.imgEl && arbol.imgEl.parentElement) {
            img = arbol.imgEl;
        } else {
            img = document.createElement('img');
            img.src = getTreeImage(arbol.tipo);
            img.className = 'user-tree';
            img.style.position = 'absolute';
            img.style.left = arbol.x + '%';
            img.style.top = arbol.y + '%';
            img.style.transform = 'translate(-50%, -50%)';
            img.style.width = '260px';
            img.style.zIndex = '10';
            arbol.imgEl = img;
        }
        garden.appendChild(img);

        // --- FIX: Mostrar TODAS las bolitas acumuladas ---
        arbol.bubbleEls = []; // Limpiar y preparar para asociar los nuevos elementos DOM

        // Mostrar todas las bolitas activas (listas para cosechar)
        const boletasActivas = arbol.bolitasActivas || [];
        boletasActivas.forEach((bolita, idx) => {
            const bEl = document.createElement('div');
            // Distribuir visualmente alrededor de la posición de cada slot para evitar superposición
            const slotBase = BUBBLE_POSITIONS[bolita.slot];
            const offsetAngle = (idx / boletasActivas.length) * Math.PI * 2; // Distribuir circularmente
            const offsetRadius = 8; // Radio de distribución en %
            const offsetX = Math.cos(offsetAngle) * offsetRadius;
            const offsetY = Math.sin(offsetAngle) * offsetRadius;
            
            const x = (arbol.x - 10 + (slotBase.x / 5) + offsetX);
            const y = (arbol.y - 35 + (slotBase.y / 5) + offsetY);

            bEl.style.position = 'absolute';
            bEl.style.left = x + '%';
            bEl.style.top = y + '%';
            bEl.className = 'micro-bubble ready';
            bEl.style.setProperty('--progress', '100%');
            bEl.innerHTML = `<span>${bolita.valor.toFixed(2)}</span><small>kg</small>`;
            bEl.onclick = (e) => { e.stopPropagation(); recolectarBolita(arbol.id, bolita.id); };

            garden.appendChild(bEl);
            arbol.bubbleEls.push(bEl);
        });

        // Mostrar slots "en carga" solo si NO hay bolitas activas
        if (boletasActivas.length === 0) {
            const cycleMs = 8 * 60 * 60 * 1000;
            const elapsed = Date.now() - (arbol.ultimaCosecha || Date.now());
            const porcentaje = Math.min(100, Math.floor((elapsed / cycleMs) * 100));

            for (let i = 0; i < 3; i++) {
                const pos = BUBBLE_POSITIONS[i];
                const bEl = document.createElement('div');
                const x = (arbol.x - 10 + (pos.x / 5));
                const y = (arbol.y - 35 + (pos.y / 5));

                bEl.style.position = 'absolute';
                bEl.style.left = x + '%';
                bEl.style.top = y + '%';
                bEl.className = 'micro-bubble filling';
                bEl.style.setProperty('--progress', `${porcentaje}%`);
                bEl.innerHTML = `<span>${porcentaje}%</span><small>carga</small>`;
                bEl.onclick = (e) => e.stopPropagation();

                garden.appendChild(bEl);
                arbol.bubbleEls.push(bEl);
            }
        }
    });

    // 3. Mantener tu navegación
    if (inventario.length > 0) showTree(currentTreeIndex);
}

    // ================= PRODUCCIÓN (actualiza burbujas) =================
    setInterval(() => { updateAllBubbles(); }, BUBBLE_UPDATE_MS);

    // ================= CONTAR RECURSOS =================
    function contarRecurso(nombre) { 
        if (nombre.includes('Tierra')) { 
            const soils = currentUser ? (currentUser.inventarioTierra || []) : inventarioTierra;
            return soils.filter(t => t.nombre === nombre).length; 
        } 
        const accs = currentUser ? (currentUser.inventarioAccesorios || []) : inventarioAccesorios;
        return accs.filter(a => a.nombre === nombre).length; 
    }

    // ================= CONSUMIR RECURSOS =================
    function consumirRecursos(tipo) {
        const requisitos = requisitosPlantado[tipo];
        const soils = currentUser ? (currentUser.inventarioTierra || []) : inventarioTierra;
        const accs = currentUser ? (currentUser.inventarioAccesorios || []) : inventarioAccesorios;
        for (const [recurso, cantidad] of Object.entries(requisitos)) {
            for (let i = 0; i < cantidad; i++) {
                if (recurso.includes('Tierra')) {
                    const index = soils.findIndex(t => t.nombre === recurso);
                    if (index !== -1) {
                        soils.splice(index, 1);
                    }
                } else {
                    const index = accs.findIndex(a => a.nombre === recurso);
                    if (index !== -1) {
                        accs.splice(index, 1);
                    }
                }
            }
        }
        // write back to user or globals
        if (currentUser) {
            currentUser.inventarioTierra = soils;
            currentUser.inventarioAccesorios = accs;
        } else {
            inventarioTierra = soils;
            inventarioAccesorios = accs;
        }
    }

    // ================= PLANTAR ÁRBOL =================
    function plantarArbol(arbolId) {
        // find the purchased tree in the current user's purchases when logged in
        const sourceArray = currentUser ? (currentUser.arbolesComprados || []) : arbolesComprados;
        const arbol = sourceArray.find(a => a.id === arbolId);
        if (!arbol) return; const requisitos = requisitosPlantado[arbol.tipo];
        let recursosFaltantes = {}; 
        for (const [recurso, cantidad] of Object.entries(requisitos)) { 
            const disponible = contarRecurso(recurso); 
            if (disponible < cantidad) {
                recursosFaltantes[recurso] = { necesita: cantidad, tiene: disponible, falta: cantidad - disponible };
            }
        }
        if (Object.keys(recursosFaltantes).length > 0) { 
            mostrarAlertaRecursos(arbol.tipo, recursosFaltantes); 
            return; 
        }
        consumirRecursos(arbol.tipo);
        // remove from the correct purchases array
        const index = sourceArray.findIndex(a => a.id === arbolId);
        if (index !== -1) sourceArray.splice(index, 1);
        if (currentUser) currentUser.arbolesComprados = sourceArray;
        
        // Asignar posición del pool de posiciones
        const posIndex = inventario.length % treePositions.length;
        const pos = treePositions[posIndex];
        
        // Configurar: 1 burbuja pendiente INMEDIATA y el próximo pago en 24h
        // FIX: Inicializar ultimaCosecha en el pasado para que aparezca la primera burbuja de inmediato
        const intervaloBolita = (8 * 60 * 60 * 1000); // 8 horas completas
        const nuevoArbol = {
            id: `tree-${Date.now()}-${Math.floor(Math.random()*1000)}`, // ID único robusto
            tipo: arbol.tipo, 
            fechaPlantado: Date.now(), 
            etapa: 1, 
            x: pos.x, 
            y: pos.y, 
            nextMaintenanceAt: Date.now() + TEST_MAINTENANCE_MS,
            bolitasActivas: [], 
            ultimaCosecha: Date.now() - intervaloBolita - 1000, // Inicia ciclo inmediatamente
            indiceCiclo: 0
        };
        // si hay usuario logueado, guardar en su inventario personal, sino usar inventario global
        if (currentUser) {
            currentUser.ownedTrees = currentUser.ownedTrees || [];
            currentUser.ownedTrees.push(nuevoArbol);
            inventario = currentUser.ownedTrees;
        } else {
            inventario.push(nuevoArbol);
        }
        currentTreeIndex = inventario.length - 1; // Mostrar el nuevo árbol
        plantTree(nuevoArbol); 
        alert(`🌱 ${arbol.tipo} plantado exitosamente!`); 
        renderInventory();
        saveState();
    }

    // ================= ALERTA DE RECURSOS (ECOLÓGICA) =================
    function mostrarAlertaRecursos(tipoArbol, recursosFaltantes) {
        let overlay = document.getElementById('resource-alert-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'resource-alert-overlay';
            overlay.className = 'resource-alert-overlay';
            document.body.appendChild(overlay);
        }
        
        const treeEmojis = ['🌳', '🌲', '🌴', '🌱', '🌿'];
        const randomEmojis = Array.from({length: 5}, () => treeEmojis[Math.floor(Math.random() * treeEmojis.length)]).join(' ');
        
        let itemsHTML = '';
        for (const [recurso, info] of Object.entries(recursosFaltantes)) {
            const precioUnit = obtenerPrecioRecurso(recurso);
            const costoTotal = precioUnit * info.falta;
            itemsHTML += `
                <div class="resource-missing-item">
                    <div class="resource-missing-info">
                        <div class="resource-missing-name">🌿 ${recurso}</div>
                        <div class="resource-missing-qty">Necesitas: ${info.necesita} | Tienes: ${info.tiene} | <strong>Faltan: ${info.falta}</strong></div>
                    </div>
                    <button class="resource-quick-buy" onclick="comprarRecursoRapido('${recurso}', ${info.falta}, ${precioUnit})">
                        Comprar ${costoTotal.toFixed(1)} Kg
                    </button>
                </div>
            `;
        }
        
        overlay.innerHTML = `
            <div class="resource-alert">
                <div class="resource-alert-header">
                    ${randomEmojis}
                    <span>Recursos Insuficientes</span>
                </div>
                <div class="resource-alert-content">
                    <div class="resource-alert-tree">🌱 Para plantar: ${tipoArbol}</div>
                    <div class="resource-missing-list">
                        ${itemsHTML}
                    </div>
                    <div style="font-size: 12px; color: #558b2f; text-align: center; font-style: italic;">
                        💚 Compra rápido lo que necesitas y planta tu árbol
                    </div>
                </div>
                <div class="resource-alert-actions">
                    <button class="resource-alert-btn resource-alert-cancel" onclick="cerrarAlertaRecursos()">
                        Cancelar
                    </button>
                    <button class="resource-alert-btn resource-alert-shop" onclick="cerrarAlertaRecursos(); toggleShop();">
                        Ir a Tienda
                    </button>
                </div>
            </div>
        `;
        overlay.classList.add('active');
    }

    function cerrarAlertaRecursos() {
        const overlay = document.getElementById('resource-alert-overlay');
        if (overlay) overlay.classList.remove('active');
    }

    function obtenerPrecioRecurso(recurso) {
        const precios = {
            'Tierra Estándar': 25,
            'Tierra Intermedia': 50,
            'Tierra Avanzada': 100,
            'Pala': 1.5,
            'Riego': 1.5,
            'Fertilizante': 1.5,
            'Herbicida': 1.5
        };
        return precios[recurso] || 1.5;
    }

    function comprarRecursoRapido(recurso, cantidad, precioUnit) {
        // Confirmación para la compra rápida desde alertas
        if (!confirm(`¿Confirmar compra rápida de ${cantidad} ${recurso} por ${(precioUnit * cantidad).toFixed(2)} Kg?`)) return;

        const total = precioUnit * cantidad;
        const disponible = currentUser ? (currentUser.balanceKg || 0) : kilogramos;
        if (disponible < total) {
            alert(`❌ No tienes suficientes Kg. Te faltan ${(total - disponible).toFixed(2)} Kg`);
            return;
        }
        if (currentUser) { currentUser.balanceKg = (currentUser.balanceKg || 0) - total; } else { kilogramos -= total; }
        
        // Agregar al inventario
        if (recurso.includes('Tierra')) {
            for (let i = 0; i < cantidad; i++) {
                const key = recurso.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const nivelSlug = key.toLowerCase();
                const imagen = nivelSlug.includes('estandar') ? 'img/tierra-estandar.png' : `img/tierra-${nivelSlug.replace('tierra ', '')}.png`;
                if (currentUser) {
                    currentUser.inventarioTierra = currentUser.inventarioTierra || [];
                    currentUser.inventarioTierra.push({ nombre: recurso, imagen, precio: precioUnit, fecha: new Date().toLocaleDateString() });
                } else {
                    inventarioTierra.push({ nombre: recurso, imagen, precio: precioUnit, fecha: new Date().toLocaleDateString() });
                }
            }
        } else {
            for (let i = 0; i < cantidad; i++) {
                if (currentUser) {
                    currentUser.inventarioAccesorios = currentUser.inventarioAccesorios || [];
                    currentUser.inventarioAccesorios.push({ nombre: recurso, imagen: `img/${recurso.toLowerCase()}.png`, precio: precioUnit, fecha: new Date().toLocaleDateString() });
                } else {
                    inventarioAccesorios.push({ nombre: recurso, imagen: `img/${recurso.toLowerCase()}.png`, precio: precioUnit, fecha: new Date().toLocaleDateString() });
                }
            }
        }
        
        saveState();
        updateUI();
        renderInventory();
        alert(`✅ Compraste ${cantidad} ${recurso}. Ahora puedes plantar tu árbol! 🌱`);
        cerrarAlertaRecursos();
        // no aplicar comisión aquí: las comisiones solo se aplican al aprobar recargas
    }

    // ================= INVENTARIO =================
    function toggleInventory() { const modal = document.getElementById('inventory-modal'); modal.classList.toggle('active'); if (modal.classList.contains('active')) renderInventory(); }

    function renderInventory() {
        const treesContainer = document.getElementById('inventory-trees');
        const userArboles = currentUser ? (currentUser.arbolesComprados || []) : arbolesComprados;
        const planted = currentUser ? (currentUser.ownedTrees || []) : inventario;
        if (userArboles.length === 0 && planted.length === 0) {
            treesContainer.innerHTML = '<p class="empty-message">No has comprado árboles aún</p>';
        } else {
            let html = '';
            if (userArboles.length > 0) {
                html += '<div class="subsection-title">Sin plantar:</div>';
                html += userArboles.map(arbol => {
                    const requisitos = requisitosPlantado[arbol.tipo] || {};
                    let reqTexto = Object.entries(requisitos).map(([r, c]) => `${r} (${c})`).join(', ');
                    const imgSrc = getTreeImage(arbol.tipo);
                    return `
                        <div class="inventory-item">
                            <img src="${imgSrc}" class="item-img small" alt="${arbol.tipo}">
                            <div class="item-info">
                                <strong>${arbol.tipo}</strong>
                                <small>Comprado: ${arbol.fechaCompra}</small>
                                <small style="color: #666;">Requiere: ${reqTexto}</small>
                            </div>
                            <button class="plant-button" onclick="plantarArbol(${arbol.id})">🌱 Plantar</button>
                        </div>
                    `;
                }).join('');
            }
            if (planted.length > 0) {
                html += '<div class="subsection-title">Plantados:</div>';
                html += planted.map(arbol => `
                    <div class="inventory-item">
                        <img src="${getTreeImage(arbol.tipo)}" class="item-img small" alt="${arbol.tipo}">
                        <div class="item-info">
                            <strong>${arbol.tipo}</strong>
                            <small>Plantado: ${new Date(arbol.fechaPlantado).toLocaleDateString()}</small>
                            <small>Etapa: ${arbol.etapa || 1}/3</small>
                        </div>
                    </div>
                `).join('');
            }
            treesContainer.innerHTML = html;
        }
        const soilContainer = document.getElementById('inventory-soil');
        const soils = currentUser ? (currentUser.inventarioTierra || []) : inventarioTierra;
        if (soils.length === 0) { soilContainer.innerHTML = '<p class="empty-message">No has comprado tierra aún</p>'; }
        else {
            soilContainer.innerHTML = soils.map(tierra => `
                <div class="inventory-item">
                    <img src="${tierra.imagen}" class="item-img small" alt="${tierra.nombre}">
                    <div class="item-info">
                        <strong>${tierra.nombre}</strong>
                        <small>Comprada: ${tierra.fecha}</small>
                        <small>${tierra.precio} Kg</small>
                    </div>
                </div>
            `).join('');
        }
        const accessoriesContainer = document.getElementById('inventory-accessories');
        const accs = currentUser ? (currentUser.inventarioAccesorios || []) : inventarioAccesorios;
        if (accs.length === 0) { accessoriesContainer.innerHTML = '<p class="empty-message">No has comprado accesorios aún</p>'; }
        else {
            accessoriesContainer.innerHTML = accs.map(accesorio => `
                <div class="inventory-item">
                    <img src="${accesorio.imagen}" class="item-img small" alt="${accesorio.nombre}">
                    <div class="item-info">
                        <strong>${accesorio.nombre}</strong>
                        <small>Comprado: ${accesorio.fecha}</small>
                        <small>${accesorio.precio} Kg</small>
                    </div>
                </div>
            `).join('');
        }
    }

    // ================= REFERIDOS =================
    function toggleReferidos() {
        let overlay = document.getElementById('ref-overlay');
        if (!overlay) { createReferidosModal(); overlay = document.getElementById('ref-overlay'); }
        overlay.classList.toggle('active');
        if (overlay.classList.contains('active')) renderReferidos();
    }

    function createReferidosModal() {
        const overlay = document.createElement('div'); overlay.id = 'ref-overlay'; overlay.className = 'ref-overlay';
        overlay.innerHTML = `
            <div class="ref-window">
                <div class="ref-header">🤝 Programa de Referidos Green Home Mundial <button class="ref-close" onclick="toggleReferidos()">✕ Cerrar</button></div>
                <div class="ref-section">
                    <div class="ref-banner">🌱 ¡Gana 15% de comisión por cada referido! Cuando tus amigos Recarguen, recibes automáticamente el 15%.</div>
                    <div class="ref-card">
                        <div style="margin-bottom:8px; font-weight:bold;">🔗 Tu Enlace de Referido</div>
                        <div class="ref-link" id="ref-link"></div>
                        <div class="ref-actions">
                            <button class="ref-btn" id="btn-copy">Copiar Enlace</button>
                            <button class="ref-btn share" id="btn-share">Compartir</button>
                        </div>
                        <div class="ref-steps" style="margin-top:10px;">
                            <div style="font-weight:bold; margin-bottom:6px;">🍃 ¿Cómo funciona?</div>
                            <ol style="margin:0 0 0 18px; padding:0;">
                                <li>🌿 Copia tu enlace de referido</li>
                                <li>🌳 Compártelo con tus amigos</li>
                                <li>🍀 Cuando se registren usando tu enlace, aparecerán aquí</li>
                                <li>🌼 Recibe el 15% cuando recarguen creditos de carbono</li>
                            </ol>
                        </div>
                    </div>

                    <div class="ref-metrics">
                        <div class="ref-metric"><div style="opacity:.8;">Usuarios</div><div id="m-usuarios" style="font-size:18px; font-weight:bold;">0</div></div>
                        <div class="ref-metric"><div style="opacity:.8;">CO₂ ganado</div><div id="m-co2" style="font-size:18px; font-weight:bold;">0.0</div></div>
                        <div class="ref-metric"><div style="opacity:.8;">Árboles</div><div id="m-arboles" style="font-size:18px; font-weight:bold;">0</div></div>
                    </div>

                    <div class="ref-section" style="padding-left:0; padding-right:0;">
                        <div style="padding:0 14px; font-weight:bold; margin-top:8px;">🌲 Referidos recientes</div>
                        <div id="ref-list" class="ref-card" style="margin:10px 14px;"></div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
    }

    function renderReferidos() {
        const linkEl = document.getElementById('ref-link');
        // usar datos del usuario actual si existe
        const owner = currentUser || users.find(u => u.code === codigoReferencia) || null;
        const codeToUse = owner ? owner.code : codigoReferencia;
        const link = `${urlReferenciaBase}${codeToUse}`;
        if (linkEl) linkEl.textContent = link;
        const btnCopy = document.getElementById('btn-copy');
        const btnShare = document.getElementById('btn-share');
        if (btnCopy) btnCopy.onclick = async () => { try { await navigator.clipboard.writeText(link); alert('Enlace copiado'); } catch { alert('No se pudo copiar'); } };
        if (btnShare) btnShare.onclick = async () => {
            if (navigator.share) { try { await navigator.share({ title: 'Únete a Green Home Mundial', text: 'Planta árboles y gana CO₂', url: link }); } catch {} }
            else { try { await navigator.clipboard.writeText(link); alert('Compartir no soportado. Enlace copiado.'); } catch { alert('No se pudo compartir'); } }
        };
        // Métricas y lista (preferir las del usuario conectado)
        const mUsuarios = document.getElementById('m-usuarios');
        const mCo2 = document.getElementById('m-co2');
        const mArboles = document.getElementById('m-arboles');
        const metrics = owner ? (owner.metrics || { usuarios:0, co2Ganado:0, arbolesReferidos:0 }) : metricasReferidos;
        if (mUsuarios) mUsuarios.textContent = String(metrics.usuarios || 0);
        if (mCo2) mCo2.textContent = (metrics.co2Ganado || 0).toFixed ? (metrics.co2Ganado || 0).toFixed(1) : String(metrics.co2Ganado || 0);
        if (mArboles) mArboles.textContent = String(metrics.arbolesReferidos || 0);
        const listEl = document.getElementById('ref-list');
        const lista = owner ? (owner.referidos || []) : referidos;
        if (!lista.length) { listEl.innerHTML = '<div class="ref-empty">Aún no se ha registrado nadie con tu enlace 🌿</div>'; }
        else { listEl.innerHTML = lista.map(r => `<div class="ref-row"><span>🌱</span><div><div style="font-weight:bold;">${r.nombre}</div><small>${r.fecha}</small></div></div>`).join(''); }
    }

    // ================= FICHA DEL ÁRBOL =================
    function toggleTreeDetails() { const modal = document.getElementById('tree-details-modal'); if (!modal) return; modal.classList.toggle('active'); }
    function renderTreeDetails(tipo) {
        let modal = document.getElementById('tree-details-modal'); if (!modal) { modal = document.createElement('div'); modal.id = 'tree-details-modal'; modal.className = 'shop-overlay'; modal.innerHTML = `
            <div class="shop-window">
                <div class="shop-nav">
                    <span class="inventory-title" id="details-title">Ficha del árbol</span>
                    <button class="close-x" onclick="toggleTreeDetails()">✕</button>
                </div>
                <div class="inventory-content" id="details-content"></div>
            </div>`; document.body.appendChild(modal); }
        const detallesTitulo = document.getElementById('details-title'); const detallesContenedor = document.getElementById('details-content'); if (!detallesTitulo || !detallesContenedor) return;
        detallesTitulo.textContent = `${tipo} - Ficha`;
        const req = requisitosPlantado[tipo] || {}; const requisitosHtml = Object.entries(req).map(([r, c]) => `<li>${r}: ${c}</li>`).join('') || '<li>No especificado</li>';
        let ingresos = [];
        if (tipo === 'Palo Santo') {
            ingresos = [{mes: 'Primer mes', kg: 6}, {mes: 'Segundo mes', kg: 6.5}, {mes: 'Tercer mes en adelante', kg: 7}];
        } else if (tipo === 'Kapok') {
            ingresos = [{mes: 'Primer mes', kg: 1}, {mes: 'Segundo mes', kg: 1.3}, {mes: 'Tercer mes en adelante', kg: 1.5}];
        } else {
            ingresos = [{mes: 'Primer mes', kg: 2}, {mes: 'Segundo mes', kg: 2.5}, {mes: 'Tercer mes en adelante', kg: 3}];
        }
        const imgSrc = getTreeImage(tipo); const ingresosHtml = ingresos.map(i => `<li>${i.mes}: ${i.kg} kg (≈ $${i.kg})</li>`).join('');
        detallesContenedor.innerHTML = `
            <div class="inventory-item">
                <img src="${imgSrc}" class="item-img" alt="${tipo}">
                <div class="item-info">
                    <strong>${tipo}</strong>
                    <small>Tiempo de vida: 50 años</small>
                </div>
            </div>
            <div class="inventory-section" style="margin-top:12px;">
                <h3 class="section-title">Requisitos de plantación</h3>
                <ul style="margin:0 0 0 18px; padding:0;">${requisitosHtml}</ul>
            </div>
            <div class="inventory-section">
                <h3 class="section-title">Ciclo de ingresos</h3>
                <ul style="margin:0 0 8px 18px; padding:0;">${ingresosHtml}</ul>
                <small style="color:#666;">Nota: 1 kg ≈ $1</small>
            </div>
            <div style="display:flex; gap:8px; margin-top:10px;">
                <button class="plant-button" onclick="toggleInventory(); toggleTreeDetails();">Ir a inventario</button>
            </div>`;
    }

    // ================= EQUIPO (MODAL) =================
    function toggleEquipo() {
        let overlay = document.getElementById('team-overlay');
        if (!overlay) { createEquipoModal(); overlay = document.getElementById('team-overlay'); }
        overlay.classList.toggle('active');
        if (overlay.classList.contains('active')) renderEquipo();
    }

    function createEquipoModal() {
        const overlay = document.createElement('div');
        overlay.id = 'team-overlay';
        overlay.className = 'team-overlay';
        overlay.innerHTML = `
            <div class="team-modal">
                <div class="team-header">
                    <span>🌳 Mi Equipo Verde 🌿</span>
                    <button class="team-close" onclick="toggleEquipo()">✕</button>
                </div>
                <div class="team-content" id="team-content"></div>
            </div>
        `;
        document.body.appendChild(overlay);
    }

    function renderEquipo() {
        const content = document.getElementById('team-content');
        if (!content) return;
        const treeEmojis = ['🌳', '🌲', '🌴', '🌱', '🌿'];

        // Usar el propietario actual (si está logueado) o el propietario del código de referencia
        const owner = currentUser || users.find(u => u.code === codigoReferencia) || null;
        const listaReferidos = owner ? (owner.referidos || []) : referidos;
        const totalReferidos = listaReferidos.length;
        // calcular total de Kg ganados por comisiones (solo cargas aprobadas)
        let totalComision = 0;
        if (owner) {
            totalComision = owner.metrics && owner.metrics.co2Ganado ? owner.metrics.co2Ganado : 0;
        } else {
            totalComision = metricasReferidos.co2Ganado || 0;
        }
        const arbolesReferidos = owner ? (owner.metrics && owner.metrics.arbolesReferidos ? owner.metrics.arbolesReferidos : 0) : metricasReferidos.arbolesReferidos;

        let membersHTML = '';
        if (listaReferidos.length === 0) {
            membersHTML = `
                <div class="team-empty">
                    🌱 Aún no tienes miembros en tu equipo<br>
                    <small style="display:block; margin-top:8px;">Comparte tu enlace de referido para comenzar a construir tu equipo verde</small>
                </div>
            `;
        } else {
            membersHTML = listaReferidos.map((ref, index) => {
                const randomEmoji = treeEmojis[index % treeEmojis.length];
                // intentar resolver email del referido para sumar las cargas aprobadas
                const referidoEmail = ref.email || null;
                let comisionPersonal = 0;
                if (referidoEmail) {
                    comisionPersonal = recargaRequests.filter(r => r.type === 'carga' && r.status === 'approved' && r.userEmail === referidoEmail).reduce((s, r) => s + (Number(r.amount) * 0.15), 0);
                }
                comisionPersonal = Number(comisionPersonal.toFixed(2));

                return `
                    <div class="team-member">
                        <div class="team-member-info">
                            <div class="team-member-name">${randomEmoji} ${ref.nombre || referidoEmail || 'Usuario'}</div>
                            <div class="team-member-date">Unido: ${ref.fecha || '-'}</div>
                        </div>
                        <div class="team-member-stats">
                            <div class="team-member-percentage">15%</div>
                            <div class="team-member-contribution">${comisionPersonal} Kg ganados</div>
                        </div>
                    </div>
                `;
            }).join('');
        }

        content.innerHTML = `
            <div class="team-stats">
                <div class="team-stat-card">
                    <div class="team-stat-value">${totalReferidos}</div>
                    <div class="team-stat-label">🌱 Miembros Activos</div>
                </div>
                <div class="team-stat-card">
                    <div class="team-stat-value">${(totalComision || 0).toFixed(2)}</div>
                    <div class="team-stat-label">🍃 Kg Ganados</div>
                </div>
                <div class="team-stat-card">
                    <div class="team-stat-value">${arbolesReferidos}</div>
                    <div class="team-stat-label">🌳 Árboles Plantados</div>
                </div>
                <div class="team-stat-card">
                    <div class="team-stat-value">15%</div>
                    <div class="team-stat-label">💚 Comisión</div>
                </div>
            </div>

            <div class="team-section-title">
                🌿 Miembros del Equipo
            </div>

            ${membersHTML}

            <div class="team-info-box">
                💡 <strong>¿Cómo funciona?</strong><br>
                Ganas el <strong>15%</strong> de comisión por cada recarga que realicen tus referidos. 
                Mientras más crece tu equipo, más ganas. ¡Comparte tu enlace y construye tu bosque verde! 🌲🌳🌴
            </div>
        `;
    }

    // ================= INICIALIZAR =================
    updateUI(); injectStyles(); window.addEventListener('load', () => {
        try { renderShopProducts(); } catch(e) { console.warn('renderShopProducts error', e); }
        try { setupNavLabelsAndMagnet(); } catch(e) { console.warn('setupNavLabelsAndMagnet error', e); }
        try { setupAuth(); } catch(e) { console.warn('setupAuth error', e); }
    });

    // ================= AUTENTICACIÓN (LOGIN) =================
    function setupAuth() {
        let authOverlay = document.getElementById('auth-container');
        if (!authOverlay) {
            authOverlay = document.createElement('div');
            authOverlay.id = 'auth-container';
            authOverlay.className = 'auth-container';
            authOverlay.innerHTML = `
                <div class="auth-card">
                    <div class="auth-brand">🌿 Green Home Mundial</div>
                    <form id="login-form" class="auth-form">
                        <h3 class="auth-title">Iniciar Sesión</h3>
                        <div id="login-error" class="error-text" style="display:none; margin-bottom:10px;"></div>
                        <input id="login-email" class="auth-input" type="email" placeholder="Correo electrónico" required />
                        <input id="login-password" class="auth-input" type="password" placeholder="Contraseña" required />
                        <button type="submit" class="btn-primary" style="margin-top:10px;">Entrar</button>
                        <div class="auth-switch" style="margin-top:10px;">
                            ¿No tienes cuenta? <a href="#" id="link-to-register" class="auth-link">Regístrate</a>
                        </div>
                    </form>
                    <form id="register-form" class="auth-form" style="display:none;">
                        <h3 class="auth-title">Crear Cuenta</h3>
                        <div id="reg-refnote" class="error-text" style="display:none; color:#2e7d32; margin-bottom:10px;"></div>
                        <div>
                            <input id="reg-nombre" class="auth-input" placeholder="Nombre" required />
                            <input id="reg-apellido" class="auth-input" placeholder="Apellido" required />
                        </div>
                        <input id="reg-email" class="auth-input" type="email" placeholder="Correo electrónico" required />
                        <input id="reg-password" class="auth-input" type="password" placeholder="Contraseña" required />
                        <input id="reg-password2" class="auth-input" type="password" placeholder="Confirmar contraseña" required />
                        <button type="submit" class="btn-primary" style="margin-top:10px;">Registrarse</button>
                        <div class="auth-switch" style="margin-top:10px;">
                            ¿Ya tienes cuenta? <a href="#" id="link-to-login" class="auth-link">Inicia sesión</a>
                        </div>
                    </form>
                </div>
            `;
            document.body.appendChild(authOverlay);
        }

        // Always show authentication modal on page load (require login/registro first)
        authOverlay.style.display = 'flex';
        document.body.classList.add('modal-open');
        // If session exists, still update UI and show admin/logout controls
        if (currentUser) {
            syncInventarioWithCurrentUser();
            updateUI();
            if (currentUser.isAdmin) { showAdminControls(); }
            showLogoutButton();
        }

        const loginForm = document.getElementById('login-form');
        const registerForm = document.getElementById('register-form');
        const linkToRegister = document.getElementById('link-to-register');
        const linkToLogin = document.getElementById('link-to-login');
        const loginError = document.getElementById('login-error');

        linkToRegister.onclick = (e) => { e.preventDefault(); loginForm.style.display = 'none'; registerForm.style.display = 'flex'; };
        linkToLogin.onclick = (e) => { e.preventDefault(); registerForm.style.display = 'none'; loginForm.style.display = 'flex'; };
        // Si vinimos con un enlace de referido, mostrar nota en registro
        const refNoteEl = document.getElementById('reg-refnote');
        if (pendingRefCode && refNoteEl) {
            refNoteEl.style.display = 'block';
            const refUser = users.find(u => u.code === pendingRefCode);
            refNoteEl.textContent = refUser ? `Has llegado mediante el referido de ${refUser.nombre}` : `Has llegado mediante un enlace de referido (${pendingRefCode})`;
            // Si venimos con ?code=... abrir directamente el formulario de registro
            if (registerForm && loginForm) {
                loginForm.style.display = 'none';
                registerForm.style.display = 'flex';
            }
        }

        loginForm.onsubmit = async (e) => {
            e.preventDefault();
            
            // Cargar datos frescos del servidor antes de verificar credenciales
            await loadState();

            const email = document.getElementById('login-email').value.trim();
            const pass = document.getElementById('login-password').value.trim();
            if (!email || !pass) { loginError.style.display = 'block'; loginError.textContent = 'Por favor completa los campos.'; return; }
            // Buscar usuario registrado
            const user = users.find(u => u.email === email && u.password === pass);
            if (!user) { loginError.style.display = 'block'; loginError.textContent = 'Usuario no encontrado o contraseña incorrecta.'; return; }
            loginError.style.display = 'none';
            currentUser = user;
            // persist role to localStorage
            setRole(currentUser.isAdmin ? 'admin' : 'user');
            // asegurar balance
            currentUser.balanceKg = currentUser.balanceKg || 0;
            // sincronizar inventario personal
            syncInventarioWithCurrentUser();
            saveState();
            // sincronizar métricas y link
            codigoReferencia = currentUser.code || codigoReferencia;
            // cerrar modal
            authOverlay.style.display = 'none';
            document.body.classList.remove('modal-open');
            updateUI();
            // si es admin, mostrar controles de admin y abrir panel admin
            if (currentUser.isAdmin) {
                showAdminControls();
                toggleAdminPanel();
            }
            // mostrar botón de logout
            showLogoutButton();
            setTimeout(() => { alert(`Bienvenido/a, ${currentUser.nombre}`); }, 150);
        };

        registerForm.onsubmit = (e) => {
            e.preventDefault();
            const nombre = document.getElementById('reg-nombre').value.trim();
            const apellido = document.getElementById('reg-apellido').value.trim();
            const email = document.getElementById('reg-email').value.trim();
            const pass = document.getElementById('reg-password').value.trim();
            const pass2 = document.getElementById('reg-password2').value.trim();
            if (!nombre || !apellido || !email || !pass) { alert('Completa todos los campos'); return; }
            if (pass !== pass2) { alert('Las contraseñas no coinciden'); return; }
            if (users.some(u => u.email === email)) { alert('Ya existe una cuenta con ese correo'); return; }
            const newUser = {
                id: Date.now(), nombre, apellido, email, password: pass,
                code: generateUniqueReferral(), referidos: [], metrics: { usuarios:0, co2Ganado:0, arbolesReferidos:0 }, balanceKg: 0, balanceUsd: 0, claimedGifts: [], fecha: new Date().toLocaleDateString(), referredBy: null
            };
            users.push(newUser);
            // Si vino con código de referido, vincular al referente y almacenar referencia en el usuario
            if (pendingRefCode) {
                const ref = users.find(u => u.code === pendingRefCode);
                if (ref) {
                    ref.referidos = ref.referidos || [];
                    ref.referidos.push({ nombre: `${nombre} ${apellido}`, email, fecha: new Date().toLocaleDateString() });
                    ref.metrics = ref.metrics || { usuarios:0, co2Ganado:0, arbolesReferidos:0 };
                    ref.metrics.usuarios += 1;
                    // marcar el referido en el nuevo usuario
                    newUser.referredBy = ref.email || ref.code;
                    saveSpecificUser(ref); // IMPORTANTE: Guardar al referente en la nube para que vea al nuevo miembro
                }
            }
            saveState();
            // new users are normal users
            setRole('user');

            // Mostrar enlace de referido recién creado y opción de copiar
            try {
                const link = `${urlReferenciaBase}${newUser.code}`;
                if (navigator.clipboard) {
                    navigator.clipboard.writeText(link).catch(()=>{});
                }
                setTimeout(()=>{
                    alert(`Cuenta creada. Tu enlace de referido:\n${link}`);
                }, 120);
            } catch(e) { /* ignore */ }
            

            // Auto-login del nuevo usuario
            currentUser = newUser;
            // sincronizar inventario personal
            syncInventarioWithCurrentUser();
            saveState(); // IMPORTANTE: Guardar al nuevo usuario en la nube para registrar quién lo invitó
            codigoReferencia = currentUser.code;
            // Ocultar modal y actualizar UI
            authOverlay.style.display = 'none';
            document.body.classList.remove('modal-open');
            updateUI();
            showLogoutButton();
            alert('Cuenta creada y sesión iniciada. ¡Bienvenido/a!');
        };
    }

    // ================= CENTRO DE CARBONO (TOGGLE) =================
    const recargaAddresses = {
        'TRC20-USDT': 'TU5UZGajWY2pSBbAbxsD4Ua7NZNmtohCpY',
        'BEP20-USDT': '0x41622D3A30cE0A3C9cDa279395A03B73440dB17a',
        'BNB': '0x41622D3A30cE0A3C9cDa279395A03B73440dB17a',
        'POLYGON-USDT': '0x41622D3A30cE0A3C9cDa279395A03B73440dB17a'
    };

    function renderCentroMain(windowEl) {
        const emailInput = document.getElementById('login-email');
        const emailVal = currentUser ? (currentUser.email || '-') : ((emailInput && emailInput.value) ? emailInput.value : '-');
        windowEl.innerHTML = `
            <div class="centro-header">🌿 Centro de Carbono <span style="font-size:12px;opacity:0.9">Gestiona tus créditos</span><button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body" id="centro-body">
                <div class="centro-card">
                    <div class="centro-row"><strong>Usuario</strong><span id="c-email">${emailVal}</span></div>
                    <div class="centro-row"><strong>ID</strong><span id="c-id">-</span></div>
                    <div class="centro-row"><strong>Fecha</strong><span id="c-date">-</span></div>
                    <div class="centro-row"><strong>Saldo (Kg)</strong><span id="c-kg">${(currentUser ? (currentUser.balanceKg||0) : kilogramos).toFixed(2)}</span></div>
                    <div class="centro-row"><strong>Saldo (USDT)</strong><span id="c-usd">$${(currentUser ? (currentUser.balanceUsd||0) : 0).toFixed(2)}</span></div>
                    <div class="centro-actions">
                        <button class="centro-btn load" id="btn-carga">🌱 Carga</button>
                        <button class="centro-btn withdraw" id="btn-retirada">🍃 Retirada</button>
                        <button class="centro-btn" id="btn-intercambio">🔁 Intercambio</button>
                    </div>
                </div>
                <div style="margin-top:12px; font-size:13px; color:#2e7d32;">💡 Usa <strong>Carga</strong> para recargar créditos de carbono mediante redes compatibles</div>
                <button class="recarga-btn ghost" id="btn-historial" style="margin-top:10px; width:100%;">📜 Mi Historial de Recargas</button>
                <button class="recarga-btn ghost" id="btn-historial-retiro" style="margin-top:8px; width:100%;">💸 Mi Historial de Retiros</button>
                <button class="recarga-btn" id="btn-fondo-eco" style="margin-top:8px; width:100%; background:linear-gradient(135deg,#2e7d32,#43a047); color:white; border:none; box-shadow:0 4px 12px rgba(46,125,50,0.3);">🌿 Fondo Ecológico</button>
                <button class="recarga-btn ghost" id="btn-historial-fondo" style="margin-top:8px; width:100%;">📅 Historial del Fondo</button>
            </div>
        `;

        // populate generated fields
        const idEl = windowEl.querySelector('#c-id'); if (idEl && idEl.textContent === '-') idEl.textContent = String(Math.floor(Math.random() * 90000) + 10000);
        const dateEl = windowEl.querySelector('#c-date'); if (dateEl) dateEl.textContent = new Date().toLocaleDateString();

        // attach handlers
        const btnCarga = windowEl.querySelector('#btn-carga'); if (btnCarga) btnCarga.onclick = () => openRecargaPanel(windowEl);
        const btnRet = windowEl.querySelector('#btn-retirada'); if (btnRet) btnRet.onclick = () => openWithdrawPanel(windowEl);
        const btnInt = windowEl.querySelector('#btn-intercambio'); if (btnInt) btnInt.onclick = () => openExchangePanel(windowEl);
        const btnHist = windowEl.querySelector('#btn-historial'); if (btnHist) btnHist.onclick = () => openRecargaHistory(windowEl);
        const btnHistRet = windowEl.querySelector('#btn-historial-retiro'); if (btnHistRet) btnHistRet.onclick = () => openWithdrawHistory(windowEl);
        const btnFondo = windowEl.querySelector('#btn-fondo-eco'); if (btnFondo) btnFondo.onclick = () => openEcoFundPanel(windowEl);
        const btnHistFondo = windowEl.querySelector('#btn-historial-fondo'); if (btnHistFondo) btnHistFondo.onclick = () => openEcoFundHistory(windowEl);
    }

    function openRecargaHistory(windowEl) {
        if (!currentUser) { alert('Debes iniciar sesión para ver tu historial'); return; }
        
        // Filtrar solo recargas del usuario actual
        const myRequests = recargaRequests.filter(r => r.userEmail === currentUser.email && r.type === 'carga').reverse();

        let listHtml = '';
        if (myRequests.length === 0) {
            listHtml = '<div style="text-align:center; padding:20px; color:#666;">No tienes recargas registradas.</div>';
        } else {
            listHtml = myRequests.map(r => {
                let statusColor = '#f90'; // pending
                let statusText = 'Pendiente';
                if (r.status === 'approved') { statusColor = '#4caf50'; statusText = 'Aprobado'; }
                if (r.status === 'rejected') { statusColor = '#f44336'; statusText = 'Rechazado'; }
                
                return `
                    <div style="background:#fff; border:1px solid #ddd; border-radius:10px; padding:10px; margin-bottom:8px;">
                        <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                            <span style="font-weight:bold; font-size:12px;">${r.date}</span>
                            <span style="font-weight:bold; color:${statusColor}; font-size:12px;">${statusText}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <div>
                                <div style="font-size:14px; font-weight:bold;">${r.amount} Kg</div>
                                <div style="font-size:11px; color:#666;">${r.network || 'Red desconocida'}</div>
                            </div>
                            <div style="font-size:10px; color:#999;">ID: ${r.id}</div>
                        </div>
                        ${r.note ? `<div style="font-size:11px; color:#555; margin-top:4px; font-style:italic;">Nota: ${r.note}</div>` : ''}
                    </div>
                `;
            }).join('');
        }

        windowEl.innerHTML = `
            <div class="centro-header">📜 Historial de Recargas <button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body" style="overflow-y:auto; max-height:60vh;">
                <div style="margin-bottom:10px;"><button class="recarga-btn ghost" id="historial-back" style="padding:8px;">⬅ Volver</button></div>
                ${listHtml}
            </div>
        `;
        
        const backBtn = windowEl.querySelector('#historial-back');
        if (backBtn) backBtn.onclick = () => renderCentroMain(windowEl);
    }

    function openWithdrawHistory(windowEl) {
        if (!currentUser) { alert('Debes iniciar sesión para ver tu historial'); return; }
        
        // Filtrar solo retiros del usuario actual
        const myWithdrawals = recargaRequests.filter(r => r.userEmail === currentUser.email && r.type === 'retiro').reverse();

        let listHtml = '';
        if (myWithdrawals.length === 0) {
            listHtml = '<div style="text-align:center; padding:20px; color:#666;">No tienes retiros registrados.</div>';
        } else {
            listHtml = myWithdrawals.map(r => {
                let statusColor = '#f90'; // pending
                let statusText = 'Pendiente';
                if (r.status === 'approved') { statusColor = '#4caf50'; statusText = 'Aprobado'; }
                if (r.status === 'rejected') { statusColor = '#f44336'; statusText = 'Rechazado'; }
                
                return `
                    <div style="background:#fff; border:1px solid #ddd; border-radius:10px; padding:10px; margin-bottom:8px;">
                        <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                            <span style="font-weight:bold; font-size:12px;">${r.date}</span>
                            <span style="font-weight:bold; color:${statusColor}; font-size:12px;">${statusText}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <div>
                                <div style="font-size:14px; font-weight:bold;">${r.amount} USDT</div>
                                <div style="font-size:11px; color:#666;">${r.network || 'Red desconocida'}</div>
                            </div>
                            <div style="font-size:10px; color:#999;">ID: ${r.id}</div>
                        </div>
                        <div style="font-size:10px; color:#555; margin-top:4px; word-break:break-all;">Wallet: ${r.address || '-'}</div>
                        ${r.note ? `<div style="font-size:11px; color:#555; margin-top:2px; font-style:italic;">Nota: ${r.note}</div>` : ''}
                    </div>
                `;
            }).join('');
        }

        windowEl.innerHTML = `
            <div class="centro-header">💸 Historial de Retiros <button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body" style="overflow-y:auto; max-height:60vh;">
                <div style="margin-bottom:10px;"><button class="recarga-btn ghost" id="historial-retiro-back" style="padding:8px;">⬅ Volver</button></div>
                ${listHtml}
            </div>
        `;
        
        const backBtn = windowEl.querySelector('#historial-retiro-back');
        if (backBtn) backBtn.onclick = () => renderCentroMain(windowEl);
    }

    function openEcoFundHistory(windowEl) {
        if (!currentUser) { alert('Debes iniciar sesión'); return; }
        const invs = (currentUser.investments || []).slice().reverse();
        
        let listHtml = '';
        if (invs.length === 0) {
            listHtml = '<div style="text-align:center; padding:20px; color:#666;">No tienes inversiones registradas.</div>';
        } else {
            listHtml = invs.map(i => {
                const isActive = i.status === 'active';
                const statusColor = isActive ? '#2e7d32' : '#666';
                const statusText = isActive ? 'En curso' : 'Finalizado';
                return `
                    <div style="background:#fff; border:1px solid #ddd; border-radius:10px; padding:10px; margin-bottom:8px;">
                        <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                            <span style="font-weight:bold; font-size:12px;">${i.date}</span>
                            <span style="font-weight:bold; color:${statusColor}; font-size:12px;">${statusText}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <div>
                                <div style="font-size:14px; font-weight:bold;">${i.amount} USDT</div>
                                <div style="font-size:11px; color:#666;">Retorno: ${(i.amount + i.profit).toFixed(2)} USDT</div>
                            </div>
                            <div style="text-align:right;">
                                <div style="font-size:11px; color:#666;">Fin: ${i.endDate}</div>
                                <div style="font-size:11px; color:#2e7d32; font-weight:bold;">+${i.profit.toFixed(2)} USDT</div>
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        }

        windowEl.innerHTML = `
            <div class="centro-header">📅 Historial de Inversiones <button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body" style="overflow-y:auto; max-height:60vh;">
                <div style="margin-bottom:10px;"><button class="recarga-btn ghost" id="historial-fondo-back" style="padding:8px;">⬅ Volver</button></div>
                ${listHtml}
            </div>
        `;
        const backBtn = windowEl.querySelector('#historial-fondo-back');
        if (backBtn) backBtn.onclick = () => renderCentroMain(windowEl);
    }

    function openEcoFundPanel(windowEl) {
        if (!currentUser) { alert('Debes iniciar sesión para acceder al fondo'); return; }
        
        windowEl.innerHTML = `
            <div class="centro-header">🌿 Fondo Ecológico <button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body">
                <div class="centro-card" style="background:linear-gradient(180deg,#f1f8e9,#fff);">
                    <div style="text-align:center; margin-bottom:12px;">
                        <div style="font-size:16px; font-weight:bold; color:#2e7d32;">Ciclo de Inversión 30 Días</div>
                        <div style="font-size:12px; color:#558b2f;">Rentabilidad garantizada del 4% diario</div>
                    </div>
                    
                    <div style="background:#fff; padding:12px; border-radius:10px; border:1px solid #c5e1a5; margin-bottom:12px;">
                        <div style="font-size:12px; color:#666; margin-bottom:4px;">ℹ️ Detalles del Fondo:</div>
                        <ul style="margin:0; padding-left:20px; font-size:12px; color:#33691e;">
                            <li><strong>Mínimo:</strong> 20 USDT</li>
                            <li><strong>Duración:</strong> 30 días (Bloqueado)</li>
                            <li><strong>Retorno:</strong> 4% diario</li>
                            <li><strong>Cobro:</strong> Capital + Ganancia al finalizar el ciclo</li>
                        </ul>
                    </div>

                    <div style="font-weight:bold; font-size:13px; margin-bottom:4px;">Monto a invertir (USDT)</div>
                    <input id="fund-amount" class="recarga-input" type="number" min="20" step="1" placeholder="Mínimo 20 USDT" style="margin-top:0;" />
                    
                    <div id="fund-calc" style="margin-top:12px; background:#e8f5e9; padding:10px; border-radius:8px; border:1px dashed #66bb6a; display:none;">
                        <div class="centro-row" style="font-size:12px;"><span>Inversión:</span><strong id="calc-invest">0 USDT</strong></div>
                        <div class="centro-row" style="font-size:12px;"><span>Ganancia diaria (4%):</span><strong id="calc-daily" style="color:#2e7d32;">0 USDT</strong></div>
                        <div class="centro-row" style="font-size:12px;"><span>Ganancia total (30 días):</span><strong id="calc-profit" style="color:#2e7d32;">0 USDT</strong></div>
                        <div style="border-top:1px solid #c8e6c9; margin-top:6px; padding-top:6px; text-align:right; font-weight:bold; color:#1b5e20;">
                            Total a recibir: <span id="calc-total" style="font-size:15px;">0 USDT</span>
                        </div>
                    </div>

                    <div class="recarga-actions">
                        <button class="recarga-btn" id="fund-invest" style="background:#2e7d32; color:#fff; font-weight:bold;">Invertir Ahora</button>
                        <button class="recarga-btn ghost" id="fund-back">Volver</button>
                    </div>
                </div>
            </div>
        `;

        const input = windowEl.querySelector('#fund-amount');
        const calcBox = windowEl.querySelector('#fund-calc');
        
        input.oninput = () => {
            const val = parseFloat(input.value || '0');
            if (val >= 20) {
                calcBox.style.display = 'block';
                windowEl.querySelector('#calc-invest').textContent = `${val.toFixed(2)} USDT`;
                windowEl.querySelector('#calc-daily').textContent = `${(val * 0.04).toFixed(2)} USDT`;
                windowEl.querySelector('#calc-profit').textContent = `${(val * 0.04 * 30).toFixed(2)} USDT`;
                windowEl.querySelector('#calc-total').textContent = `${(val + (val * 0.04 * 30)).toFixed(2)} USDT`;
            } else {
                calcBox.style.display = 'none';
            }
        };

        const btnInvest = windowEl.querySelector('#fund-invest');
        if (btnInvest) btnInvest.onclick = () => {
            const amount = parseFloat(input.value || '0');
            if (amount < 20) { alert('El monto mínimo de inversión es 20 USDT'); return; }
            if ((currentUser.balanceUsd || 0) < amount) { alert('No tienes suficiente saldo USDT'); return; }
            
            // Lógica de inversión (simulada o real según necesidad)
            if(confirm(`¿Confirmas la inversión de ${amount} USDT en el Fondo Ecológico por 30 días?`)) {
                currentUser.balanceUsd -= amount;
                currentUser.investments = currentUser.investments || [];
                const profit = amount * 0.04 * 30;
                currentUser.investments.push({
                    id: Date.now(),
                    amount: amount,
                    date: new Date().toLocaleDateString(),
                    endDate: new Date(Date.now() + 30*24*60*60*1000).toLocaleDateString(),
                    profit: profit,
                    status: 'active'
                });
                saveState();
                alert('✅ ¡Inversión realizada con éxito! Tu capital y ganancias estarán disponibles al finalizar el ciclo.');
                renderCentroMain(windowEl);
            }
        };

        const btnBack = windowEl.querySelector('#fund-back');
        if (btnBack) btnBack.onclick = () => renderCentroMain(windowEl);
    }

    function openExchangePanel(windowEl) {
        if (!currentUser) { alert('Debes iniciar sesión para realizar intercambios'); return; }
        
        windowEl.innerHTML = `
            <div class="centro-header">🔁 Intercambio <button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body">
                <div class="centro-card">
                    <div style="font-weight:bold; margin-bottom:12px; text-align:center;">Conversión de Saldo</div>
                    <div style="display:flex; justify-content:space-between; margin-bottom:10px; background:#f5f5f5; padding:8px; border-radius:8px;">
                        <div style="text-align:center; flex:1;">
                            <div style="font-size:11px; color:#666;">Disponible Kg</div>
                            <div style="font-weight:bold; color:#2e7d32;">${(currentUser.balanceKg||0).toFixed(2)}</div>
                        </div>
                        <div style="text-align:center; flex:1; border-left:1px solid #ddd;">
                            <div style="font-size:11px; color:#666;">Disponible USDT</div>
                            <div style="font-weight:bold; color:#1565c0;">$${(currentUser.balanceUsd||0).toFixed(2)}</div>
                        </div>
                    </div>
                    <div style="margin-bottom:8px;">Dirección del cambio:</div>
                    <select id="exchange-direction" class="recarga-input" style="margin-top:0;">
                        <option value="kg_to_usd">Kg ➔ USDT (Vender Carbono)</option>
                        <option value="usd_to_kg">USDT ➔ Kg (Comprar Carbono)</option>
                    </select>
                    <div style="margin-top:12px;">Monto a convertir:</div>
                    <input id="exchange-amount" class="recarga-input" type="number" min="0.01" step="0.01" placeholder="Cantidad" />
                    <div style="font-size:12px; color:#666; margin-top:8px; text-align:center;">Tasa de cambio: <strong>1 Kg = 1 USDT</strong></div>
                    <div class="recarga-actions">
                        <button class="recarga-btn primary" id="exchange-confirm">Confirmar Cambio</button>
                        <button class="recarga-btn ghost" id="exchange-cancel">Volver</button>
                    </div>
                </div>
            </div>
        `;
        const btnConfirm = windowEl.querySelector('#exchange-confirm');
        const btnCancel = windowEl.querySelector('#exchange-cancel');
        if (btnCancel) btnCancel.onclick = () => renderCentroMain(windowEl);
        if (btnConfirm) btnConfirm.onclick = () => {
            const direction = windowEl.querySelector('#exchange-direction').value;
            const amount = parseFloat(windowEl.querySelector('#exchange-amount').value || '0');
            if (amount <= 0) { alert('Ingresa un monto válido'); return; }
            if (direction === 'kg_to_usd') {
                if ((currentUser.balanceKg || 0) < amount) { alert('No tienes suficientes Kg'); return; }
                currentUser.balanceKg -= amount;
                currentUser.balanceUsd = (currentUser.balanceUsd || 0) + amount;
                alert(`✅ Has convertido ${amount} Kg a $${amount} USDT`);
            } else {
                if ((currentUser.balanceUsd || 0) < amount) { alert('No tienes suficientes USDT'); return; }
                currentUser.balanceUsd -= amount;
                currentUser.balanceKg = (currentUser.balanceKg || 0) + amount;
                alert(`✅ Has convertido $${amount} USDT a ${amount} Kg`);
            }
            saveState();
            updateUI();
            renderCentroMain(windowEl);
        };
    }

    function openRecargaPanel(windowEl) {
        if (!windowEl) {
            const modal = document.getElementById('centro-modal');
            if (!modal) return; windowEl = modal.querySelector('.centro-window');
        }
        windowEl.innerHTML = `
            <div class="centro-header">🔋 Recarga de Carbono <button class="close-x" onclick="toggleCentroCarbono()">✕</button></div>
            <div class="centro-body">
                <div class="centro-card">
                    <div style="font-weight:bold; margin-bottom:8px;">🌿 Selecciona Tipo de red de Recarga</div>
                    <div class="recarga-networks">
                        <div class="recarga-network active" data-net="TRC20-USDT">TRC20-USDT</div>
                        <div class="recarga-network" data-net="BEP20-USDT">BEP20-USDT</div>
                        <div class="recarga-network" data-net="BNB">BNB</div>
                        <div class="recarga-network" data-net="POLYGON-USDT">POLYGON-USDT</div>
                    </div>
                    <div style="margin-top:8px;">Dirección de depósito</div>
                    <div style="display:flex; gap:8px; margin-top:8px;">
                        <input class="recarga-input" id="recarga-address" readonly value="${recargaAddresses['TRC20-USDT']}" />
                        <button class="recarga-btn ghost" id="recarga-copy">Copiar</button>
                    </div>
                    <input id="recarga-amount" class="recarga-input" placeholder="Ingrese el monto (Kg)" type="number" min="0.01" step="0.01" />
                    <textarea id="recarga-note" class="recarga-textarea" placeholder="Nota (Escribir su correo)"></textarea>
                    <div style="margin-top:8px;"><input type="file" id="recarga-file" /></div>
                    <div class="recarga-actions">
                        <button class="recarga-btn primary" id="recarga-send">Enviar solicitud</button>
                        <button class="recarga-btn ghost" id="recarga-cancel">Cancelar</button>
                    </div>
                </div>
            </div>
        `;

        // attach recarga event handlers
        const modal = document.getElementById('centro-modal');
        const networks = modal.querySelectorAll('.recarga-network');
        networks.forEach(n => n.onclick = (e) => {
            networks.forEach(x => x.classList.remove('active'));
            n.classList.add('active');
            const net = n.dataset.net; const addrEl = modal.querySelector('#recarga-address'); if (addrEl) addrEl.value = recargaAddresses[net] || '';
        });

        const copyBtn = modal.querySelector('#recarga-copy'); if (copyBtn) copyBtn.onclick = async () => { const addr = modal.querySelector('#recarga-address').value; try { await navigator.clipboard.writeText(addr); alert('Dirección copiada'); } catch { alert('No se pudo copiar'); } };

        const sendBtn = modal.querySelector('#recarga-send'); if (sendBtn) sendBtn.onclick = () => {
            const amount = parseFloat(modal.querySelector('#recarga-amount').value || '0');
            const net = modal.querySelector('.recarga-network.active') ? modal.querySelector('.recarga-network.active').dataset.net : 'TRC20-USDT';
            const addr = modal.querySelector('#recarga-address').value || '';
            const note = modal.querySelector('#recarga-note').value || '';
            const fileInput = modal.querySelector('#recarga-file');
            if (!amount || amount <= 0) { alert('Ingresa un monto válido'); return; }
            const baseReq = { id: Date.now(), type: 'carga', userEmail: (currentUser && currentUser.email) || modal.querySelector('#recarga-address').value || 'anon', amount, network: net, address: addr, note, fileName: '', fileData: '', status: 'pending', date: new Date().toLocaleString() };
            // si hay archivo, leer como dataURL antes de push
            const file = fileInput && fileInput.files && fileInput.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = function(e) {
                    baseReq.fileName = file.name;
                    baseReq.fileData = e.target.result; // Guardar imagen en Base64 real
                    
                    recargaRequests.push(baseReq); 
                    saveState(); 
                    updateAdminBadge();
                    alert(`Solicitud enviada. ID: ${baseReq.id}`);
                    renderCentroMain(windowEl);
                };
                reader.readAsDataURL(file);
            } else {
                recargaRequests.push(baseReq); saveState(); updateAdminBadge();
                alert(`Solicitud enviada. Un administrador procesará la recarga. ID: ${baseReq.id}`);
                renderCentroMain(windowEl);
            }
        };

        const cancelBtn = modal.querySelector('#recarga-cancel'); if (cancelBtn) cancelBtn.onclick = () => { renderCentroMain(windowEl); };
    }

    function toggleCentroCarbono() {
        const modal = document.getElementById('centro-modal');
        if (!modal) return;
        modal.classList.toggle('active');
        const windowEl = modal.querySelector('.centro-window');
        if (!windowEl) return;
        if (modal.classList.contains('active')) {
            renderCentroMain(windowEl);
        }
    }

    // ================= ADMIN PANEL =================
    function createAdminModal() {
        if (document.getElementById('admin-overlay')) return;
        const overlay = document.createElement('div'); overlay.id = 'admin-overlay'; overlay.className = 'admin-overlay';
        overlay.innerHTML = `
            <div class="admin-window">
                <div class="admin-header"><div>🌲 Panel Administrativo</div><button class="close-x" onclick="toggleAdminPanel()">✕</button></div>
                <div class="admin-body" id="admin-body"></div>
            </div>
        `;
        document.body.appendChild(overlay);
    }

    function toggleAdminPanel() {
        const overlay = document.getElementById('admin-overlay');
        if (!overlay) createAdminModal();
        const o = document.getElementById('admin-overlay');
        if (!o) return;
        // proteger: solo administradores pueden abrir
        if (!isRoleAdmin()) { alert('Acceso denegado: solo administradores.');
            // remove overlay from DOM if present so it's not visible to regular users
            if (o) o.classList.remove('active'); hideAdminControls(); return; }
        o.classList.toggle('active');
        if (o.classList.contains('active')) renderAdminPanel();
    }

    function renderAdminPanel() {
        const body = document.getElementById('admin-body'); if (!body) return;
        // header tools
        let html = `<div class="admin-tools"><button onclick="renderAdminPanel()" class="btn-accept">Actualizar</button><button onclick="renderUsersList()" class="btn-accept">Ver Usuarios</button></div>`;
        // Cargas
        const cargas = recargaRequests.filter(r => r.type === 'carga');
        const retiros = recargaRequests.filter(r => r.type === 'retiro');
        html += `<div style="margin-bottom:8px;font-weight:bold;">Solicitudes de Carga</div>`;
        if (!cargas.length) html += `<div>Sin solicitudes de carga</div>`;
        else {
            cargas.slice().reverse().forEach(r => {
                html += `<div class="request-row"><div><strong>ID:</strong> ${r.id} <br><small>${r.date}</small></div><div style="min-width:160px;"><strong>${r.userEmail}</strong><div>${r.network || ''} · ${r.amount} Kg</div>`;
                if (r.fileData) html += `<div style="margin-top:6px;"><img src="${r.fileData}" style="width:100px;height:64px;object-fit:cover;border-radius:8px;cursor:pointer;" onclick="window.open('${r.fileData}','_blank')"/></div>`;
                html += `</div><div style="flex:1; color:#3b5;">${r.status}</div><div class="request-actions">`;
                if (r.status === 'pending') html += `<button class="btn-accept" onclick="adminApprove(${r.id})">Aprobar</button><button class="btn-reject" onclick="adminReject(${r.id})">Rechazar</button>`;
                html += `</div></div>`;
            });
        }
        html += `<div style="margin-top:12px;font-weight:bold;">Solicitudes de Retiro</div>`;
        if (!retiros.length) html += `<div>Sin solicitudes de retiro</div>`;
        else {
            retiros.slice().reverse().forEach(r => {
                html += `<div class="request-row"><div><strong>ID:</strong> ${r.id} <br><small>${r.date}</small></div><div style="min-width:160px;"><strong>${r.userEmail}</strong><div>${r.amount} USDT</div><div style="font-size:11px;color:#666;">${r.network || ''}</div><div style="font-size:10px;color:#888;word-break:break-all;">${r.address || ''}</div>`;
                if (r.fileData) html += `<div style="margin-top:6px;"><img src="${r.fileData}" style="width:100px;height:64px;object-fit:cover;border-radius:8px;cursor:pointer;" onclick="window.open('${r.fileData}','_blank')"/></div>`;
                html += `</div><div style="flex:1; color:#f90;">${r.status}</div><div class="request-actions">`;
                if (r.status === 'pending') html += `<button class="btn-accept" onclick="adminApprove(${r.id})">Aprobar</button><button class="btn-reject" onclick="adminReject(${r.id})">Rechazar</button>`;
                html += `</div></div>`;
            });
        }
        // admin tools: send credits/gift
        html += `<div style="margin-top:12px; font-weight:bold;">Enviar créditos / regalos</div>`;
        html += `<div style="display:flex; gap:8px; margin-top:8px;"><input id="admin-target-email" placeholder="email destino" style="flex:1; padding:8px; border-radius:8px; border:1px solid #ddd;"/><input id="admin-amount" placeholder="Kg" style="width:120px; padding:8px; border-radius:8px; border:1px solid #ddd;"/><button class="btn-accept" id="admin-send">Enviar</button></div>`;
        body.innerHTML = html;
        
        // Corregir el botón de envío manual para que use la función con sincronización a la nube
        const sendBtn = document.getElementById('admin-send'); 
        if (sendBtn) sendBtn.onclick = () => {
            const email = document.getElementById('admin-target-email').value.trim(); 
            const amt = parseFloat(document.getElementById('admin-amount').value || '0');
            if (!email || !amt || amt <= 0) { alert('Email y monto válidos'); return; }
            sendKgToUser(email, amt);
        };
    }

    function renderUsersList() {
        const body = document.getElementById('admin-body'); if (!body) return;
        let html = `<div style="display:flex; gap:8px; margin-bottom:8px;"><button class="btn-accept" onclick="renderAdminPanel()">Volver</button></div>`;
        html += `<div style="font-weight:bold; margin-bottom:8px;">Usuarios registrados (${users.length})</div>`;
        if (!users.length) html += `<div>No hay usuarios</div>`;
        else {
            html += `<div style="display:grid; gap:8px;">`;
            users.slice().reverse().forEach(u => {
                // use data-action attributes so we can attach listeners after innerHTML
                html += `<div style="padding:10px;border-radius:8px;background:#fff;border:1px solid #eee;display:flex;align-items:center;gap:12px;"><div style="flex:1;"><strong>${u.nombre} ${u.apellido || ''}</strong><div style="font-size:12px;color:#666;">${u.email}</div><div style="font-size:12px;color:#444;margin-top:6px;">Código: <span style="font-family:monospace;">${u.code}</span> · Saldo: ${Number(u.balanceKg||0).toFixed(2)} Kg</div></div><div style="display:flex;flex-direction:column;gap:6px;"><button class="btn-accept" data-action="send-kg" data-email="${u.email}">Enviar Kg</button><button class="btn-accept" data-action="send-acc" data-email="${u.email}">Enviar Accesorio</button><button class="btn-accept" data-action="send-soil" data-email="${u.email}">Enviar Tierra</button><button class="btn-accept" onclick="(function(){ const tipo = prompt('Tipo de árbol a plantar para ${u.email} (Ceibo / Palo Santo)', 'Ceibo'); if(!tipo) return; window.plantTreeForUser && window.plantTreeForUser('${u.email}', tipo); alert('Árbol plantado para ${u.email}'); renderUsersList(); })()">Plantar Árbol</button></div></div>`;
            });
            html += `</div>`;
        }
        body.innerHTML = html;
        // Attach event listeners to admin action buttons (open modal)
        const kgButtons = body.querySelectorAll('[data-action="send-kg"]');
        kgButtons.forEach(btn => { btn.onclick = () => openAdminSendModal('kg', btn.dataset.email); });
        const accButtons = body.querySelectorAll('[data-action="send-acc"]');
        accButtons.forEach(btn => { btn.onclick = () => openAdminSendModal('acc', btn.dataset.email); });
        const soilButtons = body.querySelectorAll('[data-action="send-soil"]');
        soilButtons.forEach(btn => { btn.onclick = () => openAdminSendModal('soil', btn.dataset.email); });
    }

    // ----- Admin send modal helpers -----
    function openAdminSendModal(action, email) {
        let modal = document.getElementById('admin-send-modal');
        if (!modal) {
            // fallback: create modal dynamically if markup not present
            modal = document.createElement('div');
            modal.id = 'admin-send-modal';
            modal.className = 'admin-overlay';
            modal.style.display = 'none';
            modal.style.alignItems = 'center';
            modal.style.justifyContent = 'center';
            modal.innerHTML = `
                <div class="admin-window" style="max-width:520px; padding:10px;">
                    <div class="admin-header">
                        <div id="admin-send-title">Enviar</div>
                        <button class="close-x" onclick="closeAdminSendModal()">✕</button>
                    </div>
                    <div class="admin-body" style="padding:16px;">
                        <div id="admin-send-error" style="display:none;color:#b00020;margin-bottom:10px;"></div>
                        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">
                            <label style="min-width:80px">Email:</label>
                            <input id="admin-target-email" type="email" style="flex:1;padding:8px;border-radius:8px;border:1px solid #ddd;" />
                        </div>
                        <div id="admin-field-kg" style="display:none;margin-bottom:12px;">
                            <div style="display:flex;gap:8px;align-items:center;"><label style="min-width:80px">Kg:</label><input id="admin-input-kg" type="number" step="0.01" style="flex:1;padding:8px;border-radius:8px;border:1px solid #ddd;" /></div>
                        </div>
                        <div id="admin-field-acc" style="display:none;margin-bottom:12px;">
                            <div style="margin-bottom:8px;font-weight:bold;">Selecciona Accesorio</div>
                            <div id="admin-acc-options" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;"></div>
                            <div style="display:flex;gap:8px;align-items:center;"><label style="min-width:80px">Cantidad:</label><input id="admin-input-acc-qty" type="number" min="1" value="1" style="flex:1;padding:8px;border-radius:8px;border:1px solid #ddd;" /></div>
                        </div>
                        <div id="admin-field-soil" style="display:none;margin-bottom:12px;">
                            <div style="margin-bottom:8px;font-weight:bold;">Selecciona Tierra</div>
                            <div id="admin-soil-options" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;"></div>
                            <div style="display:flex;gap:8px;align-items:center;"><label style="min-width:80px">Cantidad:</label><input id="admin-input-soil-qty" type="number" min="1" value="1" style="flex:1;padding:8px;border-radius:8px;border:1px solid #ddd;" /></div>
                        </div>
                        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
                            <button class="recarga-btn ghost" onclick="closeAdminSendModal()">Cancelar</button>
                            <button class="recarga-btn primary" id="admin-send-action-btn" onclick="handleAdminSend()">Enviar</button>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
        }
        document.getElementById('admin-send-error').style.display = 'none';
        document.getElementById('admin-send-title').textContent = action === 'kg' ? `Enviar Kg a ${email}` : action === 'acc' ? `Enviar Accesorio a ${email}` : `Enviar Tierra a ${email}`;
        document.getElementById('admin-target-email').value = email;
        // hide all fields
        document.getElementById('admin-field-kg').style.display = 'none';
        document.getElementById('admin-field-acc').style.display = 'none';
        document.getElementById('admin-field-soil').style.display = 'none';
        // reset values
        const kgIn = document.getElementById('admin-input-kg'); if (kgIn) kgIn.value = '';
        const accQty = document.getElementById('admin-input-acc-qty'); if (accQty) accQty.value = '';
        const soilQty = document.getElementById('admin-input-soil-qty'); if (soilQty) soilQty.value = '';
        // show relevant field
        if (action === 'kg') document.getElementById('admin-field-kg').style.display = 'block';
        if (action === 'acc') document.getElementById('admin-field-acc').style.display = 'block';
        if (action === 'soil') document.getElementById('admin-field-soil').style.display = 'block';
        modal.dataset.action = action;
        // ensure modal is attached to document body (render outside any panel)
        if (modal.parentElement !== document.body) document.body.appendChild(modal);
        modal.style.display = 'flex'; modal.setAttribute('aria-hidden','false');
        // block background scroll while modal is open
        try { document.body.style.overflow = 'hidden'; } catch (e) {}

        // populate accessory and soil image options (do not store images in localStorage, only paths)
        const accOptions = [
            { name: 'Pala', img: 'img/pala.png' },
            { name: 'Riego', img: 'img/riego.png' },
            { name: 'Fertilizante', img: 'img/fertilizante.png' },
            { name: 'Herbicida', img: 'img/herbicida.png' }
        ];
        const soilOptions = [
            { name: 'Tierra Estándar', img: 'img/tierra-estandar.png' },
            { name: 'Tierra Intermedia', img: 'img/tierra-intermedia.png' },
            { name: 'Tierra Avanzada', img: 'img/tierra-avanzada.png' }
        ];

        const accContainer = document.getElementById('admin-acc-options');
        const soilContainer = document.getElementById('admin-soil-options');
        if (accContainer) {
            accContainer.innerHTML = '';
            accOptions.forEach(opt => {
                const el = document.createElement('div'); el.className = 'send-option'; el.title = opt.name;
                const img = document.createElement('img'); img.src = opt.img; img.alt = opt.name;
                el.appendChild(img);
                el.onclick = () => {
                    // mark selected
                    accContainer.querySelectorAll('.send-option').forEach(n => n.classList.remove('selected'));
                    el.classList.add('selected');
                    // set a hidden dataset on modal to remember selection
                    modal.dataset.selectedAcc = opt.name;
                };
                accContainer.appendChild(el);
            });
        }
        if (soilContainer) {
            soilContainer.innerHTML = '';
            soilOptions.forEach(opt => {
                const el = document.createElement('div'); el.className = 'send-option'; el.title = opt.name;
                const img = document.createElement('img'); img.src = opt.img; img.alt = opt.name;
                el.appendChild(img);
                el.onclick = () => {
                    soilContainer.querySelectorAll('.send-option').forEach(n => n.classList.remove('selected'));
                    el.classList.add('selected');
                    modal.dataset.selectedSoil = opt.name;
                };
                soilContainer.appendChild(el);
            });
        }
    }

    function closeAdminSendModal() { const modal = document.getElementById('admin-send-modal'); if (!modal) return; modal.style.display = 'none'; modal.dataset.action = ''; try { document.body.style.overflow = ''; } catch(e){} modal.setAttribute('aria-hidden','true'); }

    async function handleAdminSend() {
        const modal = document.getElementById('admin-send-modal'); if (!modal) return;
        const action = modal.dataset.action; const target = document.getElementById('admin-target-email').value;
        const errEl = document.getElementById('admin-send-error'); if (!errEl) return;
        errEl.style.display = 'none'; errEl.textContent = '';
        if (!target) { errEl.textContent = 'Target inválido'; errEl.style.display = 'block'; return; }
        
        // REFRESCAR DATOS: Descargar la última versión de los usuarios antes de modificar
        await loadState();

        if (action === 'kg') {
            const val = parseFloat(document.getElementById('admin-input-kg').value || '0');
            if (!val || isNaN(val) || val <= 0) { errEl.textContent = 'Ingresa una cantidad válida de Kg'; errEl.style.display = 'block'; return; }
            // ensure we add Kg only to the target user
            const u = users.find(x => x.email === target);
            if (!u) { errEl.textContent = 'Usuario no encontrado'; errEl.style.display = 'block'; return; }
            u.balanceKg = (u.balanceKg || 0) + Number(val);
            u.metrics = u.metrics || { usuarios:0, co2Ganado:0, arbolesReferidos:0 };
            u.metrics.co2Ganado = (u.metrics.co2Ganado || 0) + Number(val);
            saveState();
            saveSpecificUser(u); // Guardar usuario destino
        } else if (action === 'acc') {
            // read selected accessory from modal dataset
            const sel = modal.dataset.selectedAcc || null;
            const qty = parseInt(document.getElementById('admin-input-acc-qty').value || '0', 10);
            if (!sel) { errEl.textContent = 'Selecciona un accesorio'; errEl.style.display = 'block'; return; }
            if (!qty || isNaN(qty) || qty <= 0) { errEl.textContent = 'Ingresa una cantidad válida'; errEl.style.display = 'block'; return; }
            const u = users.find(x => x.email === target);
            if (!u) { errEl.textContent = 'Usuario no encontrado'; errEl.style.display = 'block'; return; }
            u.inventarioAccesorios = u.inventarioAccesorios || [];
            for (let i=0;i<qty;i++) u.inventarioAccesorios.push({ nombre: sel, imagen: `img/${sel.toLowerCase()}.png`, fecha: new Date().toLocaleDateString() });
            saveState();
            saveSpecificUser(u); // Guardar usuario destino
        } else if (action === 'soil') {
            const selSoil = modal.dataset.selectedSoil || null;
            const qtySoil = parseInt(document.getElementById('admin-input-soil-qty').value || '0', 10);
            if (!selSoil) { errEl.textContent = 'Selecciona una tierra'; errEl.style.display = 'block'; return; }
            if (!qtySoil || isNaN(qtySoil) || qtySoil <= 0) { errEl.textContent = 'Ingresa una cantidad válida'; errEl.style.display = 'block'; return; }
            const u = users.find(x => x.email === target);
            if (!u) { errEl.textContent = 'Usuario no encontrado'; errEl.style.display = 'block'; return; }
            u.inventarioTierra = u.inventarioTierra || [];
            for (let i=0;i<qtySoil;i++) u.inventarioTierra.push({ nombre: selSoil, imagen: selSoil.includes('Estándar') ? 'img/tierra-estandar.png' : selSoil.includes('Intermedia') ? 'img/tierra-intermedia.png' : 'img/tierra-avanzada.png', fecha: new Date().toLocaleDateString() });
            saveState();
            saveSpecificUser(u); // Guardar usuario destino
        } else { errEl.textContent = 'Acción desconocida'; errEl.style.display = 'block'; return; }
        // restore scroll
        try { document.body.style.overflow = ''; } catch(e) {}
        // if the target is the current user, refresh their inventory/UI
        updateUI();
        if (currentUser && currentUser.email === target) renderInventory();
        closeAdminSendModal(); renderUsersList(); renderAdminPanel();
    }

    // Permite plantar un árbol directamente en la cuenta de otro usuario (admin)
    async function plantTreeForUser(email, tipo) {
        await loadState(); // Refrescar datos
        try {
            const u = users.find(x => x.email === email);
            if (!u) { alert('Usuario no encontrado'); return; }
            u.ownedTrees = u.ownedTrees || [];
            const posIndex = (u.ownedTrees.length) % treePositions.length;
            const pos = treePositions[posIndex];
            const nuevoArbol = { tipo: tipo, fechaPlantado: Date.now(), etapa: 1, x: pos.x, y: pos.y, nextPayoutAt: Date.now() + TEST_CYCLE_MS, pendingBubbles: 1, nextMaintenanceAt: Date.now() + TEST_MAINTENANCE_MS };
            u.ownedTrees.push(nuevoArbol);
            saveState();
            saveSpecificUser(u); // Guardar usuario destino
            // si estamos viendo al usuario objetivo como currentUser, refrescar vista
            if (currentUser && currentUser.email === email) { inventario = currentUser.ownedTrees; currentTreeIndex = inventario.length - 1; plantTree(nuevoArbol); }
        } catch (e) { console.warn('plantTreeForUser error', e); }
    }

    // Envía Kg a un usuario (uso por admin)
    async function sendKgToUser(email, amount) {
        await loadState(); // Refrescar datos
        const u = users.find(x => x.email === email);
        if (!u) { alert('Usuario no encontrado'); return; }
        u.balanceKg = (u.balanceKg || 0) + Number(amount);
        u.metrics = u.metrics || { usuarios:0, co2Ganado:0, arbolesReferidos:0 };
        u.metrics.co2Ganado = (u.metrics.co2Ganado || 0) + Number(amount);
        kilogramos += Number(amount);
        saveState();
        saveSpecificUser(u); // Guardar usuario destino
        if (currentUser && currentUser.email === email) { updateUI(); renderInventory(); }
        alert(`Enviados ${amount} Kg a ${email}`);
    }

    async function addAccessoryToUser(email, name, qty, price) {
        await loadState(); // Refrescar datos
        const u = users.find(x => x.email === email);
        if (!u) { alert('Usuario no encontrado'); return; }
        u.inventarioAccesorios = u.inventarioAccesorios || [];
        for (let i = 0; i < qty; i++) u.inventarioAccesorios.push({ nombre: name, imagen: `img/${name.toLowerCase()}.png`, precio: price, fecha: new Date().toLocaleDateString() });
        saveState();
        saveSpecificUser(u); // Guardar usuario destino
        if (currentUser && currentUser.email === email) renderInventory();
        alert(`Enviados ${qty} ${name} a ${email}`);
    }

    async function addSoilToUser(email, nivel, qty, price) {
        await loadState(); // Refrescar datos
        const u = users.find(x => x.email === email);
        if (!u) { alert('Usuario no encontrado'); return; }
        u.inventarioTierra = u.inventarioTierra || [];
        for (let i = 0; i < qty; i++) u.inventarioTierra.push({ nombre: nivel, imagen: 'img/tierra-estandar.png', precio: price, fecha: new Date().toLocaleDateString() });
        saveState();
        saveSpecificUser(u); // Guardar usuario destino
        if (currentUser && currentUser.email === email) renderInventory();
        alert(`Enviadas ${qty} ${nivel} a ${email}`);
    }

    function adminApprove(id) {
        const r = recargaRequests.find(x => x.id === id); if (!r) return;
        const u = users.find(x => x.email === r.userEmail);
        if (r.type === 'carga') {
            // acreditar al usuario
            if (u) { u.balanceKg = (u.balanceKg || 0) + r.amount; }
            kilogramos += r.amount;
            // aplicar comisión al referente del usuario (si existe)
            if (u && u.email) applyReferralCommission(u.email, r.amount);
            r.status = 'approved';
            saveState(); if(u) saveSpecificUser(u); updateUI(); alert(`Solicitud ${id} aprobada. ${r.amount} Kg acreditados al usuario.`);
            renderAdminPanel(); updateAdminBadge();
            return;
        }
        if (r.type === 'retiro') {
            if (!u) { alert('Usuario no encontrado. No se puede procesar el retiro.'); return; }
            if ((u.balanceUsd || 0) < r.amount) { alert('Saldo USDT insuficiente del usuario. No se puede aprobar.'); return; }
            u.balanceUsd = (u.balanceUsd || 0) - r.amount;
            r.status = 'approved'; saveState(); saveSpecificUser(u); updateUI(); alert(`Retiro ${id} aprobado. ${r.amount} USDT descontados del usuario.`); renderAdminPanel(); updateAdminBadge();
            return;
        }
        // fallback
        r.status = 'approved'; saveState(); updateAdminBadge(); renderAdminPanel();
    }

    function adminReject(id) {
        const r = recargaRequests.find(x => x.id === id); if (!r) return; r.status = 'rejected'; saveState(); alert(`Solicitud ${id} rechazada.`); renderAdminPanel(); updateAdminBadge();
    }
    
    // ensure badge updates when new request is added
    const originalPush = recargaRequests.push.bind(recargaRequests);
    recargaRequests.push = function() { const res = originalPush(...arguments); saveState(); updateAdminBadge(); return res; };

    // admin UI controls in header
    function showAdminControls() {
        const header = document.querySelector('.stats-bar');
        if (!header) return;
        // only show admin controls if role is admin
        if (!isRoleAdmin()) { hideAdminControls(); return; }
        if (document.getElementById('admin-control')) return;
        const btn = document.createElement('div');
        btn.id = 'admin-control';
        btn.className = 'stat-box';
        btn.style.cursor = 'pointer';
        btn.onclick = () => { toggleAdminPanel(); };
        btn.innerHTML = `Admin <span id="admin-badge" style="background:#c62828;color:#fff;border-radius:999px;padding:2px 8px;margin-left:8px;font-weight:bold;display:inline-block;">0</span>`;
        header.appendChild(btn);
        updateAdminBadge();
    }

    function hideAdminControls() {
        const btn = document.getElementById('admin-control'); if (btn) btn.remove();
    }

    // Mostrar botón de cerrar sesión en la cabecera (a la derecha)
    function showLogoutButton() {
        const header = document.querySelector('.app-brand');
        if (!header) return;
        if (document.getElementById('logout-control')) return;
        const btn = document.createElement('div');
        btn.id = 'logout-control';
        btn.onclick = () => { logout(); };
        btn.textContent = 'Cerrar sesión';
        // Se anexa a .app-brand que tiene position:relative para un posicionamiento correcto
        header.appendChild(btn);
    }

    function hideLogoutButton() {
        const btn = document.getElementById('logout-control'); if (btn) btn.remove();
    }

    function logout() {
        // cerrar sesión local
        currentUser = null;
        // reset role to normal user on logout
        try { localStorage.setItem(PKEY_ROLE, 'user'); } catch(e){}
        // limpiar inventario mostrado
        inventario = [];
        currentTreeIndex = 0;
        saveState();
        hideAdminControls();
        hideLogoutButton();
        // cerrar admin panel si está abierto
        const adminOverlay = document.getElementById('admin-overlay'); if (adminOverlay) adminOverlay.classList.remove('active');
        // mostrar modal de autenticación
        const authOverlay = document.getElementById('auth-container'); if (authOverlay) { authOverlay.style.display = 'flex'; document.body.classList.add('modal-open'); }
        updateUI();
        try { renderGarden(); } catch(e) { console.warn('renderGarden error', e); }
        alert('Sesión cerrada');
    }

    

    function updateAdminBadge() {
        const badge = document.getElementById('admin-badge');
        if (!badge) return;
        const pending = recargaRequests.filter(r => r.status === 'pending').length;
        badge.textContent = String(pending);
        badge.style.background = pending ? '#c62828' : '#9e9e9e';
    }
