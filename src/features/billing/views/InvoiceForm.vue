<!-- frontend/src/features/billing/views/InvoiceForm.vue -->
<template>
  <FormWrapper
    :ready="resourceReady"
    :load-error="resourceError"
    :header-title="isEdit ? 'تحديث الفاتورة' : 'فاتورة جديدة'"
    header-icon="file-invoice"
    back-label="العودة للفواتير"
    :submitting="saving"
    submit-text="حفظ الفاتورة"
    :cancel-to="{ name: 'InvoicesList' }"
    :validation-errors="errors"
    :submit-error="submitError"
    @retry="resource.retry"
    @submit="handleSubmit"
  >
    <template #breadcrumbs>
      <Breadcrumb :items="breadcrumbs" />
    </template>

    <section aria-label="بنود الفاتورة">
      <div
        v-for="(line, index) in form.lines"
        :key="index"
        class="grid-2 gap-3 mb-3"
      >
        <FormInput
          v-model="line.description"
          label="وصف البند"
          required
          maxlength="300"
        />
        <FormInput
          v-model="line.quantity"
          label="الكمية"
          type="number"
          min="0.01"
          max="999999.99"
          step="0.01"
          required
        />
        <FormInput
          v-model="line.unit_price"
          label="سعر الوحدة"
          type="number"
          min="0"
          max="99999999.99"
          step="0.01"
          required
        />
        <BaseButton
          v-if="form.lines.length > 1"
          variant="secondary"
          type="button"
          @click="form.lines.splice(index, 1)"
        >
          إزالة البند
        </BaseButton>
      </div>
      <BaseButton
        v-if="form.lines.length < 200"
        variant="secondary"
        type="button"
        @click="
          form.lines.push({
            description: '',
            quantity: '1.00',
            unit_price: '0.00',
          })
        "
      >
        إضافة بند
      </BaseButton>
    </section>
    <div class="grid-2 gap-3">
      <div>
        <p id="invoice-patient-label">
          المريض
        </p>
        <p v-if="isEdit">
          {{ patientName }}
        </p>
        <SearchInput
          v-else
          aria-labelledby="invoice-patient-label"
          v-model="selectedPatient"
          :search-fn="searchPatients"
          :option-label="patientLabel"
          option-key="id"
          placeholder="ابحث عن المريض بالاسم أو رقم الملف"
          @select="selectPatient"
          @query-change="cancelPatientSearch"
        />
        <p
          v-if="errors.patient_id"
          role="alert"
          class="text-danger"
        >
          {{ errors.patient_id }}
        </p>
      </div>
      <FormInput
        v-model="form.total_amount"
        label="المبلغ الإجمالي"
        disabled
        type="number"
        step="0.01"
        required
        :error="errors.total_amount"
      />
      <FormInput
        v-model="form.tax"
        label="الضريبة"
        type="number"
        step="0.01"
        :error="errors.tax"
      />
      <FormInput
        v-model="form.discount"
        label="الخصم"
        type="number"
        step="0.01"
        :error="errors.discount"
      />
      <FormInput
        v-model="form.final_amount"
        label="المبلغ النهائي (محسوب تلقائياً)"
        type="number"
        step="0.01"
        required
        disabled
        :error="errors.final_amount"
      />
      <FormSelect
        v-model="form.payment_method"
        label="طريقة الدفع"
        :options="paymentMethods"
      />
      <FormDate
        v-model="form.issued_date"
        label="تاريخ الإصدار"
        required
        :error="errors.issued_date"
      />
      <FormDate
        v-model="form.due_date"
        label="تاريخ الاستحقاق"
      />
      <div v-if="isEdit">
        <p>الزيارة المرتبطة</p>
        <p>{{ form.visit_id ? `#${form.visit_id}` : 'غير مرتبطة' }}</p>
      </div>
      <ApiSelect
        v-else-if="form.patient_id"
        v-model="form.visit_id"
        :url="visitsUrl"
        value-key="id"
        :label-fn="visitLabel"
        label="الزيارة المرتبطة (اختياري)"
      />
    </div>
    <FormTextarea
      v-model="form.notes"
      label="ملاحظات"
      rows="3"
      class="mt-3"
    />
    <KeyValueList
      class="mt-4"
      :items="summaryLines"
    />
  </FormWrapper>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import SearchInput from '@/components/common/SearchInput.vue'
import ApiSelect from '@/components/ui/ApiSelect.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import Breadcrumb from '@/components/ui/Breadcrumb.vue'
import FormDate from '@/components/ui/FormDate.vue'
import FormInput from '@/components/ui/FormInput.vue'
import FormSelect from '@/components/ui/FormSelect.vue'
import FormTextarea from '@/components/ui/FormTextarea.vue'
import FormWrapper from '@/components/ui/FormWrapper.vue'
import KeyValueList from '@/components/ui/KeyValueList.vue'
import { useDate } from '@/composables/useDate'
import { useForm } from '@/composables/useForm'
import { useFormatters } from '@/composables/useFormatters'
import { useFormDirty } from '@/composables/useFormDirty'
import { useFormSubmission } from '@/composables/useFormSubmission'
import { useResourceLoad } from '@/composables/useResourceLoad'
import { paymentMethods } from '@/features/billing/model/paymentMethods'
import invoiceService from '@/features/billing/services/invoiceService'
import patientService from '@/features/patients/services/patientService'
import { unwrapResponse } from '@/services/apiClient'
import { invoiceAmounts } from '@/utils/decimalMoney'

