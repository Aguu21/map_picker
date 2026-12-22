from flask import (Flask, abort, flash, jsonify, redirect, render_template, request,
                   session, url_for)
import services.db as db
from services.auth import init_auth, login_requerido, usuario_actual
import requests  # Nominatim
import os

app = Flask(__name__)
init_auth(app)

@app.route("/")
def index():
    usuario = usuario_actual()
    if not usuario:
        return render_template("pags/login.html")

    grupos = db.grupos_de_usuario(usuario["email"])
    if not grupos:
        return redirect(url_for("grupos"))

    # El último usado; si no hay (o ya no pertenece), el primero
    actual = session.get("grupo_actual")
    if actual not in grupos:
        actual = session["grupo_actual"] = grupos[0]

    return render_template("pags/index.html", usuario=usuario, grupos=grupos, actual=actual,
                    es_creador=db.es_creador(actual, usuario["email"]))


@app.route("/grupos")
@login_requerido
def grupos():
    return render_template("pags/grupos.html")


@app.route("/grupos/crear", methods=["POST"])
@login_requerido
def crear_grupo():
    try:
        session["grupo_actual"] = db.crear_grupo(
            usuario_actual()["email"], request.form["password"])
    except ValueError as e:
        flash(str(e))
        return redirect(url_for("grupos"))
    return redirect(url_for("index"))


@app.route("/grupos/unirse", methods=["POST"])
@login_requerido
def unirse():
    try:
        session["grupo_actual"] = db.unirse_a_grupo(
            request.form["codigo"], request.form["password"], usuario_actual()["email"])
    except PermissionError as e:
        flash(str(e))
        return redirect(url_for("grupos"))
    return redirect(url_for("index"))


@app.route("/grupos/<codigo>/usar", methods=["POST"])
@login_requerido
def usar_grupo(codigo):
    if not db.es_integrante(codigo, usuario_actual()["email"]):
        abort(403)
    session["grupo_actual"] = codigo
    return redirect(url_for("index"))


@app.route("/grupos/<codigo>/borrar", methods=["POST"])
@login_requerido
def borrar_grupo(codigo):
    try:
        db.borrar_grupo(codigo, usuario_actual()["email"])
    except PermissionError:
        abort(403)
    session.pop("grupo_actual", None)
    return redirect(url_for("index"))


# ==========================================
# API
# ==========================================

@app.route("/api/buscar")
@login_requerido
def buscar_lugares():
    q = request.args.get("q", "").strip()
    if not q or len(q) < 2:
        return jsonify([])  # CORREGIDO: usar jsonify para listas
    
    r = requests.get(
        "https://nominatim.openstreetmap.org/search",
        params={"q": q, "format": "json", "addressdetails": 1, "limit": 8},
        headers={"User-Agent": "MiAppMapa/1.0"},
        timeout=5,
    )
    r.raise_for_status()
    resultados = []
    for item in r.json():
        resultados.append({
            "lat": float(item["lat"]),
            "lon": float(item["lon"]),
            "nombre": item.get("display_name", "").split(",")[0],
            "direccion": item.get("display_name", ""),
            "osm_id": item.get("osm_id"),
            "tipo": item.get("type"),
        })
    return jsonify(resultados)  # CORREGIDO


@app.route("/api/lugares")
@login_requerido
def listar_lugares_grupo():
    codigo = session.get("grupo_actual")
    if not codigo:
        return jsonify([])  # CORREGIDO
    
    email = usuario_actual()["email"]
    return jsonify(db.lugares_del_grupo_con_estado(codigo, email))  # CORREGIDO


@app.route("/api/lugares", methods=["POST"])
@login_requerido
def agregar_lugar():
    codigo = session.get("grupo_actual")
    usuario = usuario_actual()
    
    if not codigo or not db.es_integrante(codigo, usuario["email"]):
        return jsonify({"ok": False, "error": "No autorizado o sin grupo"}), 403
    
    data = request.get_json() or {}
    print("📩 DATOS RECIBIDOS EN FLASK:", data)
    
    try:
        # Usamos db.crear_lugar que YA TENÉS en tu db.py, pasándole el diccionario 'extra'
        lugar = db.crear_lugar(
            codigo=codigo,
            email=usuario["email"],
            nombre=data.get("nombre", "Sin nombre"),
            latitud=float(data.get("lat", 0)),
            longitud=float(data.get("lon", 0)),
            visibilidad="todos",
            estado="por_visitar",
            extra={
                "direccion": data.get("direccion", ""),
                "horario": data.get("horario", ""),
                "foto_url": data.get("foto_url", ""),
                "emoji": data.get("emoji", ""),
            }
        )
        print("✅ LUGAR CREADO EN DB:", lugar)
        return jsonify({"ok": True, "id": lugar["id"]})
        
    except Exception as e:
        print("❌ ERROR EN DB:", str(e))
        return jsonify({"ok": False, "error": str(e)}), 500 


