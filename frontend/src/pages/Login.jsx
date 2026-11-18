import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, Link } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { ArrowRight, Award, Check, Eye, EyeOff, Mail, Pencil, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useAuth } from '../context/useAuth.js'
import { useToast } from '../hooks/useToast.js'
import { api } from '../lib/api.js'
import Logo from '../components/Logo.jsx'
import './Login.css'

const pathSteps = [
  { label: 'Courses and lessons', hint: 'Learn at your own pace', icon: Check, state: 'done' },
  { label: 'Assignments and practice', hint: 'Apply what you learned', icon: Pencil, state: 'now' },
  { label: 'Achievements and certificates', hint: 'Earn proof of progress', icon: Award, state: 'next' },
]

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [microsoftEmail, setMicrosoftEmail] = useState('')
  const [needsMicrosoftEmail, setNeedsMicrosoftEmail] = useState(false)
  const googleButtonRef = useRef(null)
  const { login, establishSession } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()
  const microsoftClientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID?.trim()
  const appleClientId = import.meta.env.VITE_APPLE_CLIENT_ID?.trim()
  const hasSocialProviders = Boolean(googleClientId || microsoftClientId || appleClientId)
  const appleRedirectUri = import.meta.env.VITE_APPLE_REDIRECT_URI?.trim() || window.location.origin

  const finishSignIn = useCallback((session) => {
    toast('Signed in successfully.', 'success')

    const requestedPath = location.state?.from?.pathname
    const destination = requestedPath?.startsWith('/') && !requestedPath.startsWith('//')
      ? `${requestedPath}${location.state.from.search || ''}${location.state.from.hash || ''}`
      : `/dashboard/${session.role}`
    navigate(destination, { replace: true })
  }, [location.state, navigate, toast])

  const exchangeProviderCredential = useCallback(async (provider, credential, nonce, contactEmail) => {
    const result = await api.socialLogin(provider, credential, nonce, contactEmail)
    finishSignIn(establishSession(result?.user))
  }, [establishSession, finishSignIn])

  const authenticateWithProvider = useCallback(async (provider, acquireCredential, initialNonce, contactEmail) => {
    setError('')
    setLoading(true)
    try {
      const nonce = initialNonce || (await api.socialLoginNonce()).nonce
      const credential = await acquireCredential(nonce)
      if (!credential) throw new Error(`${provider} did not return a sign-in credential. Please try again.`)
      await exchangeProviderCredential(provider, credential, nonce, contactEmail)
      setNeedsMicrosoftEmail(false)
    } catch (err) {
      if (provider === 'microsoft' && err.code === 'contact_email_required') {
        setNeedsMicrosoftEmail(true)
        setError('Microsoft did not share an email address. Enter an email address where we can send a verification link.')
        return
      }
      setError(err.message || `${provider} sign-in could not be completed. Please try again.`)
    } finally {
      setLoading(false)
    }
  }, [exchangeProviderCredential])

  useEffect(() => {
    if (!googleClientId || !googleButtonRef.current) return undefined
    let active = true
    let script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]')

    const renderButton = async () => {
      if (!active || !window.google?.accounts?.id || !googleButtonRef.current) return
      try {
        const { nonce } = await api.socialLoginNonce()
        if (!active || !googleButtonRef.current) return
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          nonce,
          callback: async (response) => {
            if (!response?.credential || !active) {
              if (active) setError('Google sign-in did not return a credential. Please try again.')
              return
            }
            await authenticateWithProvider('google', async () => response.credential, nonce)
            if (active) {
              googleButtonRef.current?.replaceChildren()
              await renderButton()
            }
          },
        })
        googleButtonRef.current.replaceChildren()
        window.google.accounts.id.renderButton(googleButtonRef.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'rect',
          logo_alignment: 'left',
          width: Math.max(120, googleButtonRef.current.clientWidth || 120),
        })
      } catch (err) {
        if (active) setError(err.message || 'Google sign-in could not be prepared. Please try again.')
      }
    }

    if (window.google?.accounts?.id) {
      renderButton()
    } else {
      if (!script) {
        script = document.createElement('script')
        script.src = 'https://accounts.google.com/gsi/client'
        script.async = true
        script.defer = true
        document.head.appendChild(script)
      }
      script.addEventListener('load', () => { void renderButton() }, { once: true })
      script.addEventListener('error', () => {
        if (active) setError('Google sign-in could not be loaded. Check your connection or use your email and password.')
      }, { once: true })
    }

    return () => {
      active = false
    }
  }, [authenticateWithProvider, googleClientId])

  async function signInWithMicrosoft(contactEmail) {
    await authenticateWithProvider('microsoft', async (nonce) => {
      const { PublicClientApplication } = await import('@azure/msal-browser')
      const client = new PublicClientApplication({
        auth: {
          clientId: microsoftClientId,
          authority: 'https://login.microsoftonline.com/common',
        },
        cache: { cacheLocation: 'sessionStorage' },
      })
      await client.initialize()
      const result = await client.loginPopup({
        scopes: ['openid', 'profile', 'email'],
        nonce,
        prompt: 'select_account',
      })
      return result.idToken
    }, undefined, contactEmail)
  }

  function submitMicrosoftEmail(event) {
    event.preventDefault()
    if (microsoftEmail.trim()) {
      void signInWithMicrosoft(microsoftEmail.trim())
    }
  }

  async function signInWithApple() {
    await authenticateWithProvider('apple', async (nonce) => {
      await loadAppleSignIn()
      const state = crypto.randomUUID()
      window.AppleID.auth.init({
        clientId: appleClientId,
        scope: 'name email',
        redirectURI: appleRedirectUri,
        state,
        nonce,
        usePopup: true,
      })
      const result = await window.AppleID.auth.signIn()
      if (result.authorization?.state !== state) {
        throw new Error('Apple sign-in could not verify the authentication response. Please try again.')
      }
      return result.authorization?.id_token
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)

    try {
      // Email is case-insensitive and may carry stray spaces; keep passwords untouched.
      const session = await login(email.trim().toLowerCase(), password)
      finishSignIn(session)
    } catch (err) {
      if (err.status === 401) {
        setError('We couldn’t sign you in with those details. Check your email and password. If you just registered, verify your email and wait for administrator approval.')
      } else if (err.status === 429) {
        setError('Too many sign-in attempts. Please wait a moment before trying again.')
      } else {
        setError(err.message || 'We couldn’t sign you in. Please try again.')
      }
    } finally {
      setLoading(false)
    }
  }

  function clearError(setValue) {
    return (event) => {
      setValue(event.target.value)
      if (error) setError('')
    }
  }

  return (
    <main className="login-redesign-page">
      <Helmet>
        <title>Sign in — Optimum LMS</title>
        <meta name="description" content="Sign in to continue learning, practicing, and earning with Optimum LMS." />
      </Helmet>

      <div className="login-redesign-card">
        <section className="login-redesign-hero" aria-label="Optimum LMS learning experience">
          <div className="login-redesign-brand">
            <Logo tone="dark" height={38} />
          </div>

          <div className="login-redesign-hero-copy">
            <h2>One place to learn, practice, and move forward.</h2>
            <p>Courses, lessons, assignments, and the progress you earn along the way.</p>
          </div>

          <div className="login-redesign-path" aria-label="Sample learning path">
            <span className="login-redesign-sample">Sample</span>
            <h3>Your learning path</h3>
            <ol className="login-redesign-steps">
              {pathSteps.map(({ label, hint, icon: Icon, state }) => (
                <li key={label} className={`login-redesign-${state}`}>
                  <span className="login-redesign-dot"><Icon size={16} aria-hidden="true" /></span>
                  <div>{label}<small>{hint}</small></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="login-redesign-formside" aria-labelledby="login-heading">
          <div className="login-redesign-content">
            <div className="login-redesign-mbrand">
              <Logo tone="light" height={38} />
            </div>

            <p className="login-redesign-kick">Welcome back</p>
            <h1 id="login-heading" className="login-redesign-title">Sign in to continue</h1>
            <p className="login-redesign-sub">Access your courses and learning workspace.</p>

            {location.state?.registered && (
              <div className="login-redesign-alert login-redesign-info" role="status">
                <Check size={18} aria-hidden="true" />
                <span>
                  Registration received. Verify your email, then wait for an administrator to approve your
                  {location.state.accountRole === 'instructor' ? ' instructor' : ' learner'} account before signing in.
                </span>
              </div>
            )}

            {error && (
              <div id="login-error" role="alert" aria-live="assertive" className="login-redesign-alert login-redesign-err">
                <TriangleAlert size={17} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="login-redesign-form" aria-busy={loading}>
              <div>
                <label className="login-redesign-label" htmlFor="email">Email</label>
                <div className="login-redesign-field">
                  <Mail size={18} aria-hidden="true" />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={clearError(setEmail)}
                    aria-describedby={error ? 'login-error' : undefined}
                    required
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label className="login-redesign-label" htmlFor="password">
                  <span>Password</span>
                  <Link to="/forgot-password">Forgot password?</Link>
                </label>
                <div className="login-redesign-field">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={clearError(setPassword)}
                    aria-describedby={error ? 'login-error' : undefined}
                    required
                  />
                  <button
                    type="button"
                    className="login-redesign-eye"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} aria-busy={loading} className="login-redesign-btn">
                {loading ? (
                  <>
                    <span>Signing you in…</span>
                    <span className="login-redesign-dots" aria-hidden="true"><i /><i /><i /></span>
                  </>
                ) : (
                  <>Sign in securely <ArrowRight size={17} aria-hidden="true" /></>
                )}
              </button>
            </form>

            {hasSocialProviders && (
              <>
                <div className="login-redesign-divider">or continue with</div>
                <div className="login-redesign-social" aria-busy={loading}>
                  {googleClientId && (
                    <div ref={googleButtonRef} className="login-redesign-google" aria-label="Continue with Google" />
                  )}
                  {microsoftClientId && (
                    <button
                      type="button"
                      disabled={loading}
                      className="login-redesign-sbtn"
                      onClick={() => void signInWithMicrosoft()}
                      title="Continue with Microsoft"
                    >
                      <MicrosoftMark /> <span>Microsoft</span>
                    </button>
                  )}
                  {appleClientId && (
                    <button
                      type="button"
                      disabled={loading}
                      className="login-redesign-sbtn"
                      onClick={() => void signInWithApple()}
                      title="Continue with Apple"
                    >
                      <AppleMark /> <span>Apple</span>
                    </button>
                  )}
                </div>
              </>
            )}

            {needsMicrosoftEmail && (
              <form onSubmit={submitMicrosoftEmail} className="login-redesign-ms" aria-busy={loading}>
                <label htmlFor="microsoft-contact-email" className="login-redesign-ms-label">
                  Contact email for Microsoft sign-in
                </label>
                <div className="login-redesign-field">
                  <input
                    id="microsoft-contact-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={microsoftEmail}
                    onChange={(event) => setMicrosoftEmail(event.target.value)}
                  />
                </div>
                <p>We will ask you to verify this address by email before your account can be approved.</p>
                <button type="submit" disabled={loading} className="login-redesign-btn login-redesign-btn-sm">
                  {loading ? 'Connecting…' : 'Continue with Microsoft'}
                </button>
              </form>
            )}

            <div className="login-redesign-foot">
              <Link to="/">← Back to overview</Link>
              <Link to="/register">New to Optimum? Create an account</Link>
            </div>

            <div className="login-redesign-verify">
              <Mail size={16} aria-hidden="true" />
              <Link to="/verify-email">Need a new verification email?</Link>
              <ArrowRight size={15} aria-hidden="true" />
            </div>

            <p className="login-redesign-secure">
              <ShieldCheck size={14} aria-hidden="true" />
              Your sign-in is protected by secure session cookies.
            </p>
          </div>
        </section>
      </div>

      <footer className="login-redesign-copy">
        <span>© {new Date().getFullYear()} Optimum LMS</span>
        <span>One secure sign-in · Your learning workspace</span>
      </footer>
    </main>
  )
}

function MicrosoftMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19">
      <path fill="#f25022" d="M2 2h9v9H2z" />
      <path fill="#7fba00" d="M13 2h9v9h-9z" />
      <path fill="#00a4ef" d="M2 13h9v9H2z" />
      <path fill="#ffb900" d="M13 13h9v9h-9z" />
    </svg>
  )
}

function AppleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19">
      <path fill="currentColor" d="M16.5 12.8c0-2 1.6-3 1.7-3.1-.9-1.4-2.3-1.6-2.8-1.6-1.2-.1-2.3.7-2.9.7s-1.5-.7-2.5-.7c-1.3 0-2.5.8-3.2 2-1.4 2.4-.4 6 1 8 .7 1 1.4 2.1 2.4 2 1-.1 1.3-.6 2.5-.6s1.6.6 2.6.6 1.6-1 2.3-2 1-1.9 1-2c0 0-2-.8-2.1-3.3ZM14.5 6.7c.5-.6.9-1.4.8-2.2-.7 0-1.6.5-2.1 1.1-.5.5-1 1.3-.9 2.1.8.1 1.7-.4 2.2-1Z" />
    </svg>
  )
}

let appleSignInScriptPromise

function loadAppleSignIn() {
  if (window.AppleID?.auth) return Promise.resolve()
  if (!appleSignInScriptPromise) {
    appleSignInScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js'
      script.async = true
      script.onload = () => window.AppleID?.auth
        ? resolve()
        : reject(new Error('Apple sign-in could not be initialized.'))
      script.onerror = () => reject(new Error('Apple sign-in could not be loaded. Check your connection and try again.'))
      document.head.appendChild(script)
    }).catch((err) => {
      appleSignInScriptPromise = null
      throw err
    })
  }
  return appleSignInScriptPromise
}