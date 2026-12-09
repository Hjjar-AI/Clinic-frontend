import { onSessionChange, sessionGeneration } from '@/services/sessionState'
import { reportError } from '@/utils/reportError'
// frontend/src/features/notifications/stores/notifications.js
import { defineStore } from 'pinia'
import { computed, ref, watch, onScopeDispose } from 'vue'

import { useAuthStore } from '@/features/auth/stores/auth'
import notificationService from '@/features/notifications/services/notificationService'
import { normalizeCursorResponse } from '@/utils/cursorResponse'

const pageSize = 100

export const useNotificationStore = defineStore('notifications', () => {
  const notifications = ref([])
  const newestCursor = ref(null)
  const olderPage = ref(null)
  const pageCursors = ref([])
  const displayedNotifications = computed(() => olderPage.value?.items ?? notifications.value)
  const nextCursor = computed(() => olderPage.value ? olderPage.value.nextCursor : newestCursor.value)
  const hasPreviousPage = computed(() => pageCursors.value.length > 0)
  const unreadCount = ref(0)
  const loading = ref(false)
  const error = ref(null)

  let pollingTimer = null
  let polling = false
  let pollPending = false
  let retryAt = 0
  const authStore = useAuthStore()

  function reset() {
    notifications.value = []
    newestCursor.value = null
    olderPage.value = null
    pageCursors.value = []
    unreadCount.value = 0
    loading.value = false
    error.value = null
  }

  onSessionChange(() => { stopPolling(); reset() })

  function setNewestPage(data) {
    const page = normalizeCursorResponse(data, { strict: true })
    notifications.value = page.items
    newestCursor.value = page.nextCursor
    unreadCount.value = data.meta?.unread_count ?? 0
  }

  async function fetchAll() {
    const epoch = sessionGeneration()
    if (!authStore.isAuthenticated) {
      reset()
      return
    }
    loading.value = true
    error.value = null
    try {
      const data = await notificationService.getAll({ per_page: pageSize })
      if (epoch === sessionGeneration()) setNewestPage(data)
    } catch (e) {
      if (epoch !== sessionGeneration()) return
      error.value = e.message || 'خطأ في التحميل'
    } finally {
      if (epoch === sessionGeneration()) loading.value = false
    }
  }

  async function fetchAllPersistent() {
    const epoch = sessionGeneration()
    if (!authStore.isAuthenticated) {
      reset()
      return
    }
    try {
      const data = await notificationService.getNotificationsPersistent({ per_page: pageSize })
      if (epoch === sessionGeneration()) setNewestPage(data)
    } catch (e) {
      if (epoch !== sessionGeneration()) return
      if (import.meta.env.DEV) reportError('notifications', e)
      if (e.response?.status === 429) {
        const value = e.response.headers?.['retry-after']
        retryAt = Date.now() + (Number.isFinite(Number(value)) ? Math.max(1, Number(value)) * 1000 : Math.max(30000, Date.parse(value) - Date.now() || 30000))
      }
    }
  }

  async function fetchNotifications() {
    olderPage.value = null
    pageCursors.value = []
    return fetchAll()
  }

  async function changePage(direction) {
    if (loading.value || !authStore.isAuthenticated) return
    if (direction === 'next' ? !nextCursor.value : !hasPreviousPage.value) return
    const cursors = direction === 'next'
      ? [...pageCursors.value, nextCursor.value]
      : pageCursors.value.slice(0, -1)
    if (!cursors.length) return fetchNotifications()

    const epoch = sessionGeneration()
    loading.value = true
    error.value = null
    try {
      const data = await notificationService.getAll({ per_page: pageSize, cursor: cursors.at(-1) })
      if (epoch !== sessionGeneration()) return
      olderPage.value = normalizeCursorResponse(data, { strict: true })
      pageCursors.value = cursors
    } catch {
      if (epoch === sessionGeneration()) error.value = 'تعذر تحميل صفحة الإشعارات. حاول مجدداً.'
    } finally {
      if (epoch === sessionGeneration()) loading.value = false
    }
  }

  async function poll() {
    if (!polling || document.hidden || !authStore.isAuthenticated || pollPending) return
    if (retryAt > Date.now()) { schedule(); return }
    pollPending = true
    try { await fetchAllPersistent() }
    finally { pollPending = false; schedule() }
  }
  function schedule() {
    clearTimeout(pollingTimer)
    pollingTimer = null
    if (polling && !document.hidden && authStore.isAuthenticated) pollingTimer = setTimeout(poll, Math.max(30000, retryAt - Date.now()))
  }
  function startPolling() { if (polling) return; polling = true; poll() }
  function stopPolling() { polling = false; clearTimeout(pollingTimer); pollingTimer = null; retryAt = 0 }
  function visibility() {
    clearTimeout(pollingTimer)
    pollingTimer = null
    if (!document.hidden) poll()
  }
  document.addEventListener('visibilitychange', visibility)
  onScopeDispose(() => { stopPolling(); document.removeEventListener('visibilitychange', visibility) })

  // This store owns the reaction to auth changes. Previously `auth.js`
  // reached into this store on logout; now the direction is one-way:
  // notifications -> auth, and the watch handles stopPolling + reset.
  watch(() => authStore.user?.id, (authenticated) => {
    if (authenticated) {
      startPolling(30000)
    } else {
      stopPolling()
      reset()
    }
  }, { flush: 'sync' })

  async function deleteAllRead() {
    await notificationService.deleteAllRead()
    notifications.value = notifications.value.filter(row => !row.is_read)
    if (olderPage.value) olderPage.value.items = olderPage.value.items.filter(row => !row.is_read)
  }

  async function markRead(id) {
    await notificationService.markRead(id)
    const matching = [notifications.value.find(row => row.id === id), olderPage.value?.items.find(row => row.id === id)]
    if (matching.some(row => row && !row.is_read)) {
      unreadCount.value = Math.max(0, unreadCount.value - 1)
    }
    matching.forEach(row => { if (row) row.is_read = true })
  }

  async function markAllRead() {
    await notificationService.markAllRead()
    notifications.value.forEach(n => n.is_read = true)
    olderPage.value?.items.forEach(row => row.is_read = true)
    unreadCount.value = 0
  }

  async function deleteNotification(id) {
    const notification = notifications.value.find(n => n.id === id) || olderPage.value?.items.find(row => row.id === id)
    await notificationService.delete(id)
    notifications.value = notifications.value.filter(n => n.id !== id)
    if (olderPage.value) olderPage.value.items = olderPage.value.items.filter(row => row.id !== id)
    if (notification && !notification.is_read) {
      unreadCount.value = Math.max(0, unreadCount.value - 1)
    }
  }

  return {
    notifications,
    displayedNotifications,
    nextCursor,
    hasPreviousPage,
    changePage,
    unreadCount,
    loading,
    error,
    reset,
    fetchAll,
    fetchAllPersistent,
    fetchNotifications,
    startPolling,
    stopPolling,
    markRead,
    markAllRead,
    deleteNotification,
    deleteAllRead,
  }
})
