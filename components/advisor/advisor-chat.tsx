"use client"

import * as React from "react"
import { ExternalLinkIcon, PlusIcon, SendHorizontalIcon } from "lucide-react"
import { cn } from "cn"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { toErrorPanel } from "@/lib/api/errors"
import type { AdvisorMeta, AdvisorNotice, AdvisorQuote, ApiError, ChatMessage, Conversation } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatDate } from "@/lib/format"

const MAX_QUESTION = 1000

const EXAMPLES = ["What requirements do I have left?", "Am I on track with Critical Tracking?", "Can I take COP3530 next term?", "What is in my plan next semester?"]

const KIND = {
  ai: "Engine results, picked by AI",
  engine: "Engine results, no AI used",
  unknown: "Unknown",
}

const NOTICE: Record<AdvisorNotice, { title: string; description: string }> = {
  no_key: { title: "AI is off", description: "The AI service isn't set up. These are the engine's results for your question." },
  quota: { title: "Daily AI limit reached", description: "The AI is available again tomorrow. The engine's results still work." },
  usage_check: { title: "AI paused", description: "We couldn't check the usage limit, so the AI wasn't used." },
  timeout: { title: "The AI took too long", description: "These are the engine's results without it." },
  provider_quota: { title: "The AI service is at capacity", description: "These are the engine's results without it." },
  provider_error: { title: "The AI service didn't respond", description: "These are the engine's results without it." },
  validation: { title: "The AI's choice couldn't be used", description: "These are the engine's results without it." },
  stale: { title: "Your courses changed while answering", description: "These are the engine's results for your latest record." },
}

/** What to tell the student about whether a quote belongs to their catalog year. null when it matches. */
export function yearNote(quote: AdvisorQuote, yourYear: string | undefined): string | null {
  const yours = yourYear ? ` (${yourYear})` : ""
  switch (quote.yearCheck) {
    case "same":
      return null
    case "differs":
      return `This text is from the ${quote.catalogYear} catalog. Your catalog year${yours} is different, so this rule may differ for you.`
    case "unknown":
      return `This text doesn't say which catalog year it is from, so it may differ from your catalog year${yours}.`
    default:
      // Saved before the year was checked.
      return `This text may predate or differ from your catalog year${yours}.`
  }
}

function metaOf(message: ChatMessage): AdvisorMeta | null {
  const meta = message.sources as AdvisorMeta | null
  return meta?.version === 1 ? meta : null
}

/* /advisor (#10). Answers are the engines' own text and word-for-word catalog quotes, shown as plain text. The AI at most picks and orders them. */
export function AdvisorChat() {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getConversations(), [api])
  const { state, retry } = useLoad(fetcher)

  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") return <LoadFailed error={state.error} onRetry={retry} />
  return <Chat initial={state.data} />
}

type History = { id: string; messages: ChatMessage[]; error: ApiError | null }

