<!-- frontend/src/features/appointments/views/AppointmentForm.vue -->
<template>
  <FormWrapper
    :ready="resourceReady"
    :load-error="resourceError"
    width="sm"
    :header-title="isEdit ? 'تعديل الموعد' : 'حجز موعد جديد'"
    header-icon="calendar-plus"
    :back-label="'العودة للتقويم'"
    :submitting="saving"
    submit-text="حفظ الموعد"
    :cancel-to="{ name: 'AppointmentsCalendar' }"
    :validation-errors="errors"
    :submit-error="submitError"
    @retry="resource.retry"
    @submit="handleSubmit"
  >
    <template #breadcrumbs>
      <Breadcrumb />
    </template>

    <FormField
      label="المريض"
      required
      :error="errors.patient_id"
    >
      <SearchInput
        v-if="!isEdit"
        v-model="selectedPatient"
        :search-fn="searchPatients"
        :option-label="patientLabel"
        :option-key="(p) => p.id"
        placeholder="ابحث باسم المريض أو الرقم الوطني..."
        :min-length="2"
        variant="inline"
        @select="onPatientSelected"
      />
      <span v-else>{{ selectedPatient?.full_name || form.patient_id }}</span>
    </FormField>

    <FormField
      v-if="isEdit || ownBookingsOnly"
      label="الطبيب"
    >
      <span>{{ clinicianName }}</span>
    </FormField>
    <ApiSelect
      v-else
      v-model="form.doctor_id"
      url="/auth/users/doctors/"
      value-key="id"
      label-key="full_name"
      label="الطبيب"
      required
      placeholder="اختر الطبيب"
      :error="errors.doctor_id"
    />

    <FormDate
      v-model="form.appointment_date"
      label="تاريخ الحجز"
      :disabled="scheduleLocked"
      required
      :error="errors.appointment_date"
    />

    <FormField
      label="الوقت"
      required
    >
      <TimeSlotPicker
        v-model="form.appointment_time"
        :doctor-id="form.doctor_id"
        :date="form.appointment_date"
        :duration="form.duration_minutes"
        :current-value="currentAllowedTime"
        :disabled="scheduleLocked"
        :error="errors.appointment_time"
        label="الوقت"
      />
    </FormField>

    <FormInput
      v-model.number="form.duration_minutes"
      label="المدة (دقائق)"
      type="number"
      min="1"
      max="1440"
      step="1"
      :disabled="scheduleLocked"
      :error="errors.duration_minutes"
      required
    />

    <FormSelect
      v-if="isEdit"
      v-model="form.status"
      label="الحالة"
      :options="statusOptions"
    />

    <FormTextarea
      v-if="['cancelled', 'no-show'].includes(form.status)"
      v-model="form.status_reason"
      label="سبب الإلغاء أو عدم الحضور"
      required
      :error="errors.status_reason"
      rows="2"
    />

    <FormTextarea
      v-model="form.notes"
      label="ملاحظات"
      rows="2"
    />
  </FormWrapper>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'

import SearchInput from '@/components/common/SearchInput.vue'
import ApiSelect from '@/components/ui/ApiSelect.vue'
import Breadcrumb from '@/components/ui/Breadcrumb.vue'
import FormDate from '@/components/ui/FormDate.vue'
import FormField from '@/components/ui/FormField.vue'
import FormInput from '@/components/ui/FormInput.vue'
import FormSelect from '@/components/ui/FormSelect.vue'
import FormTextarea from '@/components/ui/FormTextarea.vue'
import FormWrapper from '@/components/ui/FormWrapper.vue'
import { useDate } from '@/composables/useDate'
import { useFormDirty } from '@/composables/useFormDirty'
import { useFormDraft } from '@/composables/useFormDraft'
import { useFormSubmission } from '@/composables/useFormSubmission'
import { useNotify } from '@/composables/useNotify'
import { useResourceLoad } from '@/composables/useResourceLoad'
import { useSystemConfig } from '@/composables/useSystemConfig'
import {
  APPOINTMENT_STATUS_LABELS,
  STATUS_TRANSITIONS,
} from '@/constants/statusConstants'
import TimeSlotPicker from '@/features/appointments/components/TimeSlotPicker.vue'
import { useAppointmentStore } from '@/features/appointments/stores/appointments'
import { useAuthStore } from '@/features/auth/stores/auth'
import patientService from '@/features/patients/services/patientService'
import { unwrapResponse } from '@/services/apiClient'

