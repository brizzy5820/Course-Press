// src/lib/clipboardParse.js
//
// Smart parser for extracting student details (name, email, phone) from
// unstructured or labeled clipboard text (WhatsApp, forms, bank notes, CSV).

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/

const KNOWN_LABEL_BOUNDARY_RE =
  /(^|[\s,;|])((?:student\s+(?:full\s+)?name|full\s*name|fullname|first\s*name|last\s*name|surname|your\s*name|customer\s*name|buyer\s*name|name|e-?mail(?:\s*address)?|mail|phone\s*(?:number|no\.?)?|mobile(?:\s*(?:number|no\.?))?|whatsapp(?:\s*(?:number|no\.?))?|tel(?:ephone)?|contact(?:\s*(?:number|no\.?))?|number|course|amount|price|fee|date|time|status|ref(?:erence)?)\s*[:=\-–—]\s*)/gi

const NAME_LABEL_RE =
  /^(?:student\s+(?:full\s+)?name|full\s*name|fullname|your\s*name|customer\s*name|buyer\s*name|recipient(?:\s*name)?|user(?:\s*name)?|client(?:\s*name)?|student|name)\s*[:=\-–—]\s*/i

const FIRST_NAME_LABEL_RE = /^(?:first\s*name|given\s*name)\s*[:=\-–—]\s*/i
const LAST_NAME_LABEL_RE = /^(?:last\s*name|surname|family\s*name)\s*[:=\-–—]\s*/i

const EMAIL_LABEL_RE = /^(?:e-?mail(?:\s*address)?|mail)\s*[:=\-–—]\s*/i

const PHONE_LABEL_RE =
  /^(?:phone\s*(?:number|no\.?)?|mobile(?:\s*(?:number|no\.?))?|whatsapp(?:\s*(?:number|no\.?))?|tel(?:ephone)?|contact(?:\s*(?:number|no\.?))?|number|no\.?)\s*[:=\-–—]\s*/i

const IGNORED_LABEL_RE =
  /^(?:course(?:\s*(?:name|title))?|amount|price|fee|paid|total|payment|date|time|timestamp|status|ref(?:erence)?|order(?:\s*id)?|bank|account(?:\s*(?:number|name))?|receipt|plan|package|note|notes|message|subject|channel|source)\s*[:=\-–—]\s*/i

const CURRENCY_PREFIX_RE = /(?:₦|NGN|\$|USD|£|GBP|€|EUR)\s*$/i
const DATE_LIKE_RE = /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})$/
const NOISE_WORDS_RE = /^(?:paid|payment|receipt|transfer|successful|success|confirmed|done|enroll|enrol|access|grant|student|new|hi|hello|please|thanks|thank you)$/i

function stripBullets(line) {
  return line
    .replace(/^[\s•▪▫◦‣⁃*>\-–—]+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .trim()
}

function cleanPhoneValue(raw) {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (DATE_LIKE_RE.test(trimmed)) return ''
  // Keep leading + if present, strip spaces, dashes, parentheses, dots
  const hasPlus = trimmed.startsWith('+')
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return ''
  return hasPlus ? `+${digits}` : digits
}

function extractPhoneFromText(text) {
  if (!text) return { phone: '', rest: text }
  const re = /(?:\+?\d[\d\s().\-–]{5,18}\d)/g
  let match
  while ((match = re.exec(text)) !== null) {
    const rawCandidate = match[0].trim()
    const before = text.slice(Math.max(0, match.index - 8), match.index)
    if (CURRENCY_PREFIX_RE.test(before)) continue
    if (DATE_LIKE_RE.test(rawCandidate)) continue
    const cleaned = cleanPhoneValue(rawCandidate)
    if (!cleaned) continue
    const rest = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.trim()
    return { phone: cleaned, rest }
  }
  return { phone: '', rest: text }
}

function cleanNameValue(raw) {
  if (!raw) return ''
  let s = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—|,;:]+|[\s\-–—|,;:]+$/g, '')
    .trim()

  // Strip any remaining generic "Subhead: Value" prefix if merged with data
  const genericPrefix = s.match(/^([a-z][a-z\s]{1,22})[:=]\s*(.+)$/i)
  if (genericPrefix) {
    const label = genericPrefix[1].trim()
    if (!IGNORED_LABEL_RE.test(`${label}:`)) {
      s = genericPrefix[2].trim()
    } else {
      return ''
    }
  }

  if (!s || s.length < 2) return ''
  if (/^https?:\/\//i.test(s)) return ''
  if (NOISE_WORDS_RE.test(s)) return ''
  if (/^[\d\s+()\-.,₦$£€]+$/.test(s)) return ''
  if (!/[a-zA-Z\u00C0-\u024F]{2,}/.test(s)) return ''
  return s
}

