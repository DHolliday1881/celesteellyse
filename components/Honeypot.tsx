import type {Ref} from "react"

// Must match netlify-honeypot in public/__forms.html; Netlify silently drops any submission where it isn't empty
export const HONEYPOT_FIELD = "hkt-kumquat"

/** Netlify's spam trap: kept out of layout, focus, assistive tech, autofill and password managers so only bots fill it. */
export default function Honeypot({ref}: {ref?: Ref<HTMLInputElement>}) {
  return (
    <p hidden aria-hidden="true">
      <label>
        Leave this empty:{" "}
        <input
          ref={ref}
          name={HONEYPOT_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          data-1p-ignore=""
          data-lpignore="true"
          data-bwignore=""
          data-form-type="other"
        />
      </label>
    </p>
  )
}
