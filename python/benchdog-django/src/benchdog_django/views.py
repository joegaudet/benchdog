"""The admin API (through the core handler) and the dashboard files."""

from pathlib import Path

from benchdog.admin_api import Request, User, create_admin_api
from django.http import Http404, HttpRequest, HttpResponse, StreamingHttpResponse
from django.http.response import HttpResponseBase
from django.views.decorators.csrf import csrf_exempt
from django.views.static import serve

from . import conf
from .store import DjangoApprovalStore

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _authenticate(request: Request) -> User | None:
    # A form on another site can send the session cookie, but not a custom header. So a write
    # with no `Authorization` or `X-Benchdog-Source` header is not signed in (CSRF). The
    # dashboard sends `X-Benchdog-Source` with each request.
    if request.method not in SAFE_METHODS and not (
        {"authorization", "x-benchdog-source"} & request.headers.keys()
    ):
        return None
    user: User | None = conf.setting("authenticate")(request.native)
    return user


@csrf_exempt
def api(request: HttpRequest, path: str = "/") -> HttpResponseBase:
    """Serves the admin and client API (``spec/openapi.yaml``) below the mount point."""
    # The handler is cheap to make, so each request reads the settings again.
    handler = create_admin_api(
        store=conf.store(),
        environments=conf.environments(),
        authenticate=_authenticate,
        role_for=conf.setting("role_for"),
        actor_for=lambda request, user: conf.actor(request.native, user),
        groups=conf.setting("groups"),
        audience=conf.setting("audience"),
        approvals=DjangoApprovalStore(),
        cron_secret=conf.setting("cron_secret"),
        references=conf.setting("references"),
    )
    response = handler(
        Request(
            method=request.method or "GET",
            path=path,
            query={key: values[0] for key, values in request.GET.lists()},
            headers={key.lower(): value for key, value in request.headers.items()},
            body=request.body,
            native=request,
        )
    )
    out: HttpResponseBase
    if isinstance(response.body, bytes):
        out = HttpResponse(response.body, status=response.status)
    else:
        out = StreamingHttpResponse(response.body, status=response.status)
    for name, value in response.headers.items():
        out[name] = value
    return out


# `scripts/bundle-dashboard.sh` copies the dashboard build here before the wheel is built.
BUNDLED_DASHBOARD = Path(__file__).parent / "dashboard"


def dashboard(request: HttpRequest, path: str = "") -> HttpResponseBase:
    """Serves the built dashboard from the ``dashboard_dir`` setting.

    shortcut: Django's static ``serve`` view is slow. If many users open the dashboard, serve
    ``dashboard_dir`` from the web server or WhiteNoise.
    """
    bundled = BUNDLED_DASHBOARD if BUNDLED_DASHBOARD.is_dir() else None
    root = conf.setting("dashboard_dir") or bundled
    if not root:
        raise Http404("The dashboard_dir setting is not set")
    return serve(request, path or "index.html", document_root=str(root))
