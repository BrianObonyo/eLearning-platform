import { Helmet } from 'react-helmet-async'
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  GraduationCap,
  Pencil,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import Logo from './components/Logo.jsx'
import './Landing.css'

const SITE_URL = window.location.origin

const roles = [
  { icon: GraduationCap, title: 'Learners', detail: 'Courses and progress' },
  { icon: Pencil, title: 'Instructors', detail: 'Content and feedback' },
  { icon: Users, title: 'Admins', detail: 'Approvals and oversight' },
]

const workspacePreviewItems = [
  { icon: BookOpen, title: 'Courses and lessons', detail: 'Follow a structured learning path', progress: 62 },
  { icon: Check, title: 'Assignments and practice', detail: 'Apply what you are learning' },
  { icon: BarChart3, title: 'Progress and achievements', detail: 'See the work you have completed' },
]

export default function Landing() {
  return (
    <div className="lp-page">
      <Helmet>
        <title>Optimum ERP LMS</title>
        <meta
          name="description"
          content="A focused learning platform for students, instructors, and administrators."
        />
        <link rel="canonical" href={SITE_URL} />
      </Helmet>

      <header id="top" className="lp-header">
        <div className="lp-wrap lp-header-row">
          <Link to="/" className="lp-brand" aria-label="Optimum LMS home">
            <Logo tone="light" height={34} />
          </Link>

          <nav className="lp-nav" aria-label="Main navigation">
            <Link to="/register" className="lp-nav-link lp-register-link">Create account</Link>
            <Link to="/login" className="lp-btn lp-btn-sm">
              Sign in <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-orbit" aria-hidden="true" />
          <div className="lp-wrap lp-hero-in">
            <div className="lp-hero-copy">
              <p className="lp-eyebrow"><Sparkles size={15} aria-hidden="true" /> Learning built for forward motion</p>
              <h1>Learn with purpose.<br /><span>Build with confidence.</span></h1>
              <p className="lp-lead">
                Bring courses, hands-on practice, and meaningful progress together in one clear learning space.
              </p>

              <div className="lp-actions">
                <Link to="/login" className="lp-btn lp-btn-primary">
                  Open your workspace <ArrowRight size={17} aria-hidden="true" />
                </Link>
                <Link to="/register" className="lp-secondary-link">
                  New to Optimum? Create an account
                </Link>
              </div>

              <ul className="lp-benefits" aria-label="Platform benefits">
                <li><Check size={16} aria-hidden="true" /> Structured courses</li>
                <li><Check size={16} aria-hidden="true" /> Hands-on labs</li>
                <li><Check size={16} aria-hidden="true" /> One secure sign-in</li>
              </ul>

              <div className="lp-role-band" aria-label="Workspaces by role">
                {roles.map(({ icon: Icon, title, detail }) => (
                  <article className="lp-role-item" key={title}>
                    <span className="lp-role-icon"><Icon size={17} aria-hidden="true" /></span>
                    <span className="lp-role-copy">
                      <strong>{title}</strong>
                      <small>{detail}</small>
                    </span>
                  </article>
                ))}
              </div>
            </div>

            <aside className="lp-preview" aria-label="Illustrative Optimum LMS workspace preview">
              <div className="lp-preview-topbar">
                <span className="lp-preview-window-dots" aria-hidden="true"><i /><i /><i /></span>
                <span className="lp-preview-caption">YOUR LEARNING SPACE</span>
                <span className="lp-tag">Sample</span>
              </div>

              <div className="lp-preview-heading">
                <span className="lp-preview-mark"><BookOpen size={18} aria-hidden="true" /></span>
                <div>
                  <p>Welcome back</p>
                  <h2>Keep your momentum.</h2>
                </div>
              </div>

              <div className="lp-preview-course">
                <div className="lp-preview-course-top">
                  <span>CONTINUE LEARNING</span>
                  <span>62%</span>
                </div>
                <strong>Full-stack foundations</strong>
                <div className="lp-bar" role="progressbar" aria-label="Illustrative course completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={62}>
                  <i style={{ width: '62%' }} />
                </div>
                <small>Next up: Build a responsive page</small>
              </div>

              <div className="lp-preview-list">
                {workspacePreviewItems.map(({ icon: Icon, title, detail, progress }) => (
                  <div className="lp-item" key={title}>
                    <span className="lp-item-icon"><Icon size={17} aria-hidden="true" /></span>
                    <div className="lp-item-copy">
                      <strong>{title}</strong>
                      <small>{detail}</small>
                      {progress != null && (
                        <div className="lp-item-progress">
                          <span className="lp-mini-bar"><i style={{ width: `${progress}%` }} /></span>
                          <small>{progress}%</small>
                        </div>
                      )}
                    </div>
                    <ArrowRight size={15} aria-hidden="true" />
                  </div>
                ))}
              </div>

              <p className="lp-note">
                <ShieldCheck size={14} aria-hidden="true" />
                An illustrative preview of a learner workspace.
              </p>
            </aside>
          </div>
        </section>

      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-row">
          <Link to="/" aria-label="Optimum LMS home"><Logo tone="light" height={28} /></Link>
          <span>One secure sign-in · Your learning workspace</span>
          <a href="#top" className="lp-back-to-top">Back to top ↑</a>
        </div>
      </footer>
    </div>
  )
}