const selectedPatient = ref(null)
const patientName = ref('')
let patientSearchController
function cancelPatientSearch() { patientSearchController?.abort() }
onBeforeUnmount(cancelPatientSearch)
async function searchPatients(search) {
  cancelPatientSearch()
  patientSearchController = new AbortController()
  const data = await patientService.search({ search, per_page: 20 }, patientSearchController.signal)
  return data.items
}
const route = useRoute()
const router = useRouter()

const { formatDate, normalizeFormDates } = useDate()
const { formatMoney } = useFormatters()

const isEdit = !!route.params.id
const resource = useResourceLoad(!isEdit)
const { ready: resourceReady, error: resourceError } = resource

const initialData = {
  patient_id: '',
  visit_id: '',
  lines: [
    { description: 'خدمات العيادة', quantity: '1.00', unit_price: '0.00' },
  ],
  total_amount: '0.00',
  tax: '0.00',
  discount: '0.00',
  final_amount: '0.00',
  status: 'draft',
  payment_method: 'cash',
  issued_date: formatDate(new Date()),
  due_date: '',
  notes: '',
  version: 1,
  currency: 'SYP',
}

const schema = [
  { field: 'patient_id', label: 'المريض', required: true },
  { field: 'total_amount', label: 'المبلغ الإجمالي', required: true, min: 0 },
  { field: 'tax', label: 'الضريبة', min: 0 },
  { field: 'discount', label: 'الخصم', min: 0 },
  { field: 'final_amount', label: 'المبلغ النهائي', required: true, min: 0 },
  { field: 'issued_date', label: 'تاريخ الإصدار', required: true },
]

const { form, errors, isDirty, validate, markClean } = useForm(initialData, {
  schema,
})

// Single source of truth: the ref returned by useForm.
useFormDirty(isDirty)

const visitsUrl = computed(() => {
  return form.patient_id
    ? `/billing/visits_for_patient?patient_id=${form.patient_id}`
    : ''
})

const execSubmit = async () => {
  const payload = normalizeFormDates(form, ['issued_date', 'due_date'])
  Object.assign(payload, invoiceAmounts(form.lines, form.tax, form.discount))
  payload.lines = form.lines.map(({ description, quantity, unit_price }) => ({
    description,
    quantity: String(quantity),
    unit_price: String(unit_price),
  }))
  payload.tax = String(form.tax || '0.00')
  payload.discount = String(form.discount || '0.00')
  payload.visit_id = form.visit_id || null

  if (isEdit) {
    delete payload.patient_id
    delete payload.visit_id
    await invoiceService.update(route.params.id, payload)
  } else {
    await invoiceService.create(payload)
  }

  markClean()
  router.push({ name: 'InvoicesList' })
}

const {
  submit,
  submitError,
  isSubmitting: saving,
} = useFormSubmission(validate, execSubmit)

watch(
  () => [form.lines, form.tax, form.discount],
  () => {
    try {
      Object.assign(form, invoiceAmounts(form.lines, form.tax, form.discount))
    } catch {
      form.total_amount = ''
      form.final_amount = ''
    }
  },
  { immediate: true, deep: true },
)

const summaryLines = computed(() => [
  {
    label: 'الإجمالي',
    value: formatMoney(form.total_amount || 0, form.currency),
  },
  { label: 'الضريبة', value: formatMoney(form.tax || 0, form.currency) },
  { label: 'الخصم', value: formatMoney(form.discount || 0, form.currency) },
  {
    label: 'النهائي',
    value: formatMoney(form.final_amount || 0, form.currency),
    total: true,
  },
])

const breadcrumbs = computed(() => [
  { label: 'الفواتير', to: { name: 'InvoicesList' } },
  { label: isEdit ? 'تعديل فاتورة' : 'فاتورة جديدة' },
])

function patientLabel(option) {
  return `${option.patient_number || ''} ${option.full_name || [option.first_name, option.surname].filter(Boolean).join(' ')}`.trim()
}

function selectPatient(patient) {
  const patientId = patient?.id || ''
  if (form.patient_id !== patientId) form.visit_id = ''
  form.patient_id = patientId
}

function visitLabel(option) {
  return `${option.visit_date} – ${option.main_complaints || ''}`
}

onMounted(() =>
  resource.load(async (isCurrent) => {
    if (!isEdit) return

    try {
      const result = await invoiceService.getById(route.params.id)
      const invoice = unwrapResponse(result)
      if (
        !invoice?.id ||
        !Number.isInteger(invoice.version) ||
        invoice.version < 1
      )
        throw new Error('تعذر تحميل إصدار السجل')
      if (!isCurrent()) return

      Object.assign(form, invoice)
      form.lines = (invoice.line_items || []).map(
        ({ description, quantity, unit_price }) => ({
          description,
          quantity: String(quantity),
          unit_price: String(unit_price),
        }),
      )
      if (!form.lines.length) throw new Error('تعذر تحميل بنود الفاتورة')

      form.version = invoice.version || 1
      form.patient_id = typeof invoice.patient === 'object' ? invoice.patient.id : invoice.patient || ''
      patientName.value = invoice.patient_name || String(form.patient_id)
      form.visit_id = invoice.visit || ''

      form.issued_date = formatDate(invoice.issued_date)
      form.due_date = formatDate(invoice.due_date)

      markClean()
    } catch {
      throw new Error('تعذر تحميل السجل')
    }
  }),
)

async function handleSubmit() {
  if (!resourceReady.value) return
  const success = await submit()
  if (success) {
    markClean()
  }
}
</script>
