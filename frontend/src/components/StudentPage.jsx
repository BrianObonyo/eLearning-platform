import { Helmet } from 'react-helmet-async'
import { Sparkles } from 'lucide-react'
import DashboardLayout from './DashboardLayout.jsx'
import { useAuth } from '../context/useAuth.js'
import '../styles/StudentExperience.css'

export default function StudentPage({
  title,
  description,
  children,
  profile,
  fetchStudentProfile = true,
  role: roleProp,
}) {
  const { auth } = useAuth()
  const role = roleProp || auth?.role || 'student'
  return (
    <DashboardLayout
      user={{ name: auth?.email || 'Student' }}
      studentProfile={profile}
      fetchStudentProfile={fetchStudentProfile}
      role={role}
    >
      <Helmet>
        <title>{title} — Optimum LMS</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="student-page-shell space-y-6" data-role={role}>
        <header className="student-page-header">
          <p className="student-page-kicker text-xs font-semibold uppercase tracking-[0.16em] text-blue-600">{role} workspace</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{title}</h1>
          {description && <p className="student-page-description mt-1 max-w-2xl text-sm text-slate-600">{description}</p>}
        </header>
        {children}
      </div>
    </DashboardLayout>
  )
}

export function StudentPageMessage({ children, tone = 'neutral', role, variant = 'message', icon: Icon = Sparkles, title, action }) {
  if (variant === 'empty' && tone === 'neutral') {
    return (
      <section className="flex flex-col items-center rounded-3xl border border-accent-teal-border bg-linear-to-br from-blue-50 via-white to-accent-teal-soft px-5 py-8 text-center sm:px-8" role={role || 'status'}>
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-accent-teal shadow-sm">
          <Icon size={22} aria-hidden="true" />
        </span>
        {title && <h2 className="mt-4 text-base font-bold text-slate-900">{title}</h2>}
        <div className={`max-w-xl text-sm leading-relaxed text-slate-600 ${title ? 'mt-1' : 'mt-3'}`}>{children}</div>
        {action && <div className="mt-4">{action}</div>}
      </section>
    )
  }

  const styles = {
    neutral: 'border-slate-200 bg-white text-slate-600',
    error: 'border-rose-200 bg-rose-50 text-rose-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  }
  return (
    <div className={`rounded-2xl border px-4 py-3 text-sm ${styles[tone]}`} role={role || (tone === 'error' ? 'alert' : 'status')}>
      {children}
    </div>
  )
}
