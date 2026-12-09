<!-- frontend/src/components/appointment/DayViewGrid.vue -->
<template>
  <div class="calendar-day-view">
    <div class="card">
      <div
        class="card__header card__header--neutral"
        :class="{ 'cal-today-header': isToday }"
      >
        <h3 class="heading-5 m-0">
          {{ currentDateStr }}
        </h3>
      </div>
      <div
        class="card__body p-0 position-relative"

      >
        <div
          v-if="!loading"
          class="day-appointments-list"
        >
          <div
            v-for="slot in displaySlots"
            :key="slot"
            class="day-slot p-3 border-bottom flex flex--justify-between flex--center"
            :style="{ minHeight: slotHeight + 'px' }"
            @dragover.prevent="canManage"
            @drop="onDrop($event, slot)"
          >
            <span class="font-bold text-primary">{{ slot }}</span>
            <div
              v-if="appointmentsForSlot(slot).length"
              class="flex gap-2 flex--center day-slot__appointment"
            >
              <AppointmentBlock
                v-for="appointment in appointmentsForSlot(slot)"
                :key="appointment.id"
                :appointment="appointment"
                :can-manage="canManage"
                @edit="editAppointment(appointment.id)"
              />
            </div>
            <SlotToken
              v-else-if="canManage && timeSlots.includes(slot)"
              state="available"
              @click="newAppointment(slot)"
            >
              + متاح
            </SlotToken>
          </div>
          <div
            v-if="showTimeIndicator"
            class="current-time-line"
            :style="{ top: currentTimeTop + 'px' }"
          />
        </div>
        <div
          v-else
          class="skeleton-day-grid"
        >
          <div
            v-for="i in 12"
            :key="i"
            class="skeleton-slot"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed,ref } from 'vue'
import { useRouter } from 'vue-router'

import { useAutoCleanup } from '@/composables/useAutoCleanup'
import { useDate } from '@/composables/useDate'
import AppointmentBlock from '@/features/appointments/components/AppointmentBlock.vue'
import SlotToken from '@/features/appointments/components/SlotToken.vue'
import { clockMinutes, formatClock, useTimeSlots } from '@/features/appointments/composables/useTimeSlots'

const props = defineProps({
  currentDateStr: { type: String, required: true },
  timeSlots: { type: Array, required: true },
  appointments: { type: Array, default: () => [] },
  loading: Boolean,
  canManage: { type: Boolean, default: false },
})

const emit = defineEmits(['drop-slot'])
const router = useRouter()
const { toISODate } = useDate()
const { add } = useAutoCleanup()
const { slotDuration, workStart } = useTimeSlots()

const slotHeight = computed(() => {
  const vh = window.innerHeight
  return Math.max(44, Math.min(64, (vh - 200) / 15))
})

const now = ref(new Date())
const intervalId = setInterval(() => { now.value = new Date() }, 300000)
add(() => clearInterval(intervalId))

const isToday = computed(() => {
  return props.currentDateStr === toISODate(new Date())
})

const showTimeIndicator = computed(() => isToday.value && displaySlots.value.length > 0)

const currentTimeTop = computed(() => {
  const minutes = now.value.getHours() * 60 + now.value.getMinutes()
  const startMinutes = clockMinutes(displaySlots.value[0])
  const endMinutes = clockMinutes(displaySlots.value.at(-1)) + slotDuration.value
  if (minutes < startMinutes || minutes > endMinutes) return -10
  const totalRange = endMinutes - startMinutes
  const elapsed = minutes - startMinutes
  const totalHeight = displaySlots.value.length * slotHeight.value
  return (elapsed / totalRange) * totalHeight
})

const displaySlots = computed(() => {
  const base = props.timeSlots.map(clockMinutes)
  const step = slotDuration.value
  const anchor = workStart.value
  if (!Number.isInteger(step) || step <= 0 || !Number.isFinite(anchor)) return []
  const bookings = props.appointments.filter(row => row.appointment_date === props.currentDateStr && Number.isFinite(clockMinutes(row.appointment_time)))
  const slotFor = minute => anchor + Math.floor((minute - anchor) / step) * step
  const first = Math.min(base[0] ?? Infinity, ...bookings.map(row => slotFor(clockMinutes(row.appointment_time))))
  const last = Math.min(1439, Math.max(base.at(-1) ?? -Infinity, ...bookings.map(row =>
    slotFor(clockMinutes(row.appointment_time) + (row.duration_minutes ?? step) - 1))))
  const slots = []
  for (let minute = first; minute <= last; minute += step) slots.push(formatClock(Math.max(0, minute)))
  return slots
})

function appointmentsForSlot(slot) {
  const minutes = clockMinutes
  const start = minutes(slot)
  const index = displaySlots.value.indexOf(slot)
  const end = index + 1 < displaySlots.value.length ? minutes(displaySlots.value[index + 1]) : start + slotDuration.value
  return props.appointments.filter(appointment => {
    if (appointment.appointment_date !== props.currentDateStr) return false
    const time = minutes(appointment.appointment_time)
    return time < end && time + (appointment.duration_minutes ?? slotDuration.value) > start
  })
}

function onDrop(event, time) {
  event.preventDefault()
  if (!props.canManage) return
  try {
    const raw = event.dataTransfer.getData('text/plain')
    if (!raw) return
    const data = JSON.parse(raw)
    if (data && data.id) emit('drop-slot', data.id, props.currentDateStr, time)
  } catch { /* ignore non‑appointment drags */ }
}

function editAppointment(id) { router.push({ name: 'AppointmentEdit', params: { id } }) }
function newAppointment(time) { router.push(`/appointments/new?date=${props.currentDateStr}&time=${time}`) }
</script>
