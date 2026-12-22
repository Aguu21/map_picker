"""Manejador de base de datos (Supabase)."""
import os
import secrets
from functools import lru_cache

from supabase import Client, create_client
from werkzeug.security import check_password_hash, generate_password_hash

ESTADOS = {"visitado", "por_visitar", "volver"}
VISIBILIDADES = {"todos", "solo_yo", "persona"}


@lru_cache(maxsize=1)
def get_client() -> Client:
    return create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])


def _tabla(nombre):
    return get_client().table(nombre)


def _exigir_miembro(codigo, email):
    if not es_integrante(codigo, email):
        raise PermissionError("No perteneces a este grupo")


# ---------- Grupos ----------

def crear_grupo(email_creador, password):
    """Crea el grupo, agrega al creador como integrante y devuelve el código."""
    if len(password) < 6:
        raise ValueError("La contraseña debe tener al menos 6 caracteres")
    codigo = secrets.token_hex(4).upper()
    email = email_creador.lower()
    _tabla("grupos").insert({
        "codigo": codigo,
        "password_hash": generate_password_hash(password),
        "email_creador": email,
    }).execute()
    _tabla("integrantes").insert({"codigo_grupo": codigo, "email": email}).execute()
    return codigo


def unirse_a_grupo(codigo, password, email):
    codigo = codigo.strip().upper()
    res = _tabla("grupos").select("password_hash").eq("codigo", codigo).execute()
    if not res.data or not check_password_hash(res.data[0]["password_hash"], password):
        raise PermissionError("Código o contraseña incorrectos")
    _tabla("integrantes").upsert({"codigo_grupo": codigo, "email": email.lower()}).execute()
    return codigo


def grupos_de_usuario(email):
    res = _tabla("integrantes").select("codigo_grupo").eq("email", email.lower()).execute()
    return [fila["codigo_grupo"] for fila in res.data]


# ---------- Integrantes ----------

def es_integrante(codigo, email):
    res = (_tabla("integrantes").select("email")
           .eq("codigo_grupo", codigo).eq("email", email.lower()).execute())
    return bool(res.data)


def listar_integrantes(codigo, email):
    _exigir_miembro(codigo, email)
    res = _tabla("integrantes").select("email").eq("codigo_grupo", codigo).execute()
    return [fila["email"] for fila in res.data]


def salir_de_grupo(codigo, email):
    (_tabla("integrantes").delete()
     .eq("codigo_grupo", codigo).eq("email", email.lower()).execute())


# ---------- Lugares ----------

def _puede_ver(lugar, email):
    return (lugar["visibilidad"] == "todos"
            or lugar["creado_por"] == email
            or lugar["visible_para"] == email)


def crear_lugar(codigo, email, nombre, latitud, longitud,
                visibilidad="todos", visible_para=None, estado="por_visitar", emoji=""):
    _exigir_miembro(codigo, email)
    if not nombre.strip():
        raise ValueError("El lugar necesita un nombre")
    if visibilidad not in VISIBILIDADES or estado not in ESTADOS:
        raise ValueError("Visibilidad o estado inválido")
    if visibilidad == "persona":
        if not visible_para or not es_integrante(codigo, visible_para):
            raise ValueError("Esa persona no pertenece al grupo")
        visible_para = visible_para.lower()
    else:
        visible_para = None

    res = _tabla("lugares").insert({
        "codigo_grupo": codigo,
        "nombre": nombre.strip(),
        "latitud": float(latitud),
        "longitud": float(longitud),
        "visibilidad": visibilidad,
        "visible_para": visible_para,
        "creado_por": email.lower(),
        "estado": estado,
        "emoji": emoji,
    }).execute()
    return res.data[0]

def actualizar_emoji_lugar(lugar_id, email, emoji):
    """Actualiza el emoji de un lugar. Solo el creador puede hacerlo."""
    lugar = _obtener_lugar(lugar_id, email) # Valida permisos
    if lugar["creado_por"] != email.lower():
        raise PermissionError("Solo quien creó el lugar puede editar el icono")
    
    _tabla("lugares").update({"emoji": emoji}).eq("id", lugar_id).execute()

def listar_lugares(codigo, email):
    """Devuelve solo los lugares que este usuario puede ver."""
    _exigir_miembro(codigo, email)
    res = _tabla("lugares").select("*").eq("codigo_grupo", codigo).execute()
    return [l for l in res.data if _puede_ver(l, email.lower())]


def _obtener_lugar(lugar_id, email):
    res = _tabla("lugares").select("*").eq("id", lugar_id).execute()
    lugar = res.data[0] if res.data else None
    if (not lugar or not es_integrante(lugar["codigo_grupo"], email)
            or not _puede_ver(lugar, email.lower())):
        raise PermissionError("Lugar no disponible")
    return lugar


def cambiar_estado(lugar_id, email, estado):
    if estado not in ESTADOS:
        raise ValueError("Estado inválido")
    _obtener_lugar(lugar_id, email)
    _tabla("lugares").update({"estado": estado}).eq("id", lugar_id).execute()


