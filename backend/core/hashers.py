from django.contrib.auth.hashers import Argon2PasswordHasher


class ParmsArgon2idPasswordHasher(Argon2PasswordHasher):
    """
    Argon2id password hasher tuned to OWASP minimum recommendations
    (>= 19 MiB memory, 2 iterations, parallelism 1) so small containers
    do not OOM under concurrent logins.
    """

    time_cost = 2
    memory_cost = 19456  # 19 MiB (in KiB)
    parallelism = 1
