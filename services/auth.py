"""Inicio de sesión con Google y manejo de la sesión."""
import os
from functools import wraps

from authlib.integrations.flask_client import OAuth
from flask import Blueprint, abort, redirect, session, url_for
from werkzeug.middleware.proxy_fix import ProxyFix

auth_bp = Blueprint("auth", __name__)
oauth = OAuth()


def init_auth(app):
    app.secret_key = os.environ["FLASK_SECRET_KEY"]
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=bool(os.environ.get("VERCEL")),
    )
    # Para que en Vercel las URLs de redirección salgan con https
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)
    oauth.init_app(app)
    oauth.register(
        name="google",
        client_id=os.environ["GOOGLE_CLIENT_ID"],
        client_secret=os.environ["GOOGLE_CLIENT_SECRET"],
        server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
        client_kwargs={"scope": "openid email profile"},
    )
    app.register_blueprint(auth_bp)


def usuario_actual():
    return session.get("usuario")


def login_requerido(vista):
    @wraps(vista)
    def envoltura(*args, **kwargs):
        if not usuario_actual():
            return redirect(url_for("auth.login"))
        return vista(*args, **kwargs)
    return envoltura


@auth_bp.route("/login")
def login():
    return oauth.google.authorize_redirect(url_for("auth.callback", _external=True))


@auth_bp.route("/auth/callback")
def callback():
    token = oauth.google.authorize_access_token()
    info = token.get("userinfo")
    if not info or not info.get("email_verified"):
        abort(403)
    session.clear()
    session["usuario"] = {
        "email": info["email"].lower(),
        "nombre": info.get("name"),
        "foto": info.get("picture"),
    }
    return redirect("/")


@auth_bp.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect("/")