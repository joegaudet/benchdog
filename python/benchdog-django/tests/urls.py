from django.urls import include, path

urlpatterns = [path("benchdog/", include("benchdog_django.urls"))]
