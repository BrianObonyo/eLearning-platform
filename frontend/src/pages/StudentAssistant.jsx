import { useEffect, useRef, useState } from 'react'
import { Bot, BookOpen, GraduationCap, Send, Sparkles, UserRound, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import StudentPage from '../components/StudentPage.jsx'
import { generateDemoAnswer } from '../lib/studyAssistantDemo.js'
import './StudentAssistant.css'

const suggestedPrompts = [
  'Explain photosynthesis in simple terms',
  'What is recursion in programming?',
  'Help me plan for an exam',
  'Give me a practice question about databases',
]

function messageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export default function StudentAssistant() {
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const composerRef = useRef(null)
  const messageEndRef = useRef(null)

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'nearest',
    })
  }, [messages])

  function sendMessage(event) {
    event.preventDefault()
    const prompt = draft.trim()
    if (!prompt) return

    setMessages((current) => [
      ...current,
      { id: messageId(), role: 'user', content: prompt },
      { id: messageId(), role: 'assistant', content: generateDemoAnswer(prompt) },
    ])
    setDraft('')
  }

  function selectPrompt(prompt) {
    setDraft(prompt)
    composerRef.current?.focus()
  }

  return (
    <StudentPage
      title="Study Assistant"
      description="Get help understanding course concepts, practicing, and planning your learning."
    >
      <div className="assistant-page">
        <div className="assistant-layout">
          <section className="assistant-chat" aria-label="Study Assistant conversation">
            <header className="assistant-chat-header">
              <span className="assistant-brand-icon" aria-hidden="true">
                <Sparkles size={20} />
              </span>
              <div className="assistant-chat-heading">
                <h2>AI Study Assistant</h2>
                <p>Demo guide · replies are local</p>
              </div>
              <Link
                to="/dashboard/student"
                className="assistant-close"
                aria-label="Close assistant and return to dashboard"
                title="Close assistant"
              >
                <X size={19} aria-hidden="true" />
              </Link>
            </header>

            <div className="assistant-messages" aria-live="polite">
              {!messages.length && (
                <div className="assistant-welcome">
                  <span className="assistant-welcome-icon" aria-hidden="true">
                    <GraduationCap size={27} />
                  </span>
                  <span className="assistant-demo-tag">Local demo</span>
                  <h3>What are you learning today?</h3>
                  <p>Ask a question, plan a study session, or practice a concept.</p>
                  <p className="assistant-welcome-hint">Choose a suggestion or type your question below.</p>
                </div>
              )}

              {messages.map((message) => {
                const isUser = message.role === 'user'
                return (
                  <div
                    key={message.id}
                    className={`assistant-message assistant-message-${message.role}`}
                  >
                    {!isUser && (
                      <span className="assistant-avatar" aria-hidden="true">
                        <Bot size={17} />
                      </span>
                    )}
                    <p className="assistant-bubble">{message.content}</p>
                    {isUser && (
                      <span className="assistant-avatar assistant-user-avatar" aria-hidden="true">
                        <UserRound size={17} />
                      </span>
                    )}
                  </div>
                )
              })}

              <div ref={messageEndRef} />
            </div>

            <form onSubmit={sendMessage} className="assistant-composer">
              <label htmlFor="study-assistant-prompt" className="sr-only">
                Ask the Study Assistant
              </label>
              <div className="assistant-composer-row">
                <textarea
                  id="study-assistant-prompt"
                  ref={composerRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                  placeholder="Ask a question about your learning..."
                  rows={2}
                  maxLength={2000}
                  className="assistant-composer-input"
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="assistant-send"
                  aria-label="Send question"
                  title="Send question"
                >
                  <Send size={18} aria-hidden="true" />
                </button>
              </div>
              <p className="assistant-composer-hint">Enter to send · Shift+Enter for a new line</p>
            </form>
          </section>

          <aside className="assistant-sidebar">
            <section className="assistant-sidebar-card">
              <h2 className="assistant-sidebar-title">
                <BookOpen size={18} aria-hidden="true" />
                Suggested prompts
              </h2>
              <div className="assistant-prompt-list">
                {suggestedPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => selectPrompt(prompt)}
                    className="assistant-prompt"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </section>

            <section className="assistant-demo-note" role="note">
              <h2>About this demo</h2>
              <p>
                Replies come from a built-in study guide, not a live AI model. Prompts stay in this
                browser and are not sent to an external service.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </StudentPage>
  )
}
