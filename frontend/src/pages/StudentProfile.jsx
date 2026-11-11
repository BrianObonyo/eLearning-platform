import { useEffect, useRef, useState } from 'react'
import { Camera, Check, Pencil, RotateCw, UserRound, X } from 'lucide-react'
import ProfilePhoto from '../components/ProfilePhoto.jsx'
import StudentPage, { StudentPageMessage } from '../components/StudentPage.jsx'
import { useAuth } from '../context/useAuth.js'
import { api } from '../lib/api.js'

export default function StudentProfile() {
  const { updateAuthProfile } = useAuth()
  const [profile, setProfile] = useState(null)
  const [bio, setBio] = useState('')
  const [leaderboardOptIn, setLeaderboardOptIn] = useState(false)
  const [photo, setPhoto] = useState(null)
  const [preview, setPreview] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const photoInputRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    api.me()
      .then((result) => {
        if (cancelled) return
        setProfile(result)
        setBio(result.bio || '')
        setLeaderboardOptIn(Boolean(result.leaderboard_opt_in))
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Your profile could not be loaded.')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [reload])

  useEffect(() => {
    if (!preview) return undefined
    return () => URL.revokeObjectURL(preview)
  }, [preview])

  async function saveProfile(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    setSaving(true)
    const form = new FormData()
    form.append('bio', bio)
    form.append('leaderboard_opt_in', String(leaderboardOptIn))
    if (photo) form.append('profile_photo', photo)
    try {
      const updated = await api.patch('/auth/me/', form, { isFormData: true })
      setProfile(updated)
      setBio(updated.bio || '')
      setLeaderboardOptIn(Boolean(updated.leaderboard_opt_in))
      updateAuthProfile(updated)
      setPhoto(null)
      setPreview('')
      if (photoInputRef.current) photoInputRef.current.value = ''
      setEditing(false)
      setNotice('Your profile was saved.')
    } catch (err) {
      setError(err.message || 'Your profile could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const fullName = `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim()
  const initials = fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const hasChanges = Boolean(profile) && (
    bio !== (profile.bio || '')
    || leaderboardOptIn !== Boolean(profile.leaderboard_opt_in)
    || Boolean(photo)
  )

  function cancelEditing() {
    setBio(profile.bio || '')
    setLeaderboardOptIn(Boolean(profile.leaderboard_opt_in))
    setPhoto(null)
    setPreview('')
    if (photoInputRef.current) photoInputRef.current.value = ''
    setError('')
    setEditing(false)
  }

  return (
    <StudentPage title="Profile & privacy" description="Manage how you appear in your learning space and leaderboard." profile={profile} fetchStudentProfile={false}>
      {loading && <StudentPageMessage>Loading your profile…</StudentPageMessage>}
      {error && (
        <StudentPageMessage tone="error">
          {error}
          {!profile && <button type="button" className="ml-3 inline-flex items-center gap-1 font-semibold underline" onClick={() => { setError(''); setLoading(true); setReload((value) => value + 1) }}><RotateCw size={13} /> Try again</button>}
        </StudentPageMessage>
      )}
      {notice && <StudentPageMessage tone="success"><span className="inline-flex items-center gap-2"><Check size={16} />{notice}</span></StudentPageMessage>}
      {!loading && profile && (
        <div className="max-w-4xl space-y-5">
          {!editing && (
            <section className="dg-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-5 bg-linear-to-br from-blue-50 via-white to-accent-teal-soft p-5 sm:flex-row sm:items-center sm:p-7">
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <div className="relative shrink-0">
                    <ProfilePhoto
                      photoPath={profile.profile_photo}
                      alt={fullName || 'Student profile'}
                      className="h-20 w-20 rounded-2xl border-2 border-white object-cover shadow-sm"
                      fallback={initials || <UserRound size={24} />}
                      fallbackClassName="grid h-20 w-20 place-items-center rounded-2xl border-2 border-white bg-blue-100 text-xl font-bold text-blue-800 shadow-sm"
                    />
                    <span className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-blue-700 text-white"><UserRound size={13} aria-hidden="true" /></span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Your profile</p>
                    <h2 className="mt-1 truncate text-xl font-bold text-slate-950">{fullName || profile.username}</h2>
                    <p className="mt-1 truncate text-sm text-slate-600">{profile.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setError(''); setNotice(''); setEditing(true) }}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800"
                >
                  <Pencil size={15} aria-hidden="true" /> Edit profile
                </button>
              </div>

              <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-7">
                <section className="min-w-0">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">About you</h3>
                  {profile.bio ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{profile.bio}</p>
                  ) : (
                    <p className="mt-2 text-sm text-slate-500">No introduction added yet.</p>
                  )}
                </section>
                <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">Leaderboard privacy</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-600">
                    {profile.leaderboard_opt_in
                      ? 'Your name is visible on team and organization leaderboards.'
                      : 'Your name is hidden from team and organization leaderboards.'}
                  </p>
                </section>
              </div>
            </section>
          )}

          {editing && <form onSubmit={saveProfile} className="dg-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <section className="flex flex-col gap-5 border-b border-slate-200 bg-linear-to-br from-blue-50 via-white to-accent-teal-soft p-5 sm:flex-row sm:items-center sm:p-7">
              <div className="flex shrink-0 items-center gap-4">
                <div className="relative">
                  {preview ? (
                    <img src={preview} alt="Selected profile preview" className="h-20 w-20 rounded-2xl border-2 border-white object-cover shadow-sm" />
                  ) : (
                    <ProfilePhoto
                      photoPath={profile.profile_photo}
                      alt={fullName || 'Student profile'}
                      className="h-20 w-20 rounded-2xl border-2 border-white object-cover shadow-sm"
                      fallback={initials || <UserRound size={24} />}
                      fallbackClassName="grid h-20 w-20 place-items-center rounded-2xl border-2 border-white bg-blue-100 text-xl font-bold text-blue-800 shadow-sm"
                    />
                  )}
                  <span className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-blue-700 text-white"><Camera size={13} aria-hidden="true" /></span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Edit profile</p>
                  <h2 className="mt-1 truncate text-xl font-bold text-slate-950">{fullName || profile.username}</h2>
                  <p className="mt-1 truncate text-sm text-slate-600">{profile.email}</p>
                </div>
              </div>
              <p className="text-sm leading-5 text-slate-600 sm:ml-auto sm:max-w-xs sm:text-right">Update your photo, introduction, or leaderboard visibility.</p>
            </section>
          <div className="grid gap-5 p-5 sm:p-7">
            <section className="rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-slate-900">Profile photo</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-600">JPEG, PNG, or WebP up to 5 MB. Your photo is shown to people you message.</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50">
                    <Camera size={15} aria-hidden="true" /> Choose image
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(event) => {
                        const chosen = event.target.files?.[0]
                        if (!chosen) return
                        if (chosen.size > 5 * 1024 * 1024) {
                          setError('Choose a profile image smaller than 5 MB.')
                          event.target.value = ''
                          return
                        }
                        setError('')
                        setPhoto(chosen)
                        setPreview(URL.createObjectURL(chosen))
                      }}
                    />
                  </label>
                  {photo && <button type="button" onClick={() => { setPhoto(null); setPreview(''); if (photoInputRef.current) photoInputRef.current.value = '' }} className="text-sm font-semibold text-slate-600 underline underline-offset-2">Discard</button>}
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <label htmlFor="profile-bio" className="text-sm font-bold text-slate-900">About you</label>
                  <p className="mt-1 text-sm text-slate-600">A few words about your interests or learning goals.</p>
                </div>
                <span className={`text-xs tabular-nums ${bio.length >= 480 ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>{bio.length} / 500</span>
              </div>
              <textarea
                id="profile-bio"
                value={bio}
                maxLength={500}
                rows={5}
                onChange={(event) => setBio(event.target.value)}
                placeholder="What are you learning, or what are you interested in?"
                className="block w-full resize-y rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-3 text-sm leading-6 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-100"
              />
            </section>

            <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={leaderboardOptIn}
                  onChange={(event) => setLeaderboardOptIn(event.target.checked)}
                  className="mt-1 h-4 w-4 accent-blue-700"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">Show my name on team and organization leaderboards</span>
                  <span className="mt-1 block text-sm leading-5 text-slate-600">This is optional. Your XP is not shown to other students unless you opt in.</span>
                </span>
              </label>
            </section>
          </div>

          <footer className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <p className="text-xs text-slate-500">{hasChanges ? 'You have unsaved changes.' : 'Your profile is up to date.'}</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={cancelEditing} disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50">
                <X size={15} aria-hidden="true" /> Cancel
              </button>
              <button type="submit" disabled={saving || !hasChanges} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                <Check size={16} aria-hidden="true" /> {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </footer>
          </form>}
        </div>
      )}
    </StudentPage>
  )
}
