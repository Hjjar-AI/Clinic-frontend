// frontend/src/services/invoiceService.js
import apiClient from '@/services/apiClient'
import { unwrapResponse } from '@/services/apiClient'
import { createCrudService } from '@/services/baseCrudService'
import { toCommand } from '@/services/contracts'

const base = createCrudService('/billing', 'invoice')

export default {
  ...base,
  async update(id, data) {
    const response = await apiClient.patch(`/billing/${id}/`, toCommand('invoice', data))
    return unwrapResponse(response)
  },
  async transition(id, status, version, reason = '', paymentMethod) {
    const response = await apiClient.put(`/billing/${id}/transition/`, {
      status, version, reason, payment_method: paymentMethod,
    })
    return unwrapResponse(response)
  },
  exportPdf(id) {
    return apiClient.get(`/billing/${id}/pdf/`, { responseType: 'blob' })
  }
}
