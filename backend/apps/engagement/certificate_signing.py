import base64
import hashlib
import json
import os
import stat
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone


def _key_id(public_key):
    raw_key = public_key.public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    return hashlib.sha256(raw_key).hexdigest()[:32]


def _read_private_key():
    path = Path(settings.CERTIFICATE_SIGNING_PRIVATE_KEY_PATH)
    try:
        with path.open("rb") as key_file:
            if os.name == "posix" and os.fstat(key_file.fileno()).st_mode & (
                stat.S_IRWXG | stat.S_IRWXO
            ):
                raise ImproperlyConfigured(
                    "Certificate signing private key permissions must be restricted "
                    "to the application user."
                )
            key = serialization.load_pem_private_key(key_file.read(), password=None)
    except (OSError, TypeError, ValueError) as error:
        raise ImproperlyConfigured(
            "Certificate signing private key is unavailable or invalid. "
            "Run `python manage.py generate_certificate_signing_keys` for a local demo."
        ) from error
    if not isinstance(key, Ed25519PrivateKey):
        raise ImproperlyConfigured("Certificate signing key must be an Ed25519 private key.")
    return key


def _read_public_key():
    path = Path(settings.CERTIFICATE_SIGNING_PUBLIC_KEY_PATH)
    try:
        key = serialization.load_pem_public_key(path.read_bytes())
    except (OSError, TypeError, ValueError) as error:
        raise ImproperlyConfigured(
            "Certificate verification public key is unavailable or invalid."
        ) from error
    if not isinstance(key, Ed25519PublicKey):
        raise ImproperlyConfigured("Certificate verification key must be an Ed25519 public key.")
    return key


def _canonical_json(payload):
    return json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")


def sign_certificate(certificate):
    private_key = _read_private_key()
    public_key = _read_public_key()
    private_public_key = private_key.public_key()
    if private_public_key.public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    ) != public_key.public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    ):
        raise ImproperlyConfigured(
            "Certificate signing private and public keys do not match."
        )

    key_id = _key_id(public_key)
    payload = {
        "version": 1,
        "key_id": key_id,
        "certificate_number": str(certificate.certificate_number),
        "student_id": certificate.student_id,
        "student_name": (
            certificate.student.get_full_name() or certificate.student.username
        ),
        "course_id": certificate.course_id,
        "course_title": certificate.course.title,
        "completed_at": certificate.completed_at.isoformat(),
        "completed_on": timezone.localtime(certificate.completed_at).date().isoformat(),
        "issued_at": certificate.issued_at.isoformat(),
    }
    signature = private_key.sign(_canonical_json(payload))
    certificate.signed_payload = payload
    certificate.signature = base64.b64encode(signature).decode("ascii")
    certificate.signing_key_id = key_id
    certificate.save(
        update_fields=("signed_payload", "signature", "signing_key_id")
    )


def verify_certificate_signature(certificate):
    if not certificate.signed_payload and not certificate.signature and not certificate.signing_key_id:
        return None

    payload = certificate.signed_payload
    if not isinstance(payload, dict) or not certificate.signature or not certificate.signing_key_id:
        return False
    if (
        payload.get("version") != 1
        or payload.get("key_id") != certificate.signing_key_id
        or payload.get("certificate_number") != str(certificate.certificate_number)
        or payload.get("student_id") != certificate.student_id
        or payload.get("course_id") != certificate.course_id
        or payload.get("completed_at") != certificate.completed_at.isoformat()
        or payload.get("issued_at") != certificate.issued_at.isoformat()
    ):
        return False

    public_key = _read_public_key()
    if _key_id(public_key) != certificate.signing_key_id:
        return False

    try:
        signature = base64.b64decode(certificate.signature, validate=True)
        public_key.verify(signature, _canonical_json(payload))
    except (InvalidSignature, ValueError):
        return False
    return True
