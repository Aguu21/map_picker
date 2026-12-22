document.addEventListener('DOMContentLoaded', function() {
  const EMOJIS_COMUNES = [
    { char: '🏛️', keywords: 'museo gobierno historia' }, { char: '🏥', keywords: 'hospital medico salud' },
    { char: '🍔', keywords: 'comida restaurante hamburguesa' }, { char: '☕', keywords: 'cafe bar' },
    { char: '🏖️', keywords: 'playa mar arena' }, { char: '🌳', keywords: 'parque naturaleza arbol' },
    { char: '⛽', keywords: 'nafta gasolina estacion' }, { char: '🅿️', keywords: 'estacionamiento parking' },
    { char: '🚽', keywords: 'baño sanitario' }, { char: '💊', keywords: 'farmacia remedios' },
    { char: '🛒', keywords: 'supermercado compras' }, { char: '🏫', keywords: 'escuela colegio' },
    { char: '🎬', keywords: 'cine peliculas' }, { char: '⚽', keywords: 'deporte futbol' },
    { char: '📍', keywords: 'lugar punto ubicacion' }, { char: '⭐', keywords: 'favorito especial' },
    { char: '🚗', keywords: 'auto coche' }, { char: '✈️', keywords: 'aeropuerto viaje' },
    { char: '🏨', keywords: 'hotel alojamiento' }, { char: '🏪', keywords: 'kiosco almacén' },
    { char: '🍕', keywords: 'pizza comida' }, { char: '🍺', keywords: 'cerveza bar' },
    { char: '🎵', keywords: 'musica concierto' }, { char: '🐶', keywords: 'perro mascota' },
    { char: '💈', keywords: 'peluquería corte' }, { char: '🔧', keywords: 'taller mecanico' },
    { char: '📚', keywords: 'libreria libros' }, { char: '🎨', keywords: 'arte pintura' }
  ];
  (function () {
    // Desactivamos el control de zoom por defecto (arriba izquierda)
    const mapa = L.map('mapa', {
      zoomControl: false 
    }).setView([-34.6037, -58.3816], 13);

    // 🆕 Agregamos el control de zoom abajo a la derecha
    L.control.zoom({
      position: 'bottomright'
    }).addTo(mapa);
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

    function crearIcono(color, emoji = '') {
      // Si hay emoji, lo mostramos DENTRO del pin (no flotando encima)
      const contenidoPin = emoji 
        ? `<span class="marker-emoji-inner">${emoji}</span>` 
        : '';
      
      return L.divIcon({
        className: 'marker-custom',  // 🔑 Clase propia para evitar el fondo blanco de Leaflet
        html: `<div class="marker-pin marker-${color}">${contenidoPin}</div>`,
        iconSize: [28, 40], 
        iconAnchor: [14, 40], 
        popupAnchor: [0, -40],
      });
    }

    function estadoAColor(estado) {
      return { por_visitar: 'bordo', visitado: 'verde', volver: 'amarillo' }[estado] || 'bordo';
    }

    // 🆕 Blindaje: Evitar que los gestos en el sidebar afecten al mapa
    const sidebarElement = document.getElementById('sidebar-ubicaciones');
    if (sidebarElement) {
      sidebarElement.addEventListener('touchstart', (e) => {
        // Si el toque ocurre dentro de la lista de ubicaciones...
        if (e.target.closest('#lista-ubicaciones') || e.target.closest('.sidebar-header')) {
          e.stopPropagation(); // ...detenemos el evento para que Leaflet no lo sienta
        }
      }, { passive: true }); // passive: true mejora el rendimiento del scroll en móviles
    }

    window.realizarLogout = function() {
      // Cierra el menú primero
      document.getElementById('fab-menu').classList.remove('abierto');
      document.getElementById('fab-main').classList.remove('abierto');
      
      // Envía el formulario oculto que hace el POST a /logout
      document.getElementById('form-logout-oculto').submit();
    };

    // --- FAB MENU ---
    window.toggleFabMenu = function(event) {
      if (event) event.stopPropagation();
      const menu = document.getElementById('fab-menu');
      const main = document.getElementById('fab-main');
      menu.classList.toggle('abierto');
      main.classList.toggle('abierto');
    };

    // Cerrar el menú FAB al hacer clic fuera
    document.addEventListener('click', (e) => {
      const fab = document.getElementById('fab-container');
      if (fab && !fab.contains(e.target)) {
        document.getElementById('fab-menu').classList.remove('abierto');
        document.getElementById('fab-main').classList.remove('abierto');
      }
    });

    window.abrirModalCrearGrupo = function() {
      document.getElementById('fab-menu').classList.remove('abierto');
      document.getElementById('fab-main').classList.remove('abierto');
      document.getElementById('modal-crear-grupo').style.display = 'flex';
    };

    window.abrirModalUnirse = function() {
      document.getElementById('fab-menu').classList.remove('abierto');
      document.getElementById('fab-main').classList.remove('abierto');
      document.getElementById('modal-unirse').style.display = 'flex';
    };

    window.cerrarModal = function(id) {
      document.getElementById(id).style.display = 'none';
    };

    window.borrarGrupoActual = function() {
      document.getElementById('fab-menu').classList.remove('abierto');
      document.getElementById('fab-main').classList.remove('abierto');
      
      const grupo = window.GRUPO_ACTUAL;
      if (!confirm(`¿Estás seguro de que quieres BORRAR permanentemente el grupo "${grupo}"?\n\nEsta acción no se puede deshacer.`)) {
        return;
      }
      
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = `/grupos/${encodeURIComponent(grupo)}/borrar`;
      document.body.appendChild(form);
      form.submit();
    };
    
    // --- SIDEBAR ---
    window.toggleSidebar = function(event) {
      if (event) event.stopPropagation(); // Evita que el clic se propague al mapa
      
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

    // 🆕 Cerrar sidebar solo al tocar el fondo del mapa (no los marcadores)
    mapa.on('click', function(e) {
      const sidebar = document.getElementById('sidebar-ubicaciones');
      // Solo cerramos si está abierta Y el clic fue directamente en el mapa (no en un popup o marcador)
      if (!sidebar.classList.contains('sidebar-cerrada') && e.originalEvent.target.classList.contains('leaflet-container')) {
        toggleSidebar();
      }
    });

    function renderizarListaLateral(lugares) {
      const lista = document.getElementById('lista-ubicaciones');
      lista.innerHTML = ''; 

      if (!lugares || lugares.length === 0) {
        lista.innerHTML = '<li style="padding: 16px; color: #666; text-align: center; font-size: 14px;">No hay lugares en este grupo aún.</li>';
        return;
      }

      lugares.forEach(l => {
        const color = estadoAColor(l.estado);
        
        const li = document.createElement('li');
        li.className = 'ubicacion-item';
        li.innerHTML = `
          <div class="ubicacion-pin pin-${color}"></div>
          <div class="ubicacion-info" id="info-${l.id}">
            <div class="ubicacion-titulo">${l.nombre || 'Sin nombre'}</div>
            <div class="ubicacion-direccion">${l.direccion || 'Sin dirección'}</div>
          </div>
          <button class="btn-borrar-mini" title="Eliminar lugar">🗑️</button>
        `;
        
        // Click normal: volar al lugar
        li.onclick = (e) => {
          // Evitar que el click en el botón de borrar dispare el vuelo
          if (e.target.classList.contains('btn-borrar-mini')) return;
          
          mapa.flyTo([l.latitud, l.longitud], 16, { duration: 1.2 });
          const entry = marcadoresGrupo.get(l.id);
          if (entry) setTimeout(() => { entry.marker.openPopup(); }, 1200);
        };

        // Configurar "Mantener apretado" para copiar en el área de texto
        const infoDiv = li.querySelector(`#info-${l.id}`);
        configurarLongPress(infoDiv, l.latitud, l.longitud, l.direccion);

        // Configurar botón de borrar
        li.querySelector('.btn-borrar-mini').onclick = (e) => {
          e.stopPropagation(); // Detiene la propagación para no hacer flyTo
          borrarLugar(l.id, marcadoresGrupo.get(l.id));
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
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault(); // Evita recargar la página o enviar formularios
        const primerResultado = lista.querySelector('li');
        
        // Si hay resultados visibles, simulamos un clic en el primero
        if (primerResultado && lista.style.display !== 'none') {
          primerResultado.click();
        }
      }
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
              lista.style.display = 'none'; // Oculta la lista de resultados
              input.value = item.nombre;    // Pone el nombre elegido en el buscador
              input.blur();                 // 🆕 CLAVE: Cierra el teclado en el celular
            };
            lista.appendChild(li);

            const m = L.marker([item.lat, item.lon], { icon: crearIcono('rojo') });
            m.bindPopup(construirPopupBusqueda(item));
            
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
      const btnEmoji = popupRoot.querySelector('.btn-editar-emoji');
      
      btn.disabled = true; 
      btn.textContent = 'Agregando...';

      const payload = {
        nombre: item.nombre, lat: item.lat, lon: item.lon,
        direccion: item.direccion, horario: '', foto_url: item.foto_url || '',
        emoji: '' // Por defecto sin emoji
      };

      try {
        const r = await fetch('/api/lugares', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await r.json();

        if (data.ok) {
          btn.textContent = '✓ Agregado /';
          btn.style.background = '#27ae60';
          
          // 🆕 Mostrar botón de editar emoji y guardar el ID en el elemento
          btnEmoji.style.display = 'block';
          btnEmoji.dataset.lugarId = data.id;
          btnEmoji.onclick = () => abrirModalEmojis(data.id, item.nombre, item.direccion);
          
          await cargarLugaresGrupo();
        } else {
          btn.disabled = false; btn.textContent = 'Reintentar';
          alert('Error: ' + (data.error || 'Desconocido'));
        }
      } catch (error) {
        console.error("Error de red:", error);
        btn.disabled = false; btn.textContent = 'Error de red';
      }
    }

    let lugarIdActual = null;

    function abrirModalEmojis(lugar_id, nombre, direccion) {
      lugarIdActual = lugar_id;
      document.getElementById('modal-lugar-nombre').textContent = nombre;
      document.getElementById('modal-lugar-direccion').textContent = direccion;
      document.getElementById('emoji-buscador').value = '';
      document.getElementById('modal-emojis').style.display = 'flex';
      
      renderizarGrillaEmojis(EMOJIS_COMUNES);
      
      // Enfocar el buscador
      setTimeout(() => document.getElementById('emoji-buscador').focus(), 100);
    }

    window.cerrarModalEmojis = function() {
      document.getElementById('modal-emojis').style.display = 'none';
      lugarIdActual = null;
    }

    function renderizarGrillaEmojis(lista) {
      const grilla = document.getElementById('emoji-grilla');
      grilla.innerHTML = '';
      
      lista.forEach(item => {
        const div = document.createElement('div');
        div.className = 'emoji-item';
        div.textContent = item.char;
        div.title = item.keywords; // Tooltip con las palabras clave
        div.onclick = () => seleccionarEmoji(item.char);
        grilla.appendChild(div);
      });
    }

    // Buscador de emojis
    document.getElementById('emoji-buscador').addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      if (!q) {
        renderizarGrillaEmojis(EMOJIS_COMUNES);
        return;
      }
      
      // Filtra por el caracter mismo o por las palabras clave
      const filtrados = EMOJIS_COMUNES.filter(item => 
        item.char.includes(q) || item.keywords.includes(q)
      );
      renderizarGrillaEmojis(filtrados);
    });

    async function seleccionarEmoji(emoji) {
      if (!lugarIdActual) return;
      
      try {
        const r = await fetch(`/api/lugares/${lugarIdActual}/emoji`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emoji: emoji })
        });
        const data = await r.json();
        
        if (data.ok) {
          cerrarModalEmojis();
          // Actualizar el marcador en el mapa
          const entry = marcadoresGrupo.get(lugarIdActual);
          if (entry) {
            entry.data.emoji = emoji;
            entry.marker.setIcon(crearIcono(estadoAColor(entry.data.estado), emoji));
          }
          // Recargar la lista lateral
          await cargarLugaresGrupo();
        }
      } catch (error) {
        console.error("Error al guardar emoji:", error);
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
      // 🆕 Pasamos el emoji guardado en la DB
      const m = L.marker([l.latitud, l.longitud], { icon: crearIcono(color, l.emoji || '') });
      m.bindPopup(construirPopupGrupo(l));
      m.addTo(capaGrupo);
      marcadoresGrupo.set(l.id, { marker: m, data: l });
      
      // 🆕 DISPARADOR: Cargar foto real cuando se abre el popup del lugar guardado
      m.on('popupopen', () => {
        // Creamos un objeto compatible con la función cargarFotoReal
        const itemCompat = { 
          lat: l.latitud, 
          lon: l.longitud, 
          nombre: l.nombre 
        };
        cargarFotoReal(m, itemCompat);
      });

      // Configuración de los botones de estado cuando se abre el popup
      m.on('popupopen', () => {
        const popup = m.getPopup().getElement();
        if (!popup) return;
        
        popup.querySelectorAll('.estado-btn').forEach(b => {
          // Ignoramos los botones de acción (copiar/borrar) que no tienen data-estado
          if (b.dataset.estado) {
            b.classList.toggle('activa', b.dataset.estado === l.estado);
          }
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

      // 🆕 Botones de copiar y borrar
      const accionesDiv = document.createElement('div');
      accionesDiv.style.cssText = 'display:flex; gap:8px; margin-top:8px;';
      
      const btnCopiar = document.createElement('button');
      btnCopiar.textContent = 'Copiar';
      btnCopiar.className = 'btn-accion';
      btnCopiar.onclick = () => copiarAlPortapapeles(l.latitud, l.longitud, l.direccion);
      
      // 🆕 Botón de editar emoji (siempre visible en el popup del grupo)
      const btnEditarEmoji = document.createElement('button');
      btnEditarEmoji.textContent = 'Editar icono';
      btnEditarEmoji.className = 'btn-accion';
      btnEditarEmoji.onclick = () => abrirModalEmojis(l.id, l.nombre, l.direccion);

      const btnBorrar = document.createElement('button');
      btnBorrar.textContent = 'Borrar';
      btnBorrar.className = 'btn-accion btn-borrar';
      btnBorrar.style.color = '#e74c3c';
      btnBorrar.onclick = () => {
        const markerObj = marcadoresGrupo.get(l.id);
        borrarLugar(l.id, markerObj);
      };

      accionesDiv.appendChild(btnCopiar);
      accionesDiv.appendChild(btnEditarEmoji);
      accionesDiv.appendChild(btnBorrar);
      root.appendChild(accionesDiv);

      // Botones de estado
      root.querySelectorAll('.estado-btn').forEach(btn => {
        btn.onclick = () => cambiarEstado(l.id, btn.dataset.estado, root);
      });
      
      root.querySelector('.chk-todos').onchange = (e) => {
        cambiarEstado(l.id, l.estado, root, e.target.checked);
      };
      
      configurarLongPress(root.querySelector('.popup-direccion'), l.latitud, l.longitud, l.direccion);
      
      return root;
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

    // --- FUNCIONES NUEVAS: COPIAR Y BORRAR ---

    function copiarAlPortapapeles(lat, lon, direccion) {
      // 🆕 Ahora solo copia las coordenadas (ej: "-34.6088, -58.3736")
      const texto = `${lat}, ${lon}`;
      
      navigator.clipboard.writeText(texto).then(() => {
        const toast = document.createElement('div');
        toast.textContent = `📋 Coordenadas copiadas: ${texto}`;
        toast.style.cssText = 'position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background:#333; color:#fff; padding:10px 20px; border-radius:20px; z-index:9999; font-size:14px; animation: fadeInOut 2s forwards; white-space: nowrap;';
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 2000);
      }).catch(err => {
        console.error("Error al copiar:", err);
      });
    }

    // Lógica para detectar "mantener apretado" (Long Press)
    function configurarLongPress(elemento, lat, lon, direccion) {
      let timer;
      const duracion = 600; // 600ms para considerar "mantenido apretado"

      const iniciar = (e) => {
        if (e.type === 'contextmenu') e.preventDefault(); // Evita menú contextual en PC
        timer = setTimeout(() => {
          copiarAlPortapapeles(lat, lon, direccion);
          elemento.style.backgroundColor = '#d4edda'; // Flash verde de confirmación
          setTimeout(() => elemento.style.backgroundColor = '', 300);
        }, duracion);
      };

      const cancelar = () => clearTimeout(timer);

      // Eventos para PC (Mouse)
      elemento.addEventListener('mousedown', iniciar);
      elemento.addEventListener('mouseup', cancelar);
      elemento.addEventListener('mouseleave', cancelar);
      elemento.addEventListener('contextmenu', iniciar); // Clic derecho también copia

      // Eventos para Celular (Touch)
      elemento.addEventListener('touchstart', iniciar, { passive: true });
      elemento.addEventListener('touchend', cancelar);
      elemento.addEventListener('touchcancel', cancelar);
    }

    async function borrarLugar(lugar_id, markerObj) {
      if (!confirm("¿Estás seguro de que quieres eliminar este lugar del grupo?")) return;
      
      try {
        const r = await fetch(`/api/lugares/${lugar_id}`, { method: 'DELETE' });
        const data = await r.json();
        
        if (data.ok) {
          // 1. Quitar del mapa
          if (markerObj) {
            capaGrupo.removeLayer(markerObj.marker);
            marcadoresGrupo.delete(lugar_id);
          }
          // 2. Recargar la lista lateral y cerrar popups abiertos
          mapa.closePopup();
          await cargarLugaresGrupo();
        } else {
          alert("Error: " + data.error);
        }
      } catch (error) {
        console.error("Error al borrar:", error);
        alert("Error de red al intentar borrar.");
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