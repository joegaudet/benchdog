"""``flag_enabled`` for Jinja templates. Install ``benchdog-fastapi[jinja]``.

```python
templates = Jinja2Templates(directory="templates")
templates.env.globals["flag_enabled"] = flag_enabled
```

```jinja
{% if flag_enabled("new-checkout") %}...{% endif %}
```
"""

from jinja2 import pass_context
from jinja2.runtime import Context

from .flags import Flags

__all__ = ["flag_enabled"]


@pass_context
def flag_enabled(context: Context, key: str) -> bool:
    """Is a boolean flag on for the actor of the request? It needs ``request`` in the context
    (``TemplateResponse`` puts it there) and the dependency ``benchdog.flags`` on the route."""
    flags = getattr(context["request"].state, "benchdog", None)
    if not isinstance(flags, Flags):
        raise RuntimeError("Benchdog: add Depends(benchdog.flags) to the route of the template.")
    return flags.enabled(key)
