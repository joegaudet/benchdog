"""Include these at the mount point of Benchdog::

    path("benchdog/", include("benchdog_django.urls"))

The admin API is at ``benchdog/api/``, and the dashboard is at ``benchdog/``. The dashboard
calls the API at ``api/`` next to its page.
"""

from django.urls import re_path

from . import views

app_name = "benchdog"
urlpatterns = [
    re_path(r"^api(?P<path>/.*)?$", views.api, name="api"),
    re_path(r"^(?P<path>.*)$", views.dashboard, name="dashboard"),
]
