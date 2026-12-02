import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, CheckCircle2, Compass, LockKeyhole, RotateCw, Sparkles } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import LearningPath from '../components/LearningPath.jsx'
import StudentPage, { StudentPageMessage } from '../components/StudentPage.jsx'
import { fetchStudentDashboardData } from '../api/dashboardData.js'
import '../styles/StudentExperience.css'

export default function StudentLearningPath() {
  const [data, setData] = useState(null)
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let cancelled = false
    fetchStudentDashboardData()
      .then((result) => {
        if (cancelled) return
        setData(result)
        setSelectedCourseId((current) => current || result.current_course?.course_id || '')
        setError('')
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Your learning path could not be loaded.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [reload])

  const courses = data?.enrolled_courses || []
  const course = courses.find((item) => String(item.course_id) === String(selectedCourseId)) || data?.current_course || null
  const modules = course?.modules || []
  const completedModules = modules.filter((module) => ['done', 'mastered'].includes(module.status)).length
  const lockedModules = modules.filter((module) => module.status === 'locked').length
  const progressPercent = Math.min(100, Math.max(0, Number(course?.progress_percent) || 0))
  const nextModule = modules.find((module) => ['current', 'active'].includes(module.status))

  function retryLoad() {
    setError('')
    setLoading(true)
    setReload((value) => value + 1)
  }

  function resumeLearning() {
    if (!course) return
    if (course.current_lesson_id) {
      navigate(`/dashboard/student/lessons/${course.current_lesson_id}`)
      return
    }
    navigate(`/dashboard/student/courses/${course.course_id}`)
  }

  return (
    <StudentPage title="Learning path" description="A focused map of your course milestones and the next step in your learning.">
      <div className="student-learning-path-page">
        {loading && <StudentPageMessage>Loading your course milestones…</StudentPageMessage>}
        {error && (
          <StudentPageMessage tone="error">
            {error}
            <button type="button" className="ml-3 inline-flex items-center gap-1 font-semibold underline" onClick={retryLoad}>
              <RotateCw size={13} aria-hidden="true" /> Try again
            </button>
          </StudentPageMessage>
        )}
        {!loading && !error && !course && (
          <StudentPageMessage
            variant="empty"
            icon={Compass}
            title="Your next chapter starts with a course"
            action={(
              <button type="button" onClick={() => navigate('/dashboard/student/courses')} className="student-experience-primary-button">
                Browse courses <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
          >
            Enroll in a course to see its milestones and track your progress along the way.
          </StudentPageMessage>
        )}
        {!loading && !error && course && (
          <>
            <section className="student-experience-hero student-learning-path-hero">
              <div className="student-experience-hero-copy">
                <p className="student-experience-kicker"><Compass size={14} aria-hidden="true" /> LEARNING MAP</p>
                <h2>{course.course_title}</h2>
                <p>
                  {nextModule
                    ? `Your next milestone is ${nextModule.title}. Keep moving one step at a time.`
                    : modules.length
                      ? 'You have completed every available milestone in this course.'
                      : 'Your course milestones will appear here once they are available.'}
                </p>
                <button type="button" onClick={resumeLearning} className="student-experience-light-button">
                  {course.current_lesson_id ? 'Continue learning' : 'Open course'} <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="student-path-summary">
                {courses.length > 1 && (
                  <label className="student-path-course-select">
                    <span>Course</span>
                    <select value={course.course_id} onChange={(event) => setSelectedCourseId(event.target.value)}>
                      {courses.map((item) => (
                        <option key={item.course_id} value={item.course_id}>{item.course_title}</option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="student-path-progress-heading">
                  <span className="student-path-progress-ring" aria-hidden="true"><strong>{progressPercent}%</strong></span>
                  <span><strong>Course progress</strong><small>{completedModules} of {modules.length} milestones complete</small></span>
                </div>
                <div className="student-path-progress-track" role="progressbar" aria-label="Course progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}>
                  <span style={{ width: `${progressPercent}%` }} />
                </div>
                <div className="student-path-summary-stats">
                  <span><CheckCircle2 size={15} aria-hidden="true" /> {completedModules} complete</span>
                  <span><LockKeyhole size={15} aria-hidden="true" /> {lockedModules} locked</span>
                </div>
              </div>
            </section>

            <section className="student-experience-panel student-path-milestones" aria-labelledby="student-path-milestones-heading">
              <div className="student-experience-panel-heading">
                <div>
                  <p className="student-experience-panel-kicker">COURSE MILESTONES</p>
                  <h2 id="student-path-milestones-heading">Your route through the course</h2>
                  <p>Select an unlocked module to continue. Locked milestones open as you complete earlier work.</p>
                </div>
                <span className="student-path-module-count"><BookOpen size={15} aria-hidden="true" /> {modules.length} modules</span>
              </div>
              {modules.length ? (
                <LearningPath
                  modules={modules}
                  onSelectModule={(module) => {
                    if (module.status !== 'locked') {
                      navigate(`/dashboard/student/courses/${course.course_id}?module=${module.module_id}`)
                    }
                  }}
                />
              ) : (
                <StudentPageMessage variant="empty" icon={Sparkles} title="Milestones are on their way">
                  This course does not have any published modules yet. Check back when your instructor adds the course content.
                </StudentPageMessage>
              )}
            </section>
          </>
        )}
      </div>
    </StudentPage>
  )
}
