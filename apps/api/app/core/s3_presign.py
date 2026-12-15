import hashlib
import hmac
from datetime import UTC, datetime
from urllib.parse import quote, urlencode, urlparse


def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _signing_key(secret_key: str, date_stamp: str, region: str, service: str) -> bytes:
    k_date = _sign(f"AWS4{secret_key}".encode(), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    return _sign(k_service, "aws4_request")


def generate_presigned_put_url(
    *,
    endpoint_url: str,
    access_key: str,
    secret_key: str,
    region: str,
    bucket: str,
    object_key: str,
    content_type: str,
    expires_seconds: int = 300,
) -> tuple[str, str]:
    """Generate an AWS SigV4 presigned PUT URL compatible with MinIO and Cloudflare R2.

    Returns (upload_url, public_url).
    """
    parsed = urlparse(endpoint_url.rstrip("/"))
    scheme = parsed.scheme or "http"
    host = parsed.netloc
    clean_key = object_key.lstrip("/")
    canonical_uri = f"/{bucket}/{quote(clean_key, safe='/')}"

    now = datetime.now(UTC)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    credential_scope = f"{date_stamp}/{region}/s3/aws4_request"

    query_params: dict[str, str] = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{access_key}/{credential_scope}",
        "X-Amz-Date": amz_date,
        "X-Amz-Expires": str(expires_seconds),
        "X-Amz-SignedHeaders": "content-type;host",
    }
    canonical_querystring = urlencode(sorted(query_params.items()), quote_via=quote)
    canonical_headers = f"content-type:{content_type}\nhost:{host}\n"
    signed_headers = "content-type;host"
    canonical_request = "\n".join(
        [
            "PUT",
            canonical_uri,
            canonical_querystring,
            canonical_headers,
            signed_headers,
            "UNSIGNED-PAYLOAD",
        ]
    )

    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    key = _signing_key(secret_key, date_stamp, region, "s3")
    signature = hmac.new(key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    base = f"{scheme}://{host}{canonical_uri}"
    upload_url = f"{base}?{canonical_querystring}&X-Amz-Signature={signature}"
    public_url = base
    return upload_url, public_url
