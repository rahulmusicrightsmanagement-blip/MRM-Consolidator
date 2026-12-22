"""Login, logout and user management.

Everyone signs in with email + password. Three roles:
  super admin – settings.SUPER_ADMIN_EMAIL; manages everyone and decides who is an admin.
  admin       – a user with is_staff; adds, disables, resets or removes members.
  member      – everyone else; every API call except user management just needs a signed-in user.
"""
import json

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.http import HttpResponseRedirect, JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

User = get_user_model()

# API paths that work without signing in.
PUBLIC_API = {"/api/auth/login/", "/api/auth/me/", "/api/auth/logout/"}
# Wrong passwords allowed per email + address before a short lock-out.
MAX_FAILURES = 8
LOCKOUT_SECONDS = 15 * 60


def is_super_admin(user):
    return bool(user and user.is_authenticated and user.is_active
                and user.email.strip().lower() == settings.SUPER_ADMIN_EMAIL)


def is_admin(user):
    """Admins and the super admin may manage users."""
    return bool(user and user.is_authenticated and user.is_active and (user.is_staff or is_super_admin(user)))


def stage2_open(user):
    """v3.1.3: Stage 2 (LNV vs IPRS) – every member, or only the admins while MRM_STAGE2_ADMIN_ONLY is on."""
    return bool(user and user.is_authenticated and (not settings.STAGE2_ADMIN_ONLY or is_admin(user)))


STAGE2_CLOSED = "Stage 2 (LNV vs IPRS) is being worked on – it is open to the admins only for now."


def role(user):
    return "super_admin" if is_super_admin(user) else "admin" if user.is_staff else "member"


def _can_manage(actor, user):
    """The super admin manages everyone else; an admin manages members only."""
    return actor.id != user.id and (is_super_admin(actor) or role(user) == "member")


