import type {CSSProperties} from "react"
import type {ServiceGroup} from "@/content/site"
import BookLink from "./BookLink"
import styles from "./ServiceList.module.css"

const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]

/** Grouped service rows with an expandable Details panel and a price, duration and Book row per option. */
export default function ServiceList({groups}: {groups: ServiceGroup[]}) {
  const offsets = groups.map((_, g) => groups.slice(0, g).reduce((sum, group) => sum + group.services.length, 0))

  return (
    <div className={styles.groups}>
      {groups.map((group, g) => (
        <section key={group.id} id={group.id} className={styles.group} aria-labelledby={`${group.id}-heading`}>
          <h2 id={`${group.id}-heading`} className={`label ${styles.groupName}`}>
            {group.name}
          </h2>

          <ul className={styles.rows}>
            {group.services.map((service, index) => (
              <li key={service.id} id={`session-${service.id}`} className={styles.row}>
                <span className={`label ${styles.numeral}`} aria-hidden="true">
                  {NUMERALS[offsets[g] + index]}
                </span>

                <div className={styles.intro}>
                  <h3 className={styles.name}>{service.name}</h3>
                  <p className={styles.summary}>{service.summary}</p>
                </div>

                <details className={styles.details}>
                  <summary className={styles.toggle}>
                    <span className="toggle-icon" aria-hidden="true" />
                    <span className={styles.whenClosed}>
                      Details<span className="visually-hidden"> for {service.name}</span>
                    </span>
                    <span className={styles.whenOpen}>
                      Close details<span className="visually-hidden"> for {service.name}</span>
                    </span>
                  </summary>
                  <dl className={styles.parts}>
                    {service.details.map((part, index) => (
                      <div
                        key={part.label}
                        className={styles.part}
                        style={{"--i": index, "--ri": service.details.length - index - (service.note ? 0 : 1)} as CSSProperties}
                      >
                        <dt className={styles.partLabel}>{part.label}</dt>
                        <dd className={styles.partBody}>{part.body}</dd>
                      </div>
                    ))}
                  </dl>
                  {service.note && (
                    <p className={styles.note} style={{"--i": service.details.length, "--ri": 0} as CSSProperties}>
                      {service.note}
                    </p>
                  )}
                </details>

                <div className={styles.actions}>
                  {service.options.map((option) => (
                    <div key={option.price} className={styles.option}>
                      <p className={styles.priceLine}>
                        <span className={styles.price}>{option.price}</span>
                        <span className={styles.duration}>{option.duration}</span>
                      </p>
                      <BookLink
                        service={service.id}
                        href={option.url}
                        className={`button ${styles.book}`}
                        aria-label={`Book ${service.name}, ${option.duration}`}
                      >
                        Book
                      </BookLink>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
