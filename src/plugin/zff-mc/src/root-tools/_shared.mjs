/** Shared observation envelope for root tools. */
export function withObservation (observation, value) {
  const snap = observation?.snapshot?.() || null
  return { ...(snap || {}), ...(value || {}), observation: snap }
}
