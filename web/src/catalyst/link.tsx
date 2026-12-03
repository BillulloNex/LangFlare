/**
 * Catalyst Link wired to react-router (see the Catalyst docs on client-side router integration).
 * External and hash links fall back to a plain anchor.
 */
import * as Headless from '@headlessui/react'
import React, { forwardRef } from 'react'
import { Link as RouterLink } from 'react-router-dom'

export const Link = forwardRef(function Link(
  props: { href: string } & React.ComponentPropsWithoutRef<'a'>,
  ref: React.ForwardedRef<HTMLAnchorElement>
) {
  const { href, ...rest } = props
  const external = /^(https?:|mailto:|#)/.test(href)
  return (
    <Headless.DataInteractive>
      {external ? <a href={href} {...rest} ref={ref} /> : <RouterLink to={href} {...rest} ref={ref} />}
    </Headless.DataInteractive>
  )
})
