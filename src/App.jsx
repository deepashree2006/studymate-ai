
import { Component, useEffect, useState } from 'react'
import './App.css'
import '@n8n/chat/style.css'
import { createChat } from '@n8n/chat'
import { supabase } from './supabaseClient'
import {
  GenerateQuizTool,
  MyProgressTool,
  RevisionAssistantTool,
  StudyPlannerTool,
} from './components/StudyTools'

const features = [
  {
    icon: '📚',
    title: 'Learn a Topic',
    description: 'Understand difficult topics with simple explanations.',
    action: 'Start learning',
    color: 'blue'
  },
  {
    icon: '📝',
    title: 'Generate Quiz',
    description: 'Test your knowledge with AI-generated questions.',
    action: 'Take a quiz',
    color: 'purple'
  },
  {
    icon: '📅',
    title: 'Study Planner',
    description: 'Create a study plan based on your goals and deadlines.',
    action: 'Plan my study',
    color: 'orange'
  },
  {
    icon: '🔄',
    title: 'Revision Assistant',
    description: 'Revise using summaries, flashcards and questions.',
    action: 'Start revision',
    color: 'green'
  },
  {
    icon: '📊',
    title: 'My Progress',
    description: 'Track your completed topics and learning progress.',
    action: 'View progress',
    color: 'pink'
  }
]

class ToolErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="tool-panel">
          <h2>Something went wrong</h2>
          <p className="auth-error" role="alert">
            {this.state.error.message || 'Unable to load this workspace.'}
          </p>
        </div>
      )
    }

    return this.props.children
  }
}

function LearnChat() {
  useEffect(() => {
    let chatInstance;

    const initializeChat = async () => {
      const { data: { session }, error } = await supabase.auth.getSession();

      if (error || !session) {
        console.error('No active Supabase session');
        return;
      }

      chatInstance = createChat({
        webhookUrl: `${String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')}/functions/v1/studymate-chat`,

        webhookConfig: {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
        },

        target: '#n8n-chat',
        mode: 'fullscreen',

        chatInputKey: 'chatInput',
        chatSessionKey: 'sessionId',
        loadPreviousSession: true,
        showWelcomeScreen: false,

        initialMessages: [
          'Hi there! 👋',
          'Welcome to StudyMate AI. What would you like to learn today?'
        ],

        i18n: {
          en: {
            title: 'StudyMate AI',
            subtitle: 'Your personal AI study assistant',
            inputPlaceholder: 'Ask me anything about your studies...',
            getStarted: 'New Conversation'
          }
        }
      });
    };

    initializeChat();

    return () => {
      if (chatInstance) {
        chatInstance.destroy();
      }
    };
  }, []);

  return <div id="n8n-chat" className="studymate-chat-wrapper" />;
}


