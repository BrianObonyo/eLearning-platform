import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CheckCheck, FileText, Link2, LoaderCircle, MessageCircle, Plus, Search, Send, ShieldAlert, Sparkles, UsersRound, X } from 'lucide-react'
import { Helmet } from 'react-helmet-async'
import { useSearchParams } from 'react-router-dom'
import DashboardLayout from '../components/DashboardLayout.jsx'
import ProfilePhoto from '../components/ProfilePhoto.jsx'
import { api } from '../lib/api.js'
import { useAuth } from '../context/useAuth.js'

const CONVERSATION_POLL_INTERVAL_MS = 5000
const MESSAGE_POLL_INTERVAL_MS = 1500
const TYPING_POLL_INTERVAL_MS = 1500

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'
}

function shortTime(value) {
  if (!value) return ''
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function presenceLabel(participant) {
  if (participant?.online) return 'Online'
  if (!participant?.last_active_at) return 'Offline'
  return `Last active ${new Date(participant.last_active_at).toLocaleString()}`
}

function safeLink(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

function mergeMessages(current, incoming) {
  const combined = new Map(current.map((message) => [message.id, message]))
  incoming.forEach((message) => {
    combined.set(message.id, { ...combined.get(message.id), ...message })
  })
  return [...combined.values()].sort((left, right) => (
    new Date(left.created_at) - new Date(right.created_at) || left.id - right.id
  ))
}

export default function Messages() {
  const { auth } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedConversationId = searchParams.get('conversation')
  const [conversations, setConversations] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [selectedLabel, setSelectedLabel] = useState('')
  const [messages, setMessages] = useState([])
  const [typingStatus, setTypingStatus] = useState({ conversationId: null, typing: false })
  const [hasMore, setHasMore] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [draftsByConversation, setDraftsByConversation] = useState({})
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [presenceError, setPresenceError] = useState('')
  const [search, setSearch] = useState('')
  const [recipients, setRecipients] = useState([])
  const [searchError, setSearchError] = useState('')
  const [busyRecipient, setBusyRecipient] = useState(null)
  const [showReportForm, setShowReportForm] = useState(false)
  const [reportReason, setReportReason] = useState('')
  const [reporting, setReporting] = useState(false)
  const [reports, setReports] = useState([])
  const [selectedReportId, setSelectedReportId] = useState(null)
  const [isAdminView, setIsAdminView] = useState(false)
  const [messageReload, setMessageReload] = useState(0)
  const endOfMessagesRef = useRef(null)
  const messagesScrollRef = useRef(null)
  const messageInputRef = useRef(null)
  const attachmentInputRef = useRef(null)
  const recipientSearchRef = useRef(null)
  const selectedIdRef = useRef(selectedId)
  const draftsByConversationRef = useRef(draftsByConversation)
  const pendingScrollAdjustmentRef = useRef(null)
  const isAtBottomRef = useRef(true)
  const handledDeepLinkRef = useRef(null)
  const typingIdleTimerRef = useRef(null)
  const typingRefreshTimerRef = useRef(null)
  const typingActiveRef = useRef(false)
  const typingConversationRef = useRef(null)

  const activeDraft = selectedId ? draftsByConversation[selectedId] : null
  const messageText = activeDraft?.messageText || ''
  const resourceUrl = activeDraft?.resourceUrl || ''
  const attachment = activeDraft?.attachment || null

  function selectConversationId(conversationId) {
    selectedIdRef.current = conversationId
    setSelectedId(conversationId)
  }

  function clearMessages() {
    setMessages([])
    pendingScrollAdjustmentRef.current = null
    isAtBottomRef.current = true
  }

  function updateDraft(field, value, conversationId = selectedId) {
    if (!conversationId) return
    const currentDrafts = draftsByConversationRef.current
    const nextDrafts = {
      ...currentDrafts,
      [conversationId]: {
        ...currentDrafts[conversationId],
        [field]: value,
      },
    }
    draftsByConversationRef.current = nextDrafts
    setDraftsByConversation(nextDrafts)
  }

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])
  const isAdmin = auth?.role === 'admin'
  const otherTyping = !isAdminView
    && typingStatus.conversationId === selectedId
    && typingStatus.typing

  function sendTypingStatus(conversationId, typing) {
    api.post(`/messages/conversations/${conversationId}/typing/`, { typing }).catch((requestError) => {
      if (selectedId === conversationId) {
        setPresenceError(requestError.message || 'Typing status could not be updated.')
      }
    })
  }

  function stopTyping(conversationId) {
    window.clearTimeout(typingIdleTimerRef.current)
    window.clearTimeout(typingRefreshTimerRef.current)
    if (!typingActiveRef.current || typingConversationRef.current !== conversationId) return
    typingActiveRef.current = false
    typingConversationRef.current = null
    sendTypingStatus(conversationId, false)
  }

  function refreshTypingStatus(conversationId) {
    if (!typingActiveRef.current || typingConversationRef.current !== conversationId) return
    sendTypingStatus(conversationId, true)
    typingRefreshTimerRef.current = window.setTimeout(() => refreshTypingStatus(conversationId), 3000)
  }

  function updateMessageText(value) {
    updateDraft('messageText', value)
    if (!canSend || !selectedId) return
    if (!value.trim()) {
      stopTyping(selectedId)
      return
    }

    if (!typingActiveRef.current || typingConversationRef.current !== selectedId) {
      typingActiveRef.current = true
      typingConversationRef.current = selectedId
      sendTypingStatus(selectedId, true)
      typingRefreshTimerRef.current = window.setTimeout(() => refreshTypingStatus(selectedId), 3000)
    }

    window.clearTimeout(typingIdleTimerRef.current)
    typingIdleTimerRef.current = window.setTimeout(() => stopTyping(selectedId), 2500)
  }

  useEffect(() => () => {
    window.clearTimeout(typingIdleTimerRef.current)
    window.clearTimeout(typingRefreshTimerRef.current)
    const conversationId = typingConversationRef.current
    if (typingActiveRef.current && conversationId) {
      typingActiveRef.current = false
      typingConversationRef.current = null
      api.post(`/messages/conversations/${conversationId}/typing/`, { typing: false }).catch(() => {})
    }
  }, [selectedId, isAdminView])

  useEffect(() => {
    let cancelled = false
    async function loadConversations() {
      try {
        const data = await api.get('/messages/conversations/')
        if (!cancelled) {
          const items = data.results || []
          setConversations(items)
          if (!requestedConversationId) handledDeepLinkRef.current = null
          const requestedId = Number(requestedConversationId)
          if (
            requestedConversationId
            && handledDeepLinkRef.current !== requestedConversationId
            && Number.isSafeInteger(requestedId)
            && requestedId > 0
          ) {
            const requestedConversation = items.find((item) => item.id === requestedId)
            if (requestedConversation) {
              handledDeepLinkRef.current = requestedConversationId
              selectConversationId(requestedId)
              setSelectedLabel(requestedConversation.participant?.name || 'Conversation')
              setIsAdminView(false)
              setSelectedReportId(null)
              clearMessages()
            }
          }
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message || 'Conversations could not be loaded.')
      }
    }
    loadConversations()
    const interval = window.setInterval(loadConversations, CONVERSATION_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [requestedConversationId])

  useEffect(() => {
    if (!selectedId) return undefined
    let cancelled = false
    async function loadMessages() {
      setLoadingMessages(true)
      try {
        const data = await api.get(`/messages/conversations/${selectedId}/`)
        if (cancelled) return
        const incoming = data.results || []
        setMessages((current) => {
          const merged = mergeMessages(current, incoming)
          const unchanged = current.length === merged.length
            && current.every((message, index) => (
              message.id === merged[index].id && message.read === merged[index].read
            ))
          return unchanged ? current : merged
        })
        setHasMore(Boolean(data.has_more))
        setError('')
        setConversations((items) => items.map((item) => (
          item.id === selectedId ? { ...item, unread_count: 0 } : item
        )))
      } catch (requestError) {
        if (!cancelled) setError(requestError.message || 'Messages could not be loaded.')
      } finally {
        if (!cancelled) setLoadingMessages(false)
      }
    }
    loadMessages()
    const interval = window.setInterval(loadMessages, MESSAGE_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [selectedId, messageReload])

  useEffect(() => {
    if (!selectedId || isAdminView) return undefined
    let cancelled = false
    async function updatePresence() {
      try {
        await api.post('/messages/presence/')
        const data = await api.get(`/messages/conversations/${selectedId}/presence/`)
        if (!cancelled) {
          setPresenceError('')
          setConversations((items) => items.map((item) => (
            item.id === selectedId ? { ...item, participant: { ...item.participant, ...data } } : item
          )))
        }
      } catch (requestError) {
        if (!cancelled) setPresenceError(requestError.message || 'Online status could not be updated.')
      }
    }
    updatePresence()
    const interval = window.setInterval(updatePresence, 30000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [selectedId, isAdminView])

  useEffect(() => {
    if (!selectedId || isAdminView) return undefined
    let cancelled = false
    async function updateTypingStatus() {
      try {
        const data = await api.get(`/messages/conversations/${selectedId}/typing/`)
        if (!cancelled) setTypingStatus({ conversationId: selectedId, typing: Boolean(data.typing) })
      } catch (requestError) {
        if (!cancelled) {
          setTypingStatus({ conversationId: selectedId, typing: false })
          setPresenceError(requestError.message || 'Typing status could not be loaded.')
        }
      }
    }
    updateTypingStatus()
    const interval = window.setInterval(updateTypingStatus, TYPING_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [selectedId, isAdminView])

  useEffect(() => {
    const query = search.trim()
    if (query.length < 2) return undefined
    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const data = await api.get(`/messages/recipients/?search=${encodeURIComponent(query)}`)
        if (!cancelled) {
          setRecipients(data.results || [])
          setSearchError('')
        }
      } catch (requestError) {
        if (!cancelled) setSearchError(requestError.message || 'People could not be searched.')
      }
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [search])

  useEffect(() => {
    if (!isAdmin) return undefined
    let cancelled = false
    async function loadReports() {
      try {
        const data = await api.get('/messages/reports/')
        if (!cancelled) setReports(data.results || [])
      } catch (requestError) {
        if (!cancelled) setError(requestError.message || 'Reported conversations could not be loaded.')
      }
    }
    loadReports()
    const interval = window.setInterval(loadReports, 30000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [isAdmin])

  useEffect(() => {
    const container = messagesScrollRef.current
    if (!container) return
    const pendingAdjustment = pendingScrollAdjustmentRef.current
    if (pendingAdjustment) {
      container.scrollTop = (
        pendingAdjustment.scrollTop
        + container.scrollHeight
        - pendingAdjustment.scrollHeight
      )
      pendingScrollAdjustmentRef.current = null
      isAtBottomRef.current = (
        container.scrollHeight - container.scrollTop - container.clientHeight < 80
      )
      return
    }
    if (isAtBottomRef.current) {
      endOfMessagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [messages])

  const selectedConversation = useMemo(
    () => conversations.find((item) => item.id === selectedId),
    [conversations, selectedId],
  )

  async function startConversation(recipient) {
    setBusyRecipient(recipient.id)
    setError('')
    try {
      const conversation = await api.post('/messages/conversations/', { recipient: recipient.id })
      setConversations((items) => [conversation, ...items.filter((item) => item.id !== conversation.id)])
      handledDeepLinkRef.current = String(conversation.id)
      selectConversationId(conversation.id)
      setSelectedLabel(recipient.name)
      setSearchParams({ conversation: String(conversation.id) }, { replace: true })
      setIsAdminView(false)
      setSelectedReportId(null)
      clearMessages()
      setSearch('')
      setRecipients([])
      setMessageReload((value) => value + 1)
    } catch (requestError) {
      setError(requestError.message || 'Conversation could not be started.')
    } finally {
      setBusyRecipient(null)
    }
  }

  function openConversation(conversation) {
    if (selectedId === conversation.id && !isAdminView) return
    handledDeepLinkRef.current = String(conversation.id)
    if (attachmentInputRef.current) attachmentInputRef.current.value = ''
    selectConversationId(conversation.id)
    setSelectedLabel(conversation.participant?.name || 'Conversation')
    setSearchParams({ conversation: String(conversation.id) }, { replace: true })
    setIsAdminView(false)
    setSelectedReportId(null)
    clearMessages()
    setError('')
    setMessageReload((value) => value + 1)
  }

  function closeConversation() {
    if (selectedId) stopTyping(selectedId)
    if (attachmentInputRef.current) attachmentInputRef.current.value = ''
    selectConversationId(null)
    setSelectedLabel('')
    setIsAdminView(false)
    setSelectedReportId(null)
    clearMessages()
    setSearchParams({}, { replace: true })
  }

  async function openReport(report) {
    if (attachmentInputRef.current) attachmentInputRef.current.value = ''
    selectConversationId(report.conversation_id)
    setSelectedLabel(`Reported conversation · ${report.participant_names.join(' and ')}`)
    setIsAdminView(true)
    setSelectedReportId(report.id)
    clearMessages()
    setError('')
    setMessageReload((value) => value + 1)
    if (report.status === 'open') {
      try {
        const updated = await api.patch(`/messages/reports/${report.id}/`, { status: 'in_review' })
        setReports((items) => items.map((item) => item.id === updated.id ? updated : item))
      } catch (requestError) {
        setError(requestError.message || 'The report could not be marked in review.')
      }
    }
  }

  async function loadOlderMessages() {
    if (!messages.length || loadingOlder) return
    const conversationId = selectedId
    const scrollContainer = messagesScrollRef.current
    const previousScroll = scrollContainer
      ? { scrollTop: scrollContainer.scrollTop, scrollHeight: scrollContainer.scrollHeight }
      : null
    setLoadingOlder(true)
    setError('')
    try {
      const data = await api.get(`/messages/conversations/${conversationId}/?before=${messages[0].id}`)
      if (selectedIdRef.current !== conversationId) return
      if (previousScroll) pendingScrollAdjustmentRef.current = previousScroll
      setMessages((items) => mergeMessages(items, data.results || []))
      setHasMore(Boolean(data.has_more))
    } catch (requestError) {
      if (selectedIdRef.current === conversationId) {
        setError(requestError.message || 'Older messages could not be loaded.')
      }
    } finally {
      setLoadingOlder(false)
    }
  }

  async function sendMessage(event) {
    event.preventDefault()
    if (!selectedId || sending) return
    const conversationId = selectedId
    const sentDraft = { messageText, resourceUrl, attachment }
    const body = messageText.trim()
    const link = resourceUrl.trim()
    if (!body && !link && !attachment) return
    const formData = new FormData()
    if (body) formData.set('content', body)
    if (link) formData.set('resource_url', link)
    if (attachment) formData.set('attachment', attachment)
    setSending(true)
    setError('')
    try {
      const sentMessage = await api.upload(`/messages/conversations/${conversationId}/`, formData)
      setConversations((items) => items.map((item) => (
        item.id === conversationId
          ? {
            ...item,
            latest_message: sentMessage,
            unread_count: 0,
            updated_at: sentMessage.created_at,
          }
          : item
      )))
      if (selectedIdRef.current === conversationId) {
        setMessages((current) => mergeMessages(current, [sentMessage]))
      }
      const currentDraft = draftsByConversationRef.current[conversationId]
      const draftIsUnchanged = (
        (currentDraft?.messageText || '') === sentDraft.messageText
        && (currentDraft?.resourceUrl || '') === sentDraft.resourceUrl
        && (currentDraft?.attachment || null) === sentDraft.attachment
      )
      if (draftIsUnchanged) {
        stopTyping(conversationId)
        const nextDrafts = { ...draftsByConversationRef.current }
        delete nextDrafts[conversationId]
        draftsByConversationRef.current = nextDrafts
        setDraftsByConversation(nextDrafts)
        if (selectedIdRef.current === conversationId && attachmentInputRef.current) {
          attachmentInputRef.current.value = ''
        }
      }
    } catch (requestError) {
      if (selectedIdRef.current === conversationId) {
        setError(requestError.message || 'Your message could not be sent.')
      }
    } finally {
      setSending(false)
    }
  }

  async function reportConversation(event) {
    event.preventDefault()
    if (!selectedId || !reportReason.trim()) return
    setReporting(true)
    setError('')
    try {
      await api.post(`/messages/conversations/${selectedId}/reports/`, { reason: reportReason.trim() })
      setReportReason('')
      setShowReportForm(false)
      setError('Report submitted. An administrator can now review this conversation.')
    } catch (requestError) {
      setError(requestError.message || 'The conversation could not be reported.')
    } finally {
      setReporting(false)
    }
  }

  async function resolveReport() {
    if (!selectedReportId) return
    setError('')
    try {
      await api.patch(`/messages/reports/${selectedReportId}/`, { status: 'resolved' })
      setReports((items) => items.filter((item) => item.id !== selectedReportId))
      setSelectedReportId(null)
      selectConversationId(null)
      clearMessages()
      setSelectedLabel('')
    } catch (requestError) {
      setError(requestError.message || 'The report could not be resolved.')
    }
  }

  const canSend = Boolean(selectedId && !isAdminView)
  const messageStarters = [
    'Hi! What are you learning today?',
    'Could you help me with a course question?',
    'Want to study together?',
  ]

  function focusRecipientSearch() {
    recipientSearchRef.current?.focus()
  }

  function chooseMessageStarter(starter) {
    updateMessageText(starter)
    window.requestAnimationFrame(() => {
      messageInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      messageInputRef.current?.focus({ preventScroll: true })
    })
  }

  return (
    <DashboardLayout role={auth?.role}>
      <Helmet><title>Messages · Optimum LMS</title></Helmet>
      <main className="mx-auto w-full max-w-[1500px] px-3 py-5 sm:px-6 lg:px-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">Private conversations</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">Messages</h1>
            <p className="mt-1 text-sm text-slate-600">Share course questions, PDFs, and useful links in private conversations.</p>
          </div>
          {error && !selectedId && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
          {isAdmin && <div className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900">Reported conversations are audited</div>}
        </div>

        <div className="grid min-h-[min(74vh,760px)] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className={`border-b border-slate-200 bg-slate-50 lg:border-b-0 lg:border-r ${selectedId ? 'hidden lg:block' : ''}`}>
            <div className="border-b border-slate-200 p-4">
              <label htmlFor="recipient-search" className="mb-2 block text-sm font-semibold text-slate-800">Start a conversation</label>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input ref={recipientSearchRef} id="recipient-search" value={search} onChange={(event) => { const value = event.target.value; setSearch(value); if (value.trim().length < 2) { setRecipients([]); setSearchError('') } }} placeholder="Search people by name" className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100" autoComplete="off" />
              </div>
              {search.length > 0 && search.length < 2 && <p className="mt-2 text-xs text-slate-500">Enter at least two characters.</p>}
              {searchError && <p role="alert" className="mt-2 text-xs text-rose-700">{searchError}</p>}
              {recipients.length > 0 && (
                <ul className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white" aria-label="People">
                  {recipients.map((recipient) => (
                    <li key={recipient.id}>
                      <button type="button" disabled={busyRecipient === recipient.id} onClick={() => startConversation(recipient)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-blue-50 disabled:opacity-60">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">{initials(recipient.name)}</span>
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{recipient.name}</span><span className="text-xs capitalize text-slate-500">{recipient.role}</span></span>
                        {busyRecipient === recipient.id ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} className="text-blue-700" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {search.length >= 2 && recipients.length === 0 && !searchError && <p className="mt-2 text-xs text-slate-500">No matching people found.</p>}
            </div>

            {isAdmin && (
              <section className="border-b border-slate-200 p-4">
                <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800"><ShieldAlert size={16} className="text-amber-700" /> Report queue</h2>
                {reports.length === 0 ? <p className="text-xs text-slate-500">No conversations are awaiting review.</p> : (
                  <ul className="max-h-48 space-y-2 overflow-y-auto">
                    {reports.map((report) => (
                      <li key={report.id}>
                        <button type="button" onClick={() => openReport(report)} className={`w-full rounded-xl border p-3 text-left transition ${selectedReportId === report.id ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white hover:border-amber-200'}`}>
                          <span className="block text-xs font-semibold text-slate-800">{report.reported_by_name} reported a conversation</span>
                          <span className="mt-1 block line-clamp-2 text-xs text-slate-600">{report.reason}</span>
                          <span className="mt-1 block text-[10px] uppercase tracking-wide text-amber-800">{report.status.replace('_', ' ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <div className="p-3">
              <h2 className="px-2 pb-2 text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Recent conversations</h2>
              {conversations.length === 0 ? (
                <div className="mx-1 rounded-2xl border border-dashed border-accent-teal-border bg-linear-to-br from-blue-50 to-accent-teal-soft p-4">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-accent-teal shadow-sm"><UsersRound size={20} /></span>
                  <p className="mt-3 text-sm font-bold text-slate-900">Your study crew starts here</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">Find a classmate or instructor and swap ideas, questions, or a little encouragement.</p>
                  <button type="button" onClick={focusRecipientSearch} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
                    Find someone to message <span aria-hidden="true">→</span>
                  </button>
                </div>
              ) : (
                <ul className="space-y-1">
                  {conversations.map((conversation) => {
                    const person = conversation.participant
                    const latest = conversation.latest_message
                    return (
                      <li key={conversation.id}>
                        <button type="button" onClick={() => openConversation(conversation)} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition ${selectedId === conversation.id && !isAdminView ? 'bg-blue-100' : 'hover:bg-white'}`}>
                          <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-slate-200 text-sm font-bold text-slate-700">
                            <ProfilePhoto photoPath={person?.profile_photo_url} alt={person?.name} className="h-11 w-11 rounded-full object-cover" fallback={initials(person?.name)} fallbackClassName="grid h-11 w-11 place-items-center rounded-full" />
                            <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white ${person?.online ? 'bg-emerald-500' : 'bg-slate-400'}`} aria-label={person?.online ? 'Online' : 'Offline'} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-900">{person?.name}</span><span className="shrink-0 text-[10px] text-slate-500">{shortTime(latest?.created_at)}</span></span>
                            <span className="mt-0.5 flex items-center justify-between gap-2"><span className="truncate text-xs text-slate-500">{latest?.content || latest?.attachment_name || latest?.resource_url || 'No messages yet'}</span>{conversation.unread_count > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-blue-700 px-1 text-[10px] font-bold text-white">{conversation.unread_count}</span>}</span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </aside>

          <section className={`${selectedId ? '' : 'hidden lg:flex'} min-w-0 flex-col`}>
            {!selectedId ? (
              <div className="hidden flex-1 flex-col items-center justify-center overflow-hidden px-6 py-10 text-center lg:flex">
                <div className="relative mb-5 grid h-28 w-36 place-items-center">
                  <span className="absolute left-1 top-5 grid h-12 w-14 -rotate-6 place-items-center rounded-2xl rounded-bl-sm bg-accent-teal-soft text-accent-teal shadow-sm"><MessageCircle size={22} /></span>
                  <span className="absolute right-1 top-2 grid h-14 w-16 rotate-6 place-items-center rounded-2xl rounded-br-sm bg-blue-600 text-white shadow-lg shadow-blue-200"><MessageCircle size={25} /></span>
                  <Sparkles size={19} className="absolute right-0 bottom-2 text-amber-500" aria-hidden="true" />
                  <span className="absolute bottom-1 left-7 h-2 w-2 rounded-full bg-indigo-300" />
                </div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">{conversations.length === 0 ? 'A fresh start' : 'Your people are here'}</p>
                <h2 className="mt-2 text-xl font-bold tracking-tight text-slate-900">{conversations.length === 0 ? 'Ready for your first hello?' : 'Pick up where you left off'}</h2>
                <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-500">
                  {conversations.length === 0
                    ? 'Learning is better together. Find a classmate or instructor and kick things off with a question, a tip, or a friendly hello.'
                    : 'Choose a conversation on the left, or find someone new to share ideas and course questions.'}
                </p>
                <button type="button" onClick={focusRecipientSearch} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                  <UsersRound size={16} aria-hidden="true" /> Find someone to message
                </button>
              </div>
            ) : (
              <>
                <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
                  <button type="button" onClick={closeConversation} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Close conversation" title="Close conversation"><X size={18} /></button>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">
                    <ProfilePhoto photoPath={selectedConversation?.participant?.profile_photo_url} alt={selectedConversation?.participant?.name || selectedLabel} className="h-10 w-10 rounded-full object-cover" fallback={initials(selectedConversation?.participant?.name || selectedLabel)} fallbackClassName="grid h-10 w-10 place-items-center rounded-full" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-bold text-slate-900">{selectedLabel || selectedConversation?.participant?.name || 'Conversation'}</h2>
                    <p className="text-xs text-slate-500" aria-live="polite">{isAdminView ? 'Moderator review · access is logged' : otherTyping ? 'Typing…' : presenceLabel(selectedConversation?.participant)}</p>
                  </div>
                  {canSend && <button type="button" onClick={() => setShowReportForm((value) => !value)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"><ShieldAlert size={14} /> <span className="hidden sm:inline">Report</span></button>}
                  {isAdminView && selectedReportId && <button type="button" onClick={resolveReport} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800">Resolve report</button>}
                </header>

                {showReportForm && canSend && (
                  <form onSubmit={reportConversation} className="border-b border-amber-200 bg-amber-50 p-4">
                    <label htmlFor="report-reason" className="block text-sm font-semibold text-amber-950">Why should this conversation be reviewed?</label>
                    <div className="mt-2 flex gap-2">
                      <input id="report-reason" value={reportReason} onChange={(event) => setReportReason(event.target.value)} maxLength={2000} required className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-200" />
                      <button disabled={reporting} className="rounded-lg bg-amber-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">{reporting ? 'Sending…' : 'Submit report'}</button>
                    </div>
                  </form>
                )}

                <div
                  ref={messagesScrollRef}
                  onScroll={(event) => {
                    const element = event.currentTarget
                    isAtBottomRef.current = (
                      element.scrollHeight - element.scrollTop - element.clientHeight < 80
                    )
                  }}
                  className="flex-1 space-y-4 overflow-y-auto bg-slate-50 px-3 py-4 sm:px-6"
                >
                  {hasMore && <div className="text-center"><button type="button" disabled={loadingOlder} onClick={loadOlderMessages} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60">{loadingOlder ? 'Loading…' : 'Load older messages'}</button></div>}
                  {loadingMessages && messages.length === 0 && <p className="py-8 text-center text-sm text-slate-500">Loading conversation…</p>}
                  {!loadingMessages && messages.length === 0 && (
                    <div className="mx-auto my-6 max-w-lg rounded-3xl border border-accent-teal-border bg-white px-5 py-7 text-center shadow-sm sm:px-8">
                      <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-linear-to-br from-blue-100 to-accent-teal-soft text-accent-teal"><MessageCircle size={23} /></span>
                      <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-accent-teal">{canSend ? 'The first message is yours' : 'Conversation review'}</p>
                      <h3 className="mt-1 text-lg font-bold text-slate-900">{canSend ? 'Break the ice 👋' : 'No messages in this conversation'}</h3>
                      <p className="mt-1 text-sm text-slate-500">
                        {canSend
                          ? 'A quick hello can turn into a great study tip, a helpful answer, or a new connection.'
                          : 'There are no messages available to review in this report.'}
                      </p>
                      {canSend && (
                        <div className="mt-5 flex flex-wrap justify-center gap-2">
                          {messageStarters.map((starter) => (
                            <button key={starter} type="button" onClick={() => chooseMessageStarter(starter)} className="rounded-full border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800 transition hover:border-blue-300 hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
                              {starter}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {messages.map((message, messageIndex) => {
                    const link = message.resource_url ? safeLink(message.resource_url) : null
                    const showAvatar = !message.is_mine
                      && (messageIndex === 0 || messages[messageIndex - 1].sender_id !== message.sender_id)
                    return (
                      <article key={message.id} className={`flex ${message.is_mine ? 'justify-end' : 'justify-start'}`}>
                        {showAvatar && (
                          <ProfilePhoto photoPath={message.sender_profile_photo_url} alt={message.sender_name} className="mr-2 mt-1 h-8 w-8 shrink-0 rounded-full object-cover" fallback={initials(message.sender_name)} fallbackClassName="mr-2 mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-200 text-xs font-bold text-slate-700" />
                        )}
                        <div className={`max-w-[min(90%,42rem)] rounded-2xl px-4 py-3 shadow-sm ${message.is_mine ? 'rounded-br-md bg-blue-700 text-white' : 'rounded-bl-md border border-slate-200 bg-white text-slate-900'}`}>
                          {!message.is_mine && <p className="mb-1 text-[11px] font-semibold text-blue-800">{message.sender_name}</p>}
                          {message.content && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.content}</p>}
                          {message.attachment_url && (
                            <button type="button" onClick={() => api.download(message.attachment_url, message.attachment_name)} className={`mt-2 flex max-w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm ${message.is_mine ? 'border-blue-500 bg-blue-600 hover:bg-blue-500' : 'border-slate-200 bg-slate-50 hover:bg-slate-100'}`}>
                              <FileText size={17} className="shrink-0" /><span className="truncate">{message.attachment_name || 'Download PDF'}</span>
                            </button>
                          )}
                          {link && <a href={link} target="_blank" rel="noopener noreferrer" className={`mt-2 flex items-center gap-2 break-all text-sm underline underline-offset-2 ${message.is_mine ? 'text-blue-100 hover:text-white' : 'text-blue-700 hover:text-blue-900'}`}><Link2 size={15} className="shrink-0" />{link}</a>}
                          <div className={`mt-1.5 flex items-center justify-end gap-1 text-[10px] ${message.is_mine ? 'text-blue-100' : 'text-slate-400'}`}>
                            <time dateTime={message.created_at}>{shortTime(message.created_at)}</time>
                            {message.is_mine && (message.read ? <CheckCheck size={14} aria-label="Seen" /> : <Check size={13} aria-label="Sent" />)}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                  <div ref={endOfMessagesRef} />
                </div>

                {error && <p role="alert" className={`border-t px-4 py-2 text-sm ${error.startsWith('Report submitted') ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>{error}</p>}
                {presenceError && !isAdminView && <p role="status" className="border-t border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">{presenceError}</p>}

                {canSend && (
                  <form onSubmit={sendMessage} className="border-t border-slate-200 bg-white p-3 sm:p-4">
                    <label htmlFor="message-content" className="sr-only">Message</label>
                    <textarea ref={messageInputRef} id="message-content" value={messageText} onChange={(event) => updateMessageText(event.target.value)} maxLength={5000} rows={2} placeholder="Write a message…" className="max-h-40 min-h-14 w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
                    <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 hover:border-blue-400 hover:bg-blue-50">
                        <FileText size={15} className="shrink-0" />
                        <span className="truncate">{attachment?.name || 'Attach PDF (max 10 MB)'}</span>
                        <input ref={attachmentInputRef} type="file" accept=".pdf,application/pdf" onChange={(event) => updateDraft('attachment', event.target.files?.[0] || null)} className="sr-only" />
                      </label>
                      {attachment && <button type="button" onClick={() => { updateDraft('attachment', null); if (attachmentInputRef.current) attachmentInputRef.current.value = '' }} className="text-xs font-semibold text-rose-700 hover:underline">Remove PDF</button>}
                      <div className="flex min-w-0 gap-2 sm:col-span-2">
                        <div className="relative min-w-0 flex-1">
                          <Link2 size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input type="url" inputMode="url" value={resourceUrl} onChange={(event) => updateDraft('resourceUrl', event.target.value)} placeholder="Optional HTTPS video or resource link" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
                        </div>
                        <button type="submit" disabled={sending || (!messageText.trim() && !resourceUrl.trim() && !attachment)} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">{sending ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={15} />}<span className="hidden sm:inline">Send</span></button>
                      </div>
                    </div>
                    <p className="mt-2 text-[10px] text-slate-500">Share a message, PDF (up to 10 MB), or HTTPS resource and video link.</p>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </DashboardLayout>
  )
}
