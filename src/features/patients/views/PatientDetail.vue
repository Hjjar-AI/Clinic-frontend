<template>
  <ResourceFeedback
    :error="sectionErrors.join('؛ ')"
    retryable
    @retry="loadPatient"
  />
  <ResourceFeedback
    :error="approvedRiskError"
    retryable
    @retry="retryApprovedRisk"
  />
  <PatientDetailLayout
    :status="pageStatus"
    :patient="patient"
    :full-name="fullName(patient)"
    :latest-visit="latestVisit"
    :health-summary-items="healthSummaryItems"
    :appointments="patientAppointments"
    :care-team-members="careTeamMembers"
    :visits="visits"
    :formatted-meds="formattedMeds"
    @retry="loadPatient"
    @record-changed="handleRecordChanged"
    @export-pdf="exportPdf"
    @export-word="exportWord"
    @edit-appointment="
      router.push({ name: 'AppointmentEdit', params: { id: $event } })
    "
    @remove-care-team-member="handleRemoveCareTeamMember"
    @refresh-care-team="fetchCareTeam"
    @export-visit-pdf="exportVisitPdf"
  />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import ResourceFeedback from '@/components/ui/ResourceFeedback.vue'
import { useConfirmDialog } from '@/composables/useConfirmDialog'
import { useDate } from '@/composables/useDate'
import { useLatestResource } from '@/composables/useLatestResource'
import { useFormatters } from '@/composables/useFormatters'
import { useNotify } from '@/composables/useNotify'
import { usePageStatus } from '@/composables/usePageStatus'
import appointmentService from '@/features/appointments/services/appointmentService'
import { useAuthStore } from '@/features/auth/stores/auth'
import PatientDetailLayout from '@/features/patients/components/PatientDetailLayout.vue'
import patientService from '@/features/patients/services/patientService'
import { usePatientStore } from '@/features/patients/stores/patients'
import { fetchCatalog } from '@/utils/catalogFetch'
import { downloadBlob } from '@/utils/download'
import { fullName as getFullName } from '@/utils/normalize'
import { getRiskInfo } from '@/utils/riskLevels'

const route = useRoute()
const router = useRouter()

const patientStore = usePatientStore()
const auth = useAuthStore()

const { formatDate, parseDate } = useDate()
const { toArabicNumerals: toArabic } = useFormatters()
const { notify } = useNotify()
const { prompt } = useConfirmDialog()

const { status: pageStatus, setLoading, setContent, setError } = usePageStatus()

const sectionErrors = ref([])
const patient = ref(null)
const visits = ref([])
const patientAppointments = ref([])
const careTeamMembers = ref([])

const latestVisit = computed(() => auth.can('view_visits') ? visits.value[0] || null : null)
const {
  data: approvedRisk,
  loading: approvedRiskLoading,
  error: approvedRiskError,
  retry: retryApprovedRisk,
} = useLatestResource(
  () => auth.can('view_visits') ? patient.value?.id : null,
  async id => id ? (await patientService.riskHistory(id, 0, 1)).items[0] || null : null,
  'تعذر تحميل تقييم المخاطر المعتمد',
)

const healthSummaryItems = computed(() => {
  if (!auth.can('view_visits')) return []
  const unavailable = sectionErrors.value.some((message) =>
    message.includes('الزيارات'),
  )
  const latest = latestVisit.value
  const diagnoses = latest?.diagnoses || []
  return [
    {
      label: 'إجمالي الزيارات',
      value: unavailable ? 'غير متاح' : toArabic(visits.value.length),
      numeric: !unavailable,
    },
    {
      label: 'آخر زيارة',
      value: unavailable
        ? 'غير متاح'
        : latest
          ? formatDate(latest.visit_date)
          : 'لا توجد',
    },
    {
      label: 'آخر تشخيص',
      value: diagnoses[0]?.arabic_name || diagnoses[0]?.name || 'غير محدد',
    },
    { label: 'مستوى الرعاية', value: latest?.level_of_care || 'غير محدد' },
    ...approvedRiskItems.value,
  ]
})

const approvedRiskItems = computed(() => {
  if (approvedRiskError.value) return [{ label: 'المخاطر المعتمدة', value: 'غير متاح' }]
  if (approvedRiskLoading.value) return [{ label: 'المخاطر المعتمدة', value: 'جاري التحميل' }]
  const risk = approvedRisk.value
  if (!risk) return [{ label: 'المخاطر المعتمدة', value: 'لا يوجد تقييم معتمد' }]
  return [
    { label: 'خطر الانتحار المعتمد', value: getRiskInfo(risk.suicide_risk_level).label },
    { label: 'خطر العنف المعتمد', value: getRiskInfo(risk.violence_risk_level).label },
    { label: 'تاريخ الزيارة المعتمدة', value: formatDate(risk.visit_date) },
  ]
})

