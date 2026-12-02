from django.apps import AppConfig


class BenchdogConfig(AppConfig):
    name = "benchdog_django"
    label = "benchdog"
    verbose_name = "Benchdog"
    default_auto_field = "django.db.models.BigAutoField"