function Chat({ initial }: { initial: Conversation[] }) {
  const api = useApi()
  const [conversations, setConversations] = React.useState(initial)
  const [current, setCurrent] = React.useState<string | null>(initial[0]?.id ?? null)
  /* The messages on screen and whose they are; a different current conversation is still loading. */
  const [history, setHistory] = React.useState<History | null>(null)
  const [attempt, setAttempt] = React.useState(0)
  const [draft, setDraft] = React.useState("")
  const [pending, setPending] = React.useState<string | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [recordVersion, setRecordVersion] = React.useState<number | null>(null)
  const end = React.useRef<HTMLDivElement>(null)
  /* A conversation created by sending is already up to date: don't load over it. */
  const fresh = React.useRef<string | null>(null)

  React.useEffect(() => {
    // Only used to mark old answers; without it they're simply not marked.
    api.getCoursework().then((r) => {
      if (r.ok) setRecordVersion(r.data.version)
    })
  }, [api])

  React.useEffect(() => {
    if (!current || fresh.current === current) return
    let live = true
    api.getMessages(current).then((r) => {
      if (live) setHistory({ id: current, messages: r.ok ? r.data : [], error: r.ok ? null : r.error })
    })
    return () => {
      live = false
    }
  }, [api, current, attempt])

  React.useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" })
  }, [history, pending])

  const loading = current !== null && history?.id !== current
  const messages = current && history?.id === current ? history.messages : []

  function open(id: string | null) {
    fresh.current = null
    setCurrent(id)
    setHistory(null)
    setError(null)
  }

  async function send(text: string) {
    const content = text.trim()
    if (!content || pending || loading) return
    setPending(content)
    setError(null)
    setDraft("")
    let id = current
    if (!id) {
      const started = await api.startConversation(content.slice(0, 60))
      if (!started.ok) return failed(content, started.error)
      id = started.data.id
      fresh.current = id
      setConversations((list) => [started.data, ...list])
      setHistory({ id, messages: [], error: null })
      setCurrent(id)
    }
    const reply = await api.askAdvisor(id, content)
    if (!reply.ok) return failed(content, reply.error)
    const { question, answer } = reply.data
    setHistory((h) => (h?.id === id ? { ...h, messages: [...h.messages, question, answer] } : h))
    const version = metaOf(answer)?.recordVersion
    if (version != null) setRecordVersion(version)
    setPending(null)
  }

  function failed(content: string, e: ApiError) {
    setError(e)
    setDraft(content)
    setPending(null)
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Answers come from your degree audit, Critical Tracking, eligibility and plan. This is not an official UF service, so confirm decisions with an academic
        advisor. Don&apos;t type your name, UFID or other personal details.
      </p>

      {conversations.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 basis-52 flex-col gap-2">
            <Label htmlFor="advisor-conversation">Conversation</Label>
            <NativeSelect id="advisor-conversation" value={current ?? ""} disabled={!!pending} onChange={(e) => open(e.target.value || null)}>
              <option value="">New conversation</option>
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title || "Untitled"}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button variant="outline" size="lg" disabled={!!pending || !current} onClick={() => open(null)}>
            <PlusIcon aria-hidden="true" />
            New conversation
          </Button>
        </div>
      )}

      {history?.error && history.id === current ? (
        <LoadFailed
          error={history.error}
          onRetry={() => {
            setHistory(null)
            setAttempt((n) => n + 1)
          }}
        />
      ) : loading ? (
        <LoadingBlock />
      ) : (
        <section aria-labelledby="advisor-messages" className="flex flex-col gap-3">
          <h2 id="advisor-messages" className="sr-only">
            Messages
          </h2>
          {messages.length === 0 && !pending && (
            <div className="flex flex-col gap-3 rounded-xl bg-muted px-5 py-4">
              <p className="font-medium">Ask about your plan</p>
              <ul className="flex flex-wrap gap-2">
                {EXAMPLES.map((q) => (
                  <li key={q}>
                    <Button variant="outline" className="h-auto min-h-9 py-1.5 text-left whitespace-normal" onClick={() => send(q)}>
                      {q}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div role="log" aria-label="Conversation" className="flex flex-col gap-3">
            {messages
              .filter((m) => m.role !== "tool")
              .map((m) => (
                <Message key={m.id} message={m} recordVersion={recordVersion} />
              ))}
            {pending && <Message message={{ id: "pending", role: "user", content: pending, sources: null, createdAt: "" }} recordVersion={null} />}
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {pending ? "Checking your records. This can take a few seconds." : ""}
          </p>
        </section>
      )}

      {error && <ErrorPanel {...toErrorPanel(error)} />}

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          send(draft)
        }}
      >
        <Label htmlFor="advisor-question">Your question</Label>
        <div className="flex items-end gap-2">
          <textarea
            id="advisor-question"
            rows={2}
            maxLength={MAX_QUESTION}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send(draft)
              }
            }}
            aria-describedby="advisor-hint"
            aria-invalid={error?.fieldErrors?.content ? true : undefined}
            className="min-h-16 w-full min-w-0 flex-1 resize-y rounded-lg border border-input bg-card px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm"
          />
          <Button type="submit" size="lg" disabled={!!pending || loading || !draft.trim()}>
            <SendHorizontalIcon aria-hidden="true" />
            Send
          </Button>
        </div>
        <p id="advisor-hint" className="text-xs text-muted-foreground">
          {error?.fieldErrors?.content?.[0] ?? "Enter sends. Shift and Enter adds a line."}
        </p>
        <div ref={end} className="scroll-mb-24" />
      </form>
    </div>
  )
}

