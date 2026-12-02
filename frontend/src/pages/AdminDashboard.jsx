import { useEffect, useMemo, useState } from 'react'
import { Helmet } from 'react-helmet-async'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  BookOpen,
  Briefcase,
  CalendarDays,
  Check,
  Clock3,
  ExternalLink,
  FileCheck,
  Gauge,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react'

import DashboardLayout from '../components/DashboardLayout.jsx'
import ProfilePhoto from '../components/ProfilePhoto.jsx'
import { AreaChart, Card, Donut, DonutLegend, EmptyState, ErrorState, Pill, Skeleton } from '../components/charts.jsx'
import { CountUp } from '../components/fx.jsx'
import { useAuth } from '../context/useAuth.js'
import { getAdminDashboard, djangoAdminUrl } from '../api/adminDashboard.js'
import { getAllocationPlan } from '../api/allocation.js'
import { getCohortRisk } from '../api/risk.js'
import { api } from '../lib/api.js'
import { useToast } from '../hooks/useToast.js'
import { useDashboardRefresh } from '../hooks/useDashboardRefresh.js'
import './AdminDashboard.css'

const PRIORITY_TONE = { high: 'r', medium: 'y', low: 'default' }
const ACTIVITY_ICONS = {
  enrollment: UserCheck,
  submission: FileCheck,
  course: BookOpen,
  account: ShieldAlert,
}
const SUBMISSION_COLORS = {
  submitted: '#d97706',
  graded: '#0f766e',
  not_completed: '#64748b',
}
const QUICK_ACTIONS = [
  { label: 'Manage courses', detail: 'Create and publish content', to: '/dashboard/instructor/content', icon: BookOpen },
  { label: 'Review submissions', detail: 'Open the grading queue', to: '/dashboard/instructor/submissions', icon: FileCheck },
  { label: 'Verify accounts', detail: 'Review learner and staff access', to: '/dashboard/admin/accounts', icon: UserCheck },
  { label: 'View learners', detail: 'Inspect learner progress', to: '/dashboard/instructor/students', icon: Users },
]

function MetricCard({ label, value, detail, icon: Icon, warning = false }) {
  return (
    <article className={`admin-metric-card${warning ? ' admin-metric-warning' : ''}`}>
      <div className="admin-metric-top">
        <span className="admin-metric-icon"><Icon size={18} aria-hidden="true" /></span>
        {warning && value > 0 && <span className="admin-metric-flag">Needs attention</span>}
      </div>
      <div className="admin-metric-value"><CountUp value={value} /></div>
      <div className="admin-metric-label">{label}</div>
      <div className="admin-metric-detail">{detail}</div>
    </article>
  )
}

function formatActivityTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function AdminDashboard() {
  const { auth } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [plan, setPlan] = useState(null)
  const [risk, setRisk] = useState(null)
  const [error, setError] = useState('')
  const [planError, setPlanError] = useState('')
  const [riskError, setRiskError] = useState('')
  const [loading, setLoading] = useState(true)
  const [approvingLearnerId, setApprovingLearnerId] = useState(null)

  async function approveLearner(learner) {
    const name = learner.full_name || learner.username
    if (!window.confirm(`Approve ${name} and activate this learner account? Email verification must already be complete.`)) {
      return
    }

    setApprovingLearnerId(learner.id)
    try {
      const approvedLearner = await api.post(`/dashboard/admin/learner-approvals/${learner.id}/approve/`, {})
      setData((current) => {
        if (!current) return current
        return {
          ...current,
          total_students: current.total_students + 1,
          pending_learner_approval_count: Math.max(0, current.pending_learner_approval_count - 1),
          pending_learner_approvals: current.pending_learner_approvals.filter((item) => item.id !== learner.id),
          registered_students: [...current.registered_students, approvedLearner],
        }
      })
      toast(`${name} is approved and can now sign in.`, 'success')
    } catch (err) {
      toast(err.message || 'The learner could not be approved. Please try again.', 'error')
    } finally {
      setApprovingLearnerId(null)
    }
  }

  function fetchAll() {
    getAdminDashboard()
      .then((result) => {
        setData(result)
        setError('')
      })
      .catch((err) => {
        setData(null)
        setError(err.message || 'Unable to load platform data.')
      })
      .finally(() => setLoading(false))

    getAllocationPlan()
      .then((result) => {
        setPlan(result)
        setPlanError('')
      })
      .catch((err) => {
        setPlan(null)
        setPlanError(err.message || 'Unable to load resource allocation data.')
      })

    getCohortRisk()
      .then((result) => {
        setRisk(result)
        setRiskError('')
      })
      .catch((err) => {
        setRisk(null)
        setRiskError(err.message || 'Unable to load platform risk data.')
      })
  }

  function load() {
    setLoading(true)
    setError('')
    setPlanError('')
    setRiskError('')
    fetchAll()
  }

  useEffect(() => {
    fetchAll()
  }, [])
  useDashboardRefresh(fetchAll)

  const enrolledStudentCount = useMemo(
    () => (data?.registered_students || []).filter((student) => student.enrolled_courses?.length > 0).length,
    [data],
  )
  const enrollmentCoverage = useMemo(() => {
    if (!data || !data.total_students) return null
    return Math.min(100, Math.round((enrolledStudentCount / data.total_students) * 100))
  }, [data, enrolledStudentCount])
  const riskCounts = useMemo(() => {
    if (!risk?.scored) return null
    return {
      high: risk.scored.filter((student) => student.risk_level === 'high').length,
      medium: risk.scored.filter((student) => student.risk_level === 'medium').length,
      low: risk.scored.filter((student) => student.risk_level === 'low').length,
    }
  }, [risk])

  const enrollmentTrend = data?.enrollments_by_month || []
  const submissionStatusCounts = data?.submission_status_counts || []
  const submissionSlices = submissionStatusCounts.map((item) => ({
    label: item.label,
    value: item.count,
    color: SUBMISSION_COLORS[item.status] || 'var(--acc)',
  }))
  const submissionTotal = submissionSlices.reduce((total, item) => total + item.value, 0)
  const topCourses = data?.top_courses || []
  const maxCourseEnrollments = Math.max(1, ...topCourses.map((course) => course.active_enrollments))
  const recentActivity = data?.recent_activity || []
  const currentDate = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  return (
    <DashboardLayout user={{ name: auth?.email || 'Admin' }} role="admin">
      <Helmet>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <div className="admin-dashboard" data-role="admin">
        <header className="admin-page-header">
          <div className="admin-page-heading">
            <p className="admin-eyebrow">ADMINISTRATION / OVERVIEW</p>
            <h1>Platform control center</h1>
            <p>Monitor learning activity, manage access, and keep the coding program moving.</p>
          </div>
          <div className="admin-header-actions">
            <button type="button" className="admin-button admin-button-secondary" onClick={load} disabled={loading}>
              <RefreshCw size={16} aria-hidden="true" className={loading ? 'admin-refreshing' : ''} />
              {loading ? 'Refreshing' : 'Refresh'}
            </button>
            <a className="admin-button admin-button-primary" href={djangoAdminUrl()} target="_blank" rel="noreferrer">
              Django admin <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
        </header>

        <div className="admin-date-line">
          <CalendarDays size={15} aria-hidden="true" />
          <span>{currentDate}</span>
          <span className="admin-date-divider" aria-hidden="true" />
          <span>Signed in as {auth?.email || 'Admin'}</span>
        </div>

        {loading && !data && <Skeleton height={220} />}
        {error && <ErrorState message={`Couldn't load platform data: ${error}`} onRetry={load} />}

        {data && (
          <>
            <section className="admin-metric-grid" aria-label="Platform metrics">
              <MetricCard
                label="Active learners"
                value={data.total_students}
                detail={`${enrollmentCoverage ?? 0}% currently enrolled`}
                icon={Users}
              />
              <MetricCard
                label="Instructors"
                value={data.total_instructors}
                detail="Teaching accounts"
                icon={Briefcase}
              />
              <MetricCard
                label="Courses"
                value={data.total_courses}
                detail="Across the platform"
                icon={BookOpen}
              />
              <MetricCard
                label="Active enrollments"
                value={data.active_enrollments}
                detail="Learners taking courses"
                icon={Activity}
              />
              <MetricCard
                label="Submissions to review"
                value={data.pending_submissions}
                detail="Awaiting instructor review"
                icon={FileCheck}
                warning
              />
            </section>

            <section className="admin-quick-actions" aria-label="Quick actions">
              {QUICK_ACTIONS.map(({ label, detail, to, icon: Icon }) => (
                <button key={to} type="button" className="admin-quick-action" onClick={() => navigate(to)}>
                  <span className="admin-quick-icon"><Icon size={17} aria-hidden="true" /></span>
                  <span className="admin-quick-copy">
                    <strong>{label}</strong>
                    <small>{detail}</small>
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              ))}
            </section>

            <div className="admin-dashboard-grid">
              <Card span={8} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">GROWTH</p>
                    <h2>Enrollment activity</h2>
                    <p>New course enrollments over the last six months</p>
                  </div>
                  <span className="admin-panel-icon"><CalendarDays size={18} aria-hidden="true" /></span>
                </div>
                <AreaChart
                  labels={enrollmentTrend.map((month) => month.label)}
                  values={enrollmentTrend.map((month) => month.count)}
                  height={220}
                />
              </Card>

              <Card span={4} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">ASSESSMENT</p>
                    <h2>Submission status</h2>
                    <p>{submissionTotal} submissions recorded</p>
                  </div>
                  <span className="admin-panel-icon"><FileCheck size={18} aria-hidden="true" /></span>
                </div>
                {submissionTotal === 0 ? (
                  <EmptyState message="No submissions have been recorded yet." />
                ) : (
                  <>
                    <div className="admin-submission-chart">
                      <Donut slices={submissionSlices} size={142} width={19} />
                    </div>
                    <DonutLegend slices={submissionSlices} />
                  </>
                )}
              </Card>

              <Card span={6} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">COURSE PERFORMANCE</p>
                    <h2>Most enrolled courses</h2>
                    <p>Ranked by active learner enrollments</p>
                  </div>
                  <span className="admin-panel-icon"><BookOpen size={18} aria-hidden="true" /></span>
                </div>
                {topCourses.length === 0 ? (
                  <EmptyState message="Create a course to see enrollment activity here." />
                ) : (
                  <div className="admin-course-list">
                    {topCourses.map((course) => (
                      <div className="admin-course-item" key={course.course_id}>
                        <div className="admin-course-heading">
                          <strong>{course.title}</strong>
                          <span>{course.active_enrollments} learner{course.active_enrollments === 1 ? '' : 's'}</span>
                        </div>
                        <div
                          className="dg-bar admin-course-progress"
                          role="img"
                          aria-label={`${course.title}: ${course.active_enrollments} active enrollments`}
                        >
                          <i style={{ width: `${(course.active_enrollments / maxCourseEnrollments) * 100}%` }} />
                        </div>
                        <small>{course.instructor} · {course.status === 'published' ? 'Published' : 'Draft'}</small>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card span={6} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">LIVE FEED</p>
                    <h2>Recent platform activity</h2>
                    <p>Latest learner, course, and account updates</p>
                  </div>
                  <span className="admin-panel-icon"><Activity size={18} aria-hidden="true" /></span>
                </div>
                {recentActivity.length === 0 ? (
                  <EmptyState message="Platform activity will appear here as learners and instructors get started." />
                ) : (
                  <ol className="admin-activity-list">
                    {recentActivity.map((item) => {
                      const Icon = ACTIVITY_ICONS[item.kind] || Activity
                      return (
                        <li className="admin-activity-item" key={item.id}>
                          <span className="admin-activity-icon"><Icon size={15} aria-hidden="true" /></span>
                          <div className="admin-activity-copy">
                            <strong>{item.title}</strong>
                            <span>{item.description}</span>
                          </div>
                          <time dateTime={item.occurred_at}>{formatActivityTime(item.occurred_at)}</time>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </Card>

              <Card span={4} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">COMMUNITY</p>
                    <h2>Learner coverage</h2>
                    <p>{data.total_students + data.total_instructors} active accounts</p>
                  </div>
                  <span className="admin-panel-icon"><Users size={18} aria-hidden="true" /></span>
                </div>
                <div className="admin-account-mix">
                  <Donut
                    slices={[
                      { label: 'Learners', value: data.total_students, color: 'var(--acc)' },
                      { label: 'Instructors', value: data.total_instructors, color: 'var(--h2)' },
                    ]}
                    size={132}
                    width={18}
                  />
                </div>
                <DonutLegend
                  slices={[
                    { label: 'Learners', value: data.total_students, color: 'var(--acc)' },
                    { label: 'Instructors', value: data.total_instructors, color: 'var(--h2)' },
                  ]}
                />
                <div className="admin-coverage">
                  <div className="admin-coverage-label">
                    <span>Enrolled in at least one course</span>
                    <strong>{enrollmentCoverage ?? 0}%</strong>
                  </div>
                  <div className="dg-bar admin-course-progress" role="img" aria-label={`${enrollmentCoverage ?? 0}% enrollment coverage`}>
                    <i style={{ width: `${enrollmentCoverage ?? 0}%` }} />
                  </div>
                  <small>{enrolledStudentCount} of {data.total_students} active learners enrolled</small>
                </div>
              </Card>

              <Card span={8} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">EARLY SUPPORT</p>
                    <h2>Learning risk signals</h2>
                    <p>Experimental model trained on synthetic data; use as a review aid, not a decision.</p>
                  </div>
                  <span className="admin-panel-icon"><ShieldAlert size={18} aria-hidden="true" /></span>
                </div>
                {riskError && <ErrorState message={riskError} onRetry={load} />}
                {!riskError && !riskCounts && <Skeleton height={110} />}
                {riskCounts && (
                  <>
                    <div className="admin-risk-summary">
                      <div className="admin-risk-count admin-risk-high">
                        <strong>{riskCounts.high}</strong><span>High risk</span>
                      </div>
                      <div className="admin-risk-count admin-risk-medium">
                        <strong>{riskCounts.medium}</strong><span>Medium</span>
                      </div>
                      <div className="admin-risk-count admin-risk-low">
                        <strong>{riskCounts.low}</strong><span>On track</span>
                      </div>
                    </div>
                    {risk.scored.slice(0, 5).map((student) => (
                      <div key={`${student.student_id}-${student.course_id}`} className="admin-risk-row">
                        <div>
                          <strong>{student.student_name || `Student ${student.student_id}`}</strong>
                          <small>{student.course_title || 'Course'}</small>
                        </div>
                        <Pill tone={PRIORITY_TONE[student.risk_level]}>{student.risk_level} risk</Pill>
                      </div>
                    ))}
                    {risk.scored.length === 0 && <EmptyState message="There are no students with enough weekly history to score yet." />}
                  </>
                )}
              </Card>

              <Card span={6} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">ACCOUNT REVIEW</p>
                    <h2>Pending learner approvals</h2>
                    <p>Verify new registrations before granting platform access.</p>
                  </div>
                  <span className="admin-count-badge">
                    <Clock3 size={14} aria-hidden="true" />
                    {data.pending_learner_approval_count || 0} pending
                  </span>
                </div>
                {(data.pending_learner_approvals || []).length === 0 ? (
                  <EmptyState message="There are no learner registrations waiting for approval." />
                ) : (
                  <div className="admin-approval-list">
                    {data.pending_learner_approvals.map((learner) => (
                      <div key={learner.id} className="admin-approval-item">
                        <div className="admin-approval-copy">
                          <strong>{learner.full_name || learner.username}</strong>
                          <span>{learner.email}</span>
                          <small>
                            {learner.email_verified ? 'Email verified' : 'Email verification pending'}
                            {' · Registered '}
                            {new Date(learner.date_joined).toLocaleDateString()}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="admin-approve-button"
                          onClick={() => approveLearner(learner)}
                          disabled={approvingLearnerId !== null || !learner.email_verified}
                          title={!learner.email_verified ? 'The learner must verify their email before approval.' : undefined}
                        >
                          {approvingLearnerId === learner.id
                            ? <span className="login-spinner" aria-hidden="true" />
                            : <Check size={15} aria-hidden="true" />}
                          {approvingLearnerId === learner.id
                            ? 'Approving'
                            : learner.email_verified ? 'Approve' : 'Awaiting verification'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card span={6} className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">OPERATIONS</p>
                    <h2>Resource allocation</h2>
                    <p>Instructor workload and course capacity recommendations</p>
                  </div>
                  <span className="admin-panel-icon"><Gauge size={18} aria-hidden="true" /></span>
                </div>
                {planError && <ErrorState message={planError} onRetry={load} />}
                {!planError && !plan && <Skeleton height={180} />}
                {plan && (
                  <>
                    <div className="admin-allocation-summary">
                      <strong>{plan.instructor_loads.length}</strong>
                      <span>instructors with active course assignments</span>
                    </div>
                    {plan.instructor_loads.length === 0 ? (
                      <EmptyState message="No instructors yet." />
                    ) : (
                      <div className="admin-allocation-list">
                        {plan.instructor_loads.slice(0, 4).map((instructor) => (
                          <div key={instructor.instructor_id} className="admin-allocation-item">
                            <div>
                              <strong>{instructor.instructor_name}</strong>
                              <small>{instructor.courses.join(', ') || 'No courses'} · {instructor.total_enrolled} learners</small>
                            </div>
                            <span>{instructor.load} {plan.average_instructor_load ? `(avg ${plan.average_instructor_load})` : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {plan.recommendations.length > 0 && (
                      <div className="admin-recommendations">
                        <h3>Recommendations</h3>
                        {plan.recommendations.slice(0, 3).map((recommendation, index) => (
                          <div className="admin-recommendation" key={`${recommendation.type}-${index}`}>
                            <Pill tone={PRIORITY_TONE[recommendation.priority]}>{recommendation.priority} priority</Pill>
                            <span>{recommendation.reason}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {plan.recommendations.length === 0 && plan.instructor_loads.length > 0 && (
                      <p className="admin-balanced-note">Instructor load is balanced; no changes are recommended.</p>
                    )}
                  </>
                )}
              </Card>

              <Card span={12} className="admin-panel admin-students-panel">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-panel-kicker">LEARNER DIRECTORY</p>
                    <h2>Registered learners</h2>
                    <p>Approved learners on the platform, including those not enrolled yet.</p>
                  </div>
                  <button
                    type="button"
                    className="admin-text-link"
                    onClick={() => navigate('/dashboard/instructor/students')}
                  >
                    View learner records <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </div>
                {(data.registered_students || []).length === 0 ? (
                  <EmptyState message="No registered learners yet." />
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-student-table">
                      <thead>
                        <tr>
                          <th scope="col">Learner</th>
                          <th scope="col">Courses</th>
                          <th scope="col">Enrollment</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.registered_students || []).map((student) => {
                          const name = student.full_name || student.username
                          const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
                          return (
                            <tr key={student.id}>
                              <td>
                                <div className="admin-student-identity">
                                  <ProfilePhoto
                                    photoPath={student.profile_photo}
                                    alt={`${name} profile photo`}
                                    className="admin-student-photo"
                                    fallback={initials || 'S'}
                                    fallbackClassName="admin-student-photo admin-student-initials"
                                  />
                                  <div>
                                    <strong>{name}</strong>
                                    <span>{student.email}</span>
                                  </div>
                                </div>
                              </td>
                              <td>
                                {student.enrolled_courses.length > 0
                                  ? student.enrolled_courses.map((course) => course.title).join(', ')
                                  : 'No courses yet'}
                              </td>
                              <td>
                                <span className={`admin-enrollment-status${student.enrolled_courses.length ? ' is-active' : ''}`}>
                                  {student.enrolled_courses.length ? 'Enrolled' : 'Unassigned'}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  )
}
