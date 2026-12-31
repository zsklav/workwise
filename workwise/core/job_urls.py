"""Canonical job identifiers shared by explicit capture and email suggestions."""
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import HttpUrl, TypeAdapter

HTTP_URL = TypeAdapter(HttpUrl)


def canonical_url(value: str) -> str:
    """Drop tracking data without fetching the URL or accepting credentials."""
    try:
        if "\\" in value:
            raise ValueError
        value = str(HTTP_URL.validate_python(value))
        url = urlsplit(value.strip())
        if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.password or "\\" in value:
            raise ValueError
        port = url.port
        host = url.hostname.lower()
        netloc = f"[{host}]" if ":" in host else host
        if port and (url.scheme, port) not in {("http", 80), ("https", 443)}:
            netloc += f":{port}"
        path = url.path.rstrip("/") or "/"
        if host in {"jobs.lever.co", "jobs.eu.lever.co"} and path.endswith("/apply"):
            path = path[:-6]
        pairs = [(k, v) for k, v in parse_qsl(url.query) if k.lower() in {"gh_jid", "jobid", "job_id", "id"}]
        if host == "greenhouse.io" or host.endswith(".greenhouse.io"):
            pairs.extend((k, v) for k, v in parse_qsl(url.query) if k in {"for", "token"})
        result = urlunsplit((url.scheme.lower(), netloc, path, urlencode(sorted(pairs)), ""))
        if len(result) > 2048:
            raise ValueError
        return result
    except (ValueError, TypeError):
        raise ValueError("Use a valid http(s) job URL without embedded credentials") from None
