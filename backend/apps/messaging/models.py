import uuid

from django.conf import settings
from django.core.validators import FileExtensionValidator
from django.db import models
from django.db.models import Q


def message_upload_path(instance, filename):
    return f"messages/{instance.conversation_id}/{uuid.uuid4().hex}.pdf"


class Conversation(models.Model):
    participant_low = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="message_conversations_low",
    )
    participant_high = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="message_conversations_high",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-pk"]
        constraints = [
            models.UniqueConstraint(
                fields=("participant_low", "participant_high"),
                name="messaging_unique_participant_pair",
            ),
            models.CheckConstraint(
                condition=Q(participant_low__lt=models.F("participant_high")),
                name="messaging_ordered_participants",
            ),
        ]

    def contains_user(self, user):
        return user.pk in (self.participant_low_id, self.participant_high_id)

    def other_participant(self, user):
        if self.participant_low_id == user.pk:
            return self.participant_high
        if self.participant_high_id == user.pk:
            return self.participant_low
        return None


class Presence(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="messaging_presence",
    )
    last_active_at = models.DateTimeField()
    typing_conversation = models.ForeignKey(
        Conversation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="typing_participants",
    )
    typing_updated_at = models.DateTimeField(null=True, blank=True)


class Message(models.Model):
    conversation = models.ForeignKey(
        Conversation,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="sent_messages",
    )
    content = models.TextField(max_length=5000, blank=True)
    attachment = models.FileField(
        upload_to=message_upload_path,
        blank=True,
        validators=[FileExtensionValidator(allowed_extensions=["pdf"])],
    )
    attachment_name = models.CharField(max_length=255, blank=True)
    resource_url = models.URLField(max_length=2000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        indexes = [
            models.Index(fields=("conversation", "-created_at", "-id")),
        ]


class ConversationReport(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        IN_REVIEW = "in_review", "In review"
        RESOLVED = "resolved", "Resolved"

    conversation = models.ForeignKey(
        Conversation,
        on_delete=models.CASCADE,
        related_name="reports",
    )
    reported_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="message_reports",
    )
    reason = models.CharField(max_length=2000)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.OPEN,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name="reviewed_message_reports",
        null=True,
        blank=True,
    )

    class Meta:
        ordering = ["-created_at", "-pk"]


class ConversationAccessAudit(models.Model):
    conversation = models.ForeignKey(
        Conversation,
        on_delete=models.CASCADE,
        related_name="admin_access_events",
    )
    administrator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name="message_access_events",
        null=True,
    )
    accessed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-accessed_at", "-pk"]
