import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Bot, MessageCircle, Send, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { generateDemoAnswer } from '../lib/studyAssistantDemo.js'
import './FloatingStudyChat.css'

const suggestedPrompts = [
  'Explain recursion simply',
  'Help me plan for an exam',
]

function messageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export default function FloatingStudyChat() {
  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState([])
  const launcherRef = useRef(null)
  const composerRef = useRef(null)
  const messagesEndRef = useRef(null)

  useEffect(() => {
    if (isOpen) composerRef.current?.focus()
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return undefined

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setIsOpen(false)
        launcherRef.current?.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'nearest',
    })
  }, [messages])

  function closeChat() {
    setIsOpen(false)
    launcherRef.current?.focus()
  }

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

  return (
    <div className="study-chat-widget">
      {isOpen && (
        <section
          id="floating-study-chat"
          className="study-chat-panel"
          role="dialog"
          aria-labelledby="study-chat-title"
        >
          <header className="study-chat-header">
            <span className="study-chat-brand-icon" aria-hidden="true">
              <Bot size={19} />
            </span>
            <div className="study-chat-heading">
              <h2 id="study-chat-title">AI Study Assistant</h2>
              <p>Demo guide · replies are local</p>
            </div>
            <button
              type="button"
              className="study-chat-close"
              onClick={closeChat}
              aria-label="Close study chat"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div className="study-chat-messages" aria-live="polite">
            {!messages.length && (
              <div className="study-chat-welcome">
                <span className="study-chat-welcome-icon" aria-hidden="true">
                  <MessageCircle size={20} />
                </span>
                <h3>What are you working on?</h3>
                <p>Ask a course question or pick a prompt to get started.</p>
                <div className="study-chat-suggestions">
                  {suggestedPrompts.map((prompt) => (
                    <button key={prompt} type="button" onClick={() => setDraft(prompt)}>
                      {prompt}
                    </button>
                  ))}
                </div>
                <p className="study-chat-demo-note">This demo uses a built-in study guide, not a live AI service.</p>
              </div>
            )}

            {messages.map((message) => (
              <div
                key={message.id}
                className={`study-chat-message study-chat-message-${message.role}`}
              >
                {message.role === 'assistant' && (
                  <span className="study-chat-reply-icon" aria-hidden="true">
                    <Bot size={15} />
                  </span>
                )}
                <p>{message.content}</p>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          <form className="study-chat-form" onSubmit={sendMessage}>
            <label htmlFor="floating-study-chat-prompt" className="sr-only">
              Ask the study assistant
            </label>
            <textarea
              id="floating-study-chat-prompt"
              ref={composerRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }
              }}
              placeholder="Ask a study question…"
              rows={2}
              maxLength={2000}
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Send message"
              title="Send message"
            >
              <Send size={17} aria-hidden="true" />
            </button>
          </form>

          <Link className="study-chat-full-link" to="/dashboard/student/assistant">
            Open full assistant <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        className={`study-chat-launcher${isOpen ? ' is-open' : ''}`}
        onClick={() => setIsOpen((open) => !open)}
        aria-label={isOpen ? 'Close AI study chat' : 'Open AI study chat'}
        aria-expanded={isOpen}
        aria-controls="floating-study-chat"
        aria-haspopup="dialog"
        title={isOpen ? 'Close AI study chat' : 'Open AI study chat'}
      >
        <span className="study-chat-launcher-icon" aria-hidden="true">
          {isOpen ? <X size={19} /> : <Bot size={20} />}
        </span>
        <span className="study-chat-launcher-label">{isOpen ? 'Close chat' : 'AI Study Help'}</span>
      </button>
    </div>
  )
}