const formattedMeds = computed(() => {
  const medications = latestVisit.value?.medications || []
  return medications.map((medication) => ({
    name: medication.display_name || medication.name || '',
    dosage: medication.dosage || '',
    schedule: medication.schedule || '',
    date: latestVisit.value?.visit_date || '',
  }))
})

function fullName(p) {
  return p ? getFullName(p) : ''
}

onMounted(loadPatient)

async function loadVisits() {
  const patientId = patient.value?.id
  if (!patientId || !auth.can('view_visits')) {
    visits.value = []
    return
  }
  try {
    const list = await fetchCatalog(
      (params) => patientService.getVisits(patientId, params),
      'visits',
    )
    if (patient.value?.id !== patientId || !auth.can('view_visits')) return
    visits.value = [...list].sort((a, b) => {
      const da = parseDate(a.visit_date)
      const db = parseDate(b.visit_date)
      if (!da || !db) return 0
      return db.getTime() - da.getTime()
    })
  } catch {
    if (patient.value?.id !== patientId || !auth.can('view_visits')) return
    visits.value = []
    sectionErrors.value.push('تعذر تحميل الزيارات')
  }
}

async function loadAppointments() {
  const patientId = patient.value?.id
  if (!patientId || !auth.can('view_appointments')) {
    patientAppointments.value = []
    return
  }
  try {
    const list = await fetchCatalog(
      (params) => appointmentService.getByPatient(patientId, params),
      'appointments',
    )
    if (patient.value?.id === patientId && auth.can('view_appointments'))
      patientAppointments.value = list
  } catch {
    if (patient.value?.id !== patientId || !auth.can('view_appointments')) return
    patientAppointments.value = []
    sectionErrors.value.push('تعذر تحميل المواعيد')
  }
}

async function loadPatient() {
  setLoading()
  sectionErrors.value = []

  try {
    patient.value = await patientStore.fetchPatient(route.params.id)
  } catch {
    patient.value = null
    setError()
    return
  }

  if (patient.value) {
    await Promise.allSettled([
      loadVisits(),
      loadAppointments(),
      fetchCareTeam(),
    ])
  }

  setContent()
}

async function fetchCareTeam() {
  if (!patient.value) return
  try {
    const data = await patientService.getCareTeam(patient.value.id)
    careTeamMembers.value = data?.items || []
    if (data?.meta?.version) patient.value.version = data.meta.version
    patient.value = await patientStore.fetchPatient(patient.value.id)
  } catch {
    careTeamMembers.value = []
    sectionErrors.value.push('تعذر تحميل فريق الرعاية')
  }
}

async function handleRecordChanged(version, refresh = false) {
  if (!patient.value) return
  if (version) patient.value.version = version
  if (refresh) {
    const patientId = patient.value.id
    await Promise.allSettled([
      loadVisits(),
      patientStore
        .fetchPatient(patientId)
        .then((updated) => {
          if (patient.value?.id === patientId) patient.value = updated
        })
        .catch(() => {
          sectionErrors.value.push('تعذر تحديث بيانات المريض بعد حفظ السجل')
        }),
    ])
  }
}

async function handleRemoveCareTeamMember(userId) {
  if (!patient.value) return
  try {
    const reason = await prompt('سبب إنهاء عضوية فريق الرعاية؟')
    if (!reason) return
    await patientService.removeCareTeamMember(
      patient.value.id,
      userId,
      patient.value.version,
      reason,
    )
    notify('تمت إزالة العضو', 'success')
    fetchCareTeam()
  } catch {
    notify('فشل إزالة العضو', 'danger')
  }
}

async function exportPdf(id) {
  try {
    const blob = await patientStore.exportPdf(id)
    downloadBlob(blob, `patient_${id}.pdf`)
  } catch {
    notify('فشل تصدير PDF', 'danger')
  }
}

async function exportWord(id) {
  try {
    const blob = await patientStore.exportWord(id)
    downloadBlob(blob, `patient_${id}.docx`)
  } catch {
    notify('فشل تصدير Word', 'danger')
  }
}

function exportVisitPdf(visitId) {
  notify('جاري إنشاء ملف PDF للزيارة...', 'info')
  const base = import.meta.env.VITE_API_BASE_URL || '/api/v1'
  window.open(`${base}/exports/visits/${visitId}/pdf/`, '_blank')
}
</script>
