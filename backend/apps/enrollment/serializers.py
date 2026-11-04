from rest_framework import serializers

from apps.courses.serializers import CourseSerializer
from apps.accounts.access import ADMIN, INSTRUCTOR, role_of
from apps.accounts.photos import student_profile_photo_path
from .models import Enrollment


class EnrollmentSerializer(serializers.ModelSerializer):
    course_detail = CourseSerializer(source="course", read_only=True)
    student_name = serializers.CharField(source="student.get_full_name", read_only=True)
    student_email = serializers.CharField(source="student.email", read_only=True)
    student_profile_photo = serializers.SerializerMethodField()

    def get_student_profile_photo(self, enrollment):
        request = self.context.get("request")
        if request and role_of(request.user) in (ADMIN, INSTRUCTOR):
            return student_profile_photo_path(enrollment.student)
        return None

    class Meta:
        model = Enrollment
        fields = [
            "id", "student", "student_name", "student_email", "student_profile_photo", "course",
            "course_detail", "learning_mode", "is_active", "enrolled_at",
        ]
        read_only_fields = [
            "student", "student_name", "student_email", "course_detail",
            "is_active", "enrolled_at",
        ]
