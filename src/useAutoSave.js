import { useEffect, useRef, useState } from 'react'

export function useAutoSave({ enabled, id, details, savedDetails, valid = true, saving, onSave, onPendingChange }) {
  const signature = JSON.stringify(details)
  const savedSignature = JSON.stringify(savedDetails)
  const dirty = enabled && signature !== savedSignature
  const [inFlight, setInFlight] = useState(false)
  const pending = enabled && (dirty || inFlight)
  const [failedSignature, setFailedSignature] = useState(null)
  const save = useRef(onSave)

  useEffect(() => { save.current = onSave }, [onSave])

  useEffect(() => {
    onPendingChange(pending)
    return () => onPendingChange(false)
  }, [pending, onPendingChange])

  useEffect(() => {
    if (!pending) return
    const warnBeforeLeaving = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [pending])

  useEffect(() => {
    if (!dirty || !valid || saving || inFlight || failedSignature === signature) return
    // Keep the same request scheduled across parent renders; only changed data restarts the timer.
    const timer = setTimeout(async () => {
      setInFlight(true)
      try {
        const success = await save.current(id, JSON.parse(signature))
        if (!success) setFailedSignature(signature)
      } catch {
        setFailedSignature(signature)
      } finally {
        setInFlight(false)
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [dirty, valid, saving, inFlight, id, signature, savedSignature, failedSignature])

  const status = inFlight ? 'saving' : !dirty ? 'saved' : !valid ? 'invalid' : failedSignature === signature ? 'error' : 'pending'
  return { status, retry: () => setFailedSignature(null) }
}
