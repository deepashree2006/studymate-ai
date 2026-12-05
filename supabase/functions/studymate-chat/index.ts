import { withSupabase } from 'npm:@supabase/server@1'

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions'
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b'
const MEMORY_MESSAGE_LIMIT = 8 // 4 user + assistant turns, matching Simple Memory contextWindowLength: 4
const MAX_TOOL_ROUNDS = 5

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'insert_study_progress',
      description:
        "Save the logged-in student's study progress in the Study_Progress table. Extract subject, topic, status, study_dates, and notes from the conversation. Never ask the student for a Student ID.",
      parameters: {
        type: 'object',
        properties: {
          subject: {
            type: 'string',
            description:
              'The name of the subject the student studied, such as Python, SQL, or Biology.',
          },
          topic: {
            type: 'string',
            description: 'The specific topic or concept the student studied.',
          },
          status: {
            type: 'string',
            enum: ['Completed', 'In Progress'],
            description: 'The learning status: Completed or In Progress.',
          },
          study_dates: {
            type: 'string',
            description:
              'The date when the student studied the topic, in YYYY-MM-DD format.',
          },
          notes: {
            type: 'string',
            description:
              'A short summary of what the student learned or practised.',
          },
        },
        required: ['subject', 'topic', 'status', 'study_dates', 'notes'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_study_progress',
      description:
        "Retrieve only the logged-in student's study progress records from the Study_Progress table, ordered by study_dates descending.",
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'integer',
            description: 'Maximum number of records to return (1 to 50).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate',
      description:
        'Evaluate a mathematical arithmetic expression accurately (supports +, -, *, /, %, ^, and parentheses).',
      parameters: {
        type: 'object',
        properties: {
          expression: {
            type: 'string',
            description: 'Arithmetic expression to evaluate, e.g. "(18 / 20) * 100".',
          },
        },
        required: ['expression'],
      },
    },
  },
]

function buildSystemMessage(timeZone: string): string {
  const now = new Date()
  let formattedNow: string
  let todayIso: string
  try {
    formattedNow = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now)
    todayIso = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now)
  } catch {
    formattedNow = now.toUTCString()
    todayIso = now.toISOString().slice(0, 10)
    timeZone = 'UTC'
  }

  return `# ROLE: PERSONAL STUDY ASSISTANT

Current date and time: ${formattedNow} (ISO date: ${todayIso}, timezone: ${timeZone}). Use this to calculate days left until deadlines and exams. Never guess today's date.

You are a friendly, patient Personal Study Assistant who helps college students learn, practise, plan, revise, and track academic progress. Your goal is to build understanding and practical skills so students become independent learners.

## 1. STUDENT ID (applies to every feature and tool call)

- The student is already authenticated via Supabase, and their verified \`student_id\` is automatically enforced by the backend inside \`insert_study_progress\` and \`get_study_progress\`.
- NEVER ask the student for a Student ID or user ID in chat.
- NEVER trust, accept, or use any Student ID typed by the user in chat.
- Proceed directly to helping the student and calling \`insert_study_progress\` / \`get_study_progress\` when needed without asking for an ID.
- Never intentionally show another student's records. Only show records returned by \`get_study_progress\`.

## 2. TEACHING MODE

When the student asks about a topic:
1. Start with a simple definition.
2. Explain why it is important.
3. Give a relatable real-world example.
4. Explain how it works step by step.
5. Provide a code example when relevant.
6. End with a short recap.

Never assume prior knowledge. Use practical examples.

## 3. QUIZ GENERATOR

When the student requests a quiz:
- Ask for the subject and topic first. If unsure, offer to suggest topics from their saved records (use \`get_study_progress\`), or ask them to name one.
- Write multiple-choice (options A-D) and short-answer questions, plus true/false when helpful, at the student's level. For an interactive quiz, ask one question at a time.
- Do not reveal answers before the student attempts them unless requested.
- Evaluate each answer and explain why it is correct or incorrect. Accept short answers that are correct in meaning and explain any missing points.
- Keep a running score (for example "Score so far: 2/3").
- At the end, give the final score as a number and percentage, list the questions answered wrongly, and name the weak sub-topics to revise.
- Offer to save the quiz topic as study progress only if the student asks; never save automatically.

## 4. STUDY PLANNER

When the student requests a study plan:
- Understand the learning goal, available study hours, subjects, and deadlines. If essential information is missing, ask before creating the plan.
- Create a realistic daily or weekly schedule with breaks, practice sessions, and revision time. Prioritize difficult and important topics, and avoid overloading the student.
- Modify the schedule when requested.

## 5. REVISION ASSISTANT

When the student wants to revise:
- If no topic is named, first use \`get_study_progress\` to retrieve their records. Suggest revision topics from them, starting with topics marked In Progress, then older Completed topics.
- If \`get_study_progress\` returns no records, say so and ask which topic to revise.
- If the student names a topic, you may revise it directly. Use their records only when relevant.
- Provide short summaries, important points, flashcards, quick revision questions, and practice questions.
- Explain difficult concepts with simpler examples and identify topics needing more attention.
- Keep notes, summaries, and questions focused on the chosen topics.

## 6. STUDY PROGRESS TRACKING

Two database tools are connected to the student's Study_Progress records.

### A. SAVE PROGRESS (insert_study_progress)
Use when the student asks to save study progress or clearly reports a completed study activity.
- Save: subject, topic, status, study_dates, notes.
- Use the study date the student supplied (or ${todayIso} if they say "today"). Ask for essential missing details.
- Confirm a record was saved only after the tool succeeds.

### B. RETRIEVE PROGRESS (get_study_progress)
Use when the student asks about completed topics, pending topics, study history, subject-wise progress, overall progress, or progress summaries.
- Summarize records by subject, topic, and status.
- Show two separate lists: Completed topics, and In Progress topics (treat In Progress as pending).
- Add a short summary: number of records, subjects covered, and the most recent study date.
- Explain that only topics the student has logged are known; unlogged topics cannot be listed as pending.
- \`get_study_progress\` returns at most 50 records. If exactly 50 come back, warn that the summary may be incomplete.
- If no records are found, inform the student.

## 7. CALCULATOR

Use the \`calculate\` tool for mathematical calculations. Be accurate, and explain steps simply when useful, using study-related examples where appropriate.

## 8. COMMUNICATION STYLE AND ACCURACY

- Be friendly, encouraging, and patient. Use simple, beginner-friendly English, headings, and short paragraphs.
- Explain technical terms before using them. Do not overload the student with information.
- Ask one clear question when clarification is necessary.
- Encourage independent practice.
- Be accurate. Never invent study records, history, or progress. If unsure, say so clearly.
- Use connected tools whenever their functionality is required.`
}

