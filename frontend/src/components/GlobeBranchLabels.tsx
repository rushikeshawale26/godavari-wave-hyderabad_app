import type { RefObject } from 'react'

const branches = [
  { city: 'Hyderabad', position: 'hq' },
  { city: 'Rajahmundry', position: 'north' },
  { city: 'Kakinada', position: 'northeast' },
  { city: 'Visakhapatnam', position: 'east' },
  { city: 'Vijayawada', position: 'south' },
]

type Props = { hqRef?: RefObject<HTMLDivElement | null> }

export default function GlobeBranchLabels({ hqRef }: Props) {
  return branches.map(({ city, position }) => {
    const isHQ = position === 'hq'
    return (
      <div
        key={city}
        ref={isHQ ? hqRef : undefined}
        className={`globe-branch-badge globe-branch-badge--${position}`}
        aria-hidden="true"
      >
        <span className="globe-branch-dot" />
        <span className="globe-branch-text">{city}{isHQ && ' · HQ'}</span>
      </div>
    )
  })
}