const route = useRoute()
const router = useRouter()
const appointmentStore = useAppointmentStore()
const auth = useAuthStore()
const { config, fetchConfig } = useSystemConfig()

const { formatDate, normalizeFormDates } = useDate()
const { notify } = useNotify()

const { draft, restoreDraftToForm, pauseDraft, resumeDraft, clearDraft } =
  useFormDraft()

const isEdit = !!route.params.id
const resource = useResourceLoad()
const { ready: resourceReady, error: resourceError } = resource

const selectedPatient = ref(null)
const originalTime = ref('')
const originalDate = ref('')
const originalDoctorId = ref('')
const originalDuration = ref(null)
const isDirty = ref(false)
const trackingDirty = ref(false)
const errors = reactive({})

const currentAllowedTime = computed(() => {
  if (!isEdit) return ''
  const unchangedContext =
    form.value.appointment_date === originalDate.value &&
    String(form.value.doctor_id) === String(originalDoctorId.value) &&
    form.value.duration_minutes === originalDuration.value
  return unchangedContext ? originalTime.value : ''
})

// `useFormDirty` consumes an external dirty ref instead of creating its
// own (that was the third source of truth alongside useForm.isDirty and
// useFormSubmission.isDirty).
useFormDirty(isDirty)

const originalStatus = ref('scheduled')
const ownBookingsOnly = computed(() => auth.user?.role === 'doctor')
const scheduleLocked = computed(() => isEdit && originalStatus.value === 'completed')
const clinicianName = computed(() => isEdit
  ? form.value.doctor_name || form.value.doctor_id
  : auth.user?.full_name || auth.user?.username)
const statusOptions = computed(() => {
  const statuses = [
    originalStatus.value,
    ...(STATUS_TRANSITIONS.appointment[originalStatus.value] || []),
  ]
  return statuses.map((value) => ({
    value,
    label: APPOINTMENT_STATUS_LABELS[value] || value,
  }))
})

// Field renamed `duration` -> `duration_minutes` to match the backend
// serializer's declared field name.
const form = ref({
  patient_id: '',
  doctor_id: '',
  appointment_date: formatDate(new Date()),
  appointment_time: '',
  duration_minutes: config.value.appointment_duration_default,
  status: 'scheduled',
  status_reason: '',
  notes: '',
  version: 1,
})

function patientLabel(patient) {
  if (!patient) return ''
  return (
    patient.full_name ||
    [patient.first_name, patient.surname].filter(Boolean).join(' ')
  )
}

const searchPatients = async (query) => {
  const result = await patientService.search({
    search: query,
    per_page: 5,
  })
  const payload = unwrapResponse(result)
  return payload?.items || []
}

const execSubmit = async () => {
  const payload = normalizeFormDates(form.value, ['appointment_date'])
  payload.duration_minutes = Number(payload.duration_minutes)

  if (isEdit) {
    delete payload.patient_id
    delete payload.doctor_id
    if (scheduleLocked.value) {
      delete payload.appointment_date
      delete payload.appointment_time
      delete payload.duration_minutes
    }
    await appointmentStore.updateAppointment(route.params.id, payload)
  } else {
    await appointmentStore.createAppointment(payload)
  }

  isDirty.value = false
  router.push('/appointments')
}

const {
  submit,
  submitError,
  isSubmitting: saving,
} = useFormSubmission(validateForm, execSubmit)

