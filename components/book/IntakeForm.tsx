"use client"

import {useCallback, useEffect, useId, useRef, useState, type FormEvent} from "react"
import {booking, calLink, defaultAnswers, fieldNames, type IntakeField, type IntakeForm as Form, type SessionChoice} from "@/content/booking"
import {track} from "../analytics"
import Honeypot, {HONEYPOT_FIELD} from "../Honeypot"
import CalEmbed from "./CalEmbed"
import {MAX_REQUEST_BYTES, preparePhoto, type PreparedPhoto} from "./photo"
import styles from "./IntakeForm.module.css"

type Status = "form" | "sending" | "error" | "booking"
type PhotoState = PreparedPhoto | "preparing" | "not-image" | "unreadable"
type InputField = Exclude<IntakeField, {kind: "heading"}>

// Netlify only accepts fields declared in public/__forms.html; a mismatch is dropped silently
const NETLIFY_FORM_PATH = "/__forms.html"
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Reads the form page from the address (?page=2 is the second page), counting from 0. */
const pageFromUrl = () => Math.max(0, Number(new URLSearchParams(window.location.search).get("page") ?? 1) - 1)

/** The current address with the form page set, keeping any other query (like ?option=). */
function urlForPage(index: number) {
  const params = new URLSearchParams(window.location.search)
  if (index > 0) params.set("page", String(index + 1))
  else params.delete("page")
  const query = params.toString()
  return `${window.location.pathname}${query ? `?${query}` : ""}`
}

/** Browser storage that may be unavailable (private mode, blocked site data). */
const storage = {
  read: (key: string) => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null") as Record<string, string> | null
    } catch {
      return null
    }
  },
  write: (key: string, value: Record<string, string>) => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  },
  clear: (key: string) => {
    try {
      localStorage.removeItem(key)
    } catch {}
  },
}

/** True for a full US number (10 digits, optional leading 1) or an international number starting with + (8 to 15 digits). */
function isPhone(value: string) {
  const digits = value.replace(/\D/g, "")
  if (value.trim().startsWith("+")) return digits.length >= 8 && digits.length <= 15
  return digits.length === 10 || (digits.length === 11 && digits.startsWith("1"))
}

/** Returns the message for a field that isn't filled in correctly, or undefined when it is. */
function checkField(field: InputField, value: string, photo: PhotoState | undefined) {
  if (field.kind === "photo") {
    if (photo === "not-image") return booking.photo.notImage
    if (photo === "unreadable") return booking.photo.unreadable
    return field.required && (!photo || photo === "preparing") ? booking.errors.photo : undefined
  }
  const empty = value.trim() === ""
  if (empty) {
    if (!field.required) return undefined
    if (field.kind === "choice") return booking.errors.choice
    if (field.kind === "tel") return booking.errors.phone
    return booking.errors.required
  }
  if (field.kind === "email" && !EMAIL_PATTERN.test(value.trim())) return booking.errors.email
  if (field.kind === "tel" && !isPhone(value)) return booking.errors.phoneInvalid
  return undefined
}