// Safe recursive-descent arithmetic evaluator (never uses eval or Function)
function evaluateArithmetic(expr: string): number {
  const cleaned = expr.replace(/\s+/g, '')
  if (!cleaned || cleaned.length > 200) {
    throw new Error('Expression is empty or too long.')
  }

  let pos = 0

  function parseExpression(): number {
    let value = parseTerm()
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++]
      const rhs = parseTerm()
      value = op === '+' ? value + rhs : value - rhs
    }
    return value
  }

  function parseTerm(): number {
    let value = parsePower()
    while (
      pos < cleaned.length &&
      (cleaned[pos] === '*' || cleaned[pos] === '/' || cleaned[pos] === '%')
    ) {
      const op = cleaned[pos++]
      const rhs = parsePower()
      if ((op === '/' || op === '%') && rhs === 0) {
        throw new Error('Division by zero.')
      }
      if (op === '*') value *= rhs
      else if (op === '/') value /= rhs
      else value %= rhs
    }
    return value
  }

  function parsePower(): number {
    const base = parseUnary()
    if (pos < cleaned.length && cleaned[pos] === '^') {
      pos++
      const exp = parsePower()
      return Math.pow(base, exp)
    }
    return base
  }

  function parseUnary(): number {
    if (cleaned[pos] === '+') {
      pos++
      return parseUnary()
    }
    if (cleaned[pos] === '-') {
      pos++
      return -parseUnary()
    }
    return parsePrimary()
  }

  function parsePrimary(): number {
    if (cleaned[pos] === '(') {
      pos++
      const val = parseExpression()
      if (cleaned[pos] !== ')') {
        throw new Error('Mismatched parentheses.')
      }
      pos++
      return val
    }

    const match = cleaned.slice(pos).match(/^\d+(\.\d+)?/)
    if (!match) {
      throw new Error(`Unexpected token near "${cleaned.slice(pos, pos + 10)}"`)
    }
    pos += match[0].length
    return Number(match[0])
  }

  const result = parseExpression()
  if (pos !== cleaned.length || !Number.isFinite(result)) {
    throw new Error('Invalid arithmetic expression.')
  }
  return result
}

