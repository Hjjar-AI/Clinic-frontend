<template>
  <section aria-label="مستندات المريض">
    <AlertBar
      v-if="error"
      severity="danger"
      :title="error"
    />
    <BaseButton
      :loading="loading"
      @click="load()"
    >
      تحديث المستندات
    </BaseButton>
    <form
      v-if="patient.is_active"
      class="card p-3 mt-3"
      @submit.prevent="save"
    >
      <FormField
        v-if="!selected"
        label="الملف"
        required
      >
        <input
          aria-label="الملف"
          type="file"
          required
          @change="file = $event.target.files[0]"
        >
      </FormField>
      <p v-else>
        {{ selected.original_filename }}
      </p>
      <div class="grid-2">
        <FormField label="تاريخ المستند">
          <input
            v-model="draft.document_date"
            aria-label="تاريخ المستند"
            type="date"
            class="form-control"
            @input="invalidateVerification"
          >
        </FormField>
        <FormField label="المصدر">
          <input
            v-model="draft.source"
            class="form-control"
            maxlength="200"
            @input="invalidateVerification"
          >
        </FormField>
        <FormField label="الكاتب أو مقدم الخدمة">
          <input
            v-model="draft.provider"
            class="form-control"
            maxlength="200"
            @input="invalidateVerification"
          >
        </FormField>
        <FormField label="التحقق">
          <select
            :value="draft.verification"
            aria-label="التحقق"
            class="form-control"
            @change="selectVerification($event.target.value)"
          >
            <option value="unknown">
              غير معروف
            </option>
            <option value="reported">
              مبلّغ
            </option>
            <option
              v-if="canVerify || draft.verification === 'verified'"
              value="verified"
              :disabled="!canVerify"
            >
              تم التحقق
            </option>
          </select>
        </FormField>
        <FormField label="الفئة">
          <input
            v-model="draft.category"
            class="form-control"
            maxlength="50"
          >
        </FormField>
        <FormField label="الوصف">
          <input
            v-model="draft.description"
            class="form-control"
            maxlength="200"
          >
        </FormField>
      </div>
      <div class="flex flex--wrap gap-2 mt-3">
        <BaseButton
          type="submit"
          :loading="loading"
        >
          {{ selected ? 'حفظ بيانات المستند' : 'رفع المستند' }}
        </BaseButton><BaseButton
          v-if="selected"
          variant="secondary"
          @click="reset"
        >
          إلغاء
        </BaseButton>
      </div>
    </form>
    <article
      v-for="row in documents"
      :key="row.id"
      class="card p-3 mt-3"
    >
      <p>
        {{ row.original_filename }} ·
        <DateCell
          :date="row.document_date"
          :relative="false"
          empty-text="تاريخ غير معروف"
        />
      </p>
      <p>
        المصدر: {{ row.source || 'غير معروف' }} · مقدم الخدمة:
        {{ row.provider || 'غير معروف' }}
      </p>
      <p>
        {{
          row.verification === 'verified'
            ? 'تم التحقق'
            : row.verification === 'reported'
              ? 'معلومات مبلّغة'
              : 'التحقق غير معروف'
        }}
        · {{ row.description }}
      </p>
      <div class="flex flex--wrap gap-2">
        <BaseButton
          size="sm"
          @click="download(row)"
        >
          تنزيل
        </BaseButton><BaseButton
          v-if="patient.is_active"
          size="sm"
          @click="edit(row)"
        >
          تعديل البيانات
        </BaseButton><BaseButton
          v-if="patient.is_active"
          size="sm"
          variant="secondary"
          @click="archive(row)"
        >
          أرشفة المستند
        </BaseButton>
      </div>
    </article>
    <BaseButton
      v-if="nextCursor"
      :loading="loading"
      @click="load(nextCursor)"
    >
      عرض مستندات أقدم
    </BaseButton>
  </section>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'

import AlertBar from '@/components/ui/AlertBar.vue'
import DateCell from '@/components/ui/DateCell.vue'
import FormField from '@/components/ui/FormField.vue'
import { useConfirmDialog } from '@/composables/useConfirmDialog'
import { useAuthStore } from '@/features/auth/stores/auth'
import patientService from '@/features/patients/services/patientService'
import { normalizeCursorResponse } from '@/utils/cursorResponse'
import { downloadBlob } from '@/utils/download'
const props = defineProps({ patient: { type: Object, required: true } })
const auth = useAuthStore(),
  { confirm } = useConfirmDialog()
const documents = ref([]),
  nextCursor = ref(null),
  selected = ref(null),
  file = ref(null),
  loading = ref(false),
  error = ref('')
const canVerify = computed(() => ['doctor', 'admin'].includes(auth.user?.role))
let verificationConfirmed = false
const draft = reactive({
  document_date: '',
  source: '',
  provider: '',
  verification: 'unknown',
  category: 'other',
  description: '',
})
let version = null
function reset() {
  verificationConfirmed = false
  selected.value = null
  file.value = null
  Object.assign(draft, {
    document_date: '',
    source: '',
    provider: '',
    verification: 'unknown',
    category: 'other',
    description: '',
  })
}
function edit(row) {
  verificationConfirmed = false
  selected.value = row
  version = row.version
  for (const key of Object.keys(draft)) draft[key] = row[key] || ''
}
function invalidateVerification() {
  verificationConfirmed = false
  if (draft.verification === 'verified') draft.verification = 'reported'
}
function selectVerification(value) {
  draft.verification = value
  verificationConfirmed = value === 'verified'
}
async function load(cursor = null) {
  loading.value = true
  error.value = ''
  try {
    const data = await patientService.getDocuments(props.patient.id, { cursor: cursor || undefined })
    const page = normalizeCursorResponse(data, { strict: true })
    documents.value = cursor ? [...documents.value, ...page.items] : page.items
    nextCursor.value = page.nextCursor
  } catch {
    error.value = 'تعذر تحميل المستندات'
  } finally {
    loading.value = false
  }
}
async function save() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    if (selected.value) {
      await patientService.updateDocument(props.patient.id, selected.value.id, {
        ...draft,
        document_date: draft.document_date || null,
        verification: draft.verification === 'verified' && !verificationConfirmed ? undefined : draft.verification,
        confirm_verification: verificationConfirmed ? true : undefined,
        version,
      })
    } else {
      if (!file.value) throw new Error()
      const body = new FormData()
      body.append('file', file.value)
      for (const [key, value] of Object.entries(draft))
        if (key !== 'document_date' || value) body.append(key, value)
      await patientService.uploadDocument(props.patient.id, body)
    }
    reset()
    await load()
  } catch {
    error.value =
      'تعذر الحفظ؛ تحقق من البيانات أو أعد تحميل المستند بعد تعارض الإصدار'
  } finally {
    loading.value = false
  }
}
async function archive(row) {
  if (!(await confirm('أرشفة المستند مع الاحتفاظ بالملف وتاريخه؟'))) return
  try {
    await patientService.archiveDocument(props.patient.id, row.id, row.version)
    await load()
  } catch {
    error.value = 'تعذرت أرشفة المستند؛ أعد تحميله'
  }
}
async function download(row) {
  try {
    const blob = await patientService.downloadDocument(props.patient.id, row.id)
    downloadBlob(blob, row.original_filename)
  } catch {
    error.value = 'تعذر تنزيل المستند'
  }
}
onMounted(load)
</script>
