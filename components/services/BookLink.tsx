"use client"

import Link from "next/link"
import type {ComponentProps} from "react"
import {track} from "../analytics"

/** A Book button that reports the click to Umami before navigating to its booking page. */
export default function BookLink({service, ...props}: ComponentProps<typeof Link> & {service: string}) {
  return <Link {...props} onClick={() => track("book-click", {service, href: String(props.href)})} />
}
