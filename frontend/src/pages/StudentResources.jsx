import { useEffect, useState } from 'react'
import { Download, ExternalLink, FileText, RotateCw, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import StudentPage, { StudentPageMessage } from '../components/StudentPage.jsx'
import { api } from '../lib/api.js'

function formatUploadDate(value) {
  if (!value) return 'Course material'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Course material' : `Added ${date.toLocaleDateString()}`
}

export default function StudentResources() {
  const [resources, setResources] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(null)
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let cancelled = false
    api.get('/lesson-attachments/')
      .then((data) => {
        if (!cancelled) setResources(Array.isArray(data) ? data : data.results || [])
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Course resources could not be loaded.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [reload])

  async function download(resource) {
    setError('')
    setDownloading(resource.id)
    try {
      await api.download(resource.download_url.replace(/^\/api/, ''), `${resource.title || 'course-resource'}.pdf`)
    } catch (err) {
      setError(err.message || 'The resource could not be downloaded.')
    } finally {
      setDownloading(null)
    }
  }

  const filteredResources = resources.filter((resource) => {
    const searchText = `${resource.title || ''} ${resource.file_name || ''} ${resource.uploaded_by_name || ''}`.toLowerCase()
    return searchText.includes(query.trim().toLowerCase())
  })
  const downloadableCount = resources.filter((resource) => resource.download_url).length
  const externalCount = resources.filter((resource) => !resource.download_url && resource.external_url).length

  return (
    <StudentPage title="Course resources" description="Handouts and reading materials from lessons available to you.">
      <div className="student-resources-page">
        <section className="student-resource-library-hero">
          <div className="student-resource-library-copy">
            <span className="student-resource-library-icon" aria-hidden="true"><FileText size={21} /></span>
            <div>
              <p className="student-experience-panel-kicker">YOUR COURSE LIBRARY</p>
              <h2>Resources, ready when you are.</h2>
              <p>Find and use the lesson materials your instructors have shared.</p>
            </div>
          </div>
          <div className="student-resource-library-stats" aria-label={`${resources.length} resources: ${downloadableCount} downloads and ${externalCount} external links`}>
            <span><strong>{resources.length}</strong><small>Available</small></span>
            <span><strong>{downloadableCount}</strong><small>Downloads</small></span>
            <span><strong>{externalCount}</strong><small>Links</small></span>
          </div>
        </section>

        <label className="student-resource-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search resources</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by title or file name"
          />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search">Clear</button>}
        </label>

        {loading && <StudentPageMessage>Loading course resources…</StudentPageMessage>}
        {error && (
          <StudentPageMessage tone="error">
            {error}
            <button type="button" className="ml-3 inline-flex items-center gap-1 font-semibold underline" onClick={() => { setError(''); setLoading(true); setReload((value) => value + 1) }}>
              <RotateCw size={13} aria-hidden="true" /> Try again
            </button>
          </StudentPageMessage>
        )}
        {!loading && !error && !resources.length && (
          <StudentPageMessage
            variant="empty"
            icon={FileText}
            title="Your resource shelf is waiting"
            action={<Link to="/dashboard/student/courses" className="student-experience-primary-button">Browse courses <span aria-hidden="true">→</span></Link>}
          >
            Handouts and reading materials from your lessons will be collected here as you learn.
          </StudentPageMessage>
        )}
        {!loading && !error && resources.length > 0 && filteredResources.length === 0 && (
          <StudentPageMessage variant="empty" icon={Search} title="No matching resources">
            Try a different title, file name, or uploader.
          </StudentPageMessage>
        )}
        {!loading && !error && filteredResources.length > 0 && (
          <section className="student-resource-grid" aria-label={`${filteredResources.length} course resources`}>
            {filteredResources.map((resource) => (
              <article key={resource.id} className="student-resource-card">
                <div className="student-resource-card-top">
                  <span className="student-resource-file-icon"><FileText size={21} aria-hidden="true" /></span>
                  <span className="student-resource-kind">{resource.download_url ? 'FILE' : 'LINK'}</span>
                </div>
                <div className="student-resource-card-copy">
                  <h2>{resource.title}</h2>
                  <p>{resource.file_name || 'Lesson attachment'}</p>
                </div>
                <div className="student-resource-card-footer">
                  <span>{formatUploadDate(resource.uploaded_at)}</span>
                  {resource.download_url ? (
                    <button
                      type="button"
                      disabled={downloading === resource.id}
                      onClick={() => download(resource)}
                      className="student-resource-action"
                    >
                      <Download size={15} aria-hidden="true" />
                      {downloading === resource.id ? 'Preparing…' : 'Download'}
                    </button>
                  ) : resource.external_url ? (
                    <a href={resource.external_url} target="_blank" rel="noopener noreferrer" className="student-resource-action">
                      <ExternalLink size={15} aria-hidden="true" /> Open link
                    </a>
                  ) : (
                    <span className="student-resource-unavailable">Unavailable</span>
                  )}
                </div>
              </article>
            ))}
          </section>
        )}
      </div>
    </StudentPage>
  )
}
