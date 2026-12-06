"""Serves the authz host contract app on a free port, for ``test-apps/django/authz.test.ts``.

The process prints its port on the first line of its output.
"""

import logging

from contract_app import make_app
from werkzeug.serving import make_server

if __name__ == "__main__":
    # The server logs each request. The contract makes many of them.
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    server = make_server("127.0.0.1", 0, make_app(), threaded=True)
    print(server.server_port, flush=True)
    server.serve_forever()
