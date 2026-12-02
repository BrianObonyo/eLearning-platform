import { useEffect, useMemo, useState } from 'react'
import { Helmet } from 'react-helmet-async'
import { Ban, BookOpen, ChevronLeft, ChevronRight, Download, FileCheck, LayoutDashboard, Mail, Search, UserCheck, Users } from 'lucide-react'
import DashboardLayout from '../components/DashboardLayout.jsx'
import ExpandableList from '../components/ExpandableList.jsx'
import ProfilePhoto from '../components/ProfilePhoto.jsx'
import { api } from '../lib/api.js'
import { useAuth } from '../context/useAuth.js'
import { djangoAdminUrl } from '../api/adminDashboard.js'
import { useToast } from '../hooks/useToast.js'

const navItems = [
  { to: '/dashboard/instructor', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/dashboard/instructor/content', label: 'Course Content', icon: BookOpen },
  { to: '/dashboard/instructor/submissions', label: 'Submissions', icon: FileCheck },
  { to: '/dashboard/instructor/students', label: 'Students', icon: Users },
]

const PAGE_SIZE = 10

function getStudentName(student) {
  return student.full_name || student.username || student.email || 'Student'
}

function getInitials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
}

function csvCell(value) {
  const text = String(value ?? '')
  const safeText = /^\s*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safeText.replace(/"/g, '""')}"`
}

export default function InstructorStudents() {
  const { auth } = useAuth()
  const isAdmin = auth?.role === 'admin'
  const toast = useToast()
  const [courses, setCourses] = useState([])
  const [courseId, setCourseId] = useState('')
  const [enrollments, setEnrollments] = useState([])
  const [allStudents, setAllStudents] = useState([])
  const [search, setSearch] = useState('')
  const [enrollmentFilter, setEnrollmentFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [selectedStudentIds, setSelectedStudentIds] = useState([])
  const [enrollmentActionId, setEnrollmentActionId] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/dashboard/instructor/').then((d) => setCourses(d.my_courses || [])).catch((err) => setError(err.message))

    if (auth?.role === 'admin') {
      api.get('/dashboard/admin/').then((d) => setAllStudents(d.registered_students || [])).catch((err) => setError(err.message))
    }
  }, [auth?.role])

  const enrolledStudentCount = allStudents.filter((student) => student.enrolled_courses?.length > 0).length
  const notEnrolledStudentCount = allStudents.length - enrolledStudentCount
  const filteredStudents = useMemo(() => {
    const query = search.trim().toLowerCase()
    return allStudents.filter((student) => {
      const isEnrolled = student.enrolled_courses?.length > 0
      if (enrollmentFilter === 'enrolled' && !isEnrolled) return false
      if (enrollmentFilter === 'not-enrolled' && isEnrolled) return false
      if (!query) return true

      const searchableText = [
        getStudentName(student),
        student.username,
        student.email,
        ...(student.enrolled_courses || []).map((course) => course.title),
      ].filter(Boolean).join(' ').toLowerCase()
      return searchableText.includes(query)
    })
  }, [allStudents, enrollmentFilter, search])
  const pageCount = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageStudents = filteredStudents.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const visibleStudentIds = pageStudents.map((student) => String(student.id))
  const allVisibleSelected = visibleStudentIds.length > 0
    && visibleStudentIds.every((id) => selectedStudentIds.includes(id))
  const selectedStudents = allStudents.filter((student) => selectedStudentIds.includes(String(student.id)))

  function exportStudents(students, fileName) {
    const rows = [
      ['Full name', 'Username', 'Email', 'Courses enrolled'],
      ...students.map((student) => [
        getStudentName(student),
        student.username,
        student.email,
        (student.enrolled_courses || []).map((course) => course.title).join('; '),
      ]),
    ]
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast(`Exported ${students.length} student${students.length === 1 ? '' : 's'} to CSV.`, 'success')
  }

  function togglePageSelection() {
    setSelectedStudentIds((current) => (
      allVisibleSelected
        ? current.filter((id) => !visibleStudentIds.includes(id))
        : [...new Set([...current, ...visibleStudentIds])]
    ))
  }

  function toggleStudentSelection(studentId) {
    const id = String(studentId)
    setSelectedStudentIds((current) => (
      current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]
    ))
  }

  function draftEmail() {
    const recipients = selectedStudents.map((student) => student.email).filter(Boolean)
    if (!recipients.length) {
      toast('The selected students do not have email addresses.', 'error')
      return
    }
    if (recipients.length > 50) {
      toast('Select 50 or fewer students to open a bulk email draft.', 'error')
      return
    }

    window.location.href = `mailto:?${new URLSearchParams({ bcc: recipients.join(',') })}`
  }

  // A direct user selection (the <select> below), not a prop changing —
  // reset + fetch belongs in the handler, not in an effect reacting to
  // state this same component just set.
  function handleSelectCourse(id) {
    setCourseId(id)
    if (!id) {
      setEnrollments([])
      return
    }
    api.get(`/enrollments/?course=${id}`).then(setEnrollments).catch((err) => setError(err.message))
  }

  async function setEnrollmentActive(enrollment) {
    const isActive = !enrollment.is_active
    const studentName = enrollment.student_name || enrollment.student_email || 'This student'
    const courseName = enrollment.course_detail?.title || 'this course'
    const action = isActive ? 'restore' : 'deactivate'
    if (!window.confirm(
      isActive
        ? `Restore ${studentName}'s access to ${courseName}?`
        : `Deactivate ${studentName}'s access to ${courseName}? Their account and course data will be preserved.`,
    )) return

    setEnrollmentActionId(enrollment.id)
    setError('')
    try {
      const updated = await api.post(`/enrollments/${enrollment.id}/status/`, { is_active: isActive })
      setEnrollments((current) => current.map((item) => item.id === updated.id ? updated : item))
      toast(`${studentName}'s access to ${courseName} was ${isActive ? 'restored' : 'deactivated'}.`, 'success')
    } catch (err) {
      setError(err.message || `Unable to ${action} this student's course access.`)
    } finally {
      setEnrollmentActionId(null)
    }
  }

  return (
    <DashboardLayout navItems={navItems} user={{ name: auth?.email || 'Instructor' }}>
      <Helmet><meta name="robots" content="noindex, nofollow" /></Helmet>

      <div className="space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">{isAdmin ? 'Platform operations' : 'Roster'}</p>
            <h1 className="mt-1 text-3xl font-bold text-ink">{isAdmin ? 'Learner directory' : 'Students'}</h1>
            <p className="mt-1 text-sm text-text-muted">
              {isAdmin ? 'Review learner access, enrollment coverage, and progress across the platform.' : 'Review learner enrollment and manage your roster.'}
            </p>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap gap-2">
              <a
                href={djangoAdminUrl()}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center rounded-xl border border-line bg-paper px-4 py-2.5 text-sm font-semibold text-ink no-underline hover:bg-panel"
              >
                Add Student
              </a>
              <button
                type="button"
                onClick={() => exportStudents(allStudents, `students-${new Date().toISOString().slice(0, 10)}.csv`)}
                disabled={!allStudents.length}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download size={16} aria-hidden="true" />
                Export CSV
              </button>
            </div>
          )}
        </header>

        {error && <div className="rounded-lg border border-line bg-coral-tint px-4 py-3 text-sm text-coral-dim" role="alert">{error}</div>}

        {!isAdmin ? (
          <div className="dg-card rounded-2xl border border-line bg-paper p-6">
            <label className="mb-1.5 block text-sm font-medium text-ink">Course</label>
            <select
              value={courseId}
              onChange={(e) => handleSelectCourse(e.target.value)}
              className="w-full max-w-sm rounded-md border border-line bg-paper px-3 py-2 text-sm text-ink"
            >
              <option value="">Select a course…</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                { label: 'Total students', value: allStudents.length, icon: Users },
                { label: 'Enrolled', value: enrolledStudentCount, icon: BookOpen },
                { label: 'Not enrolled', value: notEnrolledStudentCount, icon: Users },
              ].map(({ label, value, icon: Icon }) => (
                <div key={label} className="dg-card flex items-center gap-4 rounded-2xl border border-line bg-paper p-5">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-panel text-primary">
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm text-text-muted">{label}</p>
                    <p className="text-2xl font-bold text-ink">{value}</p>
                  </div>
                </div>
              ))}
            </div>

            <section className="dg-card overflow-hidden rounded-2xl border border-line bg-paper" aria-label="Registered students">
              <div className="space-y-4 border-b border-line p-5">
                <div>
                  <h2 className="text-lg font-semibold text-ink">All registered students</h2>
                  <p className="mt-1 text-sm text-text-dim">Includes learners who are not yet enrolled in any course.</p>
                </div>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <label className="relative block w-full md:max-w-sm">
                    <span className="sr-only">Search students</span>
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-dim" aria-hidden="true" />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => { setSearch(event.target.value); setPage(1) }}
                      placeholder="Search name, email or course"
                      className="w-full rounded-xl border border-line bg-paper py-2.5 pl-9 pr-3 text-sm text-ink"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2" aria-label="Filter students by enrollment">
                    {[
                      { value: 'all', label: `All (${allStudents.length})` },
                      { value: 'enrolled', label: `Enrolled (${enrolledStudentCount})` },
                      { value: 'not-enrolled', label: `Not enrolled (${notEnrolledStudentCount})` },
                    ].map((filter) => (
                      <button
                        key={filter.value}
                        type="button"
                        aria-pressed={enrollmentFilter === filter.value}
                        onClick={() => { setEnrollmentFilter(filter.value); setPage(1) }}
                        className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                          enrollmentFilter === filter.value
                            ? 'border-primary bg-primary-light text-primary'
                            : 'border-line bg-paper text-text-muted hover:bg-panel'
                        }`}
                      >
                        {filter.label}
                      </button>
                    ))}
                  </div>
                </div>
                {selectedStudentIds.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-panel px-3 py-2.5">
                    <p className="text-sm font-medium text-ink" role="status">
                      {selectedStudentIds.length} student{selectedStudentIds.length === 1 ? '' : 's'} selected
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={draftEmail}
                        className="inline-flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 text-sm font-semibold text-ink hover:bg-slate-50"
                      >
                        <Mail size={15} aria-hidden="true" />
                        Draft email
                      </button>
                      <button
                        type="button"
                        onClick={() => exportStudents(selectedStudents, `selected-students-${new Date().toISOString().slice(0, 10)}.csv`)}
                        className="inline-flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 text-sm font-semibold text-ink hover:bg-slate-50"
                      >
                        <Download size={15} aria-hidden="true" />
                        Export selected
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds([])}
                        className="rounded-lg px-3 py-2 text-sm font-semibold text-primary hover:underline"
                      >
                        Clear selection
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {filteredStudents.length ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                      <thead className="bg-panel">
                        <tr>
                          <th className="w-12 border-b border-line px-4 py-3">
                            <input
                              type="checkbox"
                              aria-label="Select all students on this page"
                              checked={allVisibleSelected}
                              onChange={togglePageSelection}
                              className="h-4 w-4 rounded border-line accent-primary"
                            />
                          </th>
                          <th scope="col" className="border-b border-line px-4 py-3 font-semibold text-text-muted">Student</th>
                          <th scope="col" className="border-b border-line px-4 py-3 font-semibold text-text-muted">Enrollment</th>
                          <th scope="col" className="border-b border-line px-4 py-3 font-semibold text-text-muted">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageStudents.map((student) => {
                          const name = getStudentName(student)
                          const enrolledCourses = student.enrolled_courses || []
                          return (
                            <tr key={student.id} className="hover:bg-slate-50">
                              <td className="border-b border-line px-4 py-3">
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${name}`}
                                  checked={selectedStudentIds.includes(String(student.id))}
                                  onChange={() => toggleStudentSelection(student.id)}
                                  className="h-4 w-4 rounded border-line accent-primary"
                                />
                              </td>
                              <td className="border-b border-line px-4 py-3">
                                <div className="flex items-center gap-3">
                                  <ProfilePhoto
                                    photoPath={student.profile_photo}
                                    alt={`${name} profile photo`}
                                    className="h-10 w-10 shrink-0 rounded-full object-cover"
                                    fallback={getInitials(name) || 'S'}
                                    fallbackClassName="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-light text-sm font-bold text-primary"
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-ink">{name}</p>
                                    {student.email ? (
                                      <a className="break-all text-xs text-primary no-underline hover:underline" href={`mailto:${encodeURIComponent(student.email)}`}>
                                        {student.email}
                                      </a>
                                    ) : <p className="text-xs text-text-dim">No email address</p>}
                                  </div>
                                </div>
                              </td>
                              <td className="border-b border-line px-4 py-3">
                                {enrolledCourses.length ? (
                                  <div>
                                    <p className="mb-1 text-xs font-medium text-text-muted">
                                      {enrolledCourses.length} course{enrolledCourses.length === 1 ? '' : 's'} enrolled
                                    </p>
                                    <p className="text-sm text-ink">{enrolledCourses.map((course) => course.title).join(' · ')}</p>
                                  </div>
                                ) : (
                                  <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                                    Not enrolled yet
                                  </span>
                                )}
                              </td>
                              <td className="border-b border-line px-4 py-3">
                                {student.email ? (
                                  <a
                                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary no-underline hover:underline"
                                    href={`mailto:${encodeURIComponent(student.email)}`}
                                  >
                                    <Mail size={15} aria-hidden="true" />
                                    Email
                                  </a>
                                ) : <span className="text-sm text-text-dim">Unavailable</span>}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-text-muted" role="status">
                      Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filteredStudents.length)} of {filteredStudents.length} students
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                        disabled={currentPage === 1}
                        aria-label="Previous page"
                        className="rounded-lg border border-line p-2 text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft size={17} aria-hidden="true" />
                      </button>
                      <span className="text-sm text-text-muted">Page {currentPage} of {pageCount}</span>
                      <button
                        type="button"
                        onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                        disabled={currentPage === pageCount}
                        aria-label="Next page"
                        className="rounded-lg border border-line p-2 text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronRight size={17} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <p className="mx-4 my-4 rounded-xl border border-dashed border-accent-teal-border bg-accent-teal-soft/60 px-5 py-8 text-center text-sm text-slate-600" role="status">
                  {allStudents.length ? 'No students match your search and filters.' : 'No registered students yet.'}
                </p>
              )}
            </section>
          </>
        )}

        {courseId && (
          <div className="dg-card rounded-2xl border border-line bg-paper p-5">
            {enrollments.length ? (
              <ExpandableList items={enrollments} label="students" listClassName="divide-y divide-line">
                {(enrollment) => (
                  <div key={enrollment.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProfilePhoto
                        photoPath={enrollment.student_profile_photo}
                        alt={`${enrollment.student_name || enrollment.student_email} profile photo`}
                        className="h-10 w-10 shrink-0 rounded-full object-cover"
                        fallback={getInitials(enrollment.student_name || enrollment.student_email || '') || 'S'}
                        fallbackClassName="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-light text-sm font-bold text-primary"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">{enrollment.student_name || enrollment.student_email}</p>
                        <p className="text-xs text-text-dim">{enrollment.student_email}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        enrollment.is_active
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-amber-50 text-amber-800'
                      }`}>
                        {enrollment.is_active ? 'Active' : 'Deactivated'}
                      </span>
                      <p className="text-xs text-text-dim">Enrolled {new Date(enrollment.enrolled_at).toLocaleDateString()}</p>
                      <button
                        type="button"
                        onClick={() => void setEnrollmentActive(enrollment)}
                        disabled={enrollmentActionId === enrollment.id}
                        aria-label={`${enrollment.is_active ? 'Deactivate' : 'Restore'} ${enrollment.student_name || enrollment.student_email}'s access to this course`}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:cursor-wait disabled:opacity-60 ${
                          enrollment.is_active
                            ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                            : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                        }`}
                      >
                        {enrollment.is_active
                          ? <Ban size={14} aria-hidden="true" />
                          : <UserCheck size={14} aria-hidden="true" />}
                        {enrollmentActionId === enrollment.id
                          ? 'Saving…'
                          : enrollment.is_active ? 'Deactivate access' : 'Restore access'}
                      </button>
                    </div>
                  </div>
                )}
              </ExpandableList>
            ) : <p className="rounded-xl border border-dashed border-accent-teal-border bg-accent-teal-soft/60 px-4 py-3 text-sm text-slate-600" role="status">Your students will appear here when someone enrolls in this course.</p>}
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
