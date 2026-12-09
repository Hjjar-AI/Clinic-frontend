import systemService from '@/services/systemService'
import apiClient from '@/services/apiClient'
import { unwrapResponse } from '@/services/apiClient'

export default {
  async activity() { return unwrapResponse(await apiClient.post('/auth/activity/', {}, { background: true })) },
  async login(credentials) {
    // Bootstrap the CSRF cookie before anonymous session login.
    await systemService.config({ fresh: true })
    const res = await apiClient.post('/auth/login/', credentials)
    return unwrapResponse(res)
  },
  async logout() {
    const res = await apiClient.post('/auth/logout/')
    return unwrapResponse(res)
  },
  async getMe() {
    const res = await apiClient.get('/auth/me/')
    return unwrapResponse(res)
  },
  async changePassword(data) {
    const res = await apiClient.post('/auth/change-password/', data, { silentError: true })
    return unwrapResponse(res)
  }
}