/**
 * Parse clipboard text into `{ name, email, phone, hasLabels, foundCount }`.
 */
export function parseStudentClipboard(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { name: '', email: '', phone: '', hasLabels: false, foundCount: 0 }
  }

  // Normalize line breaks & zero-width spaces; split inline labeled segments onto separate lines
  let normalized = rawText
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t+/g, '\n')

  let hasLabels = false
  normalized = normalized.replace(KNOWN_LABEL_BOUNDARY_RE, (full, sep, label, offset) => {
    hasLabels = true
    return offset === 0 && !sep ? label : `\n${label}`
  })

  // Split by newlines, pipes, semicolons; also split comma-separated lines when they carry multiple tokens
  const rawLines = normalized.split(/[\n|;]+/)
  const segments = []
  for (const line of rawLines) {
    const trimmed = stripBullets(line)
    if (!trimmed) continue
    if (trimmed.includes(',') && (EMAIL_RE.test(trimmed) || /\d{7,}/.test(trimmed.replace(/\D/g, '')))) {
      for (const part of trimmed.split(',')) {
        const p = stripBullets(part)
        if (p) segments.push(p)
      }
    } else {
      segments.push(trimmed)
    }
  }

  let email = ''
  let phone = ''
  let explicitName = ''
  let firstName = ''
  let lastName = ''
  const fallbackNames = []

  for (let seg of segments) {
    if (!seg) continue

    // Ignore explicitly non-student metadata lines (Course:, Amount:, Date:, etc.)
    if (IGNORED_LABEL_RE.test(seg)) {
      hasLabels = true
      continue
    }

    // 1. Explicitly labeled First / Last / Full Name
    if (FIRST_NAME_LABEL_RE.test(seg)) {
      hasLabels = true
      const val = cleanNameValue(seg.replace(FIRST_NAME_LABEL_RE, ''))
      if (val && !firstName) firstName = val
      continue
    }
    if (LAST_NAME_LABEL_RE.test(seg)) {
      hasLabels = true
      const val = cleanNameValue(seg.replace(LAST_NAME_LABEL_RE, ''))
      if (val && !lastName) lastName = val
      continue
    }
    if (NAME_LABEL_RE.test(seg)) {
      hasLabels = true
      let val = seg.replace(NAME_LABEL_RE, '')
      // In case email or phone was stuck on the same segment without a label
      const em = val.match(EMAIL_RE)
      if (em) {
        if (!email) email = em[0].trim().toLowerCase()
        val = val.replace(em[0], ' ')
      }
      const phRes = extractPhoneFromText(val)
      if (phRes.phone) {
        if (!phone) phone = phRes.phone
        val = phRes.rest
      }
      const cleaned = cleanNameValue(val)
      if (cleaned && !explicitName) explicitName = cleaned
      continue
    }

    // 2. Explicitly labeled Email
    if (EMAIL_LABEL_RE.test(seg)) {
      hasLabels = true
      seg = seg.replace(EMAIL_LABEL_RE, '').trim()
      const em = seg.match(EMAIL_RE)
      if (em && !email) email = em[0].trim().toLowerCase()
      continue
    }

    // 3. Explicitly labeled Phone
    if (PHONE_LABEL_RE.test(seg)) {
      hasLabels = true
      const val = seg.replace(PHONE_LABEL_RE, '').trim()
      const cleaned = cleanPhoneValue(val) || extractPhoneFromText(val).phone
      if (cleaned && !phone) phone = cleaned
      continue
    }

    // 4. Unlabeled segment: peel off email, then phone, then leftover name
    let remainder = seg
    const emailMatch = remainder.match(EMAIL_RE)
    if (emailMatch) {
      if (!email) email = emailMatch[0].trim().toLowerCase()
      remainder = remainder.replace(emailMatch[0], ' ').trim()
    }

    const phoneMatch = extractPhoneFromText(remainder)
    if (phoneMatch.phone) {
      if (!phone) phone = phoneMatch.phone
      remainder = phoneMatch.rest
    }

    // Handle generic unknown "Subhead : Value" on remaining text
    if (/^[a-z][a-z\s]{1,22}[:=]\s*\S+/i.test(remainder)) {
      hasLabels = true
    }

    const maybeName = cleanNameValue(remainder)
    if (maybeName) {
      fallbackNames.push(maybeName)
    }
  }

  let name = explicitName
  if (!name && (firstName || lastName)) {
    name = [firstName, lastName].filter(Boolean).join(' ')
  }
  if (!name && fallbackNames.length > 0) {
    name = fallbackNames[0]
  }

  const foundCount = [name, email, phone].filter(Boolean).length
  return { name, email, phone, hasLabels, foundCount }
}
