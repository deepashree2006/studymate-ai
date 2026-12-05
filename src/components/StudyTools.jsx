import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getOrCreateToolSessionId,
  resetToolSessionId,
  sendStudyMateMessage,
} from '../services/studymateApi'

function renderInlineBold(text) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    return <span key={index}>{part}</span>
  })
}

function FormattedMessage({ text }) {
  const lines = String(text || '').split('\n')
  return (
    <div className="formatted-message">
      {lines.map((line, idx) => {
        const trimmed = line.trim()
        if (!trimmed) {
          return <div key={idx} className="msg-spacer" />
        }
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="msg-heading">
              {renderInlineBold(trimmed.slice(4))}
            </h4>
          )
        }
        if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
          const content = trimmed.replace(/^#{1,3}\s+/, '')
          return (
            <h3 key={idx} className="msg-heading">
              {renderInlineBold(content)}
            </h3>
          )
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="msg-bullet">
              <span aria-hidden="true">•</span>
              <span>{renderInlineBold(trimmed.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          )
        }
        return (
          <p key={idx} className="msg-line">
            {renderInlineBold(line)}
          </p>
        )
      })}
    </div>
  )
}

function useToolConversation(toolKey, userId, welcomeText) {
  const [sessionId, setSessionId] = useState(() =>
    getOrCreateToolSessionId(toolKey, userId)
  )
  const [messages, setMessages] = useState(() =>
    welcomeText ? [{ id: 'welcome', sender: 'bot', text: welcomeText }] : []
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const sendMessage = useCallback(
    async (promptText, displayLabel) => {
      const cleaned = promptText.trim()
      if (!cleaned || loading) return false

      const userBubbleText = (displayLabel || cleaned).trim()
      const userMsgId = `${Date.now()}-user`
      setMessages((prev) => [
        ...prev,
        { id: userMsgId, sender: 'user', text: userBubbleText },
      ])
      setError('')
      setLoading(true)

      try {
        const reply = await sendStudyMateMessage({
          chatInput: cleaned,
          sessionId,
        })
        setMessages((prev) => [
          ...prev,
          { id: `${Date.now()}-bot`, sender: 'bot', text: reply },
        ])
        return true
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to reach StudyMate AI right now.'
        )
        return false
      } finally {
        setLoading(false)
      }
    },
    [loading, sessionId]
  )

  const resetConversation = useCallback(() => {
    const nextSessionId = resetToolSessionId(toolKey, userId)
    setSessionId(nextSessionId)
    setMessages(
      welcomeText ? [{ id: 'welcome', sender: 'bot', text: welcomeText }] : []
    )
    setError('')
  }, [toolKey, userId, welcomeText])

  return {
    messages,
    loading,
    error,
    sendMessage,
    resetConversation,
  }
}

