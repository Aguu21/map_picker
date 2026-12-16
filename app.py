from flask import Flask, redirect, render_template, request, url_for
import services.db as db
from services.auth import init_auth, login_requerido, usuario_actual

app = Flask(__name__)
init_auth(app)

@app.route("/")
def index():
    usuario = usuario_actual()
    grupos, error = [], None
    if usuario:
        try:
            grupos = db.grupos_de_usuario(usuario["email"])
        except Exception as e:
            error = str(e)
    return render_template("pags/index.html", usuario=usuario, grupos=grupos, error=error)


@app.route("/grupos", methods=["POST"])
@login_requerido
def crear_grupo():
    try:
        db.crear_grupo(usuario_actual()["email"], request.form["password"])
    except ValueError as e:
        return str(e), 400
    return redirect(url_for("index"))