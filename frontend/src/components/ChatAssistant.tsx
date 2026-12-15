import { branchPhones, branchTel } from '../branchPhones'
import chatbotLogo from '../assets/brand/chatbot.png'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  ChevronDown,
  Copy,
  ExternalLink,
  MoreHorizontal,
  LoaderCircle,
  MessageCircle,
  RotateCcw,
  Send,
  X,
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  clearChatConversation,
  getApiErrorMessage,
  getChatStatus,
  sendChatMessages,
  type ChatMessage,
} from '../services/api'

interface ConversationMessage extends ChatMessage {
  id: string
  createdAt: Date
  needsHumanSupport?: boolean
  supportQuestion?: string
  retryQuestion?: string
  isFallback?: boolean
  source?: 'ai' | 'fallback'
}

const HR_EMAIL = 'hrgodavariwavetech@gmail.com'
const HUMAN_REQUEST_PATTERN =
  /\b(?:talk|speak|connect|contact|reach).{0,35}\b(?:human|person|someone|hr|support|team)\b|\b(?:human|person|hr|support|team).{0,35}\b(?:help|assist|speak|talk|contact|connect)\b|\b(?:real person|human assistance|human support)\b|(?:व्यक्ति|मानव|टीम).{0,30}(?:बात|मदद|संपर्क|सहायता)|(?:बात|मदद|संपर्क).{0,30}(?:व्यक्ति|मानव|टीम)|(?:వ్యక్తి|మనిషి|టీమ్).{0,30}(?:మాట్లాడ|సహాయ|సంప్రదించ)|(?:మాట్లాడ|సహాయ|సంప్రదించ).{0,30}(?:వ్యక్తి|మనిషి|టీమ్)|(?:व्यक्ती|माणूस|टीम).{0,30}(?:बोल|मदत|संपर्क)|(?:बोल|मदत|संपर्क).{0,30}(?:व्यक्ती|माणूस|टीम)/iu

const QUICK_ACTIONS = [
  {
    label: 'Explore our products',
    message: 'What products and digital solutions does Godavari Wave offer?',
  },
  {
    label: 'Learn about our services',
    message: 'What services does Godavari Wave provide?',
  },
  { label: 'About Godavari Wave', destination: '/#about' },
  { label: 'View career opportunities', destination: '/careers' },
  {
    label: 'Request a quotation',
    message: 'I would like to request a quotation for my project.',
  },
  { label: 'Contact our team', destination: '/#contact' },
] as const

const createWelcomeMessage = (): ConversationMessage => ({
  id: 'welcome',
  role: 'assistant',
  content:
    '👋 Hi there! Welcome to Godavari Wave Hyderabad. How can I help you today?',
  createdAt: new Date(),
})

const getHumanSupportReply = (content: string, hasWhatsApp: boolean) => {
  const matches = Object.entries(branchPhones).filter(([city]) =>
    content.toLowerCase().includes(city) || /all branches|branch numbers/i.test(content),
  )
  const contact = (matches.length ? matches : [['hyderabad', branchPhones.hyderabad]])
    .map(([city, number]) =>
      'Godavari Wave Technologies, ' + city[0].toUpperCase() + city.slice(1) +
      ' Branch — [+91 ' + number + '](' + branchTel(number) + ')',
    ).join('\n\n')
  const whatsappSuffix = hasWhatsApp
    ? '\n\nYou can also use the WhatsApp button below.'
    : ''

  if (/[\u0c00-\u0c7f]/.test(content)) {
    return `వ్యాపార విచారణల కోసం ${contact}.${hasWhatsApp ? '\n\nక్రింది WhatsApp బటన్‌ను కూడా ఉపయోగించవచ్చు.' : ` HR సహాయం కోసం ${HR_EMAIL} కు ఇమెయిల్ చేయండి.`}`
  }
  if (/[\u0900-\u097f]/.test(content)) {
    const isMarathi = /(?:माझा|माझी|माझे|माझ्या|आहे|तुम्ही|व्यक्ती|माणूस)/.test(
      content,
    )
    return isMarathi
      ? `व्यवसायाच्या चौकशीसाठी ${contact}.${hasWhatsApp ? '\n\nखालील WhatsApp बटणही वापरू शकता.' : ` HR मदतीसाठी ${HR_EMAIL} वर email करा.`}`
      : `व्यावसायिक पूछताछ के लिए ${contact}.${hasWhatsApp ? '\n\nनीचे दिए WhatsApp बटन का भी उपयोग कर सकते हैं।' : ` HR सहायता के लिए ${HR_EMAIL} पर email करें।`}`
  }
  return hasWhatsApp
    ? `For business enquiries, contact ${contact}.${whatsappSuffix}`
    : `For business enquiries, contact ${contact}. For HR support, email ${HR_EMAIL}.`
}

