"""
gauth.py — one Google OAuth token shared by Gmail + Sheets.

Both notifier.py (gmail.send) and sheets_store.py (spreadsheets) authenticate
through here so they share a SINGLE token.json covering the UNION of scopes.
If they requested scopes separately, the second consent would overwrite the
token and silently drop the other's scope — this avoids that.

token.json lives beside the OAuth client file pointed to by
GMAIL_CREDENTIALS_JSON (a Desktop-app credentials.json from Google Cloud).
First run opens a browser for consent; afterwards the refresh token is reused.
"""

from __future__ import annotations

import logging
import os

log = logging.getLogger("yad2.gauth")

GMAIL_SEND = "https://www.googleapis.com/auth/gmail.send"
SHEETS = "https://www.googleapis.com/auth/spreadsheets"
# The union every Google call in this project may need. Keep both even if a
# given run only uses one, so the saved token always covers everything.
SCOPES = [GMAIL_SEND, SHEETS]


def _token_path(creds_path: str) -> str:
    return os.path.join(os.path.dirname(creds_path), "token.json")


def get_credentials():
    """Return valid OAuth credentials (refreshing / consenting as needed), or
    None if no client credentials file is configured."""
    creds_path = os.environ.get("GMAIL_CREDENTIALS_JSON")
    if not creds_path or not os.path.exists(creds_path):
        log.warning("GMAIL_CREDENTIALS_JSON missing — Google APIs disabled")
        return None
    try:
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials
        from google_auth_oauthlib.flow import InstalledAppFlow

        token_path = _token_path(creds_path)
        creds = None
        if os.path.exists(token_path):
            creds = Credentials.from_authorized_user_file(token_path, SCOPES)
        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(Request())
            else:
                flow = InstalledAppFlow.from_client_secrets_file(creds_path, SCOPES)
                creds = flow.run_local_server(port=0)
            with open(token_path, "w", encoding="utf-8") as f:
                f.write(creds.to_json())
        return creds
    except Exception as e:  # noqa: BLE001
        log.warning("google auth failed: %s", e)
        return None


def get_service(api: str, version: str):
    """Build a Google API client (e.g. ('gmail','v1') or ('sheets','v4')), or
    None if auth is unavailable."""
    creds = get_credentials()
    if not creds:
        return None
    try:
        from googleapiclient.discovery import build
        return build(api, version, credentials=creds, cache_discovery=False)
    except Exception as e:  # noqa: BLE001
        log.warning("could not build %s/%s service: %s", api, version, e)
        return None
