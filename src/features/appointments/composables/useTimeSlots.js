import { computed } from 'vue'

import { useSystemConfig } from '@/composables/useSystemConfig'

export function clockMinutes(clock) {
  const [hours, minutes] = String(clock ?? '').split(':').map(Number)
  return hours * 60 + minutes
}

export function formatClock(minutes) {
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0')
  return `${hours}:${String(minutes % 60).padStart(2, '0')}`
}

export function useTimeSlots() {
  const { config } = useSystemConfig()
  const slotDuration = computed(() => config.value.appointment_duration_default)
  const workStart = computed(() => clockMinutes(config.value.working_hours?.start))
  const timeSlots = computed(() => {
    const start = workStart.value
    const end = clockMinutes(config.value.working_hours?.end)
    const step = slotDuration.value
    if (!Number.isInteger(step) || step < 1 || step > 1440 ||
      !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 1439 || end <= start) return []
    const slots = []
    for (let minute = start; minute + step <= end; minute += step)
      slots.push(formatClock(minute))
    return slots
  })
  return { timeSlots, slotDuration, workStart }
}
