import { requireAdmin } from '../../../utils/admin/auth'
import { listPlugins } from '../../../utils/plugins/store'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return { plugins: listPlugins() }
})
