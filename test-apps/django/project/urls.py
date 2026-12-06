from django.urls import include, path

urlpatterns = [
    path("benchdog/", include("benchdog_django.urls")),
    # The authz host contract (A11), for the Django views and the Django REST framework views.
    path("authz/", include("project.authz")),
]
