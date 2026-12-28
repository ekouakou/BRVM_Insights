import { useQuery } from '@tanstack/react-query'
import { callApi } from './apiClient'
import type { Company } from './types'

/** Entreprises actives — liste partagée par tous les sélecteurs (invalider ['companies-list'] après modification). */
export function useCompanies() {
  return useQuery({
    queryKey: ['companies-list'],
    queryFn: () => callApi<Company[]>('api_companies.php', 'list', { per_page: 200, active: 1 }),
  })
}
