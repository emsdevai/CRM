import { Fragment, type ReactNode } from 'react'
import Link from 'next/link'
import { WhatsAppIcon } from '@/components/shared/whatsapp-icon'

// -----------------------------------------------------------------------------
// Renders the assistant's lightweight formatting — paragraphs, "- " lists,
// **bold** and [label](/internal/link) — as React elements.
//
// Nothing is injected as HTML, and only links to pages inside this app are made
// clickable, so model output can never run script or send staff to another site.
//
// A link to /send/quotation/<id> or /send/invoice/<id> is shown as a WhatsApp
// button: that page opens the customer's chat with the message typed in.
// -----------------------------------------------------------------------------

const INLINE = /(\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(\s*[^)\s]+\s*\))/g

function isInternalPath(href: string): boolean {
  return /^\/(?!\/)[A-Za-z0-9\-._~/?#=&%]*$/.test(href)
}

const WHATSAPP_SEND_PATH = /^\/send\/(quotation|invoice)\/[0-9a-f-]{36}(?:\?gst=[a-z]+)?$/i

function renderInline(text: string, onNavigate?: () => void): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (!part) return null
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>
    }
    const link = /^\[([^\]]+)\]\(\s*([^)\s]+)\s*\)$/.exec(part)
    if (link) {
      // The model now and then writes "( /path)" or "\/path": still the same link.
      const label = link[1]
      const href = link[2].replace(/\\/g, '')
      if (WHATSAPP_SEND_PATH.test(href)) {
        // A plain link in a new tab: the page answers with a redirect to WhatsApp,
        // so it must not be prefetched or opened inside the app.
        return (
          <a
            key={index}
            href={href}
            target="_blank"
            rel="noopener"
            className="my-1 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white no-underline transition-colors hover:bg-emerald-700"
          >
            <WhatsAppIcon className="h-4 w-4" />
            {label}
          </a>
        )
      }
      if (isInternalPath(href)) {
        return (
          <Link
            key={index}
            href={href}
            onClick={onNavigate}
            className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-700"
          >
            {label}
          </Link>
        )
      }
      return <Fragment key={index}>{label}</Fragment>
    }
    return <Fragment key={index}>{part}</Fragment>
  })
}

type Block =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; ordered: boolean; items: string[] }

function toBlocks(text: string): Block[] {
  const blocks: Block[] = []
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trimEnd()
    if (line.trim() === '') {
      blocks.push({ kind: 'paragraph', lines: [] })
      continue
    }
    const bullet = /^\s*[-•*]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line)
    const last = blocks[blocks.length - 1]

    if (bullet || numbered) {
      const ordered = Boolean(numbered)
      const item = (bullet ?? numbered)![1]
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item)
      else blocks.push({ kind: 'list', ordered, items: [item] })
    } else if (heading) {
      blocks.push({ kind: 'paragraph', lines: [`**${heading[1].replace(/\*\*/g, '')}**`] })
      blocks.push({ kind: 'paragraph', lines: [] })
    } else if (last?.kind === 'paragraph' && last.lines.length > 0) {
      last.lines.push(line)
    } else {
      blocks.push({ kind: 'paragraph', lines: [line] })
    }
  }
  return blocks.filter((block) => (block.kind === 'list' ? block.items.length > 0 : block.lines.length > 0))
}

export function MessageText({ text, onNavigate }: { text: string; onNavigate?: () => void }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed break-words">
      {toBlocks(text).map((block, index) => {
        if (block.kind === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul'
          return (
            <ListTag
              key={index}
              className={block.ordered ? 'list-decimal pl-5 space-y-1' : 'list-disc pl-5 space-y-1'}
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderInline(item, onNavigate)}</li>
              ))}
            </ListTag>
          )
        }
        return (
          <p key={index}>
            {block.lines.map((line, lineIndex) => (
              <Fragment key={lineIndex}>
                {lineIndex > 0 && <br />}
                {renderInline(line, onNavigate)}
              </Fragment>
            ))}
          </p>
        )
      })}
    </div>
  )
}