class LoginRequiredMiddleware:
    """Every /api/ call needs a signed-in user; the React app shows the login page on 401."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # Django's own admin has no lock-out on wrong passwords: its sign-in page is not offered – the super admin signs
        # in here, with the app's sign-in, and then opens /admin/
        if request.path.startswith("/admin/") and not is_super_admin(request.user):
            return HttpResponseRedirect("/")
        if request.path.startswith("/api/") and int(request.META.get("CONTENT_LENGTH") or 0) > settings.MAX_REQUEST_BYTES:
            return JsonResponse({"error": "The file is too large."}, status=413)
        if request.path.startswith("/api/") and request.path not in PUBLIC_API and not request.user.is_authenticated:
            return JsonResponse({"error": "Please sign in.", "auth": "required"}, status=401)
        return self.get_response(request)


def _body(request):
    try:
        data = json.loads(request.body or b"{}")
    except (ValueError, RecursionError):
        return {}
    return data if isinstance(data, dict) else {}


def _text(v):
    """A text field of a request, trimmed – '' when something else was sent (a number, a list)."""
    return v.strip() if isinstance(v, str) else ""


def _user_json(user):
    return {"id": user.id, "email": user.email, "name": user.first_name, "is_active": user.is_active,
            "role": role(user), "is_super_admin": is_super_admin(user), "is_admin": is_admin(user), "stage2": stage2_open(user), "stage2_admins_only": settings.STAGE2_ADMIN_ONLY,
            "last_login": user.last_login.isoformat() if user.last_login else None,
            "date_joined": user.date_joined.isoformat()}


def _password_error(password, user=None):
    try:
        validate_password(password, user)
    except ValidationError as e:
        return " ".join(e.messages)
    return None


def _forbidden():
    return JsonResponse({"error": "Only an admin can manage users."}, status=403)


# ---------------------------------------------------------------- sign in / out

@ensure_csrf_cookie
@require_http_methods(["GET"])
def me(request):
    """Who is signed in (or null). Also sets the CSRF cookie the React app sends back."""
    return JsonResponse({"user": _user_json(request.user) if request.user.is_authenticated else None})


@require_http_methods(["POST"])
def login_view(request):
    data = _body(request)
    email, password = data.get("email") or "", data.get("password") or ""
    email = email.strip().lower() if isinstance(email, str) else None
    if not isinstance(email, str) or not isinstance(password, str) or not email or not password or "\x00" in email + password or len(email) > 254 or len(password) > 1000:
        return JsonResponse({"error": "Enter your email and password."}, status=400)
    key = f"login-fail:{email}:{request.META.get('REMOTE_ADDR', '')}"
    if cache.get(key, 0) >= MAX_FAILURES:
        return JsonResponse({"error": "Too many wrong attempts. Try again in 15 minutes."}, status=429)
    user = authenticate(request, username=email, password=password)
    if user is None:
        cache.set(key, cache.get(key, 0) + 1, LOCKOUT_SECONDS)
        return JsonResponse({"error": "Wrong email or password."}, status=400)
    cache.delete(key)
    login(request, user)
    return JsonResponse({"user": _user_json(user)})


@require_http_methods(["POST"])
def logout_view(request):
    logout(request)
    return JsonResponse({"user": None})


@require_http_methods(["POST"])
def change_password(request):
    data = _body(request)
    user = request.user
    if not isinstance(data.get("current"), str) or not user.check_password(data["current"]):
        return JsonResponse({"error": "Your current password is wrong."}, status=400)
    new = data.get("new") if isinstance(data.get("new"), str) else ""
    if error := _password_error(new, user):
        return JsonResponse({"error": error}, status=400)
    user.set_password(new)
    user.save(update_fields=["password"])
    update_session_auth_hash(request, user)  # stay signed in on this device
    return JsonResponse({"user": _user_json(user)})


# ---------------------------------------------------------------- users (admins and super admin)

@require_http_methods(["GET", "POST"])
def users(request):
    if not is_admin(request.user):
        return _forbidden()
    if request.method == "GET":
        return JsonResponse({"users": [_user_json(u) for u in User.objects.order_by("email")]})
    data = _body(request)
    email = _text(data.get("email")).lower()
    name = _text(data.get("name"))[:150]
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    new_role = data.get("role") or "member"
    if new_role not in ("member", "admin"):
        return JsonResponse({"error": "Unknown role."}, status=400)
    if new_role == "admin" and not is_super_admin(request.user):
        return JsonResponse({"error": "Only the super admin can make someone an admin."}, status=403)
    try:
        validate_email(email)
    except ValidationError:
        return JsonResponse({"error": "Enter a valid email address."}, status=400)
    if User.objects.filter(username__iexact=email).exists() or User.objects.filter(email__iexact=email).exists():
        return JsonResponse({"error": "A user with this email already exists."}, status=400)
    candidate = User(username=email, email=email, first_name=name, is_staff=new_role == "admin")
    if error := _password_error(password, candidate):
        return JsonResponse({"error": error}, status=400)
    candidate.set_password(password)
    candidate.save()
    return JsonResponse(_user_json(candidate), status=201)


@require_http_methods(["PATCH", "DELETE"])
def user_detail(request, user_id):
    if not is_admin(request.user):
        return _forbidden()
    user = get_object_or_404(User, id=user_id)
    if is_super_admin(user):
        return JsonResponse({"error": "The super admin account cannot be changed here."}, status=400)
    if not _can_manage(request.user, user):
        return JsonResponse({"error": "Only the super admin can change an admin or your own account."}, status=403)
    if request.method == "DELETE":
        user.delete()
        return JsonResponse({"deleted": user_id})
    data = _body(request)
    if "name" in data:
        if data["name"] is not None and not isinstance(data["name"], str):
            return JsonResponse({"error": "Enter a name."}, status=400)
        user.first_name = _text(data["name"])[:150]
    if "is_active" in data:
        user.is_active = bool(data["is_active"])
    if "role" in data:
        if data["role"] not in ("member", "admin"):
            return JsonResponse({"error": "Unknown role."}, status=400)
        if not is_super_admin(request.user):
            return JsonResponse({"error": "Only the super admin can change roles."}, status=403)
        user.is_staff = data["role"] == "admin"
    if data.get("password"):
        if not isinstance(data["password"], str):
            return JsonResponse({"error": "Enter a password."}, status=400)
        if error := _password_error(data["password"], user):
            return JsonResponse({"error": error}, status=400)
        user.set_password(data["password"])
    # No session cleanup needed: Django rejects a disabled user, or a session made before a password change,
    # on their very next request.
    user.save()
    return JsonResponse(_user_json(user))
