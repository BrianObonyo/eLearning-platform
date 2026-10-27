from hashlib import sha256


def student_profile_photo_path(student):
    if not student.profile_photo:
        return None

    version = sha256(student.profile_photo.name.encode()).hexdigest()[:12]
    return f"/auth/students/{student.pk}/profile-photo/?v={version}"