@app.route("/api/lugares/<int:lugar_id>/emoji", methods=["PATCH"])
@login_requerido
def editar_emoji_lugar(lugar_id):
    codigo = session.get("grupo_actual")
    usuario = usuario_actual()
    
    if not codigo or not db.es_integrante(codigo, usuario["email"]):
        return jsonify({"ok": False, "error": "No autorizado"}), 403
    
    data = request.get_json() or {}
    nuevo_emoji = data.get("emoji", "")
    
    try:
        db.actualizar_emoji_lugar(lugar_id, usuario["email"], nuevo_emoji)
        return jsonify({"ok": True, "emoji": nuevo_emoji})
    except PermissionError as e:
        return jsonify({"ok": False, "error": str(e)}), 403
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500

@app.route("/api/lugares/<int:lugar_id>/estado", methods=["POST"])
@login_requerido
def cambiar_estado_lugar(lugar_id):
    codigo = session.get("grupo_actual")
    if not codigo or not db.es_integrante(codigo, usuario_actual()["email"]):
        abort(403)
    
    data = request.get_json() or {}
    estado = data.get("estado")
    marcado_todos = bool(data.get("marcado_para_todos", False))
    
    # ⚠️ CORREGIDO: Tu db.py usa "por_visitar", no "no_visitado"
    if estado not in ("por_visitar", "visitado", "volver"):
        return jsonify({"ok": False, "error": "estado inválido"}), 400

    db.guardar_estado_usuario_lugar(
        codigo_grupo=codigo,
        lugar_id=lugar_id,
        email=usuario_actual()["email"],
        estado=estado,
        marcado_para_todos=marcado_todos,
    )
    
    session.setdefault("toggles_marcado_todos", {})[str(lugar_id)] = marcado_todos
    return jsonify({"ok": True})


@app.route("/api/foto")
@login_requerido
def obtener_foto():
    lat = request.args.get("lat")
    lon = request.args.get("lon")
    
    if not lat or not lon:
        return jsonify({"ok": False, "error": "Faltan coordenadas"}), 400
    
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except ValueError:
        return jsonify({"ok": False, "error": "Coordenadas inválidas"}), 400
    
    # 1. Caché
    foto_url = db.obtener_foto_cache(lat_f, lon_f)
    if foto_url:
        print(f"✅ Foto encontrada en caché para ({lat_f}, {lon_f})")
        return jsonify({"ok": True, "foto_url": foto_url, "cache": True})
    
    # 2. Verificar Token
    mapillary_token = os.environ.get("MAPILLARY_ACCESS_TOKEN")
    if not mapillary_token:
        print("❌ ERROR CRÍTICO: MAPILLARY_ACCESS_TOKEN no está en el archivo .env")
        return jsonify({"ok": False, "error": "Token no configurado"}), 500
    
    # 3. Preparar petición a Mapillary (Radius aumentado a 500m por las dudas)
    url = "https://graph.mapillary.com/images"
    params = {
        "access_token": mapillary_token,
        "fields": "id,thumb_1024_url",
        "lat": lat_f,
        "lng": lon_f,       
        "radius": 50
    }
    
    try:
        # Construir la URL completa para verla en los logs
        url_completa = f"{url}?access_token={mapillary_token[:10]}...&closeto={lon_f},{lat_f}&radius=500"
        print(f"🔗 Consultando Mapillary: {url_completa}")
        
        r = requests.get(url, params=params, timeout=5)
        
        # 🚨 AQUÍ ESTÁ LA CLAVE: Imprimimos la respuesta cruda de Mapillary
        print(f"📡 STATUS CODE de Mapillary: {r.status_code}")
        print(f"📦 RESPUESTA JSON de Mapillary: {r.text}")
        
        if r.status_code == 200:
            data = r.json()
            if data.get("data") and len(data["data"]) > 0:
                foto_encontrada = data["data"][0].get("thumb_1024_url")
                db.guardar_foto_cache(lat_f, lon_f, foto_encontrada)
                print("🆕 ¡Foto encontrada y guardada en caché!")
                return jsonify({"ok": True, "foto_url": foto_encontrada, "cache": False})
            else:
                print("⚠️ Mapillary respondió 200 OK, pero la lista de fotos está vacía.")
                return jsonify({"ok": False, "error": "No hay fotos en la respuesta"}), 404
        else:
            print(f"❌ Mapillary rechazó la petición con código {r.status_code}")
            return jsonify({"ok": False, "error": f"Error de Mapillary ({r.status_code})"}), r.status_code
            
    except Exception as e:
        print(f"❌ Excepción en Python: {str(e)}")
        return jsonify({"ok": False, "error": str(e)}), 500

@app.route("/api/lugares/<int:lugar_id>", methods=["DELETE"])
@login_requerido
def eliminar_lugar(lugar_id):
    codigo = session.get("grupo_actual")
    usuario = usuario_actual()
    
    if not codigo or not db.es_integrante(codigo, usuario["email"]):
        return jsonify({"ok": False, "error": "No autorizado"}), 403
    
    try:
        # db.borrar_lugar ya valida que el email coincida con el creador
        db.borrar_lugar(lugar_id, usuario["email"])
        return jsonify({"ok": True})
    except PermissionError:
        return jsonify({"ok": False, "error": "Solo quien creó el lugar puede borrarlo"}), 403
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500

@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("index"))