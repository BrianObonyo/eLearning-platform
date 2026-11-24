import os
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Create a local Ed25519 key pair for signing demo certificates."

    def handle(self, *args, **options):
        private_path = Path(settings.CERTIFICATE_SIGNING_PRIVATE_KEY_PATH)
        public_path = Path(settings.CERTIFICATE_SIGNING_PUBLIC_KEY_PATH)
        if private_path.exists() or public_path.exists():
            raise CommandError(
                "A certificate signing key already exists. Refusing to overwrite it "
                "because replacing a key makes existing signatures unverifiable."
            )

        private_path.parent.mkdir(parents=True, exist_ok=True)
        public_path.parent.mkdir(parents=True, exist_ok=True)
        if os.name == "posix":
            try:
                private_path.parent.chmod(0o700)
            except OSError as error:
                raise CommandError(
                    f"Unable to restrict access to the private key directory: {error}"
                ) from error

        private_key = Ed25519PrivateKey.generate()
        private_pem = private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            # A local demo avoids a vault and passphrase prompts; the private
            # key is protected by the user's home-directory permissions.
            encryption_algorithm=serialization.NoEncryption(),
        )
        public_pem = private_key.public_key().public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )

        private_created = False
        try:
            self._write_new_file(private_path, private_pem, 0o600)
            private_created = True
            self._write_new_file(public_path, public_pem, 0o644)
        except OSError as error:
            if private_created:
                try:
                    private_path.unlink()
                except OSError as cleanup_error:
                    raise CommandError(
                        f"Unable to create the public key ({error}); private-key cleanup "
                        f"also failed ({cleanup_error}). Inspect {private_path}."
                    ) from cleanup_error
            raise CommandError(f"Unable to create certificate signing keys: {error}") from error

        self.stdout.write(self.style.SUCCESS("Local certificate signing keys created."))
        self.stdout.write(f"Private key: {private_path}")
        self.stdout.write(f"Public key: {public_path}")
        self.stdout.write(
            "Keep the private key local and out of Git. Do not regenerate it after "
            "issuing certificates."
        )

    @staticmethod
    def _write_new_file(path, content, mode):
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
        with os.fdopen(descriptor, "wb") as key_file:
            key_file.write(content)
