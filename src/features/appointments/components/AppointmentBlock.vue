<template>
  <Tooltip :position="'top'">
    <template #trigger>
      <div
        class="appointment-block"
        :class="`appointment-block--${appointment.status}`"
        :draggable="canDrag"
        :role="canManage ? 'button' : undefined"
        :tabindex="canManage ? 0 : undefined"
        @dragstart="onDragStart"
        @click="canManage && $emit('edit', appointment)"
        @keydown.enter="canManage && $emit('edit', appointment)"
      >
        <strong>{{ appointment.appointment_time }}</strong> {{ appointment.patient_name }}
        <span class="duration">({{ appointment.duration_minutes }}د)</span>
      </div>
    </template>
    {{ blockTitle }}
  </Tooltip>
</template>

<script setup>
import { computed } from 'vue'

import Tooltip from '@/components/ui/Tooltip.vue'

const props = defineProps({
  appointment: { type: Object, default: () => ({}) },
  canManage: { type: Boolean, default: false },
})

defineEmits(['edit'])

const canDrag = computed(() => props.canManage && props.appointment.status !== 'completed')

const blockTitle = computed(
  () => `${props.appointment.patient_name} – ${props.appointment.appointment_time} – ${props.appointment.duration_minutes} دقيقة`
)

function onDragStart(e) {
  if (!canDrag.value) {
    e.preventDefault()
    return
  }
  e.dataTransfer.setData('text/plain', JSON.stringify({
    id: props.appointment.id,
    appointment_date: props.appointment.appointment_date,
    appointment_time: props.appointment.appointment_time
  }))
  e.dataTransfer.effectAllowed = 'move'
}
</script>
