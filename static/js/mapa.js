document.addEventListener('DOMContentLoaded', function() {
  (function () {
    const mapa = L.map('mapa').setView([-34.6037, -58.3816], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap'
    }).addTo(mapa);

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => mapa.setView([pos.coords.latitude, pos.coords.longitude], 14),
        () => {}, { timeout: 5000 }
      );
    }

    const capaResultados = L.layerGroup().addTo(mapa);
    const capaGrupo = L.layerGroup().addTo(mapa);
    const marcadoresGrupo = new Map();

    function crearIcono(color) {
      return L.divIcon({
        className: '',
        html: `<div class="marker-pin marker-${color}"></div>`,
        iconSize: [28, 40], iconAnchor: [14, 40], popupAnchor: [0, -40],
      });
    }

    function estadoAColor(estado) {
      return { por_visitar: 'bordo', visitado: 'verde', volver: 'amarillo' }[estado] || 'bordo';
    }

    // --- SIDEBAR ---
    window.toggleSidebar = function() {
      const sidebar = document.getElementById('sidebar-ubicaciones');
      const icon = document.getElementById('sidebar-toggle-icon');
      if (sidebar.classList.contains('sidebar-cerrada')) {
        sidebar.classList.remove('sidebar-cerrada');
        icon.textContent = '−';
      } else {
        sidebar.classList.add('sidebar-cerrada');
        icon.textContent = '+';
      }
    };

    function renderizarListaLateral(lugares) {
      console.log("📋 Renderizando lista lateral con datos:", lugares);
      const lista = document.getElementById('lista-ubicaciones');
      
      if (!lista) {
        console.error("❌ ERROR CRÍTICO: No se encontró el elemento HTML con id 'lista-ubicaciones'. Revisá el index.html");
        return;
      }
      
      lista.innerHTML = ''; 

      if (!lugares || lugares.length === 0) {
        console.log("⚠️ La base de datos devolvió 0 lugares.");
        lista.innerHTML = '<li style="padding: 16px; color: #666; text-align: center; font-size: 14px;">No hay lugares en este grupo aún.</li>';
        return;
      }

      console.log(`✅ Mostrando ${lugares.length} lugares en la lista.`);

      lugares.forEach(l => {
        const color = estadoAColor(l.estado);
        
        const li = document.createElement('li');
        li.className = 'ubicacion-item';
        li.innerHTML = `
          <div class="ubicacion-pin pin-${color}"></div>
          <div class="ubicacion-info">
            <div class="ubicacion-titulo">${l.nombre || 'Sin nombre'}</div>
            <div class="ubicacion-direccion">${l.direccion || 'Sin dirección'}</div>
          </div>
        `;
        
        li.onclick = () => {
          console.log("📍 Click en la lista:", l.nombre);
          mapa.flyTo([l.latitud, l.longitud], 16, { duration: 1.2 });
          
          const entry = marcadoresGrupo.get(l.id);
          if (entry) {
            setTimeout(() => { entry.marker.openPopup(); }, 1200);
          } else {
            console.warn("⚠️ No se encontró el marcador en el mapa para ID:", l.id);
          }
        };
        
        lista.appendChild(li);
      });
    }

    // --- BUSCADOR ---
    const input = document.getElementById('buscador');
    const lista = document.getElementById('resultados-busqueda');
    let timer;
    
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { lista.style.display = 'none'; capaResultados.clearLayers(); return; }
      timer = setTimeout(() => buscar(q), 400);
    });

    async function buscar(q) {
      const r = await fetch(`/api/buscar?q=${encodeURIComponent(q)}`);
      const data = await r.json();
      lista.innerHTML = '';
      capaResultados.clearLayers();
      if (!data.length) { lista.style.display = 'none'; return; }
      
      data.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = item.nombre + ' — ' + item.direccion.split(',').slice(0, 3).join(',');
        li.onclick = () => {
          mapa.setView([item.lat, item.lon], 16);
          lista.style.display = 'none';
        };
        lista.appendChild(li);

        const m = L.marker([item.lat, item.lon], { icon: crearIcono('rojo') });
        m.bindPopup(construirPopupBusqueda(item));
        
        // 🆕 Cargar foto real cuando se abre el popup
        m.on('popupopen', () => {
          cargarFotoReal(m, item);
        });
        
        m.addTo(capaResultados);
      });
      lista.style.display = 'block';
    }

    function construirPopupBusqueda(item) {
      const tpl = document.getElementById('tpl-popup-lugar').content.cloneNode(true);
      const root = tpl.querySelector('.popup-lugar');
      
      // 🆕 Mostrar placeholder mientras no se haga click
      const img = root.querySelector('.popup-foto');
      img.src = `https://picsum.photos/seed/${item.osm_id || 'mapa'}/300/150`;
      img.alt = 'Cargando foto...';
      img.dataset.lat = item.lat;
      img.dataset.lon = item.lon;
      img.dataset.cargado = 'false';
      
      root.querySelector('.popup-nombre').textContent = item.nombre;
      root.querySelector('.popup-direccion').textContent = item.direccion;
      root.querySelector('.popup-horario').textContent = 'Horario no disponible en búsqueda';
      
      const btn = root.querySelector('.btn-agregar');
      btn.onclick = () => agregarAlGrupo(item, root);
      
      return root;
    }

    // 🆕 Función para cargar foto bajo demanda
    async function cargarFotoReal(marker, item) {
      const popup = marker.getPopup();
      if (!popup || !popup.getElement()) return;
      
      const img = popup.getElement().querySelector('.popup-foto');
      if (!img || img.dataset.cargado === 'true') return;
      
      console.log(`📸 Cargando foto real para ${item.nombre}...`);
      
      try {
        const r = await fetch(`/api/foto?lat=${item.lat}&lon=${item.lon}`);
        const data = await r.json();
        
        if (data.ok) {
          img.src = data.foto_url;
          img.dataset.cargado = 'true';
          img.alt = item.nombre;
          console.log(`✅ Foto cargada (desde ${data.cache ? 'caché' : 'Google'})`);
        } else {
          console.error('Error al cargar foto:', data.error);
        }
      } catch (error) {
        console.error('Error de red al cargar foto:', error);
      }
    }

    async function agregarAlGrupo(item, popupRoot) {
      console.log("Intentando agregar:", item);
      const btn = popupRoot.querySelector('.btn-agregar');
      btn.disabled = true; 
      btn.textContent = 'Agregando...';

      const payload = {
        nombre: item.nombre,
        lat: item.lat,
        lon: item.lon,
        direccion: item.direccion,
        horario: '',
        foto_url: ''  // No guardamos la foto del buscador, se cargará después
      };

      try {
        const r = await fetch('/api/lugares', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        
        const data = await r.json();
        console.log("Respuesta del servidor:", data);

        if (data.ok) {
          btn.textContent = '✓ Agregado';
          btn.style.background = '#27ae60';
          await cargarLugaresGrupo();
        } else {
          btn.disabled = false; 
          btn.textContent = 'Reintentar';
          alert('Error: ' + (data.error || 'Desconocido'));
        }
      } catch (error) {
        console.error("Error de red:", error);
        btn.disabled = false; 
        btn.textContent = 'Error de red';
      }
    }
    // --- LUGARES DEL GRUPO ---
    async function cargarLugaresGrupo() {
      console.log("🔄 Cargando lugares del grupo...");
      const r = await fetch('/api/lugares');
      const lugares = await r.json();
      console.log("📦 Lugares recibidos de la API:", lugares);
      
      capaGrupo.clearLayers();
      marcadoresGrupo.clear();
      
      lugares.forEach((l) => agregarMarkerGrupo(l));
      
      // Actualizar la barra lateral
      renderizarListaLateral(lugares);
    }

    function agregarMarkerGrupo(l) {
      const color = estadoAColor(l.estado);
      const m = L.marker([l.latitud, l.longitud], { icon: crearIcono(color) });
      m.bindPopup(construirPopupGrupo(l));
      m.addTo(capaGrupo);
      marcadoresGrupo.set(l.id, { marker: m, data: l });
      
      m.on('popupopen', () => {
        const popup = m.getPopup().getElement();
        if (!popup) return;
        popup.querySelectorAll('.estado-btn').forEach(b => {
          b.classList.toggle('activa', b.dataset.estado === l.estado);
        });
        const chk = popup.querySelector('.chk-todos');
        if (chk) chk.checked = !!l.marcado_para_todos;
      });
    }

    function construirPopupGrupo(l) {
      const tpl = document.getElementById('tpl-popup-grupo').content.cloneNode(true);
      const root = tpl.querySelector('.popup-lugar');
      root.querySelector('.popup-foto').src = l.foto_url || `https://picsum.photos/seed/${l.id}/300/150`;
      root.querySelector('.popup-nombre').textContent = l.nombre;
      root.querySelector('.popup-direccion').textContent = l.direccion || '';
      root.querySelector('.popup-horario').textContent = l.horario || '';

      root.querySelectorAll('.estado-btn').forEach(btn => {
        btn.onclick = () => cambiarEstado(l.id, btn.dataset.estado, root);
      });
      root.querySelector('.chk-todos').onchange = (e) => {
        cambiarEstado(l.id, l.estado, root, e.target.checked);
      };
      
      return root; // Devolvemos el elemento DOM, NO innerHTML
    }

    async function cambiarEstado(id, estado, popupRoot, marcadoTodos) {
      if (marcadoTodos === undefined) {
        marcadoTodos = popupRoot.querySelector('.chk-todos').checked;
      }
      const r = await fetch(`/api/lugares/${id}/estado`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado, marcado_para_todos: marcadoTodos }),
      });
      const data = await r.json();
      if (data.ok) {
        popupRoot.querySelectorAll('.estado-btn').forEach(b => {
          b.classList.toggle('activa', b.dataset.estado === estado);
        });
        const entry = marcadoresGrupo.get(id);
        if (entry) {
          entry.data.estado = estado;
          entry.data.marcado_para_todos = marcadoTodos;
          entry.marker.setIcon(crearIcono(estadoAColor(estado)));
        }
        // Recargar la lista lateral para actualizar el color del pin
        await cargarLugaresGrupo();
      }
    }

    window.cambiarGrupo = function (codigo) {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = `/grupos/${encodeURIComponent(codigo)}/usar`;
      document.body.appendChild(form);
      form.submit();
    };

    // Inicializar
    cargarLugaresGrupo();
  })();  
});