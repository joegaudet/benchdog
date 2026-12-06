"""Serves the authz host contract app on a free port, for ``test-apps/django/authz.test.ts``.

The process prints its port on the first line of its output.
"""

import socket

import uvicorn
from contract_app import make_app

if __name__ == "__main__":
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    # Listen before the port goes out: the backlog keeps the first requests until uvicorn runs.
    sock.listen(128)
    print(sock.getsockname()[1], flush=True)
    config = uvicorn.Config(make_app(), log_level="warning")
    uvicorn.Server(config).run(sockets=[sock])