function Message({ message, recordVersion }: { message: ChatMessage; recordVersion: number | null }) {
  const mine = message.role === "user"
  const meta = mine ? null : metaOf(message)
  // An unknown answer shows no engine results, so only the limit notice makes sense on one.
  const notice = meta?.notice && (meta.kind === "engine" || meta.notice === "quota") ? NOTICE[meta.notice] : null
  const stale = meta?.recordVersion != null && recordVersion !== null && meta.recordVersion < recordVersion
  const quotes = meta?.quotes ?? []
  // Passages only: no engine result was part of this answer.
  const quotesOnly = quotes.length > 0 && meta?.recordVersion == null && !meta?.sources.length
  const kind = quotesOnly ? "UF catalog quotes, picked by AI" : meta ? KIND[meta.kind] : "Saved answer"

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border px-4 py-3",
        mine ? "max-w-[85%] self-end border-brand-blue/40 bg-brand-blue/10" : "self-stretch border-border bg-card",
        meta?.kind === "unknown" && "border-dashed"
      )}
    >
      <h3 className="text-xs font-medium text-muted-foreground">{mine ? "You" : `Advisor · ${kind}`}</h3>
      {notice && (
        // Part of the message log, so not an interrupting alert.
        <Alert role="note">
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription>{notice.description}</AlertDescription>
        </Alert>
      )}
      <p className="text-[15px] break-words whitespace-pre-wrap">{message.content}</p>
      {quotes.length > 0 && (
        <ul aria-label="Quoted from the UF catalog" className="flex flex-col gap-3">
          {quotes.map((q) => (
            <li key={`${q.url}|${q.label}`}>
              <figure className="border-l-2 border-brand-blue/40 pl-3">
                <figcaption className="text-sm font-medium break-words">
                  {q.url.startsWith("https://") ? (
                    <a href={q.url} target="_blank" rel="noreferrer" className="text-brand-blue underline underline-offset-3">
                      {q.label}
                      <ExternalLinkIcon aria-hidden="true" className="ml-1 inline size-3.5" />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    q.label
                  )}
                  {q.fetchedAt && <span className="font-normal text-muted-foreground"> · read {formatDate(q.fetchedAt)}</span>}
                </figcaption>
                <blockquote cite={q.url} className="mt-1 text-sm break-words whitespace-pre-wrap">
                  {q.text}
                </blockquote>
                {yearNote(q, meta?.evidence?.catalogYear) && (
                  <p className="mt-1 text-sm font-medium">{yearNote(q, meta?.evidence?.catalogYear)}</p>
                )}
              </figure>
            </li>
          ))}
        </ul>
      )}
      {stale && <p className="text-sm font-medium">Your courses have changed since this answer. Ask again for a current one.</p>}
      {quotes.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Quoted word for word from UF catalog pages, found by search. A quote is the page as read on the date shown. It may predate or differ from your catalog year, may not apply to you, and other rules or exceptions may not be shown.
        </p>
      )}
      {meta?.kind === "ai" && !quotesOnly && (
        <p className="text-sm text-muted-foreground">The AI chose which results to show, so some may be missing. The Audit and Plan pages have everything.</p>
      )}
      {meta && meta.sources.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">Sources</p>
          <ul className="space-y-0.5">
            {meta.sources.map((s) => (
              <li key={`${s.label}|${s.url}`} className="break-words">
                {s.url.startsWith("https://") ? (
                  <a href={s.url} target="_blank" rel="noreferrer" className="text-brand-blue underline underline-offset-3">
                    {s.label}
                    <ExternalLinkIcon aria-hidden="true" className="ml-1 inline size-3.5" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  s.label
                )}
                {s.fetchedAt && <span className="text-muted-foreground"> · read {formatDate(s.fetchedAt)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  )
}

/* Shown on /preview. */
export { Message as ChatMessageView }