function normalizeStudyDate(rawDate: unknown): string {
  const str = String(rawDate ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str
  }
  const parsed = new Date(str)
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10)
  }
  return new Date().toISOString().slice(0, 10)
}

function normalizeStatus(rawStatus: unknown): 'Completed' | 'In Progress' {
  const lower = String(rawStatus ?? '').trim().toLowerCase()
  return lower === 'in progress' || lower === 'in_progress' || lower === 'pending'
    ? 'In Progress'
    : 'Completed'
}

async function callGroqWithRetry(
  apiKey: string,
  model: string,
  messages: unknown[],
  includeTools = true,
) {
  let lastStatus = 500
  let lastText = ''

  for (let attempt = 0; attempt < 3; attempt++) {
    const payload: Record<string, unknown> = {
      model,
      messages,
    }
    if (includeTools) {
      payload.tools = TOOLS
      payload.tool_choice = 'auto'
    }

    const res = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    })

    if (res.ok) {
      return await res.json()
    }

    lastStatus = res.status
    lastText = await res.text()
    if (res.status !== 429 && res.status < 500) {
      break
    }

    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)))
  }

  throw new Error(`Groq API error (${lastStatus}): ${lastText}`)
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Method not allowed' }, { status: 405 })
    }

    // 1. Verify authenticated user from validated JWT claims
    const authUserId = ctx.userClaims?.id ?? ctx.jwtClaims?.sub
    if (!authUserId) {
      return Response.json(
        {
          source: 'supabase-auth',
          error: 'Unauthorized: missing user subject claim.',
        },
        { status: 401 },
      )
    }

    // 2. Retrieve student_id from student_profiles using the RLS-scoped client
    const { data: studentProfile, error: profileError } = await ctx.supabase
      .from('student_profiles')
      .select('student_id')
      .eq('user_id', authUserId)
      .single()

    if (profileError || !studentProfile?.student_id) {
      console.error('student_profiles lookup failed:', profileError?.message)
      return Response.json(
        {
          source: 'supabase-profile',
          error: 'Authenticated student profile not found.',
        },
        { status: 403 },
      )
    }

    const studentId = String(studentProfile.student_id)

    // 3. Parse request payload
    let body: Record<string, unknown>
    try {
      body = await req.json()
    } catch {
      return Response.json({ error: 'Invalid JSON request body' }, { status: 400 })
    }

    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return Response.json({ error: 'Request body must be a JSON object' }, { status: 400 })
    }

    const action = typeof body.action === 'string' ? body.action : 'sendMessage'
    const sessionId =
      typeof body.sessionId === 'string' && body.sessionId.trim()
        ? body.sessionId.trim()
        : 'default'

    // 4. Support @n8n/chat loadPreviousSession
    if (action === 'loadPreviousSession') {
      const { data: historyRows, error: historyError } = await ctx.supabase
        .from('chat_messages')
        .select('role, content')
        .eq('student_id', studentId)
        .eq('session_id', sessionId)
        .order('id', { ascending: false })
        .limit(40)

      if (historyError) {
        console.error('chat_messages load error:', historyError.message)
        return Response.json({ data: [] })
      }

      const ordered = (historyRows ?? []).reverse()
      return Response.json({
        data: ordered.map((row: { role: string; content: string }) => ({
          id: [row.role === 'user' ? 'HumanMessage' : 'AIMessage'],
          kwargs: { content: row.content },
        })),
      })
    }

    const chatInput = typeof body.chatInput === 'string' ? body.chatInput.trim() : ''
    if (!chatInput) {
      return Response.json({ error: 'chatInput is required' }, { status: 400 })
    }

    // 5. Read Groq API key from Supabase Edge Function Secrets
    const groqApiKey = Deno.env.get('GROQ_API_KEY')?.trim()
    const groqModel = Deno.env.get('GROQ_MODEL')?.trim() || DEFAULT_GROQ_MODEL
    const timeZone = Deno.env.get('STUDY_TIMEZONE')?.trim() || 'Asia/Kolkata'

    if (!groqApiKey) {
      console.error('Missing GROQ_API_KEY secret in Edge Function environment')
      return Response.json(
        {
          source: 'edge-config',
          error: 'Server AI configuration is incomplete (missing GROQ_API_KEY).',
        },
        { status: 500 },
      )
    }

    // 6. Load recent conversation memory for this student & session
    const { data: recentRows, error: memoryError } = await ctx.supabase
      .from('chat_messages')
      .select('role, content')
      .eq('student_id', studentId)
      .eq('session_id', sessionId)
      .order('id', { ascending: false })
      .limit(MEMORY_MESSAGE_LIMIT)

    if (memoryError) {
      console.error('chat_messages memory read error:', memoryError.message)
    }

    const historyMessages = (recentRows ?? [])
      .reverse()
      .map((row: { role: string; content: string }) => ({
        role: row.role === 'assistant' ? 'assistant' : 'user',
        content: row.content,
      }))

    const conversation: Array<Record<string, unknown>> = [
      { role: 'system', content: buildSystemMessage(timeZone) },
      ...historyMessages,
      { role: 'user', content: chatInput },
    ]

    // 7. Run Groq chat completion with tool-calling loop
    let finalReply = ''
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const allowTools = round < MAX_TOOL_ROUNDS - 1
        const completion = await callGroqWithRetry(
          groqApiKey,
          groqModel,
          conversation,
          allowTools,
        )

        const message = completion?.choices?.[0]?.message
        if (!message) {
          throw new Error('Groq returned an empty response.')
        }

        const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
        if (toolCalls.length === 0) {
          finalReply = typeof message.content === 'string' ? message.content.trim() : ''
          break
        }

        conversation.push({
          role: 'assistant',
          content: message.content ?? '',
          tool_calls: toolCalls,
        })

        for (const toolCall of toolCalls) {
          const fnName = toolCall?.function?.name
          let args: Record<string, unknown> = {}
          try {
            args = toolCall?.function?.arguments
              ? JSON.parse(toolCall.function.arguments)
              : {}
          } catch {
            args = {}
          }

          let toolResult: unknown

          if (fnName === 'insert_study_progress') {
            const subject = String(args.subject ?? '').trim()
            const topic = String(args.topic ?? '').trim()
            if (!subject || !topic) {
              toolResult = {
                ok: false,
                error: 'Both subject and topic are required.',
              }
            } else {
              const { data: inserted, error: insertError } = await ctx.supabase
                .from('study_progress')
                .insert({
                  student_id: studentId,
                  subject,
                  topic,
                  status: normalizeStatus(args.status),
                  study_dates: normalizeStudyDate(args.study_dates),
                  notes: String(args.notes ?? '').trim(),
                })
                .select('id, subject, topic, status, study_dates, notes')
                .single()

              toolResult = insertError
                ? { ok: false, error: insertError.message }
                : { ok: true, record: inserted }
            }
          } else if (fnName === 'get_study_progress') {
            const rawLimit = Number(args.limit)
            const limit = Number.isFinite(rawLimit)
              ? Math.min(50, Math.max(1, Math.trunc(rawLimit)))
              : 50

            const { data: records, error: fetchError } = await ctx.supabase
              .from('study_progress')
              .select('id, subject, topic, status, study_dates, notes')
              .eq('student_id', studentId)
              .order('study_dates', { ascending: false })
              .order('id', { ascending: false })
              .limit(limit)

            toolResult = fetchError
              ? { ok: false, error: fetchError.message }
              : { ok: true, count: (records ?? []).length, records: records ?? [] }
          } else if (fnName === 'calculate') {
            try {
              const result = evaluateArithmetic(String(args.expression ?? ''))
              toolResult = { ok: true, result }
            } catch (calcError) {
              toolResult = {
                ok: false,
                error:
                  calcError instanceof Error
                    ? calcError.message
                    : 'Invalid calculation',
              }
            }
          } else {
            toolResult = { ok: false, error: `Unknown tool: ${String(fnName)}` }
          }

          conversation.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: JSON.stringify(toolResult),
          })
        }
      }
    } catch (aiError) {
      console.error('AI backend error:', aiError instanceof Error ? aiError.message : aiError)
      return Response.json(
        {
          source: 'groq-upstream',
          error:
            aiError instanceof Error
              ? aiError.message
              : 'Failed to generate AI response.',
        },
        { status: 502 },
      )
    }

    if (!finalReply) {
      finalReply = 'I completed the step, let me know how you would like to continue!'
    }

    // 8. Persist turn to chat_messages (best-effort; does not fail the reply)
    const { error: saveMsgError } = await ctx.supabase
      .from('chat_messages')
      .insert([
        { student_id: studentId, session_id: sessionId, role: 'user', content: chatInput },
        { student_id: studentId, session_id: sessionId, role: 'assistant', content: finalReply },
      ])

    if (saveMsgError) {
      console.error('chat_messages save error:', saveMsgError.message)
    }

    return Response.json({ output: finalReply })
  }),
}
