"""Directory adapters: user management through the management API of the IdP (decision 12).

Each adapter has the ``DirectoryAdapter`` interface: ``list``, ``get``, ``invite``, ``block``,
``unblock``, ``remove`` and ``set_idp_roles``. The Auth0, Clerk, WorkOS and Supabase adapters use
the HTTP API with the standard library. The Firebase adapter takes the ``auth`` of
firebase_admin. ``directory_sync_webhook`` takes the WorkOS Directory Sync events and changes
the grant store. It needs the ``workos`` extra.
"""

from ..types import DirectoryAdapter, DirectoryPage, DirectoryUser, InviteResult
from ._http import DirectoryError, HttpRequest, HttpResponse, Transport, urllib_transport
from .auth0 import Auth0Directory, auth0_directory
from .clerk import ClerkDirectory, clerk_directory
from .firebase import (
    FirebaseAuth,
    FirebaseDirectory,
    FirebaseUserPage,
    FirebaseUserRecord,
    firebase_directory,
)
from .supabase import SupabaseDirectory, supabase_directory
from .workos import (
    SIGNATURE_HEADER,
    DirectorySyncUser,
    DirectorySyncWebhook,
    WorkosDirectory,
    WorkosWebhookClient,
    directory_sync_webhook,
    workos_directory,
)

__all__ = [
    "SIGNATURE_HEADER",
    "Auth0Directory",
    "ClerkDirectory",
    "DirectoryAdapter",
    "DirectoryError",
    "DirectoryPage",
    "DirectorySyncUser",
    "DirectorySyncWebhook",
    "DirectoryUser",
    "FirebaseAuth",
    "FirebaseDirectory",
    "FirebaseUserPage",
    "FirebaseUserRecord",
    "HttpRequest",
    "HttpResponse",
    "InviteResult",
    "SupabaseDirectory",
    "Transport",
    "WorkosDirectory",
    "WorkosWebhookClient",
    "auth0_directory",
    "clerk_directory",
    "directory_sync_webhook",
    "firebase_directory",
    "supabase_directory",
    "urllib_transport",
    "workos_directory",
]