function validateForm() {
  Object.keys(errors).forEach((key) => delete errors[key])
  let valid = true
  if (!form.value.patient_id) {
    errors.patient_id = 'المريض مطلوب'
    valid = false
  }
  if (!form.value.doctor_id) {
    errors.doctor_id = 'الطبيب مطلوب'
    valid = false
  }
  if (!form.value.appointment_date) {
    errors.appointment_date = 'تاريخ الحجز مطلوب'
    valid = false
  }
  if (!scheduleLocked.value && !form.value.appointment_time) {
    errors.appointment_time = 'اختر وقتاً متاحاً'
    valid = false
  }
  const duration = Number(form.value.duration_minutes)
  if (!scheduleLocked.value && (!Number.isInteger(duration) || duration < 1 || duration > 1440)) {
    errors.duration_minutes = 'المدة يجب أن تكون بين 1 و1440 دقيقة'
    valid = false
  }
  if (
    ['cancelled', 'no-show'].includes(form.value.status) &&
    !form.value.status_reason?.trim()
  ) {
    errors.status_reason = 'السبب مطلوب'
    valid = false
  }
  return valid
}

function markDirty() {
  isDirty.value = true
}

let stopDraftWatcher = null

onMounted(() =>
  resource.load(async (isCurrent) => {
    await fetchConfig()
    if (!isCurrent()) return
    if (!isEdit) form.value.duration_minutes = config.value.appointment_duration_default
    if (route.query.date) {
      form.value.appointment_date = route.query.date
    }
    if (route.query.time) {
      form.value.appointment_time = route.query.time
    }

    if (!isEdit && route.query.patientId) {
      try {
        const patient = unwrapResponse(
          await patientService.getById(route.query.patientId),
        )
        onPatientSelected(patient)
      } catch {
        notify('تعذر تحميل المريض المحدد.', 'warning')
      }
    }

    if (isEdit) {
      try {
        const data = await appointmentStore.fetchAppointment(route.params.id)
        if (!data?.id || !Number.isInteger(data.version) || data.version < 1)
          throw new Error('تعذر تحميل إصدار السجل')
        if (!isCurrent()) return
        Object.assign(form.value, data)
        originalStatus.value = data.status || 'scheduled'
        form.value.version = data.version || 1
        form.value.patient_id = data.patient || ''
        form.value.doctor_id = data.doctor || ''
        form.value.appointment_time = (data.appointment_time || '').slice(0, 5)
        originalTime.value = form.value.appointment_time

        form.value.appointment_date = formatDate(data.appointment_date)

        originalDate.value = form.value.appointment_date
        originalDoctorId.value = form.value.doctor_id
        originalDuration.value = form.value.duration_minutes

        if (data.patient_name && data.patient) {
          selectedPatient.value = {
            id: data.patient,
            full_name: data.patient_name,
          }
        }
      } catch {
        throw new Error('تعذر تحميل الموعد')
      }
    }

    if (!isCurrent()) return
    const restored = restoreDraftToForm()
    if (restored) {
      Object.assign(form.value, restored)
      notify('تم استعادة المسودة', 'info', { duration: 3000 })
    }
    if (!isEdit && ownBookingsOnly.value) form.value.doctor_id = auth.user.id

    if (!isCurrent()) return
    resumeDraft()

    // Single draft watcher. Previously this file registered the same watcher
    // twice — once inside this onMounted and once in a separate onMounted —
    // and only the second one was torn down. The first leaked across route
    // navigations.
    stopDraftWatcher = watch(
      () => form.value,
      (value) => {
        draft.value = value
      },
      { deep: true, immediate: true },
    )

    await nextTick()
    isDirty.value = false
    trackingDirty.value = true
  }),
)

watch(
  form,
  () => {
    if (trackingDirty.value) isDirty.value = true
  },
  { deep: true },
)

onBeforeUnmount(() => {
  if (stopDraftWatcher) stopDraftWatcher()
})

function onPatientSelected(patient) {
  if (isEdit) return
  form.value.patient_id = patient ? patient.id : ''
  selectedPatient.value = patient
  markDirty()
}

async function handleSubmit() {
  if (!resourceReady.value) return
  pauseDraft()
  const success = await submit()
  if (success) {
    clearDraft()
    isDirty.value = false
  }
  resumeDraft()
}
</script>