function App() {
  const [activePage, setActivePage] = useState('Dashboard')
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authMode, setAuthMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authSubmitting, setAuthSubmitting] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [logoutLoading, setLogoutLoading] = useState(false)
  const [dashboardError, setDashboardError] = useState('')

  useEffect(() => {
    let active = true
    let authEventReceived = false

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authEventReceived = true
      if (!active) return

      setSession(nextSession)
      setAuthLoading(false)
      setAuthError('')

      if (!nextSession) {
        setActivePage('Dashboard')
      }
    })

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active || authEventReceived) return

        if (error) {
          setAuthError(`Unable to check your session: ${error.message}`)
        } else {
          setSession(data.session)
        }

        setAuthLoading(false)
      })
      .catch((error) => {
        if (!active || authEventReceived) return

        setAuthError(
          `Unable to check your session: ${
            error instanceof Error ? error.message : 'Please try again.'
          }`
        )
        setAuthLoading(false)
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  async function handleAuthSubmit(event) {
    event.preventDefault()
    setAuthError('')
    setAuthMessage('')
    setAuthSubmitting(true)

    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password
        })

        if (error) throw error

        if (data.session) {
          setSession(data.session)
          setAuthMessage('Your account is ready. You are now signed in.')
        } else {
          setAuthMode('login')
          setAuthMessage(
            'Account created. Check your email for a confirmation link, then log in.'
          )
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        })

        if (error) throw error
        setSession(data.session)
      }
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Authentication failed. Please try again.'
      )
    } finally {
      setAuthSubmitting(false)
    }
  }

  async function handleLogout() {
    setDashboardError('')
    setLogoutLoading(true)

    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    } catch (error) {
      setDashboardError(
        error instanceof Error ? error.message : 'Unable to log out. Please try again.'
      )
    } finally {
      setLogoutLoading(false)
    }
  }

  function changeAuthMode(mode) {
    setAuthMode(mode)
    setAuthError('')
    setAuthMessage('')
  }

  const currentFeature = features.find(
    (feature) => feature.title === activePage
  )

  if (authLoading) {
    return (
      <main className="auth-page">
        <section className="auth-card" aria-live="polite">
          <div className="auth-brand"><span>✦</span> StudyMate AI</div>
          <p className="auth-intro">Checking your session...</p>
        </section>
      </main>
    )
  }

  if (!session) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="auth-brand"><span>✦</span> StudyMate AI</div>
          <p className="auth-eyebrow">YOUR PERSONAL AI STUDY COMPANION</p>
          <h1>{authMode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
          <p className="auth-intro">
            {authMode === 'login'
              ? 'Log in to continue your learning journey.'
              : 'Sign up to get started with StudyMate AI.'}
          </p>

          <form className="auth-form" onSubmit={handleAuthSubmit}>
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />

            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />

            <button className="auth-submit" type="submit" disabled={authSubmitting}>
              {authSubmitting
                ? 'Please wait...'
                : authMode === 'login'
                  ? 'Log in'
                  : 'Create account'}
            </button>
          </form>

          {authError && <p className="auth-error" role="alert">{authError}</p>}
          {authMessage && <p className="auth-message" role="status">{authMessage}</p>}

          <p className="auth-switch">
            {authMode === 'login' ? "Don't have an account?" : 'Already have an account?'}
            <button
              type="button"
              onClick={() => changeAuthMode(authMode === 'login' ? 'signup' : 'login')}
              disabled={authSubmitting}
            >
              {authMode === 'login' ? 'Sign up' : 'Log in'}
            </button>
          </p>
        </section>
      </main>
    )
  }

  const studentEmail = session.user.email || 'Student'

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span>✦</span> StudyMate AI
        </div>

        <p className="menu-label">MENU</p>

        <nav>
          {['Dashboard', ...features.map((feature) => feature.title)].map(
            (page) => (
              <button
                key={page}
                className={`nav-link ${
                  activePage === page ? 'active' : ''
                }`}
                onClick={() => setActivePage(page)}
              >
                {page === 'Dashboard'
                  ? '▦'
                  : features.find((feature) => feature.title === page)?.icon}
                <span>{page}</span>
              </button>
            )
          )}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-icon">?</div>
          <div>
            <strong>Need help?</strong>
            <p>We're here to help you learn.</p>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="welcome">
            {activePage === 'Dashboard' ? 'Welcome back!' : activePage}
            <span> 👋</span>
          </div>

          <div className="profile">
            <div className="avatar">{studentEmail.charAt(0).toUpperCase()}</div>
            <span className="student-email">{studentEmail}</span>
            <button
              className="logout-button"
              onClick={handleLogout}
              disabled={logoutLoading}
            >
              {logoutLoading ? 'Logging out...' : 'Logout'}
            </button>
          </div>
        </header>

        {dashboardError && (
          <p className="auth-error dashboard-error" role="alert">{dashboardError}</p>
        )}

        {activePage === 'Dashboard' ? (
          <>
            <section className="hero">
              <div>
                <p className="eyebrow">
                  YOUR PERSONAL AI STUDY COMPANION
                </p>

                <h1>
                  Learn smarter.<br />
                  <span>Achieve more.</span>
                </h1>

                <p className="hero-text">
                  Your learning journey starts here.
                  What would you like to study today?
                </p>
              </div>

              <div className="hero-art">🎓</div>
            </section>

            <section className="features-section">
              <div className="section-heading">
                <div>
                  <h2>Your learning space</h2>
                  <p>Choose a tool to get started.</p>
                </div>
              </div>

              <div className="feature-grid">
                {features.map((feature) => (
                  <article className="feature-card" key={feature.title}>
                    <div className={`feature-icon ${feature.color}`}>
                      {feature.icon}
                    </div>

                    <h3>{feature.title}</h3>
                    <p>{feature.description}</p>

                    <button onClick={() => setActivePage(feature.title)}>
                      {feature.action} <span>→</span>
                    </button>
                  </article>
                ))}
              </div>
            </section>
          </>
        ) : (
          <section className="tool-page">
            <button
              className="back-button"
              onClick={() => setActivePage('Dashboard')}
            >
              ← Back to Dashboard
            </button>

            <div className="tool-heading">
              <div className={`feature-icon ${currentFeature?.color}`}>
                {currentFeature?.icon}
              </div>

              <h1>{activePage}</h1>
              <p>{currentFeature?.description}</p>
            </div>

            {activePage === 'Learn a Topic' ? (
              <div className="tool-panel">
                <h2>What would you like to learn today?</h2>

                <p>
                  Chat with your personal AI study assistant
                  and understand topics step by step.
                </p>

                <LearnChat />
              </div>
            ) : (
              <ToolErrorBoundary key={`${activePage}-${session.user.id}`}>
                {activePage === 'Generate Quiz' ? (
                  <GenerateQuizTool userId={session.user.id} />
                ) : activePage === 'Study Planner' ? (
                  <StudyPlannerTool userId={session.user.id} />
                ) : activePage === 'Revision Assistant' ? (
                  <RevisionAssistantTool userId={session.user.id} />
                ) : (
                  <MyProgressTool userId={session.user.id} />
                )}
              </ToolErrorBoundary>
            )}
          </section>
        )}

        <footer>
          Made for better learning, powered by AI ✦
        </footer>
      </main>
    </div>
  )
}

export default App