def borrar_lugar(lugar_id, email):
    if _obtener_lugar(lugar_id, email)["creado_por"] != email.lower():
        raise PermissionError("Solo quien creó el lugar puede borrarlo")
    _tabla("lugares").delete().eq("id", lugar_id).execute()

def es_creador(codigo, email):
    res = (_tabla("grupos").select("codigo")
           .eq("codigo", codigo).eq("email_creador", email.lower()).execute())
    return bool(res.data)


def borrar_grupo(codigo, email):
    if not es_creador(codigo, email):
        raise PermissionError("Solo quien creó el grupo puede borrarlo")
    _tabla("grupos").delete().eq("codigo", codigo).execute()

# ---------- Estados por usuario ----------

def lugares_del_grupo_con_estado(codigo_grupo, email):
    """Devuelve los lugares del grupo con el estado personal del usuario.
    Regla: si el usuario tiene estado personal → lo usa; si no → usa el
    estado global del lugar; si tampoco → 'por_visitar'.
    """
    _exigir_miembro(codigo_grupo, email)
    email = email.lower()

    # 1) Todos los lugares visibles del grupo
    lugares = listar_lugares(codigo_grupo, email)

    # 2) Todos los estados personales de este usuario en este grupo
    res_estados = (_tabla("estados_usuario_lugar")
                   .select("lugar_id, estado, marcado_para_todos")
                   .eq("codigo_grupo", codigo_grupo)
                   .eq("email", email)
                   .execute())
    estados_map = {e["lugar_id"]: e for e in res_estados.data}

    # 3) Combinar
    out = []
    for l in lugares:
        est = estados_map.get(l["id"])
        out.append({
            "id": l["id"],
            "nombre": l["nombre"],
            "latitud": l["latitud"],
            "longitud": l["longitud"],
            "direccion": l.get("direccion", ""),
            "horario": l.get("horario", ""),
            "foto_url": l.get("foto_url", ""),
            "creado_por": l["creado_por"],
            "estado": est["estado"] if est else (l.get("estado") or "por_visitar"),
            "marcado_para_todos": bool(est["marcado_para_todos"]) if est else False,
            "emoji": l.get("emoji", ""),  # 🆕 AGREGAR ESTA LÍNEA
        })
    return out


def crear_lugar(codigo, email, nombre, latitud, longitud,
                visibilidad="todos", visible_para=None, estado="por_visitar",
                extra=None):
    _exigir_miembro(codigo, email)
    if not nombre.strip():
        raise ValueError("El lugar necesita un nombre")
    if visibilidad not in VISIBILIDADES or estado not in ESTADOS:
        raise ValueError("Visibilidad o estado inválido")
    if visibilidad == "persona":
        if not visible_para or not es_integrante(codigo, visible_para):
            raise ValueError("Esa persona no pertenece al grupo")
        visible_para = visible_para.lower()
    else:
        visible_para = None

    payload = {
        "codigo_grupo": codigo,
        "nombre": nombre.strip(),
        "latitud": float(latitud),
        "longitud": float(longitud),
        "visibilidad": visibilidad,
        "visible_para": visible_para,
        "creado_por": email.lower(),
        "estado": estado,
    }
    if extra:
        payload.update(extra)

    res = _tabla("lugares").insert(payload).execute()
    return res.data[0]

def guardar_estado_usuario_lugar(codigo_grupo, lugar_id, email, estado, marcado_para_todos):
    """Guarda el estado personal del usuario.
    Si marcado_para_todos=True, también actualiza el estado global del lugar
    para que los demás integrantes lo vean."""
    _exigir_miembro(codigo_grupo, email)
    email = email.lower()

    # Upsert del estado personal
    _tabla("estados_usuario_lugar").upsert({
        "codigo_grupo": codigo_grupo,
        "lugar_id": lugar_id,
        "email": email,
        "estado": estado,
        "marcado_para_todos": bool(marcado_para_todos),
    }, on_conflict="codigo_grupo,lugar_id,email").execute()

    # Si marcó "para todos", propagamos al estado global del lugar
    if marcado_para_todos:
        _obtener_lugar(lugar_id, email)  # valida permisos
        _tabla("lugares").update({"estado": estado}).eq("id", lugar_id).execute()

# ---------- Caché de fotos ----------

def obtener_foto_cache(latitud, longitud):
    """Busca una foto cacheada para estas coordenadas exactas."""
    # Redondeamos a 6 decimales para evitar duplicados por precisión flotante
    lat_r = round(float(latitud), 6)
    lon_r = round(float(longitud), 6)
    
    res = (_tabla("fotos_cache")
           .select("foto_url")
           .eq("latitud", lat_r)
           .eq("longitud", lon_r)
           .limit(1)
           .execute())
    
    return res.data[0]["foto_url"] if res.data else None


def guardar_foto_cache(latitud, longitud, foto_url):
    """Guarda una foto en el caché (o actualiza si ya existe)."""
    lat_r = round(float(latitud), 6)
    lon_r = round(float(longitud), 6)
    
    _tabla("fotos_cache").upsert({
        "latitud": lat_r,
        "longitud": lon_r,
        "foto_url": foto_url,
    }, on_conflict="latitud,longitud").execute()