/** Multi-page intake form posting to Netlify Forms in one submission, then the Cal.com calendar for the session; `initialChoice` skips the session choice. */
export default function IntakeForm({form, initialChoice}: {form: Form; initialChoice?: SessionChoice}) {
  const id = useId()
  const storageKey = `intake:${form.slug}`
  const inputs = fieldNames(form)
  const card = useRef<HTMLDivElement>(null)
  const honeypot = useRef<HTMLInputElement>(null)
  const [answers, setAnswers] = useState(() => defaultAnswers(form))
  const [photos, setPhotos] = useState<Record<string, PhotoState>>({})
  const [page, setPage] = useState(0)
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [status, setStatus] = useState<Status>("form")
  const [choice, setChoice] = useState(initialChoice)
  const [failure, setFailure] = useState<"send" | "tooLarge">("send")
  const restored = useRef(false)
  const tracked = useRef(false)

  const total = form.pages.length
  const fields = form.pages[page].fields
  const defaults = defaultAnswers(form)
  const started =
    Object.entries(answers).some(([name, value]) => value.trim() !== "" && value !== defaults[name]) || Object.keys(photos).length > 0

  // Restore saved answers and start on the first page
  useEffect(() => {
    const saved = storage.read(storageKey)
    const known = new Set(fieldNames(form).map((field) => field.name))
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setAnswers({...defaultAnswers(form), ...Object.fromEntries(Object.entries(saved).filter(([name]) => known.has(name)))})
    if (pageFromUrl() > 0) window.history.replaceState(window.history.state, "", urlForPage(0))
    restored.current = true
  }, [form, storageKey])

  // Save answers as they're typed
  useEffect(() => {
    if (restored.current && status !== "booking") storage.write(storageKey, answers)
  }, [answers, status, storageKey])

  // Browser back and forward move between form pages; from the calendar they leave the page
  useEffect(() => {
    const onPopState = () => {
      const target = pageFromUrl()
      if (status === "booking") return window.history.go(-(target + 1))
      setPage(Math.min(target, total - 1))
    }
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [status, total])

  // The browser's leave-site warning while a started form is unsent
  useEffect(() => {
    if (!started || status === "booking") return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [started, status])

  // Bring the top of the card into view when the page changes
  const showTop = useCallback(() => {
    const top = card.current?.getBoundingClientRect().top ?? 0
    if (top < 0) card.current?.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"})
  }, [])

  useEffect(showTop, [page, status, choice, showTop])

  /** Messages for this page's fields, shown once the visitor has tried to move on. */
  const errorsFor = (index: number) =>
    Object.fromEntries(
      form.pages[index].fields.flatMap((field) =>
        "name" in field && isShown(field) ? [[field.name, checkField(field, answers[field.name] ?? "", photos[field.name])]] : [],
      ),
    ) as Record<string, string | undefined>

  const errors = checked.has(page) ? errorsFor(page) : {}

  /** Whether a field is on screen, given the answer its `shownWhen` depends on. */
  function isShown(field: IntakeField) {
    if (!("shownWhen" in field) || !field.shownWhen) return true
    return answers[field.shownWhen.field] === field.shownWhen.value
  }

  /** Checks the current page; focuses the first problem and returns false if there is one. */
  function pageIsValid() {
    const found = errorsFor(page)
    setChecked((current) => new Set(current).add(page))
    const first = fields.find((field) => "name" in field && found[field.name])
    if (first && "name" in first) {
      document.getElementById(`${id}-${first.name}`)?.focus({preventScroll: false})
      return false
    }
    return true
  }

  /** Sends every page's answers and photos together to Netlify, then shows the calendar. */
  async function send() {
    const body = new FormData()
    body.append("form-name", form.formName)
    body.append(HONEYPOT_FIELD, honeypot.current?.value ?? "")
    for (const field of inputs) {
      const photo = photos[field.name]
      if (field.kind === "photo") {
        if (photo && typeof photo === "object") body.append(field.name, photo.file, photo.file.name)
      } else body.append(field.name, isShown(field) ? (answers[field.name] ?? "") : "")
    }
    if ("choices" in form.booking) {
      body.append(booking.session.field, choice ? `${choice.label} (${choice.price})` : booking.session.notChosen)
    }
    const size = Object.values(photos).reduce((sum, photo) => sum + (typeof photo === "object" ? photo.file.size : 0), 0)
    if (size > MAX_REQUEST_BYTES - 64 * 1024) {
      setFailure("tooLarge")
      setStatus("error")
      track("form-error", {form: form.formName, reason: "too-large"})
      return
    }

    setStatus("sending")
    try {
      const response = await fetch(NETLIFY_FORM_PATH, {method: "POST", body})
      if (!response.ok) throw new Error(String(response.status))
      storage.clear(storageKey)
      setStatus("booking")
      track("form-submit", {form: form.formName})
    } catch (error) {
      setFailure("send")
      setStatus("error")
      track("form-error", {form: form.formName, reason: error instanceof Error ? error.message : "unknown"})
    }
  }

  /** Reports the visitor's first answer on this form, once. */
  function handleInput() {
    if (tracked.current) return
    tracked.current = true
    track("form-start", {form: form.formName})
  }

  /** Next moves forward a page; on the last page it sends the form. */
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === "sending" || !pageIsValid()) return
    if (page < total - 1) {
      window.history.pushState(window.history.state, "", urlForPage(page + 1))
      setPage(page + 1)
    } else void send()
  }

  /** Prepares a chosen photo in the browser before it's stored for sending. */
  async function choosePhoto(name: string, file: File | undefined) {
    if (!file) return
    setPhotos((current) => ({...current, [name]: "preparing"}))
    const prepared = await preparePhoto(file)
    setPhotos((current) => ({...current, [name]: prepared}))
  }

  const setAnswer = (name: string, value: string) => setAnswers((current) => ({...current, [name]: value}))

  /** One question: label, the control, its hint and its message. */
  function renderField(field: IntakeField) {
    if (field.kind === "heading") {
      return (
        <p key={field.label} className={styles.lead}>
          {field.label}
        </p>
      )
    }
    const fieldId = `${id}-${field.name}`
    const photoProblem = field.kind === "photo" && typeof photos[field.name] === "string" && photos[field.name] !== "preparing"
    const error = errors[field.name] ?? (photoProblem ? checkField(field, "", photos[field.name]) : undefined)
    const errorId = `${fieldId}-error`
    const hintId = `${fieldId}-hint`
    const hint = "hint" in field ? field.hint : undefined
    const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined
    const invalid = {"aria-invalid": error ? true : undefined, "aria-describedby": describedBy}
    const label = (
      <>
        {field.label}
        {field.required && (
          <span className={styles.required} aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </>
    )
    const message = error && (
      <p id={errorId} className={styles.error}>
        {error}
      </p>
    )

    if (field.kind === "choice") {
      return (
        <fieldset key={field.name} className={styles.field} {...invalid}>
          <legend className={styles.label}>{label}</legend>
          {hint && (
            <p id={hintId} className={styles.fieldHint}>
              {hint}
            </p>
          )}
          <div className={styles.pills}>
            {field.options.map((option, index) => (
              <label key={option} className={styles.pill}>
                <input
                  id={index === 0 ? fieldId : undefined}
                  type="radio"
                  name={field.name}
                  value={option}
                  checked={answers[field.name] === option}
                  onChange={() => setAnswer(field.name, option)}
                  required={field.required}
                />
                <span>{option}</span>
              </label>
            ))}
          </div>
          {message}
        </fieldset>
      )
    }

    if (field.kind === "photo") {
      const photo = photos[field.name]
      const ready = typeof photo === "object" ? photo : undefined
      return (
        <div key={field.name} className={styles.field}>
          <span className={styles.label} id={`${fieldId}-label`}>
            {label}
          </span>
          <label className={styles.photo}>
            <input
              id={fieldId}
              type="file"
              accept="image/*,.heic,.heif"
              className="visually-hidden"
              aria-labelledby={`${fieldId}-label`}
              aria-required={field.required}
              {...invalid}
              onChange={(event) => choosePhoto(field.name, event.currentTarget.files?.[0])}
            />
            <span className={styles.photoButton}>{ready ? booking.photo.change : booking.photo.choose}</span>
            {photo === "preparing" && <span className={styles.hint}>{booking.photo.preparing}</span>}
            {ready && <span className={styles.hint}>{ready.file.name}</span>}
          </label>
          {message}
        </div>
      )
    }

    const shared = {
      id: fieldId,
      name: field.name,
      value: answers[field.name] ?? "",
      required: field.required,
      autoComplete: field.autoComplete ?? "off",
      onChange: (event: FormEvent<HTMLInputElement | HTMLTextAreaElement>) => setAnswer(field.name, event.currentTarget.value),
      ...invalid,
    }
    return (
      <div key={field.name} className={styles.field}>
        <label htmlFor={fieldId} className={styles.label}>
          {label}
        </label>
        {field.kind === "textarea" ? (
          <textarea {...shared} rows={4} className={`${styles.input} ${styles.textarea}`} />
        ) : (
          <input {...shared} type={field.kind} inputMode={field.kind === "tel" ? "tel" : undefined} className={styles.input} />
        )}
        {hint && (
          <p id={hintId} className={styles.fieldHint}>
            {hint}
          </p>
        )}
        {message}
      </div>
    )
  }

  const bookingStep = status === "booking"
  const choices = "choices" in form.booking ? form.booking.choices : undefined
  const event = "choices" in form.booking ? choice : form.booking
  const name = answers["first-name"] ?? ""
  const email = answers.email ?? ""

  return (
    <div className={`${styles.frame} ${bookingStep ? styles.wide : ""}`}>
      <div ref={card} className={styles.card}>
      {bookingStep ? (
        <div key="booking" className={styles.panel}>
          <h2 className={`${styles.heading} ${styles.thanks}`}>{booking.thanks}</h2>
          {choices && !choice && (
            <div className={styles.field}>
              <p className={styles.label}>{booking.choose}</p>
              <div className={styles.choices}>
                {choices.map((option) => (
                  <button key={option.event} type="button" className={styles.choice} onClick={() => setChoice(option)}>
                    <span>{option.label}</span>
                    <span className={styles.price}>{option.price}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {event && (
            <>
              <CalEmbed calLink={calLink(event)} name={name} email={email} />
              <a href={`https://cal.com/${calLink(event)}`} className={styles.trouble} target="_blank" rel="noopener noreferrer">
                {booking.trouble}
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </>
          )}
        </div>
      ) : (
        <form key={page} name={form.formName} className={styles.panel} noValidate onInput={handleInput} onSubmit={handleSubmit}>
          <Honeypot ref={honeypot} />

          <div className={styles.intro}>
            <h2 className={styles.heading}>{form.pages[page].label}</h2>
            {page === 0 && <p className={styles.introText}>{booking.intro}</p>}
          </div>

          <div className={styles.progress}>
            <p className={styles.progressText}>{booking.progress(page + 1, total)}</p>
            <span className={styles.track} aria-hidden="true">
              <span className={styles.fill} style={{width: `${((page + 1) / total) * 100}%`}} />
            </span>
          </div>

          <div className={styles.fields}>{fields.map((field) =>
              "shownWhen" in field && field.shownWhen ? (
                <div key={field.name} className={styles.reveal} data-shown={isShown(field)} inert={!isShown(field)}>
                  <div className={styles.revealInner}>{renderField(field)}</div>
                </div>
              ) : (
                renderField(field)
              ),
            )}</div>

          {status === "error" && (
            <p className={styles.sendError} role="alert">
              {booking.errors[failure]}
            </p>
          )}

          <div className={styles.actions}>
            {page > 0 && (
              <button type="button" className={styles.backButton} onClick={() => window.history.back()}>
                <span aria-hidden="true">←</span>
                {booking.buttons.back}
              </button>
            )}
            <button type="submit" className={`button button-tall ${styles.next}`} disabled={status === "sending"}>
              {status === "sending"
                ? booking.buttons.sending
                : page < total - 1
                  ? booking.buttons.next
                  : status === "error"
                    ? booking.buttons.retry
                    : (
                      <>
                        <span className={styles.submitLong}>{booking.buttons.submit}</span>
                        <span className={styles.submitShort}>{booking.buttons.submitShort}</span>
                      </>
                    )}
            </button>
          </div>
        </form>
      )}
      </div>
    </div>
  )
}
