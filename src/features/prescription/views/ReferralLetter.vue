<!-- frontend/src/features/prescription/views/ReferralLetter.vue -->
<template>
  <AlertBar
    v-if="loadError"
    severity="warning"
    :title="loadError"
  />
  <BaseCard v-if="canIssue">
    <LetterSheet
      :clinic-name="clinicName"
      :date="currentDate"
    >
      <h3 class="mt-0">
        خطاب تحويل طبي
      </h3>
      <p><strong>إلى الزميل الفاضل</strong></p>
      <p>نحيل إليكم المريض الموضح بياناته أدناه:</p>

      <div class="panel panel--blue rounded mb-3 p-3">
        <p><strong>المريض:</strong> {{ patientName }}</p>
        <p>
          <strong>تاريخ الزيارة:</strong>
          <span class="numeric">{{ visit.visit_date }}</span>
        </p>
        <p><strong>الشكوى الرئيسية:</strong> {{ visit.main_complaints }}</p>
        <p>
          <strong>التشخيصات:</strong>
          <DiagnosisList
            :diagnoses="visit.diagnoses || []"
            variant="full"
          />
        </p>
        <p>
          <strong>الأدوية الحالية:</strong>
          <span
            v-for="(m, i) in visit.medications"
            :key="i"
          >
            {{ m.display_name || m.name }}
            <span class="tag tag--dose numeric">{{ m.dosage }}</span><span v-if="i < visit.medications.length - 1">, </span>
          </span>
        </p>
        <FormField
          label="سبب التحويل"
          field-id="referral-reason"
          class="no-print"
        >
          <textarea
            id="referral-reason"
            v-model.trim="reason"
            class="form-control"
            rows="3"
            required
            @input="reasonError = ''"
          />
          <small
            v-if="reasonError"
            class="text-danger"
          >{{
            reasonError
          }}</small>
        </FormField>
        <p class="print-only">
          <strong>سبب التحويل:</strong> {{ reason || 'لم يحدد' }}
        </p>
      </div>

      <p class="mt-5">
        يرجى التكرم بتقديم الرعاية اللازمة.
      </p>
      <p>مع خالص الشكر والتقدير،</p>
      <p><strong>الطبيب المعالج:</strong> _________________</p>
      <p>
        <strong>التاريخ:</strong> <span class="numeric">{{ currentDate }}</span>
      </p>

      <div class="mt-3 text-center no-print">
        <BaseButton
          variant="primary"
          :loading="exporting"
          @click="exportPdf"
        >
          تصدير PDF
        </BaseButton>
      </div>
    </LetterSheet>
  </BaseCard>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import AlertBar from '@/components/ui/AlertBar.vue'
import FormField from '@/components/ui/FormField.vue'
import { useApi } from '@/composables/useApi'
import { useDate } from '@/composables/useDate'
import { useAuthStore } from '@/features/auth/stores/auth'
import DiagnosisList from '@/features/clinical/components/DiagnosisList.vue'
import LetterSheet from '@/features/prescription/components/LetterSheet.vue'
import referralService from '@/features/prescription/services/referralService'
import { useSettingsStore } from '@/features/settings/stores/settings'
import { canIssueVisitDocument, canSignVisit } from '@/features/visits/model/visitActions'
import { useVisitStore } from '@/features/visits/stores/visits'
import { downloadBlob } from '@/utils/download'

const route = useRoute()
const auth = useAuthStore()
const visitStore = useVisitStore()
const settingsStore = useSettingsStore()
const { formatDate } = useDate()
const visitId = route.params.visitId
const visit = ref(null)
const loadError = ref('')
const canIssue = computed(() => auth.can('view_visits') && canIssueVisitDocument(auth, 'view_referrals', visit.value))
const reason = ref(route.query.reason || '')
const reasonError = ref('')
const currentDate = formatDate(new Date())
const clinicName = computed(
  () => settingsStore.settings.clinic_name || 'عيادة الإتزان',
)

const patientName = computed(() => visit.value?.patient?.full_name || '')

onMounted(async () => {
  if (!auth.can('view_visits') || !auth.can('view_referrals') || !canSignVisit(auth)) {
    loadError.value = 'إصدار خطاب التحويل متاح للطبيب أو المدير المخول بعرض الزيارة وتعديلها.'
    return
  }
  try {
    await settingsStore.fetchSettings()
    const result = await visitStore.fetchVisit(visitId, 'patient')
    visit.value = result?.data || result
    if (!canIssue.value) loadError.value = 'يلزم اعتماد الزيارة قبل إصدار خطاب التحويل.'
  } catch {
    loadError.value = 'تعذر تحميل بيانات الزيارة.'
  }
})

const { loading: exporting, execute: doExportPdf } = useApi(async () => {
  const response = await referralService.generateReferralPdf(
    visitId,
    reason.value,
    visit.value.version,
  )
  downloadBlob(new Blob([response.data]), `referral_${visitId}.pdf`)
})

async function exportPdf() {
  if (!canIssue.value) return
  if (!reason.value) {
    reasonError.value = 'سبب التحويل مطلوب'
    return
  }
  await doExportPdf()
}
</script>

<style
  scoped
  src="../../../styles/features/prescription/views/referral-letter.css"
></style>
