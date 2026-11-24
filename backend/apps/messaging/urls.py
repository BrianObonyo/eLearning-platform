from django.urls import path

from .views import (
    ConversationListCreateView,
    ConversationMessagesView,
    ConversationReportCreateView,
    ConversationReportQueueView,
    ConversationTypingView,
    MessageAttachmentDownloadView,
    ParticipantProfilePhotoView,
    PresenceHeartbeatView,
    PresenceView,
    RecipientSearchView,
)

urlpatterns = [
    path("presence/", PresenceHeartbeatView.as_view(), name="messaging-presence-heartbeat"),
    path("recipients/", RecipientSearchView.as_view(), name="messaging-recipients"),
    path("conversations/", ConversationListCreateView.as_view(), name="messaging-conversations"),
    path("conversations/<int:conversation_id>/", ConversationMessagesView.as_view(), name="messaging-messages"),
    path("conversations/<int:conversation_id>/typing/", ConversationTypingView.as_view(), name="messaging-typing"),
    path("conversations/<int:conversation_id>/presence/", PresenceView.as_view(), name="messaging-presence"),
    path("conversations/<int:conversation_id>/participants/<int:user_id>/profile-photo/", ParticipantProfilePhotoView.as_view(), name="messaging-profile-photo"),
    path("conversations/<int:conversation_id>/reports/", ConversationReportCreateView.as_view(), name="messaging-report"),
    path("reports/", ConversationReportQueueView.as_view(), name="messaging-report-queue"),
    path("reports/<int:report_id>/", ConversationReportQueueView.as_view(), name="messaging-report-update"),
    path("attachments/<int:message_id>/download/", MessageAttachmentDownloadView.as_view(), name="messaging-attachment"),
]