function ConversationThread({
  messages,
  loading,
  error,
  quickActions,
  onSend,
  placeholder,
  onReset,
  resetLabel = 'New Session',
}) {
  const [input, setInput] = useState('')
  const endRef = useRef(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, loading])

  async function handleSubmit(event) {
    event.preventDefault()
    if (!input.trim() || loading) return
    const text = input
    setInput('')
    await onSend(text)
  }

  return (
    <div className="tool-chat-shell">
      <div className="tool-chat-header">
        <span>AI Study Assistant</span>
        <button
          type="button"
          className="tool-secondary-btn"
          onClick={onReset}
          disabled={loading}
        >
          {resetLabel}
        </button>
      </div>

      <div className="tool-chat-messages" aria-live="polite">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`tool-chat-bubble ${
              msg.sender === 'user' ? 'user' : 'bot'
            }`}
          >
            <FormattedMessage text={msg.text} />
          </div>
        ))}
        {loading && (
          <div className="tool-chat-bubble bot typing">Thinking...</div>
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <p className="auth-error tool-chat-error" role="alert">
          {error}
        </p>
      )}

      {quickActions && quickActions.length > 0 && (
        <div className="quick-chip-row">
          {quickActions.map((action) => (
            <button
              key={action.label}
              type="button"
              className="quick-chip"
              disabled={loading}
              onClick={() => onSend(action.prompt, action.displayLabel)}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}

      <form className="tool-chat-form" onSubmit={handleSubmit}>
        <input
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={placeholder}
          disabled={loading}
        />
        <button
          type="submit"
          className="tool-primary-btn"
          disabled={loading || !input.trim()}
        >
          {loading ? 'Sending...' : 'Send'}
        </button>
      </form>
    </div>
  )
}

export function GenerateQuizTool({ userId }) {
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')
  const [questionType, setQuestionType] = useState('Mixed (MCQ, Short Answer, True/False)')
  const [questionCount, setQuestionCount] = useState('5')
  const [difficulty, setDifficulty] = useState('Beginner')

  const { messages, loading, error, sendMessage, resetConversation } =
    useToolConversation(
      'quiz',
      userId,
      'Enter a subject and topic below to start an interactive quiz, or ask me to suggest topics from your saved study progress.'
    )

  async function handleStartQuiz(event) {
    event.preventDefault()
    if (!subject.trim() || !topic.trim()) return

    const prompt = [
      'Start an interactive quiz in Quiz Generator mode.',
      `Subject: ${subject.trim()}`,
      `Topic: ${topic.trim()}`,
      `Difficulty: ${difficulty}`,
      `Question format: ${questionType}`,
      `Number of questions: ${questionCount}`,
      'Ask one question at a time, wait for my answer, keep a running score, and do not reveal answers beforehand.',
    ].join('\n')

    await sendMessage(
      prompt,
      `Start ${difficulty} ${questionCount}-question quiz on ${subject.trim()} — ${topic.trim()}`
    )
  }

  return (
    <div className="tool-panel">
      <h2>Generate Quiz</h2>
      <p>
        Test your understanding with interactive questions, instant feedback, and
        score tracking.
      </p>

      <form className="tool-form-grid" onSubmit={handleStartQuiz}>
        <div className="tool-field">
          <label htmlFor="quiz-subject">Subject</label>
          <input
            id="quiz-subject"
            type="text"
            placeholder="e.g., Python, Biology, SQL"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
          />
        </div>

        <div className="tool-field">
          <label htmlFor="quiz-topic">Topic</label>
          <input
            id="quiz-topic"
            type="text"
            placeholder="e.g., Loops, Photosynthesis, Joins"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            required
          />
        </div>

        <div className="tool-field">
          <label htmlFor="quiz-type">Question Type</label>
          <select
            id="quiz-type"
            value={questionType}
            onChange={(e) => setQuestionType(e.target.value)}
          >
            <option value="Mixed (MCQ, Short Answer, True/False)">
              Mixed (MCQ, Short Answer, True/False)
            </option>
            <option value="Multiple Choice (A-D)">Multiple Choice (A-D)</option>
            <option value="Short Answer">Short Answer</option>
            <option value="True/False">True/False</option>
          </select>
        </div>

        <div className="tool-field">
          <label htmlFor="quiz-count">Questions</label>
          <select
            id="quiz-count"
            value={questionCount}
            onChange={(e) => setQuestionCount(e.target.value)}
          >
            <option value="3">3 questions</option>
            <option value="5">5 questions</option>
            <option value="10">10 questions</option>
          </select>
        </div>

        <div className="tool-field">
          <label htmlFor="quiz-difficulty">Difficulty</label>
          <select
            id="quiz-difficulty"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
        </div>

        <div className="tool-form-actions">
          <button
            type="submit"
            className="tool-primary-btn"
            disabled={loading || !subject.trim() || !topic.trim()}
          >
            Start Quiz
          </button>
          <button
            type="button"
            className="tool-secondary-btn"
            disabled={loading}
            onClick={() =>
              sendMessage(
                'Check my saved study progress records and suggest good quiz topics for me.',
                'Suggest topics from my progress'
              )
            }
          >
            Suggest from My Progress
          </button>
        </div>
      </form>

      <ConversationThread
        messages={messages}
        loading={loading}
        error={error}
        onSend={sendMessage}
        onReset={resetConversation}
        resetLabel="New Quiz"
        placeholder="Type your answer (e.g., A, True, or a short answer)..."
        quickActions={[
          { label: 'Answer: A', prompt: 'A', displayLabel: 'A' },
          { label: 'Answer: B', prompt: 'B', displayLabel: 'B' },
          { label: 'Answer: C', prompt: 'C', displayLabel: 'C' },
          { label: 'Answer: D', prompt: 'D', displayLabel: 'D' },
          { label: 'True', prompt: 'True', displayLabel: 'True' },
          { label: 'False', prompt: 'False', displayLabel: 'False' },
          { label: 'Hint', prompt: 'Give me a small hint without spoiling the answer.' },
          {
            label: 'Save Quiz to Progress',
            prompt:
              'Please save this quiz topic to my study progress with today’s date.',
          },
        ]}
      />
    </div>
  )
}

export function StudyPlannerTool({ userId }) {
  const [goal, setGoal] = useState('')
  const [subjects, setSubjects] = useState('')
  const [dailyHours, setDailyHours] = useState('2 hours/day')
  const [deadline, setDeadline] = useState('')
  const [notes, setNotes] = useState('')

  const { messages, loading, error, sendMessage, resetConversation } =
    useToolConversation(
      'planner',
      userId,
      'Share your goal, subjects, daily study hours, and deadline to build a realistic study schedule.'
    )

  async function handleBuildPlan(event) {
    event.preventDefault()
    if (!goal.trim() || !subjects.trim()) return

    const prompt = [
      'Create a realistic study plan in Study Planner mode.',
      `Learning goal: ${goal.trim()}`,
      `Subjects / Topics: ${subjects.trim()}`,
      `Available study time: ${dailyHours}`,
      `Deadline / Timeframe: ${deadline.trim() || 'Flexible (suggest a 2-week plan)'}`,
      notes.trim() ? `Focus areas / notes: ${notes.trim()}` : '',
      'Include breaks, practice time, and revision blocks.',
    ]
      .filter(Boolean)
      .join('\n')

    await sendMessage(
      prompt,
      `Build study plan for ${subjects.trim()} (${dailyHours})`
    )
  }

  return (
    <div className="tool-panel">
      <h2>Study Planner</h2>
      <p>
        Build a realistic daily or weekly study schedule tailored to your goals,
        available hours, and deadlines.
      </p>

      <form className="tool-form-grid" onSubmit={handleBuildPlan}>
        <div className="tool-field tool-field-wide">
          <label htmlFor="planner-goal">Learning Goal</label>
          <input
            id="planner-goal"
            type="text"
            placeholder="e.g., Prepare for Python & SQL final exam"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            required
          />
        </div>

        <div className="tool-field">
          <label htmlFor="planner-subjects">Subjects / Topics</label>
          <input
            id="planner-subjects"
            type="text"
            placeholder="e.g., Python functions, SQL joins, normalization"
            value={subjects}
            onChange={(e) => setSubjects(e.target.value)}
            required
          />
        </div>

        <div className="tool-field">
          <label htmlFor="planner-hours">Available Study Time</label>
          <select
            id="planner-hours"
            value={dailyHours}
            onChange={(e) => setDailyHours(e.target.value)}
          >
            <option value="1 hour/day">1 hour/day</option>
            <option value="2 hours/day">2 hours/day</option>
            <option value="3 hours/day">3 hours/day</option>
            <option value="4+ hours/day">4+ hours/day</option>
          </select>
        </div>

        <div className="tool-field">
          <label htmlFor="planner-deadline">Deadline / Timeframe</label>
          <input
            id="planner-deadline"
            type="text"
            placeholder="e.g., In 2 weeks, or Dec 20"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </div>

        <div className="tool-field">
          <label htmlFor="planner-notes">Difficult Topics (optional)</label>
          <input
            id="planner-notes"
            type="text"
            placeholder="e.g., Recursion and subqueries need extra practice"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="tool-form-actions">
          <button
            type="submit"
            className="tool-primary-btn"
            disabled={loading || !goal.trim() || !subjects.trim()}
          >
            Create Study Plan
          </button>
          <button
            type="button"
            className="tool-secondary-btn"
            disabled={loading}
            onClick={() =>
              sendMessage(
                'Retrieve my saved study progress and help me plan what to study next based on my In Progress topics.',
                'Plan around my saved progress'
              )
            }
          >
            Plan Around My Progress
          </button>
        </div>
      </form>

      <ConversationThread
        messages={messages}
        loading={loading}
        error={error}
        onSend={sendMessage}
        onReset={resetConversation}
        resetLabel="New Plan"
        placeholder="Ask to adjust hours, move a subject, or add revision days..."
        quickActions={[
          {
            label: 'Make Schedule Lighter',
            prompt: 'Please adjust this plan to a lighter daily workload.',
          },
          {
            label: 'Add More Practice',
            prompt: 'Add extra hands-on practice and quiz blocks to this schedule.',
          },
          {
            label: 'Weekends Off',
            prompt: 'Update the study plan to keep weekends light or free.',
          },
        ]}
      />
    </div>
  )
}

export function RevisionAssistantTool({ userId }) {
  const [topic, setTopic] = useState('')
  const [style, setStyle] = useState('Summary, key points, and quick flashcards')

  const { messages, loading, error, sendMessage, resetConversation } =
    useToolConversation(
      'revision',
      userId,
      'Enter a topic to revise with summaries, flashcards, and practice questions—or click "Suggest from My Progress" to revise your In Progress topics.'
    )

  async function handleStartRevision(event) {
    event.preventDefault()
    if (!topic.trim()) return

    const prompt = [
      'Start a revision session in Revision Assistant mode.',
      `Topic: ${topic.trim()}`,
      `Preferred format: ${style}`,
    ].join('\n')

    await sendMessage(prompt, `Revise "${topic.trim()}" (${style})`)
  }

  return (
    <div className="tool-panel">
      <h2>Revision Assistant</h2>
      <p>
        Revise efficiently using short summaries, flashcards, simpler examples,
        and quick practice checks.
      </p>

      <form className="tool-form-grid" onSubmit={handleStartRevision}>
        <div className="tool-field">
          <label htmlFor="revision-topic">Topic to Revise</label>
          <input
            id="revision-topic"
            type="text"
            placeholder="e.g., SQL Joins, Photosynthesis, Git Branching"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            required
          />
        </div>

        <div className="tool-field">
          <label htmlFor="revision-style">Revision Style</label>
          <select
            id="revision-style"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
          >
            <option value="Summary, key points, and quick flashcards">
              Summary, Key Points & Flashcards
            </option>
            <option value="Flashcards (question and answer pairs)">
              Flashcards Only
            </option>
            <option value="Short practice questions with feedback">
              Practice Questions
            </option>
            <option value="Beginner-friendly recap with simple examples">
              Simpler Examples & Recap
            </option>
          </select>
        </div>

        <div className="tool-form-actions">
          <button
            type="submit"
            className="tool-primary-btn"
            disabled={loading || !topic.trim()}
          >
            Start Revision
          </button>
          <button
            type="button"
            className="tool-secondary-btn"
            disabled={loading}
            onClick={() =>
              sendMessage(
                'Retrieve my saved study progress records and suggest which In Progress or older Completed topics I should revise first.',
                'Suggest topics from my progress'
              )
            }
          >
            Suggest from My Progress
          </button>
        </div>
      </form>

      <ConversationThread
        messages={messages}
        loading={loading}
        error={error}
        onSend={sendMessage}
        onReset={resetConversation}
        resetLabel="New Revision"
        placeholder="Ask for flashcards, a simpler explanation, or answer a revision question..."
        quickActions={[
          {
            label: '5 Flashcards',
            prompt: 'Give me 5 quick flashcards on this topic.',
          },
          {
            label: 'Explain Simpler',
            prompt: 'Explain that again using a simpler real-world example.',
          },
          {
            label: 'Test Me',
            prompt: 'Ask me 3 quick revision questions one by one.',
          },
          {
            label: 'Mark Completed',
            prompt:
              'Save or update this topic in my study progress as Completed for today.',
          },
        ]}
      />
    </div>
  )
}

export function MyProgressTool({ userId }) {
  const today = new Date().toISOString().slice(0, 10)
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')
  const [status, setStatus] = useState('Completed')
  const [studyDate, setStudyDate] = useState(today)
  const [notes, setNotes] = useState('')
  const hasAutoLoadedRef = useRef(false)

  const { messages, loading, error, sendMessage, resetConversation } =
    useToolConversation(
      'progress',
      userId,
      'Loading your saved study progress...'
    )

  const fetchProgressSummary = useCallback(() => {
    return sendMessage(
      'Please retrieve my saved study progress records and summarize Completed topics, In Progress topics, total record count, subjects covered, and most recent study date.',
      'Show my study progress summary'
    )
  }, [sendMessage])

  useEffect(() => {
    if (hasAutoLoadedRef.current) return
    hasAutoLoadedRef.current = true
    fetchProgressSummary()
  }, [fetchProgressSummary])

  async function handleSaveProgress(event) {
    event.preventDefault()
    if (!subject.trim() || !topic.trim()) return

    const prompt = [
      'Please save this study progress record now using Insert row in Data table:',
      `Subject: ${subject.trim()}`,
      `Topic: ${topic.trim()}`,
      `Status: ${status}`,
      `Study Date: ${studyDate || today}`,
      `Notes: ${notes.trim() || 'Studied this topic in StudyMate AI.'}`,
    ].join('\n')

    const ok = await sendMessage(
      prompt,
      `Log progress: ${subject.trim()} — ${topic.trim()} (${status})`
    )
    if (ok) {
      setSubject('')
      setTopic('')
      setNotes('')
    }
  }

  return (
    <div className="tool-panel">
      <div className="progress-top-row">
        <div>
          <h2>My Progress</h2>
          <p>
            View your completed and in-progress topics or log a new study
            session. Your records are automatically tied to your authenticated
            account.
          </p>
        </div>
        <button
          type="button"
          className="tool-secondary-btn"
          disabled={loading}
          onClick={fetchProgressSummary}
        >
          {loading ? 'Refreshing...' : 'Refresh Progress'}
        </button>
      </div>

      <form className="tool-form-grid" onSubmit={handleSaveProgress}>
        <div className="tool-field">
          <label htmlFor="progress-subject">Subject</label>
          <input
            id="progress-subject"
            type="text"
            placeholder="e.g., Python, Biology, SQL"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
          />
        </div>

        <div className="tool-field">
          <label htmlFor="progress-topic">Topic</label>
          <input
            id="progress-topic"
            type="text"
            placeholder="e.g., Functions, Photosynthesis"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            required
          />
        </div>

        <div className="tool-field">
          <label htmlFor="progress-status">Status</label>
          <select
            id="progress-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="Completed">Completed</option>
            <option value="In Progress">In Progress</option>
          </select>
        </div>

        <div className="tool-field">
          <label htmlFor="progress-date">Study Date</label>
          <input
            id="progress-date"
            type="date"
            value={studyDate}
            onChange={(e) => setStudyDate(e.target.value)}
          />
        </div>

        <div className="tool-field tool-field-wide">
          <label htmlFor="progress-notes">Notes</label>
          <input
            id="progress-notes"
            type="text"
            placeholder="Short summary of what you learned or practiced"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="tool-form-actions">
          <button
            type="submit"
            className="tool-primary-btn"
            disabled={loading || !subject.trim() || !topic.trim()}
          >
            Save Progress
          </button>
        </div>
      </form>

      <ConversationThread
        messages={messages}
        loading={loading}
        error={error}
        onSend={sendMessage}
        onReset={resetConversation}
        resetLabel="Reset View"
        placeholder="Ask about your progress (e.g., 'What should I study next?')..."
        quickActions={[
          {
            label: 'Refresh Summary',
            prompt:
              'Retrieve my latest study progress records and show Completed vs In Progress topics.',
            displayLabel: 'Refresh progress summary',
          },
          {
            label: 'In Progress Only',
            prompt: 'List only my In Progress topics so I know what to finish next.',
          },
          {
            label: 'What Next?',
            prompt:
              'Based on my saved progress, what topic should I study or revise next?',
          },
        ]}
      />
    </div>
  )
}
