from datetime import timedelta
from tempfile import TemporaryDirectory

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.testing import World
from apps.engagement.models import Notification

from .models import Conversation, ConversationAccessAudit, Message


class MessagingApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.world = World()
        self.client = APIClient()

    def authenticate(self, user):
        self.client.force_authenticate(user)

    def create_conversation(self, first, second):
        low_id, high_id = sorted((first.pk, second.pk))
        return Conversation.objects.create(
            participant_low_id=low_id,
            participant_high_id=high_id,
        )

    def test_all_roles_can_start_a_direct_conversation(self):
        self.authenticate(self.world.student_1)

        response = self.client.post(
            "/api/messages/conversations/",
            {"recipient": self.world.admin.pk},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Conversation.objects.count(), 1)
        self.assertEqual(response.data["participant"]["role"], "admin")

    def test_message_is_private_and_opening_conversation_marks_it_read(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        self.authenticate(self.world.student_1)
        sent = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/",
            {"content": "Please review the attached lesson."},
            format="json",
        )
        self.assertEqual(sent.status_code, 201, sent.data)
        self.assertFalse(sent.data["read"])
        self.assertIsNone(sent.data["sender_profile_photo_url"])
        notification = Notification.objects.get(
            recipient=self.world.instructor_a,
            kind="private_message",
        )
        self.assertEqual(notification.title, "New message from stud_1")
        self.assertEqual(notification.message, "You have a new private message.")
        self.assertEqual(
            notification.url,
            f"/dashboard/messages?conversation={conversation.pk}",
        )
        self.assertNotIn("Please review", notification.message)

        self.authenticate(self.world.student_2)
        denied = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/"
        )
        self.assertEqual(denied.status_code, 404)

        self.authenticate(self.world.instructor_a)
        received = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/"
        )
        self.assertEqual(received.status_code, 200, received.data)
        self.assertIsNone(received.data["results"][0]["sender_profile_photo_url"])
        self.assertIsNone(received.data["participant"]["profile_photo_url"])
        self.authenticate(self.world.student_1)
        refreshed = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/"
        )
        self.assertTrue(refreshed.data["results"][0]["read"])

    def test_reported_conversation_is_admin_accessible_and_access_is_audited(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        self.authenticate(self.world.student_1)
        sent = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/",
            {"content": "Conversation content"},
            format="json",
        )
        self.assertEqual(sent.status_code, 201, sent.data)

        self.authenticate(self.world.admin)
        denied = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/"
        )
        self.assertEqual(denied.status_code, 404)

        self.authenticate(self.world.instructor_a)
        reported = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/reports/",
            {"reason": "This conversation needs moderator review."},
            format="json",
        )
        self.assertEqual(reported.status_code, 201, reported.data)

        self.authenticate(self.world.admin)
        allowed = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/"
        )
        self.assertEqual(allowed.status_code, 200, allowed.data)
        self.assertEqual(ConversationAccessAudit.objects.count(), 1)
        self.assertEqual(
            ConversationAccessAudit.objects.get().administrator_id,
            self.world.admin.pk,
        )
        self.client.patch(
            f"/api/messages/reports/{reported.data['id']}/",
            {"status": "resolved"},
            format="json",
        )
        self.assertEqual(
            self.client.get(
                f"/api/messages/conversations/{conversation.pk}/"
            ).status_code,
            404,
        )

    def test_pdf_attachment_is_downloaded_only_by_conversation_participants(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        self.authenticate(self.world.student_1)
        upload = SimpleUploadedFile(
            "lesson.pdf",
            b"%PDF-1.7\nprivate lesson resource",
            content_type="application/pdf",
        )
        sent = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/",
            {"attachment": upload},
            format="multipart",
        )
        self.assertEqual(sent.status_code, 201, sent.data)
        self.assertEqual(sent.data["attachment_name"], "lesson.pdf")

        message = Message.objects.get(pk=sent.data["id"])
        self.authenticate(self.world.instructor_a)
        download = self.client.get(
            f"/api/messages/attachments/{message.pk}/download/"
        )
        self.assertEqual(download.status_code, 200)
        self.assertIn("attachment", download["Content-Disposition"])
        self.assertEqual(download["X-Content-Type-Options"], "nosniff")
        self.assertEqual(b"".join(download.streaming_content), b"%PDF-1.7\nprivate lesson resource")

        self.authenticate(self.world.student_2)
        self.assertEqual(
            self.client.get(
                f"/api/messages/attachments/{message.pk}/download/"
            ).status_code,
            404,
        )

    def test_invalid_pdf_and_non_https_resource_links_are_rejected(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        self.authenticate(self.world.student_1)
        invalid_pdf = SimpleUploadedFile(
            "notes.pdf",
            b"not a PDF",
            content_type="application/pdf",
        )
        response = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/",
            {"attachment": invalid_pdf},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

        unsafe_link = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/",
            {"resource_url": "javascript:alert(1)"},
            format="json",
        )
        self.assertEqual(unsafe_link.status_code, 400)

    def test_online_status_is_visible_only_to_conversation_participants(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        self.authenticate(self.world.student_1)
        heartbeat = self.client.post("/api/messages/presence/")
        self.assertEqual(heartbeat.status_code, 204)

        self.authenticate(self.world.instructor_a)
        presence = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/presence/"
        )
        self.assertEqual(presence.status_code, 200)
        self.assertTrue(presence.data["online"])

        self.authenticate(self.world.student_2)
        self.assertEqual(
            self.client.get(
                f"/api/messages/conversations/{conversation.pk}/presence/"
            ).status_code,
            404,
        )

    def test_typing_status_is_private_expires_and_can_be_cleared(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        self.authenticate(self.world.student_1)
        started = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/typing/",
            {"typing": True},
            format="json",
        )
        self.assertEqual(started.status_code, 200, started.data)
        self.client.post("/api/messages/presence/")

        self.authenticate(self.world.instructor_a)
        typing = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/typing/"
        )
        self.assertEqual(typing.data, {"typing": True})

        self.authenticate(self.world.student_2)
        self.assertEqual(
            self.client.get(
                f"/api/messages/conversations/{conversation.pk}/typing/"
            ).status_code,
            404,
        )

        self.authenticate(self.world.student_1)
        stopped = self.client.post(
            f"/api/messages/conversations/{conversation.pk}/typing/",
            {"typing": False},
            format="json",
        )
        self.assertEqual(stopped.data, {"typing": False})

        self.authenticate(self.world.instructor_a)
        self.assertEqual(
            self.client.get(
                f"/api/messages/conversations/{conversation.pk}/typing/"
            ).data,
            {"typing": False},
        )

    def test_stale_typing_status_expires(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        self.authenticate(self.world.student_1)
        self.client.post(
            f"/api/messages/conversations/{conversation.pk}/typing/",
            {"typing": True},
            format="json",
        )
        presence = self.world.student_1.messaging_presence
        presence.typing_updated_at -= timedelta(seconds=7)
        presence.save(update_fields=("typing_updated_at",))

        self.authenticate(self.world.instructor_a)
        response = self.client.get(
            f"/api/messages/conversations/{conversation.pk}/typing/"
        )
        self.assertEqual(response.data, {"typing": False})

    def test_recipient_search_does_not_expose_email_addresses(self):
        self.authenticate(self.world.student_1)

        response = self.client.get("/api/messages/recipients/?search=inst")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["results"])
        self.assertNotIn("email", response.data["results"][0])

    def test_profile_photos_are_available_only_to_conversation_participants(self):
        conversation = self.create_conversation(
            self.world.student_1,
            self.world.instructor_a,
        )
        with TemporaryDirectory() as media_directory:
            with override_settings(MEDIA_ROOT=media_directory):
                self.world.student_1.profile_photo.save(
                    "profile.jpg",
                    SimpleUploadedFile(
                        "profile.jpg",
                        b"private profile photo",
                        content_type="image/jpeg",
                    ),
                )
                self.authenticate(self.world.student_1)
                sent = self.client.post(
                    f"/api/messages/conversations/{conversation.pk}/",
                    {"content": "Photo-enabled message."},
                    format="json",
                )
                self.assertEqual(sent.status_code, 201, sent.data)
                self.assertEqual(
                    sent.data["sender_profile_photo_url"],
                    f"/messages/conversations/{conversation.pk}/participants/"
                    f"{self.world.student_1.pk}/profile-photo/",
                )
                photo_url = (
                    f"/api/messages/conversations/{conversation.pk}/participants/"
                    f"{self.world.student_1.pk}/profile-photo/"
                )
                self.authenticate(self.world.instructor_a)
                response = self.client.get(photo_url)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response["Cache-Control"], "private, no-store")
                self.assertEqual(
                    b"".join(response.streaming_content),
                    b"private profile photo",
                )

                self.authenticate(self.world.student_2)
                self.assertEqual(self.client.get(photo_url).status_code, 404)
