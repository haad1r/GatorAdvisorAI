"use client"

import * as React from "react"
import { EllipsisIcon, ExternalLinkIcon, MessagesSquareIcon, PencilIcon, PlusIcon, SendHorizontalIcon, Trash2Icon } from "lucide-react"
import { cn } from "cn"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { toErrorPanel } from "@/lib/api/errors"
import type { AdvisorMeta, AdvisorNotice, AdvisorQuote, ApiError, ChatMessage, Conversation } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatDate } from "@/lib/format"

const MAX_QUESTION = 1000
const MAX_TITLE = 120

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
  const scroller = React.useRef<HTMLDivElement>(null)
  const question = React.useRef<HTMLTextAreaElement>(null)
  const [editing, setEditing] = React.useState<Conversation | null>(null)
  const [deleting, setDeleting] = React.useState<Conversation | null>(null)
  const [announce, setAnnounce] = React.useState("")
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
    // Scrolls the chat box, not the page, so the header stays in view.
    const box = scroller.current
    if (box) box.scrollTop = box.scrollHeight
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

  async function rename(c: Conversation, title: string) {
    setEditing(null)
    const r = await api.renameConversation(c.id, title)
    if (!r.ok) return setError(r.error)
    setConversations((list) => list.map((x) => (x.id === c.id ? { ...x, title: r.data.title } : x)))
    setAnnounce(`Renamed to ${r.data.title}.`)
  }

  async function remove(c: Conversation) {
    setDeleting(null)
    const r = await api.deleteConversation(c.id)
    if (!r.ok) return setError(r.error)
    setConversations((list) => list.filter((x) => x.id !== c.id))
    if (current === c.id) open(null)
    setAnnounce(`Deleted ${c.title || "Untitled"}.`)
    requestAnimationFrame(() => question.current?.focus())
  }

  const active = conversations.find((c) => c.id === current) ?? null
  const actions = (c: Conversation) => ({ onRename: () => setEditing(c), onDelete: () => setDeleting(c) })

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Answers come from your audit, Critical Tracking and plan. Not an official UF service: confirm decisions with your advisor, and leave out your name and UFID.
      </p>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>

      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Conversations" className="hidden min-h-0 flex-col gap-1 lg:flex">
          <Button variant="outline" className="mb-2 h-10 justify-start" disabled={!!pending || !current} onClick={() => open(null)}>
            <PlusIcon aria-hidden="true" />
            New conversation
          </Button>
          {conversations.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">Your conversations show here.</p>
          ) : (
            <ul className="flex max-h-[calc(100dvh-20rem)] flex-col gap-0.5 overflow-y-auto">
              {conversations.map((c) => (
                <li key={c.id} className="group relative">
                  <button
                    type="button"
                    aria-current={c.id === current ? "true" : undefined}
                    disabled={!!pending}
                    onClick={() => c.id !== current && open(c.id)}
                    className={cn(
                      "flex min-h-10 w-full items-center rounded-lg py-2 pr-11 pl-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-60",
                      c.id === current ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    <span className="line-clamp-1">{c.title || "Untitled"}</span>
                  </button>
                  <ConversationMenu
                    conversation={c}
                    {...actions(c)}
                    disabled={!!pending}
                    className={cn("absolute top-0 right-0", c.id !== current && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100")}
                  />
                </li>
              ))}
            </ul>
          )}
        </nav>

        <section
          aria-labelledby="advisor-title"
          className="flex h-[calc(100dvh-14rem)] min-h-[26rem] flex-col overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-border lg:h-[calc(100dvh-17rem)]"
        >
          <header className="flex items-center gap-2 border-b border-border py-2 pr-2 pl-4">
            <h2 id="advisor-title" className="line-clamp-1 min-w-0 flex-1 text-base font-semibold">
              {active ? active.title || "Untitled" : "New conversation"}
            </h2>
            <div className="lg:hidden">
              <Menu>
                <MenuTrigger render={<Button variant="ghost" className="h-10 text-muted-foreground" disabled={!!pending} />}>
                  <MessagesSquareIcon aria-hidden="true" />
                  Conversations
                </MenuTrigger>
                <MenuContent className="max-h-80 w-72 overflow-y-auto">
                  <MenuItem disabled={!current} onClick={() => open(null)}>
                    <PlusIcon aria-hidden="true" />
                    New conversation
                  </MenuItem>
                  {conversations.map((c) => (
                    <MenuItem key={c.id} onClick={() => c.id !== current && open(c.id)} className={cn(c.id === current && "font-semibold")}>
                      <span className="line-clamp-1">{c.title || "Untitled"}</span>
                    </MenuItem>
                  ))}
                </MenuContent>
              </Menu>
            </div>
            {active && <ConversationMenu conversation={active} {...actions(active)} disabled={!!pending} />}
          </header>

          <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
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
              <>
                {messages.length === 0 && !pending && (
                  <div className="m-auto flex max-w-md flex-col items-center gap-4 py-6 text-center">
                    <p className="text-lg font-semibold text-brand-blue">Ask about your plan</p>
                    <ul className="flex flex-wrap justify-center gap-2">
                      {EXAMPLES.map((q) => (
                        <li key={q}>
                          <Button variant="outline" className="h-auto min-h-9 rounded-full py-1.5 text-left whitespace-normal" onClick={() => send(q)}>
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
                <p role="status" className="pt-2 text-sm text-muted-foreground empty:hidden">
                  {pending ? "Checking your records. This can take a few seconds." : ""}
                </p>
              </>
            )}
          </div>

          <form
            className="flex flex-col gap-1.5 border-t border-border bg-canvas/60 px-3 pt-3 pb-2"
            onSubmit={(e) => {
              e.preventDefault()
              send(draft)
            }}
          >
            {error && <ErrorPanel {...toErrorPanel(error)} />}
            <Label htmlFor="advisor-question" className="sr-only">
              Your question
            </Label>
            <div className="flex items-end gap-2">
              <textarea
                ref={question}
                id="advisor-question"
                rows={2}
                maxLength={MAX_QUESTION}
                placeholder="Ask about your degree…"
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
                className="max-h-40 min-h-12 w-full min-w-0 flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring aria-invalid:border-destructive md:text-sm"
              />
              <Button type="submit" size="icon-lg" className="size-12 shrink-0 rounded-xl" aria-label="Send" disabled={!!pending || loading || !draft.trim()}>
                <SendHorizontalIcon aria-hidden="true" />
              </Button>
            </div>
            <p id="advisor-hint" className="px-1 text-xs text-muted-foreground">
              {error?.fieldErrors?.content?.[0] ?? "Enter sends. Shift and Enter adds a line."}
            </p>
          </form>
        </section>
      </div>

      {editing && <RenameDialog conversation={editing} onClose={() => setEditing(null)} onSave={(title) => rename(editing, title)} />}
      {deleting && <DeleteDialog conversation={deleting} onClose={() => setDeleting(null)} onDelete={() => remove(deleting)} />}
    </div>
  )
}

/** disabled: a reply on its way is written to its conversation, so none can be deleted under it. */
function ConversationMenu({ conversation, onRename, onDelete, disabled, className }: { conversation: Conversation; onRename: () => void; onDelete: () => void; disabled?: boolean; className?: string }) {
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="icon" className={cn("size-10 text-muted-foreground", className)} disabled={disabled} aria-label={`Change ${conversation.title || "Untitled"}`} />}>
        <EllipsisIcon aria-hidden="true" />
      </MenuTrigger>
      <MenuContent>
        <MenuItem onClick={onRename}>
          <PencilIcon aria-hidden="true" />
          Rename…
        </MenuItem>
        <MenuItem className="text-destructive" onClick={onDelete}>
          <Trash2Icon aria-hidden="true" />
          Delete…
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

function RenameDialog({ conversation, onClose, onSave }: { conversation: Conversation; onClose: () => void; onSave: (title: string) => void }) {
  const [title, setTitle] = React.useState(conversation.title)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (title.trim()) onSave(title.trim())
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="conversation-title">Name</Label>
            <Input id="conversation-title" value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-10" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="h-10" disabled={!title.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteDialog({ conversation, onClose, onDelete }: { conversation: Conversation; onClose: () => void; onDelete: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this conversation?</DialogTitle>
          <DialogDescription>
            &ldquo;{conversation.title || "Untitled"}&rdquo; and its messages are deleted for good.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" className="h-10" onClick={onDelete}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
        "flex min-w-0 flex-col gap-2 rounded-2xl px-4 py-3",
        mine ? "max-w-[85%] self-end rounded-br-md bg-brand-blue/10" : "self-stretch rounded-bl-md bg-muted/60",
        meta?.kind === "unknown" && "border border-dashed border-input bg-transparent"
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
