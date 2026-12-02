import { useEffect, useState } from 'react'
import { Award, Bell, BookOpen, CalendarClock, Check, CheckCheck, RotateCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import StudentPage, { StudentPageMessage } from '../components/StudentPage.jsx'
import { api } from '../lib/api.js'

function notificationIcon(kind = '') {
  if (kind.includes('achievement')) return Award
  if (kind.includes('session')) return CalendarClock
  if (kind.includes('course') || kind.includes('lesson')) return BookOpen
  return Bell
}

function formatCreatedAt(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Recently' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export default function StudentNotifications() {
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [filter, setFilter] = useState('all')
  const [markingId, setMarkingId] = useState(null)
  const [markingAll, setMarkingAll] = useState(false)

  useEffect(() => {
    let cancelled = false
    api.get('/engagement/notifications/')
      .then((data) => {
        if (cancelled) return
        setNotifications(data.results || [])
        setUnreadCount(data.unread_count || 0)
        window.dispatchEvent(new CustomEvent('engagement-notifications-count-changed', {
          detail: { unreadCount: data.unread_count || 0 },
        }))
      })
      .catch((err) => { if (!cancelled) setError(err.message || 'Notifications could not be loaded.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [reload])

  async function markRead(notification) {
    if (!notification.unread || markingId !== null || markingAll) return
    setError('')
    setMarkingId(notification.id)
    try {
      const updated = await api.patch(`/engagement/notifications/${notification.id}/read/`)
      setNotifications((items) => items.map((item) => item.id === updated.id ? { ...item, ...updated, unread: false } : item))
      const nextUnreadCount = Math.max(0, unreadCount - 1)
      setUnreadCount(nextUnreadCount)
      window.dispatchEvent(new CustomEvent('engagement-notifications-count-changed', {
        detail: { unreadCount: nextUnreadCount },
      }))
    } catch (err) {
      setError(err.message || 'Notification could not be marked as read.')
    } finally {
      setMarkingId(null)
    }
  }

  async function markAllRead() {
    if (markingAll || markingId !== null) return
    setError('')
    setMarkingAll(true)
    try {
      await api.post('/engagement/notifications/read-all/')
      setNotifications((items) => items.map((item) => ({ ...item, unread: false, read_at: item.read_at || new Date().toISOString() })))
      setUnreadCount(0)
      window.dispatchEvent(new CustomEvent('engagement-notifications-count-changed', {
        detail: { unreadCount: 0 },
      }))
    } catch (err) {
      setError(err.message || 'Notifications could not be marked as read.')
    } finally {
      setMarkingAll(false)
    }
  }

  const visibleNotifications = notifications.filter((notification) => (
    filter === 'all' || notification.unread
  ))

  return (
    <StudentPage title="Notifications" description="Course reminders, learning updates, and achievement notices.">
      <div className="student-notifications-page">
        <section className="student-notification-overview">
          <div className="student-notification-overview-copy">
            <span className="student-notification-overview-icon" aria-hidden="true"><Bell size={21} /></span>
            <div>
              <p className="student-experience-panel-kicker">YOUR UPDATES</p>
              <h2>Stay in the loop.</h2>
              <p>Important learning activity, reminders, and milestones in one place.</p>
            </div>
          </div>
          <div className="student-notification-count">
            <strong>{unreadCount}</strong>
            <span>unread</span>
          </div>
        </section>

        <div className="student-notification-toolbar">
          <div className="student-notification-tabs" aria-label="Notification filter">
            {[
              { id: 'all', label: 'All updates', count: notifications.length },
              { id: 'unread', label: 'Unread', count: unreadCount },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={filter === tab.id}
                onClick={() => setFilter(tab.id)}
              >
                {tab.label}<span>{tab.count}</span>
              </button>
            ))}
          </div>
          {unreadCount > 0 && (
            <button type="button" onClick={markAllRead} disabled={markingAll || markingId !== null} className="student-notification-mark-all">
              <CheckCheck size={16} aria-hidden="true" />
              {markingAll ? 'Updating…' : 'Mark all read'}
            </button>
          )}
        </div>

        {loading && <StudentPageMessage>Loading notifications…</StudentPageMessage>}
        {error && (
          <StudentPageMessage tone="error">
            {error}
            <button type="button" className="ml-3 inline-flex items-center gap-1 font-semibold underline" onClick={() => { setError(''); setLoading(true); setReload((value) => value + 1) }}>
              <RotateCw size={13} aria-hidden="true" /> Try again
            </button>
          </StudentPageMessage>
        )}
        {!loading && !error && !notifications.length && (
          <StudentPageMessage
            variant="empty"
            icon={Bell}
            title="All quiet on the learning front"
            action={<Link to="/dashboard/student/courses" className="student-experience-primary-button">Explore courses <span aria-hidden="true">→</span></Link>}
          >
            You’re all caught up. Course reminders and learning updates will pop up here when there’s news.
          </StudentPageMessage>
        )}
        {!loading && !error && notifications.length > 0 && !visibleNotifications.length && (
          <StudentPageMessage variant="empty" icon={CheckCheck} title="You’re all caught up">
            There are no unread updates right now. Switch to all updates to revisit earlier notifications.
          </StudentPageMessage>
        )}
        {!loading && notifications.length > 0 && visibleNotifications.length > 0 && (
          <ol className="student-notification-list" aria-label="Notifications">
            {visibleNotifications.map((notification) => {
              const Icon = notificationIcon(notification.kind)
              const markingThis = markingId === notification.id
              return (
                <li key={notification.id} className={`student-notification-card ${notification.unread ? 'is-unread' : ''}`}>
                  <span className="student-notification-card-icon" aria-hidden="true"><Icon size={18} /></span>
                  <div className="student-notification-card-body">
                    <div className="student-notification-card-heading">
                      <div className="student-notification-title-line">
                        {notification.unread && <span className="student-notification-unread-dot" role="img" aria-label="Unread notification" />}
                        <h2>{notification.title}</h2>
                      </div>
                      <time dateTime={notification.created_at}>{formatCreatedAt(notification.created_at)}</time>
                    </div>
                    <p className="student-notification-message">{notification.message}</p>
                    <div className="student-notification-actions">
                      {notification.url && (
                        <Link to={notification.url} onClick={() => markRead(notification)} className="student-notification-link">
                          Open related page <span aria-hidden="true">→</span>
                        </Link>
                      )}
                      {notification.unread && (
                        <button type="button" onClick={() => markRead(notification)} disabled={markingAll || markingId !== null} className="student-notification-read-button">
                          <Check size={14} aria-hidden="true" /> {markingThis ? 'Saving…' : 'Mark read'}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </StudentPage>
  )
}