const CHAT_SESSION_STORAGE_KEY = 'godavari-wave-chat-session-id'

const generateChatSessionId = (): string => {
  try {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID()
    if (window.crypto?.getRandomValues) {
      const bytes = window.crypto.getRandomValues(new Uint8Array(24))
      return `sess-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
    }
  } catch {
    // Continue with the fallback when the browser crypto API is unavailable.
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`
}

const getOrCreateChatSessionId = (): string => {
  try {
    const existing = window.sessionStorage.getItem(CHAT_SESSION_STORAGE_KEY)
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) return existing
    const created = generateChatSessionId()
    window.sessionStorage.setItem(CHAT_SESSION_STORAGE_KEY, created)
    return created
  } catch {
    return generateChatSessionId()
  }
}

const formatTime = (date: Date) =>
  new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)

const safeMarkdownUrl = (value: string): string | null => {
  if (Object.values(branchPhones).some(number => branchTel(number) === value.trim())) return value.trim()
  try {
    const parsed = new URL(value)
    return ['https:', 'http:', 'mailto:'].includes(parsed.protocol)
      ? parsed.toString()
      : null
  } catch {
    return null
  }
}

const renderInlineMarkdown = (text: string, keyPrefix: string): ReactNode[] => {
  const expression =
    /(\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_|`([^`]+)`)/g
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  let index = 0

  while ((match = expression.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const key = `${keyPrefix}-${index++}`
    if (match[2] && match[3]) {
      const href = safeMarkdownUrl(match[3].trim())
      nodes.push(
        href ? (
          <a
            href={href}
            key={key}
            rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
            target={href.startsWith('http') ? '_blank' : undefined}
          >
            {match[2]}
          </a>
        ) : (
          <Fragment key={key}>{match[2]}</Fragment>
        ),
      )
    } else if (match[4] || match[5]) {
      nodes.push(<strong key={key}>{match[4] || match[5]}</strong>)
    } else if (match[6] || match[7]) {
      nodes.push(<em key={key}>{match[6] || match[7]}</em>)
    } else if (match[8]) {
      nodes.push(<code key={key}>{match[8]}</code>)
    }
    lastIndex = expression.lastIndex
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes
}

const renderMarkdown = (content: string): ReactNode[] => {
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let blockIndex = 0

  const flushParagraph = () => {
    if (!paragraph.length) return
    const key = `paragraph-${blockIndex++}`
    blocks.push(
      <p key={key}>{renderInlineMarkdown(paragraph.join(' '), key)}</p>,
    )
    paragraph = []
  }

  const flushList = () => {
    if (!list) return
    const key = `list-${blockIndex++}`
    const List = list.ordered ? 'ol' : 'ul'
    blocks.push(
      <List key={key}>
        {list.items.map((item, index) => (
          <li key={`${key}-${index}`}>
            {renderInlineMarkdown(item, `${key}-${index}`)}
          </li>
        ))}
      </List>,
    )
    list = null
  }

  lines.forEach((line) => {
    const item = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.+)$/)
    if (item) {
      flushParagraph()
      const ordered = /^\s*\d+[.)]/.test(line)
      if (list && list.ordered !== ordered) flushList()
      if (!list) list = { ordered, items: [] }
      list.items.push(item[1])
      return
    }
    if (!line.trim()) {
      flushParagraph()
      flushList()
      return
    }
    flushList()
    paragraph.push(line.trim())
  })

  flushParagraph()
  flushList()
  return blocks
}

export default function ChatAssistant() {
  const navigate = useNavigate()
  const shouldReduceMotion = useReducedMotion()
  const [isOpen, setIsOpen] = useState(false)
  const [isTyping, setIsTyping] = useState(false)
  const [isClearing, setIsClearing] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [availability, setAvailability] = useState<
    'checking' | 'ready' | 'fallback' | 'not-configured' | 'error'
  >('checking')
  const [whatsappNumber, setWhatsappNumber] = useState<string | null>(null)
  const [messages, setMessages] = useState<ConversationMessage[]>([
    createWelcomeMessage(),
  ])
  const panelRef = useRef<HTMLElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const wasOpenRef = useRef(false)
  const messageSequence = useRef(0)
  const requestInFlight = useRef(false)
  const sessionIdRef = useRef<string>(getOrCreateChatSessionId())

  useEffect(() => {
    let active = true
    void getChatStatus()
      .then(({ configured, fallbackAvailable, whatsappNumber: verifiedNumber }) => {
        if (active) {
          setAvailability(
            configured ? 'ready' : fallbackAvailable ? 'fallback' : 'not-configured',
          )
          setWhatsappNumber(verifiedNumber)
        }
      })
      .catch(() => {
        if (active) setAvailability('error')
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (messages.length === 1 && !isTyping) return
    const conversation = messagesRef.current
    conversation?.scrollTo({
      top: conversation.scrollHeight,
      behavior: shouldReduceMotion ? 'auto' : 'smooth',
    })
  }, [messages, isTyping, isOpen, shouldReduceMotion])

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true
      if (window.matchMedia('(pointer: coarse)').matches) {
        panelRef.current?.focus({ preventScroll: true })
      } else {
        composerRef.current?.focus({ preventScroll: true })
      }
      return
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false
      launcherRef.current?.focus()
    }
  }, [isOpen])

  useEffect(() => {
    const viewport = window.visualViewport
    const panel = panelRef.current
    if (!isOpen || !viewport || !panel) return

    const updateViewport = () => {
      panel.style.setProperty('--chat-viewport-height', `${viewport.height}px`)
      const bottomInset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      panel.style.setProperty('--chat-viewport-bottom', `${bottomInset}px`)
    }

    updateViewport()
    viewport.addEventListener('resize', updateViewport)
    viewport.addEventListener('scroll', updateViewport)
    return () => {
      viewport.removeEventListener('resize', updateViewport)
      viewport.removeEventListener('scroll', updateViewport)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
        if (optionsOpen) {
          setOptionsOpen(false)
        } else {
          setIsOpen(false)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, optionsOpen])

  useEffect(() => {
    if (!optionsOpen) return
    const handleOutsideClick = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setOptionsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [optionsOpen])

  const startNewConversation = useCallback((successMessage = 'New conversation started.') => {
    const nextSessionId = generateChatSessionId()
    sessionIdRef.current = nextSessionId
    try {
      window.sessionStorage.setItem(CHAT_SESSION_STORAGE_KEY, nextSessionId)
    } catch {
      // The current session can continue without persistent browser storage.
    }
    setMessages([createWelcomeMessage()])
    setDraft('')
    setOptionsOpen(false)
    toast.success(successMessage)
  }, [])

  const handleClearHistory = useCallback(async () => {
    if (isClearing || isTyping) return
    setIsClearing(true)
    try {
      await clearChatConversation(sessionIdRef.current)
      startNewConversation('Chat history cleared.')
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setIsClearing(false)
    }
  }, [isClearing, isTyping, startNewConversation])

  const submitMessage = async (value: string, isRetry = false) => {
    const content = value.trim()
    if (!content || requestInFlight.current || isTyping || isClearing) return
    if (content.length > 1200) {
      toast.error('Please keep your message under 1,200 characters.')
      return
    }

    const latestMessage = messages[messages.length - 1]
    if (
      !isRetry &&
      latestMessage?.role === 'user' &&
      latestMessage.content.trim().toLowerCase() === content.toLowerCase()
    ) {
      setDraft('')
      return
    }

    requestInFlight.current = true
    const nextMessages = isRetry
      ? messages.filter(
          (message) =>
            !(message.role === 'assistant' && message.retryQuestion === content),
        )
      : [
          ...messages,
          {
            id: `visitor-${++messageSequence.current}`,
            role: 'user' as const,
            content,
            createdAt: new Date(),
          },
        ].slice(-11)
    setMessages(nextMessages)
    setDraft('')
    if (composerRef.current) composerRef.current.style.height = 'auto'

    if (HUMAN_REQUEST_PATTERN.test(content)) {
      const assistantMessage: ConversationMessage = {
        id: `assistant-${++messageSequence.current}`,
        role: 'assistant',
        content: getHumanSupportReply(content, Boolean(whatsappNumber)),
        createdAt: new Date(),
        needsHumanSupport: true,
        supportQuestion: content,
        isFallback: true,
        source: 'fallback',
      }
      setMessages((current) => [...current, assistantMessage].slice(-11))
      requestInFlight.current = false
      return
    }

    setIsTyping(true)

    try {
      const history = nextMessages
        .filter(
          (message) =>
            message.id !== 'welcome' &&
            !message.id.startsWith('assistant-error-'),
        )
        .slice(-8)
        .map(({ role, content: messageContent }) => ({
          role,
          content: messageContent,
        }))
      const result = await sendChatMessages(history, sessionIdRef.current)
      setAvailability(result.isFallback ? 'fallback' : 'ready')
      const assistantMessage: ConversationMessage = {
        id: `assistant-${++messageSequence.current}`,
        role: 'assistant',
        content: result.reply,
        createdAt: new Date(),
        needsHumanSupport: result.needsHumanSupport,
        supportQuestion: result.needsHumanSupport ? content : undefined,
        isFallback: result.isFallback,
        source: result.source,
      }
      setMessages((current) => [...current, assistantMessage].slice(-11))
    } catch (error) {
      const message = getApiErrorMessage(error)
      setAvailability((current) => (current === 'checking' ? 'error' : current))
      const errorMessage: ConversationMessage = {
        id: `assistant-error-${++messageSequence.current}`,
        role: 'assistant',
        content: message,
        createdAt: new Date(),
        retryQuestion: content,
      }
      setMessages((current) => [...current, errorMessage].slice(-11))
    } finally {
      requestInFlight.current = false
      setIsTyping(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitMessage(draft)
  }

  const handleQuickAction = (action: (typeof QUICK_ACTIONS)[number]) => {
    if ('message' in action) {
      void submitMessage(action.message)
      return
    }
    setIsOpen(false)
    navigate(action.destination)
  }

  const handleCopyResponse = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content)
      toast.success('Response copied.')
    } catch {
      toast.error('Unable to copy the response. Please select and copy it manually.')
    }
  }

  const handleDraftChange = (value: string) => {
    setDraft(value)
    if (composerRef.current) {
      composerRef.current.style.height = 'auto'
      composerRef.current.style.height = `${Math.min(composerRef.current.scrollHeight, 84)}px`
    }
  }

  const openPrivacyPolicy = () => {
    setOptionsOpen(false)
    window.dispatchEvent(new Event('godavari:open-privacy-policy'))
  }

  const hasVisibleAssistantError = messages.some(
    (message) => Boolean(message.retryQuestion),
  )
  const statusText =
    availability === 'ready'
      ? 'AI assistant available'
      : availability === 'fallback'
        ? 'Verified quick guide available'
        : availability === 'not-configured'
          ? 'AI assistant is not configured'
          : availability === 'error'
            ? 'Chat service status unavailable'
            : 'Checking chat availability'

  return (
    <div className={`chat-assistant${isOpen ? ' chat-assistant--open' : ''}`}>
      <AnimatePresence>
        {isOpen && (
          <motion.section
            ref={panelRef}
            className="chat-window outline-none"
            tabIndex={-1}
            role="dialog"
            aria-modal="false"
            aria-labelledby="chat-title"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0, y: 10, scale: 0.95 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.28, ease: 'easeOut' }}
          >
            <header className="chat-header">
              <span className="chat-avatar">
                <img className="chat-logo" src={chatbotLogo} alt="" />
              </span>
              <div className="chat-heading">
                <h2 id="chat-title">GW Assistant</h2>
                <p>AI Assistant • Here to help you.</p>
                <span
                  className={`chat-status chat-status--${availability}`}
                  aria-label={statusText}
                  title={statusText}
                >
                  <i />
                </span>
              </div>
              <div className="chat-header-actions">
                <div className="chat-options" ref={menuRef}>
                  <button
                    type="button"
                    className="chat-header-button"
                    onClick={() => setOptionsOpen((open) => !open)}
                    aria-label="Chat options"
                    aria-haspopup="menu"
                    aria-expanded={optionsOpen}
                  >
                    <MoreHorizontal size={20} aria-hidden="true" />
                  </button>
                  {optionsOpen && (
                    <div className="chat-options-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isTyping || isClearing}
                        onClick={() => startNewConversation()}
                      >
                        Start New Conversation
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isTyping || isClearing}
                        onClick={() => void handleClearHistory()}
                      >
                        {isClearing ? 'Clearing…' : 'Clear Chat History'}
                      </button>
                      <a
                        role="menuitem"
                        href="mailto:info@godavariwave.com?subject=Website%20support"
                        onClick={() => setOptionsOpen(false)}
                      >
                        Contact Support
                      </a>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={openPrivacyPolicy}
                      >
                        Privacy Policy
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="chat-header-button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close chat"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </header>

            <div
              ref={messagesRef}
              className="chat-messages min-h-0"
              aria-live="polite"
              aria-relevant="additions text"
              aria-label="Conversation"
            >
              {messages.map((message) => (
                <div
                  className={`chat-message chat-message--${message.role} motion-safe:animate-[chat-appear_220ms_ease-out_both]`}
                  key={message.id}
                >
                  {message.role === 'assistant' && (
                    <span className="chat-message-avatar">
                      <img className="chat-logo" src={chatbotLogo} alt="" />
                    </span>
                  )}
                  <div className="chat-message-content">
                    <div className="chat-message-bubble">
                      {renderMarkdown(message.content)}
                    </div>
                    <div className="chat-message-meta">
                      <span>
                        {message.role === 'assistant'
                          ? 'GW Assistant • AI Agent •'
                          : 'You •'}
                      </span>
                      <time dateTime={message.createdAt.toISOString()}>
                        {message.id === 'welcome'
                          ? 'Just now'
                          : formatTime(message.createdAt)}
                      </time>
                      {message.role === 'assistant' && message.isFallback && (
                        <span
                          className="chat-source-badge"
                          title="Verified quick guide fallback response (AI unavailable)"
                        >
                          Quick guide
                        </span>
                      )}
                    </div>
                    {message.needsHumanSupport && (
                      <div className="chat-support-action">
                        {whatsappNumber ? (
                          <a
                            href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
                              `Hello, I need assistance with: ${message.supportQuestion || 'my question'}\n\nReference: Godavari Wave website support.`,
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle size={15} aria-hidden="true" />
                            Connect on WhatsApp
                            <ExternalLink size={13} aria-hidden="true" />
                          </a>
                        ) : (
                          <>
                            <span>
                              WhatsApp support is not configured with a verified
                              number yet.
                            </span>
                            <a
                              href={`mailto:${HR_EMAIL}?subject=${encodeURIComponent(
                                'Website support request',
                              )}&body=${encodeURIComponent(
                                `Hello HR team,\n\nI need assistance with: ${message.supportQuestion || 'my question'}\n\nReference: Godavari Wave website support.`,
                              )}`}
                            >
                              Email HR instead
                            </a>
                          </>
                        )}
                      </div>
                    )}
                    {message.retryQuestion && (
                      <button
                        type="button"
                        className="chat-retry-button"
                        disabled={isTyping}
                        onClick={() =>
                          void submitMessage(message.retryQuestion || '', true)
                        }
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        Retry response
                      </button>
                    )}
                    {message.role === 'assistant' &&
                      message.id !== 'welcome' &&
                      !message.retryQuestion && (
                        <button
                          type="button"
                          className="chat-copy-button"
                          onClick={() => void handleCopyResponse(message.content)}
                          aria-label="Copy response"
                          title="Copy response"
                        >
                          <Copy size={13} aria-hidden="true" />
                          Copy
                        </button>
                      )}
                  </div>
                </div>
              ))}

              {messages.length === 1 && (
                <div className="chat-suggestions">
                  <span>Suggestions</span>
                  {QUICK_ACTIONS.map((action, index) => (
                    <button
                      type="button"
                      key={action.label}
                      className="motion-safe:animate-[chat-appear_240ms_ease-out_both]"
                      style={{ animationDelay: `${index * 45}ms` }}
                      disabled={isTyping || isClearing}
                      onClick={() => handleQuickAction(action)}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
              {isTyping && (
                <div
                  className="chat-typing"
                  role="status"
                  aria-label="Assistant is typing"
                >
                  <span />
                  <span />
                  <span />
                </div>
              )}
              {availability === 'not-configured' && !hasVisibleAssistantError && (
                <p className="chat-setup-note">
                  AI replies are unavailable until the backend has a valid OpenAI API
                  key. You can still reach us through the contact form.
                </p>
              )}
              {availability === 'error' && !hasVisibleAssistantError && (
                <p className="chat-setup-note">
                  The assistant service is unavailable. Please use the contact form
                  instead.
                </p>
              )}
            </div>

            <form className="chat-composer shrink-0" onSubmit={handleSubmit}>
              <label className="sr-only" htmlFor="chat-message">
                Type your message
              </label>
              <div className="chat-composer-row">
                <textarea
                  ref={composerRef}
                  id="chat-message"
                  value={draft}
                  onChange={(event) => handleDraftChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      void submitMessage(draft)
                    }
                  }}
                  placeholder="Type your message..."
                  rows={1}
                  maxLength={1200}
                  disabled={isTyping || isClearing}
                />
                <button
                  type="submit"
                  className="chat-send"
                  aria-label="Send message"
                  disabled={!draft.trim() || isTyping || isClearing}
                >
                  {isTyping ? (
                    <LoaderCircle
                      className="chat-send-spinner"
                      size={18}
                      aria-hidden="true"
                    />
                  ) : (
                    <Send size={17} aria-hidden="true" />
                  )}
                </button>
              </div>
              <div className="chat-composer-footer">
                <span>Please don’t share sensitive personal information.</span>
                <span>Powered by Godavari Wave AI</span>
              </div>
            </form>
          </motion.section>
        )}
      </AnimatePresence>
      <motion.button
        ref={launcherRef}
        className={`chat-launcher${isOpen ? ' chat-launcher--open' : ''}`}
        type="button"
        aria-label={isOpen ? 'Minimize chat' : 'Open GW Assistant'}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => setIsOpen((open) => !open)}
        whileHover={shouldReduceMotion ? undefined : { scale: 1.04 }}
        whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
      >
        <img
          className={`chat-logo col-start-1 row-start-1 motion-safe:transition-[rotate,opacity] motion-safe:duration-300 ${isOpen ? '-rotate-45 opacity-0' : 'rotate-0 opacity-100'}`}
          src={chatbotLogo}
          alt=""
        />
        <ChevronDown
          className={`col-start-1 row-start-1 motion-safe:transition-[rotate,opacity] motion-safe:duration-300 ${isOpen ? 'rotate-0 opacity-100' : 'rotate-45 opacity-0'}`}
          size={22}
          aria-hidden="true"
        />
      </motion.button>
    </div>
  )
}
