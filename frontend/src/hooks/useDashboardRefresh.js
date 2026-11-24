import { useEffect, useRef } from 'react'

const REFRESH_INTERVAL_MS = 2 * 60 * 1000

export function useDashboardRefresh(refresh) {
  const refreshRef = useRef(refresh)

  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])

  useEffect(() => {
    let lastRefreshAt = Date.now()
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastRefreshAt < REFRESH_INTERVAL_MS) return
      lastRefreshAt = now
      refreshRef.current()
    }

    const intervalId = window.setInterval(refreshWhenVisible, REFRESH_INTERVAL_MS)
    window.addEventListener('focus', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.clearInterval(intervalId)
      window.removeEventListener('focus', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [])
}
