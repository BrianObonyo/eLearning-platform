import { Helmet } from 'react-helmet-async'
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  GraduationCap,
  Pencil,
  ShieldCheck,
  Users,
} from 'lucide-react'
import Logo from './components/Logo.jsx'
import { Link } from 'react-router-dom'
import './Landing.css'

const SITE_URL = window.location.origin

const topics = ['Web development', 'Python', 'Data and AI', 'Cloud', 'Cybersecurity', 'DevOps']

const heroBenefits = ['Hands-on labs', 'One secure sign-in', 'Progress that moves with you']

const workspacePreviewItems = [
  { icon: BookOpen, title: 'Courses and labs', detail: 'Follow a clear learning path', progress: 62 },
  { icon: Check, title: 'Projects and assessments', detail: 'Put new skills into action' },
  { icon: BarChart3, title: 'Progress and achievements', detail: 'See how far you have come' },
]

const highlights = [
  {
    icon: BookOpen,
    title: 'Structured learning journeys',
    text: 'Every course is broken into clear modules, labs, and assessments so students know what to do next.',
  },
  {
    icon: BarChart3,
    title: 'Progress visibility',
    text: 'Learners and instructors can quickly see what is complete, due, and ready for feedback.',
  },
  {
    icon: Users,
    title: 'Focused by design',
    text: 'Learners, instructors, and administrators each get clear tools and a workspace shaped around their work.',
  },
]

const roles = [
  { icon: GraduationCap, title: 'Learner', detail: 'Your courses and progress' },
  { icon: Pencil, title: 'Instructor', detail: 'Your classes and feedback' },
  { icon: Users, title: 'Administrator', detail: 'Your people and settings' },
]

export default function Landing() {
  return (
    <div className="lp-page">
      <Helmet>
        <title>Optimum ERP LMS</title>
        <meta
          name="description"
          content="A secure learning workspace for students, instructors, and administrators."
        />
        <link rel="canonical" href={SITE_URL} />
      </Helmet>

      <header className="lp-header">
        <div className="lp-wrap lp-header-row">
          <Link to="/" aria-label="Optimum LMS home"><Logo tone="light" height={36} /></Link>

          <nav className="lp-nav" aria-label="Account">
            <Link to="/register" className="lp-ghost">Create an account</Link>
            <Link to="/login" className="lp-btn lp-btn-sm">Sign in</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-in">
            <div>
              <h1>Build the skills. Ship the work.</h1>
              <p className="lp-lead">
                Learn to code, build real projects, and keep your progress moving. Optimum LMS brings your tech courses,
                labs, and achievements together in one focused space.
              </p>

              <div className="lp-actions">
                <Link to="/login" className="lp-btn lp-btn-gold">
                  Sign in to your workspace
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
                <Link to="/register" className="lp-link">
                  New to Optimum? Register as a learner or instructor
                </Link>
              </div>

              <ul className="lp-benefits">
                {heroBenefits.map((benefit) => (
                  <li key={benefit}>
                    <Check size={16} aria-hidden="true" />
                    {benefit}
                  </li>
                ))}
              </ul>
            </div>

            <aside className="lp-preview" aria-label="Illustrative Optimum LMS workspace preview">
              <div className="lp-pv-top">
                <span>
                  <span className="lp-ic"><BookOpen size={16} aria-hidden="true" /></span>
                  Optimum learning
                </span>
                <span className="lp-tag">Sample</span>
              </div>

              <div className="lp-pv-intro">
                <p>Your learning space</p>
                <h2>One clear next step.</h2>
                <span>Everything you need to keep moving, all in one place.</span>
              </div>

              {workspacePreviewItems.map(({ icon: Icon, title, detail, progress }) => (
                <div className="lp-item" key={title}>
                  <span className="lp-ic"><Icon size={17} aria-hidden="true" /></span>
                  <div>
                    <strong>{title}</strong>
                    <small>{detail}</small>
                    {progress != null && (
                      <div className="lp-progress-line">
                        <div
                          className="lp-bar"
                          role="progressbar"
                          aria-label="Illustrative course completion"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={progress}
                        >
                          <i style={{ width: `${progress}%` }} />
                        </div>
                        <small>{progress}%</small>
                      </div>
                    )}
                  </div>
                  <ArrowRight size={15} aria-hidden="true" />
                </div>
              ))}

              <p className="lp-note">
                <ShieldCheck size={13} aria-hidden="true" />
                Illustrative preview — your workspace reflects your own learning activity.
              </p>
            </aside>
          </div>
        </section>

        <section className="lp-topics" aria-label="Course topics">
          <ul>
            {topics.map((topic) => <li key={topic}>{topic}</li>)}
          </ul>
        </section>

        <section className="lp-sec" aria-labelledby="lp-highlights-title">
          <div className="lp-wrap">
            <div className="lp-sh">
              <h2 id="lp-highlights-title">Clear structure. Better momentum. Better outcomes.</h2>
              <p>Courses, labs and progress sit together, so everyone knows what is done and what comes next.</p>
            </div>

            <div className="lp-cols">
              {highlights.map(({ icon: Icon, title, text }) => (
                <div key={title} className="lp-col">
                  <span className="lp-ic"><Icon size={22} aria-hidden="true" /></span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-sec" aria-labelledby="lp-account-title">
          <div className="lp-wrap">
            <div className="lp-cta">
              <div>
                <h2 id="lp-account-title">No role to choose. Just sign in.</h2>
                <p>Optimum detects the role on your account and opens the matching workspace automatically.</p>
                <Link to="/login" className="lp-btn lp-btn-gold">
                  Go to sign in <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </div>

              <div>
                {roles.map(({ icon: Icon, title, detail }) => (
                  <div className="lp-rr" key={title}>
                    <span className="lp-ic"><Icon size={20} aria-hidden="true" /></span>
                    <div>
                      <strong>{title}</strong>
                      <small>{detail}</small>
                    </div>
                    <ArrowRight size={15} aria-hidden="true" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-row">
          <b>Optimum ERP LMS</b>
          <span>One secure sign-in · Your workspace, automatically</span>
        </div>
      </footer>
    </div>
  )
}