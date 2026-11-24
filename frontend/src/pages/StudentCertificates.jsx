import { useEffect, useState } from 'react'
import { Award, ArrowUpRight, Copy, Download, Eye, EyeOff, RotateCw, ShieldCheck, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import StudentPage, { StudentPageMessage } from '../components/StudentPage.jsx'
import { api } from '../lib/api.js'
import { useToast } from '../hooks/useToast.js'

export default function StudentCertificates() {
  const toast = useToast()
  const [certificates, setCertificates] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState('')
  const [updatingVisibility, setUpdatingVisibility] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    api.get('/engagement/me/')
      .then((data) => { if (!cancelled) setCertificates(data.certificates || []) })
      .catch((err) => { if (!cancelled) setError(err.message || 'Certificates could not be loaded.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [reload])

  async function download(certificate) {
    setError('')
    setDownloading(certificate.certificate_number)
    try {
      await api.download(
        `/engagement/certificates/${certificate.certificate_number}/download/`,
        `certificate-${certificate.certificate_number}.pdf`,
      )
    } catch (err) {
      setError(err.message || 'Certificate download failed.')
    } finally {
      setDownloading('')
    }
  }

  async function updateVisibility(certificate) {
    setError('')
    setUpdatingVisibility(certificate.certificate_number)
    try {
      const updated = await api.post(
        `/engagement/certificates/${certificate.certificate_number}/visibility/`,
        { public_name_visible: !certificate.public_name_visible },
      )
      setCertificates((current) => current.map((item) => (
        item.certificate_number === updated.certificate_number ? updated : item
      )))
      toast(updated.public_name_visible
        ? 'Your name is now visible on public verification.'
        : 'Your name is hidden on public verification.')
    } catch (err) {
      setError(err.message || 'Name visibility could not be updated.')
    } finally {
      setUpdatingVisibility('')
    }
  }

  async function copyVerificationLink(certificate) {
    const url = `${window.location.origin}/verify/${certificate.certificate_number}`
    try {
      await navigator.clipboard.writeText(url)
      toast('Verification link copied.')
    } catch {
      toast('Could not copy the link. Check browser clipboard permissions.', 'error')
    }
  }

  return (
    <StudentPage title="Certificates" description="View and download certificates issued for your completed courses.">
      {loading && <StudentPageMessage>Loading certificates…</StudentPageMessage>}
      {error && (
        <StudentPageMessage tone="error">
          {error}
          <button type="button" className="ml-3 inline-flex items-center gap-1 font-semibold underline" onClick={() => { setError(''); setLoading(true); setReload((value) => value + 1) }}><RotateCw size={13} /> Try again</button>
        </StudentPageMessage>
      )}
      {!loading && !error && !certificates.length && (
        <section className="dg-card flex flex-col items-center rounded-3xl border border-accent-teal-border bg-linear-to-br from-blue-50 via-white to-accent-teal-soft p-8 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white text-accent-teal shadow-sm"><Award size={28} aria-hidden="true" /></span>
          <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Every expert was once a beginner</p>
          <h2 className="mt-1 font-bold text-slate-900">Your next achievement starts here</h2>
          <p className="mt-1 max-w-md text-sm text-slate-600">Complete the required work in an enrolled course and your certificate will be waiting right here.</p>
          <Link to="/dashboard/student/courses" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800">Explore my courses <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </section>
      )}
      {!loading && certificates.length > 0 && (
        <section className="grid gap-4 lg:grid-cols-2">
          {certificates.map((certificate) => (
            <article key={certificate.certificate_number} className="dg-card overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="certificate-preview px-5 py-4">
                <div className="certificate-preview-inner">
                  <ShieldCheck size={18} aria-hidden="true" />
                  <p className="mt-2 text-[9px] font-bold uppercase tracking-[0.2em]">Certificate of completion</p>
                  <p className="mt-2 text-sm font-serif font-bold">{certificate.student_name}</p>
                  <p className="mt-1 max-w-full truncate text-xs">{certificate.course_title}</p>
                  <p className="mt-3 text-[9px]">Completed {new Date(certificate.completed_at).toLocaleDateString()}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                <div>
                  <h2 className="font-semibold text-slate-900">{certificate.course_title}</h2>
                  <p className="mt-1 text-xs text-slate-600">Issued {new Date(certificate.issued_at).toLocaleDateString()} · {certificate.status}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    Public verification {certificate.public_name_visible ? 'shows your name' : 'hides your name'}.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => updateVisibility(certificate)} disabled={updatingVisibility === certificate.certificate_number} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                    {certificate.public_name_visible
                      ? <EyeOff size={15} aria-hidden="true" />
                      : <Eye size={15} aria-hidden="true" />}
                    {updatingVisibility === certificate.certificate_number
                      ? 'Saving…'
                      : certificate.public_name_visible ? 'Hide name' : 'Show name'}
                  </button>
                  {certificate.status === 'issued' && (
                    <>
                      <button type="button" onClick={() => copyVerificationLink(certificate)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                        <Copy size={15} aria-hidden="true" /> Copy verification link
                      </button>
                      <button type="button" onClick={() => download(certificate)} disabled={downloading === certificate.certificate_number} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                        <Download size={15} aria-hidden="true" /> {downloading === certificate.certificate_number ? 'Preparing…' : 'Download PDF'}
                      </button>
                    </>
                  )}
                  {certificate.status !== 'issued' && (
                    <span className="inline-flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">
                      <XCircle size={15} aria-hidden="true" /> Revoked
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </section>
      )}
    </StudentPage>
  )
}
